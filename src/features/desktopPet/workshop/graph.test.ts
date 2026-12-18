import { expect, it } from "vitest";
import { atlasClips, baseSources } from "../dogAtlas";
import { curated } from "../petCatalog";
import { execute, sequence, validateFlow, validatePlan, type Flow } from "./graph";
import { arrange, create, insert, link, remove } from "./edit";
import { library } from "./library";
import { templates } from "./templates";
import { references, unpack } from "./plans";

it("exposes every GIF separately, including the seven remixed sources, plus all base actions", () => {
  const originals = Array.from({length:21}, (_,i) => ({name:`sample${i}`}));
  const items = library([...originals, ...[...curated].map(tag => ({name:tag, tag}))], {});
  expect(items.size).toBe(93 + 13);
  for (const clip of atlasClips) expect(items.get(`gif:${clip.tag}`)?.row).toBe(clip.row);
  for (const name of baseSources) expect(items.get(`gif:小白/${name}`)?.clip?.name).toBe(`小白/${name}`);
  expect(items.get("gif:sample20")?.row).toBeUndefined();
  validatePlan(templates(), true);
  const conflict = templates();
  conflict.flows.push(sequence("另一次点击", "click", ["sprite:1"]));
  validatePlan(conflict);
  expect(() => validatePlan(conflict,true)).toThrow("触发方式相同");
});

it("preserves the target on insertion, restores it on removal, rejects back edges and dangling drafts at activation", () => {
  const original = sequence("工作", "working", ["a", "b"]);
  const wait = create("wait", 0, 0);
  const withWait = insert(original, wait, {id:"n1", port:"next"});
  expect([...execute(withWait, () => "working")].map(s => s.kind)).toEqual(["play", "wait", "play"]);
  expect(() => link(withWait,{id:"n2",port:"next"}, "n1")).toThrow("循环节点");
  const restored = arrange(remove(withWait, withWait.steps[3]));
  expect(restored).toEqual(original);
  const draft = insert(original, wait);
  validateFlow(draft, false);
  expect(() => validateFlow(draft,true)).toThrow("连接全部节点");
});

it("evaluates the current phase, weighted branches, waits and loop exits in playback order", () => {
  const flow: Flow = sequence("切换", "working", ["a","b","c"]);
  flow.steps[0].next = "loop";
  flow.steps[1].next = flow.steps[2].next = undefined;
  flow.steps.push(
    {kind:"loop", id:"loop", x:0,y:0, count:3, next:"test", alt:"n3"},
    {kind:"condition", id:"test", x:0,y:0, phase:"working", next:"pick", alt:"delay"},
    {kind:"random", id:"pick", x:0,y:0, chance:70, next:"n1", alt:"n2"},
    {kind:"wait", id:"delay", x:0,y:0, ms:500,max:1500},
  );
  validateFlow(flow,true);
  let working = true;
  const random = [.69,.7,.5];
  const run = execute(flow, () => working ? "working" : "idle", () => random.shift()!);
  expect(run.next().value).toMatchObject({action:"a"});
  expect(run.next().value).toMatchObject({action:"b"});
  working = false;
  expect(run.next().value).toMatchObject({ms:1000});
  expect(run.next().value).toMatchObject({action:"c"});
  expect(run.next().done).toBe(true);
  const forever = execute(templates().flows[1], () => "working");
  for (let i=0; i<300; i++) expect(forever.next().done).toBe(false);
});

it("rejects corrupted media, unknown trigger names and foreign device IDs without reading local media", async () => {
  const plan = templates();
  const signal = new AbortController().signal;
  const load = () => unpack(new Blob([JSON.stringify(plan)]),[{name:"custom:1"}],signal);
  expect(references(plan).get("sprite:1")?.size).toBe(1);
  plan.flows.push(sequence("测试", "click", ["gif:custom:1"]));
  await expect(load()).rejects.toThrow("缺少动作");
  const id = `asset:${"0".repeat(64)}`;
  plan.flows.pop(); plan.flows.push(sequence("附带", "click", [id]));
  plan.media[id] = {label:"测试",gif:"YQ=="};
  await expect(load()).rejects.toThrow("校验失败");
  Object.assign(plan.flows[0].steps[0], {event:"__proto__"});
  await expect(load()).rejects.toThrow("触发");
});
