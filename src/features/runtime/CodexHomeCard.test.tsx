import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodexHomeCard } from "./CodexHomeCard";

describe("CodexHomeCard", () => {
  it("shows the active isolated directory and both configuration actions", () => {
    const markup = renderToStaticMarkup(
      <CodexHomeCard path="C:\Users\example\.codex-shell" disabled={false} onChangeHome={async () => undefined} />,
    );

    expect(markup).toContain("C:\\Users\\example\\.codex-shell");
    expect(markup).toContain("更改位置");
    expect(markup).toContain("打开目录");
    expect(markup).toContain("恢复默认");
    expect(markup).toContain("数据存储");
  });

  it("disables directory switching while a conversation is running", () => {
    const markup = renderToStaticMarkup(
      <CodexHomeCard path="C:\Users\example\.codex-shell" disabled onChangeHome={async () => undefined} />,
    );

    expect(markup.match(/disabled=""/g)).toHaveLength(2);
    expect(markup).toContain("请等待任务完成后再切换目录");
  });
});
