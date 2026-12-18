import { expect, it } from "vitest";
import { designTools } from "./designTools";
import { execute, sequence } from "./graph";
import { library } from "./library";

it("edits a private flow using opaque motion ids and keeps custom positions on a follow-up", () => {
  const items = library([{name:"local-id",label:"抬头"}], { sample:{label:"打盹",gif:"hidden-bytes"} });
  const original = sequence("测试", "click", ["gif:local-id"]);
  original.steps[1].y = 60;
  const { tools, result, instructions } = designTools(original, items, "n1");
  const call = (name: string, args = {}) => tools.find(t => t.name === name)!.call(args);
  const catalog = call("pet_search_actions");
  expect(catalog).toContain("抬头");
  expect(catalog + instructions).not.toMatch(/hidden-bytes|local-id/);
  const { steps, selected } = JSON.parse(call("pet_read_canvas"));
  expect(selected).toBe("n1");
  steps[1].repeat = 3;
  call("pet_edit_canvas", { steps, enabled:false });
  expect(result().flow.steps[1]).toMatchObject({y:60,repeat:3});
  expect(result().flow.enabled).toBe(true);
  expect(original.steps[1]).toMatchObject({repeat:1});
  steps[1].next = "wait";
  steps.push({kind:"wait",id:"wait",ms:2000,next:"end"},{kind:"play",id:"end",action:"a0"});
  call("pet_edit_canvas", {steps});
  call("pet_preview");
  expect(result().preview).toBe(true);
  expect([...execute(result().flow,()=>"idle")].map(s=>s.kind)).toEqual(["play","wait","play"]);
});

it("rejects invalid ids, unavailable actions, incomplete and cyclic graphs without partially applying", () => {
  const original = sequence("测试", "click", []);
  const { tools, result } = designTools(original, library([],{}));
  const edit = tools.find(t => t.name === "pet_edit_canvas")!;
  const play = { id:"a",kind:"play",action:"a0" };
  for (const bad of [{...play,action:"a9999"},{...play,next:"s"},{...play,repeat:31},{...play,next:"b"},
    {...play,id:"bad id"},{...play,kind:"script"},{...play,id:"s"}]) {
    expect(()=>edit.call({steps:[{kind:"start",id:"s",next:"a"},bad]})).toThrow();
    expect(result().flow).toBe(original);
  }
});
