import { describe, expect, it } from "vitest";
import { defaultInspectorWidth, resizedPanelWidth } from "./panelLayout";

const bounds = { left: 100, right: 1_500, width: 1_400 };

describe("resizedPanelWidth", () => {
  it("uses the wider default only for project files", () => {
    expect(defaultInspectorWidth("home")).toBe(288);
    expect(defaultInspectorWidth("chat")).toBe(288);
    expect(defaultInspectorWidth("files")).toBe(400);
  });

  it("clamps both panels to their own minimum and maximum widths", () => {
    expect(resizedPanelWidth("sidebar", 120, bounds, 310)).toBe(200);
    expect(resizedPanelWidth("sidebar", 900, bounds, 310)).toBe(420);
    expect(resizedPanelWidth("inspector", 1_490, bounds, 244)).toBe(240);
    expect(resizedPanelWidth("inspector", 700, bounds, 244)).toBe(716);
  });

  it("reserves 440 pixels between inline panels", () => {
    const inline = { left: 0, right: 1180, width: 1180 };
    expect(resizedPanelWidth("sidebar", 500, inline, 400)).toBe(340);
    expect(resizedPanelWidth("inspector", 400, inline, 244)).toBe(496);
  });

  it("does not count the opposite panel twice when the inspector overlays the workspace", () => {
    const overlay = { left: 0, right: 900, width: 900 };
    expect(resizedPanelWidth("sidebar", 400, overlay, 310)).toBe(400);
    expect(resizedPanelWidth("inspector", 628, overlay, 248)).toBe(272);
    expect(resizedPanelWidth("inspector", 300, overlay, 248)).toBe(460);
  });
});
