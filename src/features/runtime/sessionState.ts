import type { AgentMessageDeltaNotification } from "../../generated/app-server/v2/AgentMessageDeltaNotification";
import type { CommandExecutionOutputDeltaNotification } from "../../generated/app-server/v2/CommandExecutionOutputDeltaNotification";
import type { FileChangePatchUpdatedNotification } from "../../generated/app-server/v2/FileChangePatchUpdatedNotification";
import type { ItemCompletedNotification } from "../../generated/app-server/v2/ItemCompletedNotification";
import type { ItemStartedNotification } from "../../generated/app-server/v2/ItemStartedNotification";
import type { McpToolCallProgressNotification } from "../../generated/app-server/v2/McpToolCallProgressNotification";
import type { PlanDeltaNotification } from "../../generated/app-server/v2/PlanDeltaNotification";
import type { ReasoningSummaryTextDeltaNotification } from "../../generated/app-server/v2/ReasoningSummaryTextDeltaNotification";
import type { ReasoningTextDeltaNotification } from "../../generated/app-server/v2/ReasoningTextDeltaNotification";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadSettings } from "../../generated/app-server/v2/ThreadSettings";
import type { ThreadGoal } from "../../generated/app-server/v2/ThreadGoal";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { ThreadStatus } from "../../generated/app-server/v2/ThreadStatus";
import type { ThreadTokenUsage } from "../../generated/app-server/v2/ThreadTokenUsage";
import type { ThreadTokenUsageUpdatedNotification } from "../../generated/app-server/v2/ThreadTokenUsageUpdatedNotification";
import type { ItemGuardianApprovalReviewCompletedNotification } from "../../generated/app-server/v2/ItemGuardianApprovalReviewCompletedNotification";
import type { ItemGuardianApprovalReviewStartedNotification } from "../../generated/app-server/v2/ItemGuardianApprovalReviewStartedNotification";
import type { TerminalInteractionNotification } from "../../generated/app-server/v2/TerminalInteractionNotification";
import type { Turn } from "../../generated/app-server/v2/Turn";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { TurnDiffUpdatedNotification } from "../../generated/app-server/v2/TurnDiffUpdatedNotification";
import type { TurnPlanUpdatedNotification } from "../../generated/app-server/v2/TurnPlanUpdatedNotification";
import type { UserInput } from "../../generated/app-server/v2/UserInput";
import { userMessagePresentation } from "./userMessagePresentation";
import {
  appendIndexedText, applyAgentDelta, applyPlanDelta, ensureTurnStartedAt, mergeCompletedTurn,
  mergeSubmittedTurn, optimisticTurn, reconstructedDiffs, updateExistingItem, updateTurnItem, type TurnSubmission,
} from "./turnReconciliation";
import type { ThreadPermissions } from "../approvals/permissionModes";

const MAX_VISIBLE_TURNS = 200;

export interface AgentSessionState {
  thread: Thread | null;
  turns: Turn[];
  diffsByTurnId: Record<string, string>;
  plansByTurnId: Record<string, TurnPlanUpdatedNotification>;
  activeItemTurnIds: Record<string, string>;
  mcpProgressByItemId: Record<string, McpToolCallProgressNotification>;
  tokenUsage: ThreadTokenUsage | null;
  threadSettings: ThreadSettings | ThreadPermissions | null;
  threadGoal: ThreadGoal | null;
  processEventsByTurnId: Record<string, ThreadProcessEvent[]>;
}

/** Safe, display-oriented summaries of unstable runtime notifications. */
export type ThreadProcessEvent =
  | {
      kind: "autoApprovalReview";
      reviewId: string;
      status: "started" | "completed";
      startedAtMs: number;
      completedAtMs?: number;
      reviewStatus: string;
      riskLevel: string | null;
      decisionSource?: string;
      targetItemId: string | null;
    }
  | {
      kind: "terminalInteraction";
      itemId: string;
      processId: string;
      stdinLength: number;
    };

export type AgentSessionAction =
  | { type: "clear" }
  | { type: "clearLiveProgress" }
  | { type: "loadThread"; thread: Thread; permissions?: ThreadPermissions }
  | { type: "updateThread"; thread: Thread; permissions?: ThreadPermissions }
  | { type: "threadSectionChanged"; threadId: string; section: Thread["section"]; sectionEnteredAt: Thread["sectionEnteredAt"] }
  | { type: "renameThread"; threadId: string; name: string | null }
  | { type: "threadStatusChanged"; threadId: string; status: ThreadStatus }
  | ({ type: "turnSubmitted"; turn: Turn } & TurnSubmission)
  | ({ type: "optimisticTurnSubmitted" } & TurnSubmission)
  | { type: "turnSubmissionFailed"; clientId: string }
  | { type: "optimisticSteer"; threadId: string; turnId: string; clientId: string; userInput: UserInput[] }
  | { type: "steerFailed"; threadId: string; clientId: string }
  | { type: "turnStarted"; turn: Turn; startedAt: number }
  | { type: "itemStarted"; notification: ItemStartedNotification }
  | { type: "itemCompleted"; notification: ItemCompletedNotification }
  | { type: "agentDelta"; notification: AgentMessageDeltaNotification }
  | { type: "planDelta"; notification: PlanDeltaNotification }
  | { type: "commandDelta"; notification: CommandExecutionOutputDeltaNotification }
  | { type: "mcpProgress"; notification: McpToolCallProgressNotification }
  | { type: "reasoningSummaryDelta"; notification: ReasoningSummaryTextDeltaNotification }
  | { type: "reasoningTextDelta"; notification: ReasoningTextDeltaNotification }
  | { type: "fileChangeUpdated"; notification: FileChangePatchUpdatedNotification }
  | { type: "turnDiffUpdated"; notification: TurnDiffUpdatedNotification }
  | { type: "turnPlanUpdated"; notification: TurnPlanUpdatedNotification }
  | { type: "tokenUsageUpdated"; notification: ThreadTokenUsageUpdatedNotification }
  | { type: "threadSettingsUpdated"; notification: { threadId: string; threadSettings: ThreadSettings } }
  | { type: "threadGoalUpdated"; notification: { threadId: string; goal: ThreadGoal } }
  | { type: "threadGoalCleared"; threadId: string }
  | { type: "autoApprovalReviewStarted"; notification: ItemGuardianApprovalReviewStartedNotification }
  | { type: "autoApprovalReviewCompleted"; notification: ItemGuardianApprovalReviewCompletedNotification }
  | { type: "terminalInteraction"; notification: TerminalInteractionNotification }
  | { type: "turnCompleted"; notification: TurnCompletedNotification; completedAt: number };

export const initialAgentSessionState: AgentSessionState = {
  thread: null,
  turns: [],
  diffsByTurnId: {},
  plansByTurnId: {},
  activeItemTurnIds: {},
  mcpProgressByItemId: {},
  tokenUsage: null,
  threadSettings: null,
  threadGoal: null,
  processEventsByTurnId: {},
};

function boundedTurns(turns: Turn[]) {
  return turns.slice(-MAX_VISIBLE_TURNS);
}

function entriesForVisibleTurns<T>(
  entries: Record<string, T>,
  turns: Turn[],
): Record<string, T> {
  const visibleTurnIds = new Set(turns.map((turn) => turn.id));
  return Object.fromEntries(
    Object.entries(entries).filter(([turnId]) => visibleTurnIds.has(turnId)),
  );
}

function withTurns(state: AgentSessionState, turns: Turn[]): AgentSessionState {
  const visibleTurns = boundedTurns(turns);
  if (visibleTurns.length === turns.length) return { ...state, turns: visibleTurns };
  const visibleTurnIds = new Set(visibleTurns.map((turn) => turn.id));
  return {
    ...state,
    turns: visibleTurns,
    diffsByTurnId: entriesForVisibleTurns(state.diffsByTurnId, visibleTurns),
    plansByTurnId: entriesForVisibleTurns(state.plansByTurnId, visibleTurns),
    activeItemTurnIds: Object.fromEntries(
      Object.entries(state.activeItemTurnIds).filter(([, turnId]) => visibleTurnIds.has(turnId)),
    ),
    mcpProgressByItemId: Object.fromEntries(
      Object.entries(state.mcpProgressByItemId)
        .filter(([, notification]) => visibleTurnIds.has(notification.turnId)),
    ),
    processEventsByTurnId: Object.fromEntries(
      Object.entries(state.processEventsByTurnId).filter(([turnId]) => visibleTurnIds.has(turnId)),
    ),
  };
}

function appendProcessEvent(
  eventsByTurnId: Record<string, ThreadProcessEvent[]>,
  turnId: string,
  event: ThreadProcessEvent,
) {
  const current = eventsByTurnId[turnId] ?? [];
  return { ...eventsByTurnId, [turnId]: [...current, event].slice(-100) };
}

function upsertReviewStarted(
  eventsByTurnId: Record<string, ThreadProcessEvent[]>,
  notification: ItemGuardianApprovalReviewStartedNotification,
) {
  const events = eventsByTurnId[notification.turnId] ?? [];
  const event: ThreadProcessEvent = {
    kind: "autoApprovalReview",
    reviewId: notification.reviewId,
    status: "started",
    startedAtMs: notification.startedAtMs,
    reviewStatus: notification.review.status,
    riskLevel: notification.review.riskLevel,
    targetItemId: notification.targetItemId,
  };
  const existingIndex = events.findIndex(
    (current) => current.kind === "autoApprovalReview" && current.reviewId === notification.reviewId,
  );
  if (existingIndex < 0) return appendProcessEvent(eventsByTurnId, notification.turnId, event);
  const existing = events[existingIndex];
  if (existing.kind === "autoApprovalReview" && existing.status === "completed") {
    return eventsByTurnId;
  }
  const next = [...events];
  next[existingIndex] = event;
  return { ...eventsByTurnId, [notification.turnId]: next };
}

function updateReviewEvent(
  eventsByTurnId: Record<string, ThreadProcessEvent[]>,
  notification: ItemGuardianApprovalReviewCompletedNotification,
) {
  const events = eventsByTurnId[notification.turnId] ?? [];
  const existing = events.some(
    (event) => event.kind === "autoApprovalReview" && event.reviewId === notification.reviewId,
  );
  const next = events.map((event) => event.kind === "autoApprovalReview" && event.reviewId === notification.reviewId
    ? {
        ...event,
        status: "completed" as const,
        completedAtMs: notification.completedAtMs,
        reviewStatus: notification.review.status,
        riskLevel: notification.review.riskLevel,
        decisionSource: notification.decisionSource,
      }
    : event);
  if (existing) return { ...eventsByTurnId, [notification.turnId]: next };
  return appendProcessEvent(eventsByTurnId, notification.turnId, {
    kind: "autoApprovalReview",
    reviewId: notification.reviewId,
    status: "completed",
    startedAtMs: notification.startedAtMs,
    completedAtMs: notification.completedAtMs,
    reviewStatus: notification.review.status,
    riskLevel: notification.review.riskLevel,
    decisionSource: notification.decisionSource,
    targetItemId: notification.targetItemId,
  });
}

export function agentSessionReducer(
  state: AgentSessionState,
  action: AgentSessionAction,
): AgentSessionState {
  switch (action.type) {
    case "clear":
      return initialAgentSessionState;
    case "clearLiveProgress":
      return { ...state, activeItemTurnIds: {}, mcpProgressByItemId: {} };
    case "loadThread": {
      const visibleTurns = boundedTurns(action.thread.turns);
      return {
        thread: { ...action.thread, turns: [] },
        turns: visibleTurns,
        diffsByTurnId: reconstructedDiffs(visibleTurns),
        plansByTurnId: {},
        activeItemTurnIds: {},
        mcpProgressByItemId: {},
        tokenUsage: null,
        threadSettings: action.permissions ?? (state.thread?.id === action.thread.id ? state.threadSettings : null),
        threadGoal: state.thread?.id === action.thread.id ? state.threadGoal : null,
        processEventsByTurnId: {},
      };
    }
    case "updateThread":
      return state.thread?.id === action.thread.id
        ? { ...state, thread: { ...action.thread, turns: [] }, threadSettings: action.permissions ?? state.threadSettings }
        : state;
    case "threadSectionChanged":
      return state.thread?.id === action.threadId
        ? { ...state, thread: { ...state.thread, section: action.section, sectionEnteredAt: action.sectionEnteredAt } }
        : state;
    case "threadSettingsUpdated":
      return state.thread?.id === action.notification.threadId
        ? {
            ...state,
            thread: { ...state.thread, cwd: action.notification.threadSettings.cwd },
            threadSettings: action.notification.threadSettings,
          }
        : state;
    case "threadGoalUpdated":
      return state.thread?.id === action.notification.threadId
        ? { ...state, threadGoal: action.notification.goal }
        : state;
    case "threadGoalCleared":
      return state.thread?.id === action.threadId ? { ...state, threadGoal: null } : state;
    case "renameThread":
      return state.thread?.id === action.threadId
        ? { ...state, thread: { ...state.thread, name: action.name } }
        : state;
    case "threadStatusChanged":
      return state.thread?.id === action.threadId
        ? { ...state, thread: { ...state.thread, status: action.status } }
        : state;
    case "turnStarted":
    case "turnSubmitted":
      return withTurns(state, mergeSubmittedTurn(state.turns, action));
    case "optimisticTurnSubmitted":
      return withTurns(state, [...state.turns, optimisticTurn(action)]);
    case "turnSubmissionFailed":
      return withTurns(state, state.turns.filter(turn => turn.id !== `local-turn:${action.clientId}`));
    case "optimisticSteer": {
      if (state.thread?.id !== action.threadId) return state;
      const pending: ThreadItem = { type: "userMessage", id: `local-user:steer:${action.clientId}`, clientId: action.clientId, content: action.userInput };
      return withTurns(state, state.turns.map((turn) => turn.id === action.turnId && !turn.items.some((item) => item.type === "userMessage" && item.clientId === action.clientId)
        ? { ...turn, items: [...turn.items, pending] } : turn));
    }
    case "steerFailed":
      return state.thread?.id === action.threadId ? withTurns(state, state.turns.map((turn) => ({ ...turn, items: turn.items.filter((item) => item.id !== `local-user:steer:${action.clientId}`) }))) : state;
    case "itemStarted":
      return withTurns(
        {
          ...state,
          activeItemTurnIds: {
            ...state.activeItemTurnIds,
            [action.notification.item.id]: action.notification.turnId,
          },
        },
        updateTurnItem(
          ensureTurnStartedAt(
            state.turns,
            action.notification.turnId,
            action.notification.startedAtMs / 1_000,
          ),
          action.notification.turnId,
          action.notification.item,
        ),
      );
    case "itemCompleted": {
      const activeItemTurnIds = { ...state.activeItemTurnIds };
      const mcpProgressByItemId = { ...state.mcpProgressByItemId };
      delete activeItemTurnIds[action.notification.item.id];
      delete mcpProgressByItemId[action.notification.item.id];
      return withTurns(
        { ...state, activeItemTurnIds, mcpProgressByItemId },
        updateTurnItem(state.turns, action.notification.turnId, action.notification.item),
      );
    }
    case "agentDelta":
      return withTurns(state, applyAgentDelta(state.turns, action.notification));
    case "planDelta":
      return withTurns(state, applyPlanDelta(state.turns, action.notification));
    case "commandDelta":
      return {
        ...state,
        turns: updateExistingItem(
          state.turns,
          action.notification.turnId,
          action.notification.itemId,
          (item) => item.type === "commandExecution"
            ? { ...item, aggregatedOutput: `${item.aggregatedOutput ?? ""}${action.notification.delta}` }
            : item,
        ),
      };
    case "mcpProgress":
      if (!state.turns.some((turn) => turn.id === action.notification.turnId)) return state;
      return {
        ...state,
        mcpProgressByItemId: {
          ...state.mcpProgressByItemId,
          [action.notification.itemId]: action.notification,
        },
      };
    case "reasoningSummaryDelta":
      return {
        ...state,
        turns: updateExistingItem(
          state.turns,
          action.notification.turnId,
          action.notification.itemId,
          (item) => item.type === "reasoning"
            ? {
                ...item,
                summary: appendIndexedText(
                  item.summary,
                  action.notification.summaryIndex,
                  action.notification.delta,
                ),
              }
            : item,
        ),
      };
    case "reasoningTextDelta":
      return {
        ...state,
        turns: updateExistingItem(
          state.turns,
          action.notification.turnId,
          action.notification.itemId,
          (item) => item.type === "reasoning"
            ? {
                ...item,
                content: appendIndexedText(
                  item.content,
                  action.notification.contentIndex,
                  action.notification.delta,
                ),
              }
            : item,
        ),
      };
    case "fileChangeUpdated":
      return {
        ...state,
        turns: updateExistingItem(
          state.turns,
          action.notification.turnId,
          action.notification.itemId,
          (item) => item.type === "fileChange"
            ? { ...item, changes: action.notification.changes }
            : item,
        ),
      };
    case "turnDiffUpdated":
      if (!state.turns.some((turn) => turn.id === action.notification.turnId)) return state;
      return {
        ...state,
        diffsByTurnId: {
          ...state.diffsByTurnId,
          [action.notification.turnId]: action.notification.diff,
        },
      };
    case "turnPlanUpdated":
      if (!state.turns.some((turn) => turn.id === action.notification.turnId)) return state;
      return {
        ...state,
        plansByTurnId: {
          ...state.plansByTurnId,
          [action.notification.turnId]: action.notification,
        },
      };
    case "tokenUsageUpdated":
      return { ...state, tokenUsage: action.notification.tokenUsage };
    case "autoApprovalReviewStarted": {
      const { notification } = action;
      if (state.thread?.id !== notification.threadId) return state;
      return {
        ...state,
        processEventsByTurnId: upsertReviewStarted(state.processEventsByTurnId, notification),
      };
    }
    case "autoApprovalReviewCompleted": {
      const { notification } = action;
      if (state.thread?.id !== notification.threadId) return state;
      return {
        ...state,
        processEventsByTurnId: updateReviewEvent(state.processEventsByTurnId, notification),
      };
    }
    case "terminalInteraction": {
      const { notification } = action;
      if (state.thread?.id !== notification.threadId) return state;
      if (notification.stdin.length === 0) return state;
      return {
        ...state,
        processEventsByTurnId: appendProcessEvent(state.processEventsByTurnId, notification.turnId, {
          kind: "terminalInteraction",
          itemId: notification.itemId,
          processId: notification.processId,
          stdinLength: notification.stdin.length,
        }),
      };
    }
    case "turnCompleted": {
      const completedTurnId = action.notification.turn.id;
      return withTurns(
        {
          ...state,
          activeItemTurnIds: Object.fromEntries(
            Object.entries(state.activeItemTurnIds)
              .filter(([, turnId]) => turnId !== completedTurnId),
          ),
          mcpProgressByItemId: Object.fromEntries(
            Object.entries(state.mcpProgressByItemId)
              .filter(([, notification]) => notification.turnId !== completedTurnId),
          ),
        },
        mergeCompletedTurn(state.turns, action.notification.turn, action.completedAt),
      );
    }
  }
}

export function userMessageText(item: ThreadItem) {
  return userMessagePresentation(item).text;
}
