// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { chainKey, loadChains, maxSteps, saveChains } from "./previewChains";

const key = chainKey(13, "friends-v1");
const base = { row: 0, name: "sprite:0", label: "待机" };
const ears = { row: 1, name: "sprite:1", label: "甩耳朵", tag: "小白/待机/甩耳朵" };
const other = { row: 2, name: "sprite:2", label: "等待", tag: "小黄/待机/等待" };
const clips = [base, ears, other];
afterEach(() => localStorage.clear());

it("keeps duplicate steps and dwell times through page reordering, without crossing packs", () => {
  saveChains(key, [{name: "休息", steps: [[0, 900], [1, 0], [1, 0]]}], clips);
  const reordered = [base, {...other, row: 1, name: "sprite:1"}, {...ears, row: 2, name: "sprite:2"}];
  expect(loadChains(key, reordered)).toEqual({ chains: [{name: "休息", steps: [[0, 900], [2, 0], [2, 0]]}] });
  expect(loadChains(chainKey(13, "white-v1"), clips).chains).toEqual([]);
  expect(loadChains(chainKey(13), clips).chains).toEqual([]);
  saveChains(key, [], clips);
  expect(localStorage.getItem(key)).toBeNull();
});

it("rejects broken or retired chains as a unit without rewriting other saved choices", () => {
  const valid = {name: "休息", steps: [[0, 0]]};
  saveChains(key, [valid, {name: "互动", steps: [[0, 0], [2, 0]]}], clips);
  const original = localStorage.getItem(key);
  expect(loadChains(key, [base, ears])).toEqual({chains:[valid], warning: expect.any(String)});
  expect(localStorage.getItem(key)).toBe(original);
  for (const steps of [[], [[base.name, -1]], [[base.name, 1.5]], Array(maxSteps + 1).fill([base.name, 0])]) {
    localStorage.setItem(key, JSON.stringify([{name: "过长", steps}]));
    expect(loadChains(key, clips)).toEqual({chains:[], warning: expect.any(String)});
  }
  localStorage.setItem(key, "{");
  expect(loadChains(key, clips)).toEqual({chains:[], warning: expect.any(String)});
});
