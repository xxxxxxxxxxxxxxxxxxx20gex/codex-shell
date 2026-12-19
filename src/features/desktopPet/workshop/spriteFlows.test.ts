// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { curated } from "../petCatalog";
import { atlasClips } from "../dogAtlas";
import type { Sprite } from "../sprite";
import { execute, maxFlows, start, validateFlow } from "./graph";
import { library } from "./library";
import { portable } from "./plans";
import { spriteFlows } from "./spriteFlows";
import { initialPlan, openTemplate, templates } from "./templates";

const key = "xizhou.desktop-pet.chains.friends-v1";
afterEach(() => localStorage.clear());

it("runs every built-in template through the workflow graph, with the intended bindings", () => {
  const items = library([...curated].map(tag => ({ name: tag, tag })), {});
  const friends = spriteFlows(13, "friends-v1")!;
  expect(friends.presets.map(f => start(f).event)).toEqual(["working", "doze", "stroke"]);
  for (const group of [friends, spriteFlows(13, "white-v1")!]) {
    for (const flow of [...group.presets, group.all]) {
      validateFlow(flow, true);
      expect(flow.enabled).toBe(false);
      const steps = [...execute(flow, () => "idle")];
      expect(steps).toHaveLength(flow.steps.length - 1);
      for (const s of steps) expect(s.kind === "play" && items.get(s.action)?.row !== undefined).toBe(true);
    }
  }
  expect(friends.presets[1].steps).toHaveLength(9);
  expect(friends.timeline[5]).toMatchObject({flow: friends.presets[1], id: "n1"});
  const white = spriteFlows(13, "white-v1")!;
  expect(white.timeline).toHaveLength(14);
  expect(white.timeline[6]).toMatchObject({flow:white.presets[1], id:"n2"});
  expect(spriteFlows(6)).toBeUndefined();
});

it("resolves legacy tags, duplicate steps and holds without overwriting broken records", () => {
  const tag = atlasClips[0].tag;
  const raw = JSON.stringify([{name:"旧动作", steps:[[tag,1200],[tag,0]]},
    ...[[], [["missing",0]], [[tag,-1]], [[tag,1.2]], Array(17).fill([tag,0])].map((steps,i) => ({name:String(i), steps}))]);
  localStorage.setItem(key, raw);
  const { saved, warning } = spriteFlows(13, "friends-v1")!;
  expect(saved).toHaveLength(1);
  expect(saved[0].steps.slice(1)).toMatchObject([{action:`gif:${tag}`,hold:1200},{action:`gif:${tag}`,hold:0}]);
  expect(warning).toBeTruthy();
  expect(spriteFlows(13,"white-v1")!.saved).toEqual([]);
  expect(initialPlan().flows).toContainEqual(saved[0]);
  expect(localStorage.getItem(key)).toBe(raw);
  localStorage.setItem(key, "{");
  expect(spriteFlows(13, "friends-v1")!.warning).toBeTruthy();
});

it("opens the saved edit, not a same-name flow, even at capacity", () => {
  const plan = templates();
  const template = spriteFlows(13,"friends-v1")!.presets[1];
  plan.flows[0].name = template.name;
  const next = openTemplate(plan, template);
  expect(next.index).toBe(plan.flows.length);
  expect(plan.flows).toHaveLength(5);
  next.plan.flows[next.index] = {...template, name:"午休"};
  while (next.plan.flows.length < maxFlows) next.plan.flows.push(plan.flows[0]);
  expect(openTemplate(next.plan, template)).toEqual(next);
  expect(() => openTemplate(next.plan, spriteFlows(13,"friends-v1")!.presets[0])).toThrow("已满");
});

it("keeps local sheets separate from the dog and refuses a nonportable export", async () => {
  const sprite = { tracks: Array.from({length:7}, () => ({})) } as Sprite;
  const items = library([], {}, sprite);
  const flow = spriteFlows(7)!.presets[0];
  expect(items.get("local:7:1")?.local).toBe(sprite);
  expect(library([], {}).has("local:7:1")).toBe(false);
  expect(items.has("local:13:1")).toBe(false);
  await expect(portable({...templates(),flows:[flow]}, items)).rejects.toThrow("仅限本机");
});
