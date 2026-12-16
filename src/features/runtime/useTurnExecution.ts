import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ModeKind } from "../../generated/app-server/ModeKind";
import type { Thread } from "../../generated/app-server/v2/Thread";
import type { UserInput } from "../../generated/app-server/v2/UserInput";
import { errorMessage } from "../../shared/errors";
import { assertModelVisibleInput } from "../../shared/modelVisibleInput";
import {
  permissionParams,
  threadPermissions,
  type ApprovalReviewerMode,
  type PermissionMode,
} from "../approvals/permissionModes";
import type { ModelSettings, PersonalizationSettings } from "../models/types";
import type { AppServerClient } from "./appServerClient";
import { buildUserInput, turnModelParams, type FileMention, type ImageAttachment, type SkillMention } from "./sessionInput";
import { buildHostInstructions } from "./hostInstructions";
import type { AgentSessionAction } from "./sessionState";
import { canSteerRunningTurn, type RunningTurn, type RunningTurnKind } from "./useRunningTurns";

interface Props {
  titles?: import("./firstTurnTitles").FirstTurnTitles;
  completedTurnIdRef: MutableRefObject<string | null>;
  clientRef: MutableRefObject<AppServerClient | null>;
  threadIdRef: MutableRefObject<string | null>;
  threadOperationRef: MutableRefObject<boolean>;
  subscribedThreadIdsRef: MutableRefObject<Set<string>>;
  ensureConnected: () => Promise<AppServerClient>;
  ensureActiveThread: () => Promise<{ client: AppServerClient; threadId: string }>;
  settings: ModelSettings;
  personalization?: PersonalizationSettings;
  permissionMode: PermissionMode;
  approvalReviewer: ApprovalReviewerMode;
  projectCwd: string | null;
  submitting: boolean;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  dispatch: Dispatch<AgentSessionAction>;
  getRunningTurn: (threadId: string) => RunningTurn | undefined;
  isThreadRunning: (threadId: string) => boolean;
  markThreadRunning: (threadId: string, turnId: string | null, kind: RunningTurnKind) => void;
  showActiveWith: (thread: Thread) => void;
  onThreadCreated?: (threadId: string) => void;
}

function startTurn(
  client: AppServerClient,
  threadId: string,
  input: UserInput[],
  clientUserMessageId: string,
  collaborationMode: ModeKind,
  settings: ModelSettings,
) {
  const collaboration = collaborationMode === "plan" ? {
    mode: collaborationMode,
    settings: {
      model: settings.modelId,
      reasoning_effort: settings.reasoningEffort,
      developer_instructions: null,
    },
  } : undefined;
  return client.startTurn({
    threadId,
    clientUserMessageId,
    input,
    ...turnModelParams(settings),
  }, collaboration);
}

function validatedUserInput(
  message: string,
  mentions: FileMention[],
  skills: SkillMention[],
  images: ImageAttachment[],
  label: string,
) {
  const input = buildUserInput(message, mentions, skills, images);
  const text = input[0];
  if (text?.type === "text" && text.text) assertModelVisibleInput(text.text, label);
  return input;
}

export function useTurnExecution(props: Props) {
  const send = useCallback(async (
    text: string,
    mentions: FileMention[] = [],
    skills: SkillMention[] = [],
    collaborationMode: ModeKind = "default",
    images: ImageAttachment[] = [],
    goal: string | null = null,
  ) => {
    const message = text.trim();
    const activeThreadId = props.threadIdRef.current;
    if ((!message && mentions.length === 0 && images.length === 0) || props.submitting || props.threadOperationRef.current
      || (activeThreadId !== null && props.isThreadRunning(activeThreadId))) return false;

    const clientId = crypto.randomUUID();
    let firstModel: string | undefined;
    const subscriptions = props.subscribedThreadIdsRef.current;
    const isCurrent = () => props.subscribedThreadIdsRef.current === subscriptions;
    props.threadOperationRef.current = true;
    props.setSubmitting(true);
    props.setError("");
    try {
      if (!activeThreadId && !props.projectCwd) throw new Error("工作目录未就绪，请检查运行环境中的普通对话工作目录，或选择项目。");
      const input = validatedUserInput(message, mentions, skills, images, "消息和附件路径");
      const client = await props.ensureConnected();
      if (!isCurrent()) return false;
      let threadId = props.threadIdRef.current;
      if (!threadId) {
        const permissions = permissionParams(props.permissionMode, props.approvalReviewer);
        const response = await client.startThread({
          model: props.settings.modelId,
          cwd: props.projectCwd,
          ...permissions,
          developerInstructions: buildHostInstructions(props.personalization?.customInstructions),
          ephemeral: false,
        });
        if (!isCurrent()) return false;
        if (response.activePermissionProfile?.id !== permissions.permissions || response.approvalPolicy !== permissions.approvalPolicy) {
          await client.unsubscribeThread({ threadId: response.thread.id });
          subscriptions.delete(response.thread.id);
          throw new Error("内核返回的权限与选择不一致，请确认权限后重新发送。");
        }
        threadId = response.thread.id;
        if (props.personalization?.smartTitles && !response.thread.name && message) {
          firstModel = props.settings.modelId || response.model;
        }
        props.threadIdRef.current = threadId;
        subscriptions.add(threadId);
        const preview = message || mentions[0]?.name || images[0]?.name || "附件";
        const optimisticThread = { ...response.thread, preview: response.thread.preview || preview };
        props.onThreadCreated?.(threadId);
        props.dispatch({ type: "loadThread", thread: optimisticThread, permissions: threadPermissions(response) });
        props.showActiveWith(optimisticThread);
      } else if (!subscriptions.has(threadId)) {
        await props.ensureActiveThread();
      }

      if (goal?.trim()) {
        const goalResponse = await client.setThreadGoal({
          threadId,
          objective: goal.trim(),
          status: "active",
        });
        props.dispatch({
          type: "threadGoalUpdated",
          notification: { threadId, goal: goalResponse.goal },
        });
      }

      if (!isCurrent()) return false;
      const submittedAt = Date.now() / 1_000;
      props.dispatch({ type: "optimisticTurnSubmitted", clientId, userInput: input, submittedAt });
      // A fast completion notification can precede the turn/start acknowledgement.
      if (firstModel && client.generation !== undefined) {
        props.titles?.prepare(threadId, client.generation, firstModel, message);
      }
      const response = await startTurn(
        client,
        threadId,
        input,
        clientId,
        collaborationMode,
        props.settings,
      );
      if (isCurrent() && firstModel) props.titles?.started(threadId, response.turn.id);
      if (!isCurrent() || props.threadIdRef.current !== threadId) return true;
      if (props.completedTurnIdRef.current !== response.turn.id && response.turn.status === "inProgress") {
        props.markThreadRunning(threadId, response.turn.id, "regular");
      }
      props.dispatch({ type: "turnSubmitted", turn: response.turn, clientId, userInput: input, submittedAt });
      return true;
    } catch (sendError) {
      if (!isCurrent()) return false;
      if (firstModel && props.threadIdRef.current) props.titles?.cancel(props.threadIdRef.current);
      props.dispatch({ type: "turnSubmissionFailed", clientId });
      props.setError(errorMessage(sendError));
      return false;
    } finally {
      if (isCurrent()) {
        props.threadOperationRef.current = false;
        props.setSubmitting(false);
      }
    }
  }, [props]);

  const steer = useCallback(async (
    text: string,
    mentions: FileMention[] = [],
    skills: SkillMention[] = [],
    images: ImageAttachment[] = [],
  ) => {
    const message = text.trim();
    const threadId = props.threadIdRef.current;
    const runningTurn = threadId ? props.getRunningTurn(threadId) : undefined;
    if ((!message && mentions.length === 0 && images.length === 0) || !threadId || !canSteerRunningTurn(runningTurn)
      || props.threadOperationRef.current) return false;
    props.threadOperationRef.current = true;
    props.setError("");
    const clientId = crypto.randomUUID();
    try {
      const input = validatedUserInput(message, mentions, skills, images, "补充指令和附件路径");
      props.dispatch({ type: "optimisticSteer", threadId, turnId: runningTurn.turnId, clientId, userInput: input });
      const { client } = await props.ensureActiveThread();
      await client.steerTurn({
        threadId,
        clientUserMessageId: clientId,
        expectedTurnId: runningTurn.turnId,
        input,
      });
      return true;
    } catch (steerError) {
      props.dispatch({ type: "steerFailed", threadId, clientId });
      props.setError(errorMessage(steerError));
      return false;
    } finally {
      props.threadOperationRef.current = false;
    }
  }, [props]);

  const interrupt = useCallback(async () => {
    const threadId = props.threadIdRef.current;
    const runningTurn = threadId ? props.getRunningTurn(threadId) : undefined;
    if (!threadId || !runningTurn?.turnId || !props.clientRef.current) return;
    try {
      await props.clientRef.current.interruptTurn({ threadId, turnId: runningTurn.turnId });
    } catch (interruptError) {
      props.setError(errorMessage(interruptError));
    }
  }, [props]);

  return { send, steer, interrupt };
}
