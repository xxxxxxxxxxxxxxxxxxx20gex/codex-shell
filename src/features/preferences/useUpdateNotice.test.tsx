// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { check } from "@tauri-apps/plugin-updater";
import { invoke, isTauri, Resource } from "@tauri-apps/api/core";
import { APP_VERSION } from "../../appVersion";
import { useUpdateNotice } from "./useUpdateNotice";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/api/core", async importOriginal => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  Channel: class {},
  isTauri: vi.fn(() => true),
  invoke: vi.fn(),
}));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  localStorage.clear();
  vi.mocked(invoke).mockReset();
  vi.mocked(check).mockReset().mockResolvedValue(null);
  vi.mocked(isTauri).mockReturnValue(true);
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("checks after startup, closes native resource and persists a low-frequency notice across remounts", async () => {
  const close = vi.fn(async () => undefined);
  vi.mocked(check).mockResolvedValueOnce({ version: "0.4.0", close } as unknown as NonNullable<Awaited<ReturnType<typeof check>>>);
  const view = renderHook(useUpdateNotice);
  await advance(19_999);
  expect(check).not.toHaveBeenCalled();
  await advance(1);
  expect(view.result.current.version).toBe("0.4.0");
  expect(close).toHaveBeenCalledOnce();
  expect(invoke).not.toHaveBeenCalled();
  view.unmount();
  const second = renderHook(useUpdateNotice);
  expect(second.result.current.version).toBe("0.4.0");
  await advance(23 * 60 * 60 * 1000);
  expect(check).toHaveBeenCalledOnce();
  await advance(60 * 60 * 1000);
  expect(check).toHaveBeenCalledTimes(2);
  expect(second.result.current.version).toBeNull();
});

it("throttles failures without displaying an error or retrying on visibility changes", async () => {
  vi.mocked(check).mockRejectedValueOnce(new Error("offline"));
  renderHook(useUpdateNotice);
  await advance(20_000);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  await advance(3 * 60 * 60 * 1000);
  expect(check).toHaveBeenCalledOnce();
});

it("ignores previous app versions and invalid future timestamps", async () => {
  localStorage.setItem("xizhou.update-check", JSON.stringify({ appVersion: "old", checkedAt: Date.now(), version: APP_VERSION }));
  const first = renderHook(useUpdateNotice);
  expect(first.result.current.version).toBeNull();
  first.unmount();
  localStorage.setItem("xizhou.update-check", JSON.stringify({ appVersion: APP_VERSION, checkedAt: Date.now() + 1e9, version: "invalid" }));
  renderHook(useUpdateNotice);
  await advance(20_000);
  expect(check).toHaveBeenCalledOnce();
});

it("does not check in browser previews or while hidden, and clears scheduled work", async () => {
  vi.mocked(isTauri).mockReturnValue(false);
  const preview = renderHook(useUpdateNotice);
  await advance(20_000);
  expect(check).not.toHaveBeenCalled();
  preview.unmount();
  vi.mocked(isTauri).mockReturnValue(true);
  Object.defineProperty(document, "hidden", { configurable: true, value: true });
  const native = renderHook(useUpdateNotice);
  await advance(20_000);
  expect(check).not.toHaveBeenCalled();
  native.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("releases an in-flight result after unmount without persisting its notice", async () => {
  let resolve!: (value: Awaited<ReturnType<typeof check>>) => void;
  vi.mocked(check).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const view = renderHook(useUpdateNotice);
  await advance(20_000);
  view.unmount();
  const close = vi.fn(async () => undefined);
  await act(async () => resolve({ version: "0.4.0", close } as unknown as NonNullable<Awaited<ReturnType<typeof check>>>));
  expect(close).toHaveBeenCalledOnce();
  expect(JSON.parse(localStorage.getItem("xizhou.update-check")!).version).toBeNull();
});

function release(version = "1.0.0") {
  return { version, rid: 12, body: "升级前请备份。", close: vi.fn() } as unknown as NonNullable<Awaited<ReturnType<typeof check>>>;
}

it("keeps opt-ins across restarts, downloads only when enabled and never auto-installs", async () => {
  const first = renderHook(useUpdateNotice);
  act(() => {
    first.result.current.setAutoDownload(true);
    first.result.current.setAutoCheck(false);
  });
  first.unmount();
  const second = renderHook(useUpdateNotice);
  vi.mocked(check).mockResolvedValue(release());
  vi.mocked(invoke).mockResolvedValue(7);
  await advance(20_000);
  expect(check).not.toHaveBeenCalled();
  act(() => second.result.current.setAutoCheck(true));
  await advance(3600_000);
  expect(second.result.current.phase).toBe("ready");
  expect(second.result.current.notes).toBe("升级前请备份。");
  await advance(25 * 3600_000);
  expect(check).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("download_update", expect.objectContaining({ rid: 12 }));
});

it("never downloads a replacement version without showing its new release notes first", async () => {
  const view = renderHook(useUpdateNotice);
  vi.mocked(check).mockResolvedValueOnce(release()).mockResolvedValueOnce(release("2.0.0"));
  await act(() => view.result.current.run("manual"));
  await act(() => view.result.current.run("download"));
  expect(view.result.current.version).toBe("2.0.0");
  expect(invoke).not.toHaveBeenCalled();
});

it("cancels once, discards a late installer, then allows another attempt", async () => {
  const view = renderHook(useUpdateNotice);
  const dispose = vi.spyOn(Resource.prototype, "close").mockResolvedValue(undefined);
  vi.mocked(check).mockResolvedValue(release());
  let finish!: (rid: number) => void;
  vi.mocked(invoke).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(() => view.result.current.run("manual"));
  let download!: Promise<void>;
  await act(async () => { download = view.result.current.run("download"); });
  await act(async () => { await Promise.all([view.result.current.cancel(), view.result.current.cancel()]); });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenLastCalledWith("cancel_update", { rid: 12 });
  await act(async () => { finish(7); await download; });
  expect(dispose).toHaveBeenCalledOnce();
  expect(view.result.current.phase).toBe("idle");
  expect(view.result.current.error).toBe("");
  vi.mocked(invoke).mockResolvedValueOnce(8);
  await act(() => view.result.current.run("download"));
  await act(() => view.result.current.install(() => { throw Error("会话仍在执行"); }));
  expect(view.result.current.phase).toBe("ready");
  expect(view.result.current.error).toBe("会话仍在执行");
  expect(invoke).not.toHaveBeenCalledWith("install_update", expect.anything());
});
