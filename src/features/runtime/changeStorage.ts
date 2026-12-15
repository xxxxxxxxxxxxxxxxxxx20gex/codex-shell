import { invoke } from "@tauri-apps/api/core";
import { errorMessage } from "../../shared/errors";
import type { AppServerClient } from "./appServerClient";

export type StorageChange = { expected: string | null; path: string | null; migrate: boolean };

export async function changeStorage(
  client: Pick<AppServerClient, "pauseExecution" | "stop" | "connectionStatus">,
  change: StorageChange,
  reconnect: () => Promise<void>,
  resetHistory: () => void,
) {
  const release = client.pauseExecution();
  const connected = client.connectionStatus !== "stopped";
  let changed = false;
  try {
    await client.stop();
    await invoke("set_codex_home", change);
    changed = true;
    resetHistory();
    if (connected) await reconnect();
  } catch (error) {
    if (!connected) throw error;
    try {
      if (changed) {
        await client.stop();
        if (!change.expected) throw new Error("原目录未知");
        await invoke("set_codex_home", { path: change.expected, migrate: false, expected: null });
        resetHistory();
      }
      await reconnect();
    } catch (recoveryError) {
      throw new Error(`${errorMessage(error)}。恢复原环境失败：${errorMessage(recoveryError)}`);
    }
    throw new Error(`${errorMessage(error)}。已重新连接原目录。`);
  } finally {
    release();
  }
}
