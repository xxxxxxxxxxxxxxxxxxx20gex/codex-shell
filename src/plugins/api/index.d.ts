import type { LucideIcon } from "lucide-react";
import type { ComponentType, PropsWithChildren, ReactNode } from "react";

// Type-only boundary. A separately built package needs no runtime import from the shell.
export type WorkspacePhase = "working" | "waitingOnApproval" | "waitingOnUserInput" | "idle";
export type WorkspaceActivity = WorkspacePhase | "messageAccepted" | "turnCompleted" | "turnFailed" | "turnInterrupted"
  | "longRunning" | "threadDeleted" | "threadArchived" | "newConversation" | "undo" | "typingStarted" | "typingStopped"
  | "considering" | "producing";
export type Subscribe = <K extends WorkspaceActivity>(kinds: readonly K[], receive: (kind: K) => void | Promise<void>) => () => void;
type Schema = string | number | boolean | null | Schema[] | { [key: string]: Schema };
export type PluginTool = {
  name: string; description: string; inputSchema: Schema;
  call: (args: unknown) => string;
};
export type PluginAgent = (request: {
  prompt: string; instructions: string; tools: PluginTool[]; signal: AbortSignal;
}) => Promise<string>;
export type PluginPageProps = {
  onClose: () => void;
  active?: boolean;
  setRetained?: (retained: boolean) => void;
  askAgent?: PluginAgent;
  renderModelPicker?: (options: { scope: string; disabled: boolean }) => ReactNode;
};
export type PluginProviderProps = PropsWithChildren<{ subscribe: Subscribe }>;
export type WidgetSlot = "welcome" | "conversationDock";

// LazyExoticComponent also matches ComponentType. Exclude its type-only marker:
// a rejected lazy instance cannot be retried. Pass the importer instead.
type DirectView<P> = ComponentType<P> & { readonly _result?: never };
export type PluginEntry<P> = DirectView<P> | { load: () => Promise<{ default: DirectView<P> }> };

export interface ShellPlugin {
  readonly apiVersion: 1;
  readonly id: string;
  Provider?: ComponentType<PluginProviderProps>;
  widgets?: Partial<Record<WidgetSlot, ComponentType>>;
  page?: { label: string; Icon: LucideIcon; Panel: PluginEntry<PluginPageProps> };
  window?: { label: string; View: PluginEntry<Record<string, never>> };
}
