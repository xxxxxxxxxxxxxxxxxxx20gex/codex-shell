// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import { afterEach, expect, it, vi } from "vitest";
import { useSidebarProjects } from "./useSidebarProjects";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); vi.resetAllMocks(); });

it("persists pins without altering manual order and rejects cross-pin moves", () => {
  const { result, unmount } = renderHook(() => useSidebarProjects("pins"));
  act(() => result.current.move("d:/b", "d:/a", false, ["d:/a", "d:/b"]));
  act(() => result.current.togglePin("D:/A"));
  act(() => result.current.move("d:/a", "d:/b", false, ["d:/a", "d:/b"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => { result.current.remove("d:/a"); result.current.enroll("d:/a"); });
  expect(result.current.pinned).toEqual(["d:/a"]);
  unmount();
  const next = renderHook(() => useSidebarProjects("pins"));
  expect(next.result.current.pinned).toEqual(["d:/a"]);
  act(() => next.result.current.togglePin("d:/a"));
  expect(next.result.current.pinned).toEqual([]);
  expect(next.result.current.order).toEqual(["d:/b", "d:/a"]);
});

it("persists project order across scopes, membership changes and remount", () => {
  const { result, rerender, unmount } = renderHook(({ scope }) => useSidebarProjects(scope), { initialProps: { scope: "C:/CS" } });
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => { result.current.remove("D:/b"); result.current.enroll("D:/b"); });
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  act(() => result.current.move("D:/c", "D:/a", false, ["D:/a", "D:/c"]));
  expect(result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
  rerender({ scope: "other" }); expect(result.current.order).toEqual([]);
  rerender({ scope: "c:\\cs" }); expect(result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
  unmount();
  expect(renderHook(() => useSidebarProjects("C:/CS")).result.current.order).toEqual(["d:/b", "d:/c", "d:/a"]);
});

it("does not change order for invalid/removed targets, failed writes, corrupt data or capacity", () => {
  const { result, unmount } = renderHook(() => useSidebarProjects("cs"));
  act(() => result.current.move("D:/a", "D:/missing", false, ["D:/a"]));
  expect(localStorage.length).toBe(0);
  act(() => result.current.remove("D:/b"));
  act(() => result.current.move("D:/a", "D:/b", false, ["D:/a", "D:/b"]));
  expect(result.current.order).toEqual([]);
  act(() => result.current.enroll("D:/b"));
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  const storage = localStorage;
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.getItem(key), setItem: () => { throw new Error("quota"); } });
  act(() => result.current.move("D:/a", "D:/b", false, ["D:/b", "D:/a"]));
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
  expect(result.current.error).toContain("无法保存"); vi.unstubAllGlobals(); unmount();
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: [], added: [], order: null }));
  const corrupt = renderHook(() => useSidebarProjects("cs"));
  act(() => corrupt.result.current.move("D:/a", "D:/b", false, ["D:/a", "D:/b"]));
  expect(corrupt.result.current.error).toContain("无法读取"); corrupt.unmount();
  const saved = Array.from({ length: 1000 }, (_, i) => `d:/p${i}`);
  localStorage.setItem("codex-shell.sidebar-projects:cs", JSON.stringify({ removed: [], added: [], order: saved }));
  const full = renderHook(() => useSidebarProjects("cs"));
  act(() => full.result.current.move("D:/new", "D:/p0", false, ["D:/p0", "D:/new"]));
  expect(full.result.current.order).toEqual(saved);
  expect(full.result.current.error).toContain("上限");
});

it("keeps loaded membership and order if storage becomes unreadable", () => {
  const key = "codex-shell.sidebar-projects:cs";
  const saved = { removed: ["d:/hidden"], added: ["d:/new"], order: ["d:/b", "d:/a"] };
  localStorage.setItem(key, JSON.stringify(saved));
  const { result } = renderHook(() => useSidebarProjects("cs"));
  localStorage.setItem(key, "{");
  act(() => result.current.move("d:/a", "d:/b", false, saved.order));
  expect(result.current).toMatchObject(saved);
  act(() => { expect(result.current.remove("d:/new")).toBe(false); });
  expect(result.current).toMatchObject(saved);
  expect(result.current.error).toContain("无法读取");
  expect(localStorage.getItem(key)).toBe("{");
});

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
  act(() => result.current.move("D:/b", "D:/a", false, ["D:/a", "D:/b"]));
  await act(async () => { resolve("D:/new"); await pending; });
  expect(result.current.removed).toEqual(["d:/other"]);
  expect(result.current.added).toEqual(["d:/new"]);
  expect(result.current.order).toEqual(["d:/b", "d:/a"]);
});
