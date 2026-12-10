// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import { afterEach, expect, it, vi } from "vitest";
import { useSidebarProjects } from "./useSidebarProjects";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); vi.resetAllMocks(); });

it("migrates hidden paths and restores membership only through explicit adding", async () => {
  localStorage.setItem("codex-shell.hidden-projects:c:/cs", '["D:/OKR"]');
  const { result, rerender } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "C:/CS" } });
  expect(result.current.removed).toEqual(["d:/okr"]);
  vi.mocked(open).mockResolvedValue("D:\\OKR\\");
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual([]);
  expect(result.current.added).toEqual(["d:/okr"]);
  act(() => { result.current.remove("D:/OKR"); });
  expect(result.current.added).toEqual([]);
  rerender({ scope: "other" });
  expect(result.current.removed).toEqual([]);
  rerender({ scope: "c:\\cs" });
  expect(result.current.removed).toEqual(["d:/okr"]);
});

it("keeps membership on cancellation, failure and storage errors", async () => {
  const { result } = renderHook(() => useSidebarProjects("cs"));
  act(() => { result.current.remove("D:/work"); });
  vi.mocked(open).mockResolvedValue(null);
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual(["d:/work"]);
  vi.mocked(open).mockRejectedValue(new Error("dialog failed"));
  await act(async () => { await result.current.add(); });
  expect(result.current.error).toContain("选择器");
  vi.stubGlobal("localStorage", { getItem: () => '{"removed":["d:/work"],"added":[]}', setItem: () => { throw new Error("quota"); } });
  vi.mocked(open).mockResolvedValue("D:/work");
  await act(async () => { await result.current.add(); });
  expect(result.current.removed).toEqual(["d:/work"]);
  expect(result.current.error).toContain("无法保存");
});

it("rejects corrupt storage without overwriting it and enforces capacity", () => {
  localStorage.setItem("codex-shell.sidebar-projects:cs", "{");
  const { result, unmount } = renderHook(() => useSidebarProjects("cs"));
  act(() => { expect(result.current.remove("D:/work")).toBe(false); });
  expect(localStorage.getItem("codex-shell.sidebar-projects:cs")).toBe("{");
  expect(result.current.error).toContain("无法读取");
  unmount();
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: Array.from({ length: 1000 }, (_, i) => `d:/p${i}`), added: [] }));
  const next = renderHook(() => useSidebarProjects("cs"));
  act(() => { expect(next.result.current.remove("D:/new")).toBe(false); });
  expect(next.result.current.removed).toHaveLength(1000);
});

it("ignores late picker results after scope change or unmount and blocks double opens", async () => {
  let resolve!: (path: string) => void;
  vi.mocked(open).mockImplementation(() => new Promise<string>(done => { resolve = done; }));
  const { result, rerender, unmount } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "first" } });
  let pending!: Promise<void>;
  act(() => { pending = result.current.add(); void result.current.add(); });
  expect(open).toHaveBeenCalledTimes(1);
  rerender({ scope: "second" });
  rerender({ scope: "first" });
  await act(async () => { resolve("D:/late"); await pending; });
  expect(result.current.added).toEqual([]);
  act(() => { pending = result.current.add(); });
  unmount();
  await act(async () => { resolve("D:/late"); await pending; });
  expect(localStorage.length).toBe(0);
});

it("merges picker completion with intervening removals", async () => {
  let resolve!: (path: string) => void;
  vi.mocked(open).mockImplementation(() => new Promise<string>(done => { resolve = done; }));
  const { result } = renderHook(() => useSidebarProjects("cs"));
  let pending!: Promise<void>;
  act(() => { pending = result.current.add(); });
  act(() => { result.current.remove("D:/other"); });
  await act(async () => { resolve("D:/new"); await pending; });
  expect(result.current.removed).toEqual(["d:/other"]);
  expect(result.current.added).toEqual(["d:/new"]);
});
