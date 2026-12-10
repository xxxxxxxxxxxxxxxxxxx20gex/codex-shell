// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useHiddenProjects } from "./useHiddenProjects";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it("normalizes paths, isolates homes and restores projects absent from loaded history", () => {
  const { result, rerender } = renderHook(({ scope }) => useHiddenProjects(scope), { initialProps: { scope: "C:/CS" } });
  act(() => { result.current.setHidden("\\\\?\\D:\\OKR\\", true); });
  expect(result.current.paths).toEqual(["d:/okr"]);
  rerender({ scope: "C:/other" });
  expect(result.current.paths).toEqual([]);
  rerender({ scope: "c:\\cs" });
  expect(result.current.paths).toEqual(["d:/okr"]);
  act(() => { result.current.setHidden("D:/OKR", false); });
  expect(result.current.paths).toEqual([]);
});

it("shows corrupted storage errors and leaves visibility unchanged when persistence fails", () => {
  localStorage.setItem("codex-shell.hidden-projects:cs", "{");
  const { result } = renderHook(() => useHiddenProjects("cs"));
  expect(result.current.error).toContain("无法读取");
  vi.stubGlobal("localStorage", { setItem: () => { throw new Error("quota"); } });
  act(() => { expect(result.current.setHidden("D:/work", true)).toBe(false); });
  expect(result.current.paths).toEqual([]);
  expect(result.current.error).toContain("无法保存");
});

it("retains hidden projects if restore cannot be persisted and enforces the limit", () => {
  localStorage.setItem("codex-shell.hidden-projects:cs", JSON.stringify(Array.from({length:1000},(_,i)=>`d:/p${i}`)));
  const { result } = renderHook(() => useHiddenProjects("cs"));
  act(() => { expect(result.current.setHidden("D:/new", true)).toBe(false); });
  expect(result.current.paths).toHaveLength(1000);
  expect(result.current.error).toContain("上限");
  vi.stubGlobal("localStorage", { setItem: () => { throw new Error("quota"); } });
  act(() => { expect(result.current.setHidden("D:/p1", false)).toBe(false); });
  expect(result.current.paths).toContain("d:/p1");
});
