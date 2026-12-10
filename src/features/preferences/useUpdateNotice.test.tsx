// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { check } from "@tauri-apps/plugin-updater";
import { isTauri } from "@tauri-apps/api/core";
import { APP_VERSION } from "../../appVersion";
import { useUpdateNotice } from "./useUpdateNotice";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: vi.fn(() => true) }));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  localStorage.clear();
  vi.mocked(check).mockReset().mockResolvedValue(null);
  vi.mocked(isTauri).mockReturnValue(true);
  Object.defineProperty(document, "hidden", { configurable: true, value: false });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("checks after startup, closes native resource and persists a low-frequency notice across remounts", async () => {
  const close = vi.fn(async () => undefined);
  const downloadAndInstall = vi.fn();
  vi.mocked(check).mockResolvedValueOnce({ version: "0.4.0", close, downloadAndInstall } as unknown as NonNullable<Awaited<ReturnType<typeof check>>>);
  const view = renderHook(useUpdateNotice);
  await advance(19_999);
  expect(check).not.toHaveBeenCalled();
  await advance(1);
  expect(view.result.current.availableVersion).toBe("0.4.0");
  expect(close).toHaveBeenCalledOnce();
  expect(downloadAndInstall).not.toHaveBeenCalled();
  view.unmount();
  const second = renderHook(useUpdateNotice);
  expect(second.result.current.availableVersion).toBe("0.4.0");
  await advance(23 * 60 * 60 * 1000);
  expect(check).toHaveBeenCalledOnce();
  await advance(60 * 60 * 1000);
  expect(check).toHaveBeenCalledTimes(2);
  expect(second.result.current.availableVersion).toBeNull();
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
  expect(first.result.current.availableVersion).toBeNull();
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
