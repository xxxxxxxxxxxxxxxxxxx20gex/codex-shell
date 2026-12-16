import type { Thread } from "../../generated/app-server/v2/Thread";
import type { ThreadTurnsListParams } from "../../generated/app-server/v2/ThreadTurnsListParams";
import type { ThreadTurnsListResponse } from "../../generated/app-server/v2/ThreadTurnsListResponse";
import type { AppServerClient } from "./appServerClient";
import { errorMessage } from "../../shared/errors";
import { threadPermissions } from "../approvals/permissionModes";

type ListTurns = (params: ThreadTurnsListParams) => Promise<ThreadTurnsListResponse>;

// Adapt fresh RPC responses only. Never rewrite saved turns or project references.
export function relocatePastedImages(turns: Thread["turns"], origins: string[], home: string) {
  const normalize = (path: string) => path.replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
  const previous = new Set(origins.map(normalize));
  for (const turn of turns) for (const item of turn.items) {
    if (item.type !== "userMessage") continue;
    for (const input of item.content) {
      if (input.type !== "localImage") continue;
      const match = /^(.*)\\attachments\\(pasted-\d+\.(?:png|jpe?g|gif|webp|bmp|avif))$/.exec(normalize(input.path));
      if (match && previous.has(match[1])) input.path = `${home}\\attachments\\${match[2]}`;
    }
  }
}

function historyUnavailable(error: unknown) {
  const message = errorMessage(error);
  return message.includes("paginated threads do not support thread/read(includeTurns=true)")
    || message.includes("includeTurns is unavailable before first user message")
    || message.includes("ephemeral threads do not support includeTurns");
}

export async function resumeWithHistory(client: AppServerClient, threadId: string) {
  const params = { threadId, excludeTurns: true };
  const limit = 200;
  let response;
  try {
    response = await client.resumeThread({ ...params, initialTurnsPage: { limit, sortDirection: "desc", itemsView: "full" } });
  } catch (error) {
    if (!historyUnavailable(error) && !errorMessage(error).includes("list_turns is not supported yet")) throw error;
    // An unpersisted first turn cannot be paged. Keep the live metadata and settings.
    response = await client.resumeThread(params);
    let thread = response.thread;
    try {
      thread = (await client.readThread({ threadId, includeTurns: true })).thread;
    } catch (readError) {
      if (!historyUnavailable(readError)) throw readError;
    }
    return { thread, permissions: threadPermissions(response) };
  }
  const page = response.initialTurnsPage;
  const { thread } = await hydrateThreadHistory(client.listThreadTurns.bind(client), response.thread, page?.nextCursor, limit, page?.data);
  return { thread, permissions: threadPermissions(response) };
}

/**
 * Reads Core's paginated history without adding a second history format in xizhou.
 * The server returns newest-first pages; the UI consumes chronological turns.
 */
export async function hydrateThreadHistory(
  listTurns: ListTurns,
  thread: Thread,
  cursor: string | null | undefined,
  limit = 200,
  initial: Thread["turns"] = [],
) {
  const turns = initial.slice(0, limit);
  while (cursor !== null && turns.length < limit) {
    const page = await listTurns({
      threadId: thread.id,
      cursor: cursor ?? null,
      limit: Math.max(1, Math.min(limit - turns.length, 200)),
      sortDirection: "desc",
      itemsView: "full",
    });
    if (page.nextCursor && (!page.data.length || page.nextCursor === cursor)) throw new Error("历史分页未前进，请重新打开会话。");
    turns.push(...page.data);
    cursor = page.nextCursor;
  }
  return { thread: { ...thread, turns: turns.slice(0, limit).reverse() } };
}
