import { useCallback, useRef, useState } from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { ApprovalReviewerMode, PermissionMode } from "../approvals/permissionModes";
import type { ModelSettings } from "../models/types";
import type { FileMention, ImageAttachment, SkillMention } from "./sessionInput";

export const MAX_QUEUED_TURNS_PER_THREAD = 10;

export interface QueuedTurnInput {
  id: string;
  /** app-server queue id; absent while the native add request is pending. */
  serverId?: string;
  addFailure?: "rejected" | "unknown";
  text: string;
  mentions: FileMention[];
  skills: SkillMention[];
  images?: ImageAttachment[];
  collaborationMode: ModeKind;
  settings: ModelSettings;
  permissionMode: PermissionMode;
  approvalReviewer: ApprovalReviewerMode;
}

let nextQueuedTurnId = 0;

function queuedTurnId() {
  nextQueuedTurnId += 1;
  return `queued-turn-${Date.now()}-${nextQueuedTurnId}`;
}

export function useQueuedTurns() {
  const queuedTurnsRef = useRef<ReadonlyMap<string, QueuedTurnInput[]>>(new Map());
  const [queuedTurns, setQueuedTurns] = useState<ReadonlyMap<string, QueuedTurnInput[]>>(
    () => new Map(),
  );

  const replace = useCallback((next: ReadonlyMap<string, QueuedTurnInput[]>) => {
    queuedTurnsRef.current = next;
    setQueuedTurns(next);
  }, []);

  const enqueue = useCallback((
    threadId: string,
    input: Omit<QueuedTurnInput, "id">,
    id = queuedTurnId(),
  ) => {
    const current = queuedTurnsRef.current.get(threadId) ?? [];
    if (current.length >= MAX_QUEUED_TURNS_PER_THREAD) return false;
    const next = new Map(queuedTurnsRef.current);
    next.set(threadId, [...current, { ...input, id }]);
    replace(next);
    return true;
  }, [replace]);

  const setServerId = useCallback((threadId: string, id: string, serverId: string) => {
    const current = queuedTurnsRef.current.get(threadId);
    if (!current) return;
    const next = new Map(queuedTurnsRef.current);
    next.set(threadId, current.map((item) => item.id === id ? { ...item, serverId } : item));
    replace(next);
  }, [replace]);

  const replaceThread = useCallback((threadId: string, inputs: QueuedTurnInput[]) => {
    const next = new Map(queuedTurnsRef.current);
    if (inputs.length) next.set(threadId, inputs);
    else next.delete(threadId);
    replace(next);
  }, [replace]);

  const remove = useCallback((threadId: string, queuedTurnIdToRemove: string) => {
    const current = queuedTurnsRef.current.get(threadId);
    if (!current?.some((input) => input.id === queuedTurnIdToRemove)) return;
    const remaining = current.filter((input) => input.id !== queuedTurnIdToRemove);
    const next = new Map(queuedTurnsRef.current);
    if (remaining.length) next.set(threadId, remaining);
    else next.delete(threadId);
    replace(next);
  }, [replace]);

  const clearThread = useCallback((threadId: string) => {
    if (!queuedTurnsRef.current.has(threadId)) return;
    const next = new Map(queuedTurnsRef.current);
    next.delete(threadId);
    replace(next);
  }, [replace]);

  const clear = useCallback((retainLocal = false) => {
    if (!queuedTurnsRef.current.size) return;
    const next = new Map<string, QueuedTurnInput[]>();
    if (retainLocal) {
      for (const [threadId, items] of queuedTurnsRef.current) {
        const copies = localCopies(items);
        if (copies.length) next.set(threadId, copies);
      }
    }
    replace(next);
  }, [replace]);

  const get = useCallback(
    (threadId: string) => queuedTurnsRef.current.get(threadId) ?? [],
    [],
  );

  return { queuedTurns, enqueue, setServerId, replaceThread, remove, clearThread, clear, get };
}

export function localCopies(items: QueuedTurnInput[]): QueuedTurnInput[] {
  return items.filter(item => !item.serverId).map(item => ({ ...item, addFailure: item.addFailure ?? "unknown" }));
}
