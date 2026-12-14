import type { AgentMessageDeltaNotification } from "../../generated/app-server/v2/AgentMessageDeltaNotification";
import type { PlanDeltaNotification } from "../../generated/app-server/v2/PlanDeltaNotification";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { UserInput } from "../../generated/app-server/v2/UserInput";

const LOCAL_USER_PREFIX = "local-user:";

export interface TurnSubmission {
  clientId: string;
  userInput: UserInput[];
  submittedAt: number;
}

function upsertTurn(turns: Turn[], turn: Turn) {
  const existingIndex = turns.findIndex((item) => item.id === turn.id);
  if (existingIndex < 0) return [...turns, turn];
  const next = [...turns];
  next[existingIndex] = turn;
  return next;
}

function pendingTurn(turnId: string): Turn {
  return {
    id: turnId,
    clientTurnId: null,
    rootTurnId: null,
    items: [],
    itemsView: "full",
    status: "inProgress",
    error: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
  };
}

function withFallbackStartedAt(turn: Turn, startedAt: number) {
  return turn.startedAt === null ? { ...turn, startedAt } : turn;
}

export function ensureTurnStartedAt(turns: Turn[], turnId: string, startedAt: number) {
  if (!turns.some((turn) => turn.id === turnId)) {
    return [...turns, { ...pendingTurn(turnId), startedAt }];
  }
  return turns.map((turn) => turn.id === turnId
    ? withFallbackStartedAt(turn, startedAt)
    : turn);
}

function withoutConfirmedPlaceholders(turns: Turn[], items: ThreadItem[]) {
  return turns.filter(turn => !turn.id.startsWith("local-turn:") || !turn.items.some(item => confirmedUser(item, items)));
}

export function optimisticTurn({ clientId, userInput, submittedAt }: TurnSubmission) {
  const turn = { ...pendingTurn(`local-turn:${clientId}`), startedAt: submittedAt };
  return withOptimisticUser(turn, userInput, clientId);
}

export function mergeSubmittedTurn(turns: Turn[], start: { turn: Turn } & ({ startedAt: number } | TurnSubmission)) {
  let { turn } = start;
  if ("clientId" in start) turns = turns.filter(t => t.id !== `local-turn:${start.clientId}`);
  turns = withoutConfirmedPlaceholders(turns, turn.items);
  const existing = turns.find((item) => item.id === turn.id);
  const startedAt = "startedAt" in start ? start.startedAt : start.submittedAt;
  turn = withFallbackStartedAt(turn, existing?.startedAt ?? startedAt);
  if ("clientId" in start && !existing?.items.some(item => item.type === "userMessage" && !item.id.startsWith(LOCAL_USER_PREFIX))) {
    turn = withOptimisticUser(turn, start.userInput, start.clientId);
  }
  if (!existing) return upsertTurn(turns, turn);
  if (existing.status !== "inProgress") return turns;
  const incomingIds = new Set(turn.items.map((item) => item.id));
  return upsertTurn(turns, {
    ...turn,
    completedAt: turn.completedAt ?? existing.completedAt,
    durationMs: turn.durationMs ?? existing.durationMs,
    items: [...turn.items, ...existing.items.filter((item) => !incomingIds.has(item.id) && !confirmedUser(item, turn.items))],
  });
}

export function mergeCompletedTurn(turns: Turn[], turn: Turn, completedAt: number) {
  turns = withoutConfirmedPlaceholders(turns, turn.items);
  const existing = turns.find((item) => item.id === turn.id);
  const completedTurn = {
    ...turn,
    startedAt: turn.startedAt ?? existing?.startedAt ?? null,
    completedAt: turn.completedAt ?? completedAt,
  };
  if (!existing) return upsertTurn(turns, completedTurn);
  const includesPersistedUser = completedTurn.items.some((item) => item.type === "userMessage");
  const existingItems = existing.items.filter((item) => {
    return !confirmedUser(item, completedTurn.items);
  });
  if (completedTurn.itemsView === "full") {
    const optimisticUser = includesPersistedUser
      ? []
      : existingItems.filter((item) => item.type === "userMessage" && item.id.startsWith(LOCAL_USER_PREFIX));
    return upsertTurn(turns, { ...completedTurn, items: [...optimisticUser.filter((item) => !isPendingSteer(item)), ...completedTurn.items, ...existingItems.filter(isPendingSteer)] });
  }
  const incomingById = new Map(completedTurn.items.map((item) => [item.id, item]));
  const mergedItems = existingItems.map((item) => incomingById.get(item.id) ?? item);
  const existingIds = new Set(existingItems.map((item) => item.id));
  mergedItems.push(...completedTurn.items.filter((item) => !existingIds.has(item.id)));
  return upsertTurn(turns, { ...completedTurn, items: mergedItems });
}

function withOptimisticUser(turn: Turn, content: UserInput[], clientId: string): Turn {
  if (turn.items.some((item) => item.type === "userMessage")) return turn;
  const user: ThreadItem = { type: "userMessage", id: `${LOCAL_USER_PREFIX}${turn.id}`, clientId, content };
  return { ...turn, items: [user, ...turn.items] };
}

function upsertItem(turn: Turn, item: ThreadItem) {
  // Initial input precedes any work already streamed. Steers follow Core's delivery order.
  const retained = item.type === "userMessage"
    ? turn.items.filter(current => !isPendingSteer(current) || !confirmedUser(current, [item]))
    : turn.items;
  const existingIndex = retained.findIndex(current => current.id === item.id
    || (item.type === "userMessage" && confirmedUser(current, [item])));
  if (existingIndex < 0) return { ...turn, items: [...retained, item] };
  const items = [...retained];
  items[existingIndex] = item;
  return { ...turn, items };
}

function isPendingSteer(item: ThreadItem) {
  return item.type === "userMessage" && item.id.startsWith("local-user:steer:");
}

function confirmedUser(item: ThreadItem, incoming: ThreadItem[]) {
  return item.type === "userMessage" && item.id.startsWith(LOCAL_USER_PREFIX) && incoming.some((candidate) =>
    candidate.type === "userMessage" && !candidate.id.startsWith(LOCAL_USER_PREFIX) && candidate.clientId === item.clientId);
}

export function updateTurnItem(turns: Turn[], turnId: string, item: ThreadItem) {
  if (item.type === "userMessage" && item.clientId) turns = withoutConfirmedPlaceholders(turns, [item]);
  if (!turns.some((turn) => turn.id === turnId)) {
    return [...turns, upsertItem(pendingTurn(turnId), item)];
  }
  return turns.map((turn) => turn.id === turnId ? upsertItem(turn, item) : turn);
}

export function updateExistingItem(
  turns: Turn[],
  turnId: string,
  itemId: string,
  update: (item: ThreadItem) => ThreadItem,
) {
  return turns.map((turn) => turn.id !== turnId ? turn : {
    ...turn,
    items: turn.items.map((item) => item.id === itemId ? update(item) : item),
  });
}

export function appendIndexedText(values: string[], index: number, delta: string) {
  const next = [...values];
  while (next.length <= index) next.push("");
  next[index] += delta;
  return next;
}

export function reconstructedDiffs(turns: Turn[]) {
  return Object.fromEntries(turns.flatMap((turn) => {
    const diff = turn.items
      .filter((item) => item.type === "fileChange")
      .flatMap((item) => item.changes.map((change) => change.diff.includes("diff --git ")
        ? change.diff
        : `diff --git a/${change.path} b/${change.path}\n--- a/${change.path}\n+++ b/${change.path}\n${change.diff}`))
      .filter(Boolean)
      .join("\n");
    return diff ? [[turn.id, diff]] : [];
  }));
}

export function applyAgentDelta(turns: Turn[], notification: AgentMessageDeltaNotification) {
  if (!turns.some((turn) => turn.id === notification.turnId)) {
    return applyAgentDelta([...turns, pendingTurn(notification.turnId)], notification);
  }
  return turns.map((turn) => {
    if (turn.id !== notification.turnId) return turn;
    const existing = turn.items.find((item) => item.id === notification.itemId);
    const item: ThreadItem = existing?.type === "agentMessage"
      ? { ...existing, text: existing.text + notification.delta }
      : {
          type: "agentMessage",
          moderation: null,
          id: notification.itemId,
          text: notification.delta,
          phase: null,
          memoryCitation: null,
          questions: null,
          delivery: null,
        };
    return upsertItem(turn, item);
  });
}

export function applyPlanDelta(turns: Turn[], notification: PlanDeltaNotification) {
  if (!turns.some((turn) => turn.id === notification.turnId)) {
    return applyPlanDelta([...turns, pendingTurn(notification.turnId)], notification);
  }
  return turns.map((turn) => {
    if (turn.id !== notification.turnId) return turn;
    const existing = turn.items.find((item) => item.id === notification.itemId);
    const item: ThreadItem = existing?.type === "plan"
      ? { ...existing, text: existing.text + notification.delta }
      : { type: "plan", id: notification.itemId, text: notification.delta };
    return upsertItem(turn, item);
  });
}
