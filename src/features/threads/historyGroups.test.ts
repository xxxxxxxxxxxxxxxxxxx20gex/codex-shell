import { expect, it } from "vitest";
import type { Thread } from "../../generated/app-server/v2/Thread";
import { historyGroupKey, historyGroups } from "./historyGroups";
import { PINNED_THREAD_SECTION_ID } from "./threadPresentation";

const thread = (id: string, cwd: string) => ({ id, cwd, section: null } as Thread);

it("orders project slots without moving pinned/ordinary groups or members", () => {
  const a = thread("a", "D:/a"), b = thread("b", "D:/b"), c = thread("c", "D:/a");
  const ordinary = thread("o", "C:/default/2026-12-10");
  const pin = { ...thread("p", "D:/a"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread;
  const baseline = [pin, a, ordinary, b, c];
  const groups = historyGroups([pin, c, a, ordinary, b], baseline, "C:/default", ["D:/empty"], ["d:/b", "d:/empty", "d:/a"]);
  expect(groups.map(g => g.key)).toEqual(["pinned", "project:d:/b", "ordinary", "project:d:/empty", "project:d:/a"]);
  expect(groups[groups.length - 1].threads.map(t => t.id)).toEqual(["c", "a"]);
  expect(historyGroups([b,a], [b,a], undefined, [], ["d:/a", "d:/b"]).map(g => g.path)).toEqual(["D:/a", "D:/b"]);
});

it("combines only default-root daily directories and keeps custom date-named projects", () => {
  const root = "C:/Users/Test/Documents/Codex-Shell";
  const a = thread("a", `${root}/2026-12-10`), b = thread("b", "c:\\users\\test\\documents\\codex-shell\\2026-12-09\\");
  const c = thread("c", "D:/work/2026-12-10"), nested = thread("nested", `${root}/2026-12-10/app`);
  expect(historyGroups([a,b,c,nested],[a,b,c,nested],root).map(g => [g.label,g.threads.map(t=>t.id)])).toEqual([
    ["普通对话",["a","b"]], ["2026-12-10",["c"]], ["app",["nested"]],
  ]);
  expect(historyGroupKey(a)).not.toBe("ordinary");
  expect(historyGroupKey(thread("x", `${root}-other/2026-12-10`),root)).not.toBe("ordinary");
  expect(historyGroupKey({ ...a, section: { id: PINNED_THREAD_SECTION_ID } } as Thread,root)).toBe("pinned");
});

it("groups Windows path variants without merging different projects or POSIX case", () => {
  expect(historyGroupKey(thread("a", "\\\\?\\C:\\Work\\App\\"))).toBe(historyGroupKey(thread("b", "c:/work/app")));
  expect(historyGroupKey(thread("a", "\\\\?\\UNC\\host\\share"))).toBe(historyGroupKey(thread("b", "\\\\HOST\\share\\")));
  expect(historyGroupKey(thread("a", "/Work/App"))).not.toBe(historyGroupKey(thread("b", "/work/app")));
  expect(historyGroupKey(thread("a", "C:/a"))).not.toBe(historyGroupKey(thread("b", "D:/a")));
});

it("keeps project order independent from manual order and distinguishes duplicate names", () => {
  const a = thread("a", "C:/work/app"), b = thread("b", "D:/work/app"), c = thread("c", "C:/work/app");
  const groups = historyGroups([b, c, a], [a, b, c]);
  expect(groups.map(group => group.label)).toEqual(["C:/work/app", "D:/work/app"]);
  expect(groups.map(group => group.threads.map(item => item.id))).toEqual([["c", "a"], ["b"]]);
});

it("keeps pinned sessions together before projects and handles root directories", () => {
  const a = thread("a", "C:/"), b = { ...thread("b", "D:/app"), section: { id: PINNED_THREAD_SECTION_ID } } as Thread;
  const groups = historyGroups([b, a], [a, b]);
  expect(groups.map(group => group.label)).toEqual(["置顶", "C:"]);
  expect(historyGroups([], [])).toEqual([]);
});
