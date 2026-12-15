import { invoke } from "@tauri-apps/api/core";
import type { TurnCompletedNotification } from "../../generated/app-server/v2/TurnCompletedNotification";
import type { AppServerClient } from "./appServerClient";

interface Candidate {
  generation: number;
  model: string;
  text: string;
  turnId?: string;
  generating?: boolean;
}

// Only the code path that creates a main thread can register a candidate.
// Restores, forks, queued messages and edits never re-arm it.
export class FirstTurnTitles {
  private readonly pending = new Map<string, Candidate>();

  constructor(private readonly log: (message: string) => void) {}

  prepare(threadId: string, generation: number, model: string, message: string) {
    const text = Array.from(message.slice(0, 320)).slice(0, 160).join("");
    this.pending.set(threadId, { generation, model, text });
  }

  started(threadId: string, turnId: string) {
    const candidate = this.pending.get(threadId);
    if (candidate && !candidate.generating) candidate.turnId ??= turnId;
  }

  cancel(threadId: string) {
    this.pending.delete(threadId);
  }

  closed(threadId: string) {
    // Switching away can unsubscribe the source after its first reply.
    if (!this.pending.get(threadId)?.generating) this.cancel(threadId);
  }

  clear() {
    this.pending.clear();
  }

  async complete(client: AppServerClient, { threadId, turn }: TurnCompletedNotification) {
    const candidate = this.pending.get(threadId);
    if (!candidate || candidate.generating) return;
    if (turn.status !== "completed" || (candidate.turnId && candidate.turnId !== turn.id)) {
      this.cancel(threadId);
      return;
    }
    candidate.generating = true;
    const { generation, model, text } = candidate;
    const current = () => this.pending.get(threadId) === candidate && client.generation === generation;
    try {
      if (!current()) return;
      const name = await invoke<string | null>("generate_thread_title", { generation, model, text });
      if (!name || !current()) return;
      const { thread } = await client.readThread({ threadId, includeTurns: false });
      if (current() && !thread.name?.trim()) await client.setThreadName({ threadId, name });
    } catch {
      if (current()) this.log("智能命名未完成，保留原会话标题。");
    } finally {
      if (this.pending.get(threadId) === candidate) this.cancel(threadId);
    }
  }
}
