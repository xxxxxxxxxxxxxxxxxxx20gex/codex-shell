import type { LucideIcon } from "lucide-react";
import type { ComponentType, PropsWithChildren } from "react";
import { desktopPet } from "../features/desktopPet/DesktopPet";

// Only compiled-in UI extensions. Local asset packs never supply executable code.
type ShellPlugin = {
  id: string;
  Provider?: ComponentType<PropsWithChildren>;
  Workspace?: ComponentType;
  settings?: { label: string; Icon: LucideIcon; Panel: ComponentType };
  window?: { label: string; View: ComponentType };
};

const registered = [desktopPet] as const satisfies readonly ShellPlugin[];
type PluginId = typeof registered[number]["id"];
const plugins: readonly (ShellPlugin & { id: PluginId })[] = registered;

export const pluginSettings = plugins.flatMap(({ id, settings }) => settings ? [{ id, ...settings }] : []);

export function WorkspacePlugins() {
  return plugins.map(({ id, Workspace }) => Workspace && <Workspace key={id} />);
}

export function PluginHost({ label, children }: PropsWithChildren<{ label: string }>) {
  if (label !== "main") {
    const View = plugins.find(plugin => plugin.window?.label === label)?.window?.View;
    return View ? <View /> : null;
  }
  return plugins.reduceRight<React.ReactNode>((content, { Provider }) =>
    Provider ? <Provider>{content}</Provider> : content, children);
}
