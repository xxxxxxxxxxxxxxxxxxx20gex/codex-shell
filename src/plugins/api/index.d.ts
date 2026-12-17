import type { LucideIcon } from "lucide-react";
import type { ComponentType, PropsWithChildren } from "react";

// Type-only boundary. A separately built package needs no runtime import from the shell.
export type WorkspacePhase = "working" | "waitingOnApproval" | "waitingOnUserInput" | "idle";
export type WorkspaceActivity = WorkspacePhase | "messageAccepted" | "turnCompleted" | "turnFailed" | "turnInterrupted"
  | "longRunning" | "threadDeleted" | "threadArchived" | "newConversation" | "undo" | "typingStarted" | "typingStopped"
  | "considering" | "producing";
export type Subscribe = <K extends WorkspaceActivity>(kinds: readonly K[], receive: (kind: K) => void | Promise<void>) => () => void;
export type PluginPageProps = { onClose: () => void };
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
