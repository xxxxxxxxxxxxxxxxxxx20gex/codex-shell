import type { LucideIcon } from "lucide-react";
import type { ComponentType, PropsWithChildren } from "react";

// Type-only boundary. A separately built package needs no runtime import from the shell.
export type WorkspaceActivity = "messageAccepted" | "turnCompleted" | "longRunning" | "threadDeleted" | "undo";
export type Subscribe = <K extends WorkspaceActivity>(kinds: readonly K[], receive: (kind: K) => void | Promise<void>) => () => void;
export type PluginPageProps = { onClose: () => void };
export type PluginProviderProps = PropsWithChildren<{ subscribe: Subscribe }>;
export type WidgetSlot = "welcome" | "conversationDock";

export interface ShellPlugin {
  readonly apiVersion: 1;
  readonly id: string;
  Provider?: ComponentType<PluginProviderProps>;
  widgets?: Partial<Record<WidgetSlot, ComponentType>>;
  page?: { label: string; Icon: LucideIcon; Panel: ComponentType<PluginPageProps> };
  window?: { label: string; View: ComponentType };
}
