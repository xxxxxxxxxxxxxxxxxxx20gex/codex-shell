import { desktopPet } from "../features/desktopPet/DesktopPet";
import { createPluginHost } from "./host";

// Only reviewed, compiled-in plugins. One entry per plugin, in sidebar order.
export const { PluginHost, pluginPages, rejected } = createPluginHost([desktopPet]);
export type PluginId = typeof pluginPages[number]["id"];
if (rejected.length) console.error("插件注册冲突或版本不支持，已跳过：", rejected);
