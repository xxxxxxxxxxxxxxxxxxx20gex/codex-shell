import { describe, expect, it } from "vitest";
import { buildHostInstructions } from "./hostInstructions";

describe("xizhou host context", () => {
  it("provides product boundaries without requiring personalization", () => {
    const instructions = buildHostInstructions();
    expect(instructions).toContain("你当前运行于栖舟（xizhou）");
    expect(instructions).toContain("并非 OpenAI 官方 Codex 桌面端");
    expect(instructions).toContain("不从 Codex 或栖舟的名称推断模型厂商及版本");
    expect(buildHostInstructions("  ")).toBe(instructions);
  });

  it("retains user instructions after the separate host context", () => {
    const custom = "先给结论。\n保留详细验证结果。";
    expect(buildHostInstructions(`  ${custom}  `)).toBe(`${buildHostInstructions()}\n\n${custom}`);
  });
});
