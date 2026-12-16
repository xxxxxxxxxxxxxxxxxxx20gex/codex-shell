import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { Turn } from "../../generated/app-server/v2/Turn";
import { buildUserInput } from "../runtime/sessionInput";
import { ConversationTurn } from "./ConversationTurn";
import { formatMessageTimestamp, formatTurnDuration, turnDurationMs } from "./conversationTiming";

function completedTurn(): Turn {
  const user: ThreadItem = {
    type: "userMessage",
    id: "user-1",
    clientId: null,
    content: [{ type: "text", text: "测试", text_elements: [] }],
  };
  const agent: ThreadItem = {
    type: "agentMessage",
    id: "agent-1",
    text: "回答",
    phase: null,
    moderation: null, memoryCitation: null,
    questions: null, delivery: null,
  };
  return {
    id: "turn-1",
    items: [user, agent],
    clientTurnId: null, rootTurnId: null, itemsView: "full",
    status: "completed",
    error: null,
    startedAt: new Date(2026, 7, 7, 10, 20, 30).getTime() / 1000,
    completedAt: new Date(2026, 7, 7, 10, 20, 38).getTime() / 1000,
    durationMs: 8421,
  };
}

function renderTurn(turn: Turn, active = false) {
  return renderToStaticMarkup(
    <ConversationTurn
      turn={turn}
      active={active}
      canFork={!active}
      onFork={vi.fn()}
      onAnswerQuestions={vi.fn()}
      activeItemTurnIds={{}}
      mcpProgressByItemId={{}}
      readFile={vi.fn()}
    />,
  );
}

describe("conversation timing", () => {
  it.each(["hide", "block"] as const)("honors %s before rendering answers, links and questions", mode => {
    const turn = completedTurn();
    const item = turn.items[1];
    if (item.type !== "agentMessage") throw new Error("expected answer");
    item.text = "[private](hidden-file.md)";
    item.questions = [{ title: "hidden question", options: null }];
    item.moderation = { moderated: true, promptWellbeingResults: null, display: mode === "hide"
      ? { version: 1, mode, replacement: { kind: "wellbeingPromptHelpline" } }
      : { version: 1, mode, reason: { kind: "protection", protectionType: "test" } } };
    for (const active of [true, false]) {
      const html = renderTurn(turn, active);
      expect(html).not.toMatch(/private|hidden-file|hidden question/);
      expect(html).toContain(mode === "hide" ? "回复已隐藏" : "回复无法显示");
    }
  });

  it("hides moderated text without display instructions and annotates visible answers", () => {
    const turn = completedTurn();
    const item = turn.items[1];
    if (item.type !== "agentMessage") throw new Error("expected answer");
    turn.items.push({ ...item, id: "last", text: "unavailable answer", moderation: { moderated: true, promptWellbeingResults: null, display: null } });
    turn.items.push({ ...item, id: "shown", text: "visible answer", moderation: { moderated: true, promptWellbeingResults: null,
      display: { version: 1, mode: "show", trustedContacts: "skip", annotation: { kind: "wellbeingHelpline", subject: "answer" } } } },
      { ...item, id: "status", phase: "commentary" });
    const html = renderTurn(turn);
    expect(html).not.toContain("unavailable answer");
    expect(html).toContain("visible answer");
    expect(html).toContain("当地心理援助热线");
  });

  it("renders pending steering immediately without claiming model receipt", () => {
    const turn = completedTurn();
    turn.items.push({ type: "userMessage", id: "local-user:steer:test", clientId: "test", content: [{ type: "text", text: "follow up now", text_elements: [] }] });
    const active = renderTurn({ ...turn, status: "inProgress" }, true);
    expect(active).toContain("follow up now");
    expect(active).toContain("等待处理");
    expect(renderTurn(turn)).toContain("尚未确认接收");
    turn.items[2] = { ...turn.items[2], id: "confirmed" };
    expect(renderTurn(turn)).not.toContain("尚未确认接收");
  });
  it("renders asynchronous model questions as an answer card", () => {
    const turn = completedTurn();
    const answer = turn.items[1];
    if (answer.type !== "agentMessage") throw new Error("expected agent message");
    answer.questions = [
      { title: "你想查哪类项目？", options: ["成品工具", "开源项目"] },
      { title: "还有补充吗？", options: null },
    ];
    const markup = renderTurn(turn);

    expect(markup).toContain('class="async-question-card"');
    expect(markup).toContain("成品工具");
    expect(markup).toContain('placeholder="输入回答"');
    expect(markup).toContain("发送回答");
  });

  it("formats timestamps in local time", () => {
    const timestamp = new Date(2026, 7, 7, 10, 20, 30).getTime() / 1000;

    expect(formatMessageTimestamp(timestamp)).toBe("2026/08/07 10:20:30");
  });

  it("formats short and long durations", () => {
    expect(formatTurnDuration(8421)).toBe("8s");
    expect(formatTurnDuration(65_234)).toBe("1m 05s");
    expect(formatTurnDuration(65_234, "summary")).toBe("1分钟 5秒");
    expect(formatTurnDuration(59_999, "summary")).toBe("1分钟");
    expect(turnDurationMs({ ...completedTurn(), durationMs: null })).toBe(8_000);
  });

  it("renders send time, answer time, and duration", () => {
    const markup = renderTurn(completedTurn());

    expect(markup).toContain('title="2026/08/07 10:20:30">2026/08/07 10:20</span>');
    expect(markup).toContain('title="2026/08/07 10:20:38">2026/08/07 10:20 · 8s</span>');
    expect(markup).not.toContain("发送于");
    expect(markup).not.toContain("回答于");
    expect(markup).not.toContain("耗时");

    const streaming = renderTurn({ ...completedTurn(), status: "inProgress", completedAt: null, durationMs: null }, true);
    expect(streaming).toContain("生成中");
    expect(streaming).not.toMatch(/复制回答|分叉 Session/);
    const untimed = renderTurn({ ...completedTurn(), startedAt: null, completedAt: null });
    expect(untimed).not.toMatch(/message-timing|生成中/);
    expect(untimed).toContain('aria-label="复制回答"');
  });

  it("renders message attachments and hides the internal file path block", () => {
    const user = completedTurn().items[0];
    if (user.type !== "userMessage") throw new Error("expected user message");
    user.content = [
      ...buildUserInput("检查附件", [{ name: "README.md", path: "C:\\work\\README.md" }], []),
      { type: "localImage", path: "C:\\work\\screen.png" },
    ];

    const markup = renderTurn({ ...completedTurn(), items: [user] });

    expect(markup).toContain("检查附件");
    expect(markup).toContain("README.md");
    expect(markup).toContain("screen.png");
    expect(markup).toContain('<div class="user-message">检查附件</div>');
    expect(markup).not.toContain("Attached files:");
  });

  it("renders copy and fork actions below a completed answer", () => {
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={completedTurn()}
        active={false}
        canFork
        onFork={vi.fn()}
        activeItemTurnIds={{}}
        mcpProgressByItemId={{}}
      />,
    );

    expect(markup).toContain('aria-label="复制回答"');
    expect(markup).toContain('aria-label="复制消息"');
    expect(markup).toContain('aria-label="分叉 Session"');
  });

  it("shows one unified processing state before the first visible activity", () => {
    const emptyAgent: ThreadItem = {
      type: "agentMessage",
      id: "agent-empty",
      text: "",
      phase: null,
      moderation: null, memoryCitation: null,
      questions: null, delivery: null,
    };
    const turn = { ...completedTurn(), items: [completedTurn().items[0], emptyAgent], status: "inProgress", completedAt: null, durationMs: null } as Turn;
    const markup = renderTurn(turn, true);

    expect(markup).toContain("正在处理");
    expect(markup).toContain('class="turn-activity-stream" role="status"');
    expect(markup).not.toContain("正在等待模型响应");
    expect(markup).not.toContain("生成中");
    expect(markup).not.toContain('class="agent-accent"');
  });

  it("renders app-server command activity instead of hiding it", () => {
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-1",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: null,
      source: "agent",
      status: "completed",
      commandActions: [],
      aggregatedOutput: "16 tests passed",
      exitCode: 0,
      durationMs: 8400,
    };
    const turn = { ...completedTurn(), items: [command] };
    const markup = renderTurn(turn);

    expect(markup).toContain("运行命令");
    expect(markup).toContain("pnpm test");
    expect(markup).toContain("16 tests passed");
    expect(markup).toContain("已处理 8s");
    expect(markup).toContain('class="turn-activity-stream"');
    expect(markup).toContain('class="activity-card activity-command-card"');
    expect(markup).not.toContain('class="activity-card activity-command-card" open=""');
  });

  it("keeps an active command collapsed while it is running", () => {
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-active",
      pluginId: null,
      scriptPath: null,
      command: "pnpm build",
      cwd: "C:\\work",
      processId: "123",
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: null,
      exitCode: null,
      durationMs: null,
    };
    const turn = { ...completedTurn(), items: [command], status: "inProgress" } as Turn;
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={turn}
        active
        canFork={false}
        activeItemTurnIds={{ "command-active": turn.id }}
        mcpProgressByItemId={{}}
      />,
    );

    expect(markup).toContain('class="activity-card activity-command-card"');
    expect(markup).not.toContain('class="activity-card activity-command-card" open=""');
    expect(markup).toContain('class="turn-activity-stream" role="status"');
    expect(markup).toContain("运行中");
    expect(markup).not.toContain("<small>inProgress</small>");
  });

  it("collects adjacent native commands into one collapsed drawer", () => {
    const command = (id: string, status: "completed" | "inProgress"): ThreadItem => ({
      type: "commandExecution",
      id,
      pluginId: null,
      scriptPath: null,
      command: `pnpm ${id}`,
      cwd: "C:\\work",
      processId: status === "inProgress" ? "123" : null,
      source: "agent",
      status,
      commandActions: [],
      aggregatedOutput: null,
      exitCode: status === "completed" ? 0 : null,
      durationMs: status === "completed" ? 1000 : null,
    });
    const turn = { ...completedTurn(), items: [command("one", "completed"), command("two", "inProgress")] } as Turn;
    const markup = renderToStaticMarkup(
      <ConversationTurn turn={turn} active canFork={false} activeItemTurnIds={{ two: turn.id }} mcpProgressByItemId={{}} />,
    );

    expect((markup.match(/class="command-drawer"/g) ?? []).length).toBe(1);
    expect(markup).toContain("正在执行命令");
    expect(markup).toContain("2 个命令");
    expect(markup).not.toContain('class="command-drawer" open=""');
  });

  it("collapses completed intermediate activity after the final answer", () => {
    const reasoning: ThreadItem = { type: "reasoning", id: "reasoning-complete", summary: ["检查完成"], content: [] };
    const answer: ThreadItem = { type: "agentMessage", id: "answer-complete", text: "最终回答", phase: "final_answer", moderation: null, memoryCitation: null, questions: null, delivery: null };
    const markup = renderTurn({ ...completedTurn(), items: [reasoning, answer] });

    expect(markup).toContain('class="turn-process-disclosure"');
    expect(markup).toContain("用时 8秒");
    expect(markup).not.toContain(" · 8s");
    expect(markup).toContain("检查完成");
    expect(markup).toContain("最终回答");
    expect(markup).not.toContain('class="turn-process-disclosure" open=""');
  });

  it("summarizes completed Core activity without claiming tools were loaded", () => {
    const tool: ThreadItem = {
      type: "mcpToolCall",
      id: "mcp-complete",
      server: "docs",
      tool: "search",
      status: "completed",
      arguments: { query: "app-server" },
      appContext: null,
      environmentId: null, mcpAppUi: null,
      pluginId: null,
      readOnlyHint: true,
      result: { content: [], structuredContent: null, _meta: null },
      error: null,
      durationMs: 500,
    };
    const fileChange: ThreadItem = {
      type: "fileChange",
      id: "file-complete",
      status: "completed",
      changes: [{
        path: "src/App.tsx",
        kind: { type: "update", move_path: null },
        diff: "@@ -1 +1 @@\n-old\n+new",
      }],
    };
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-complete",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: null,
      source: "agent",
      status: "completed",
      commandActions: [],
      aggregatedOutput: "passed",
      exitCode: 0,
      durationMs: 1200,
    };
    const answer: ThreadItem = {
      type: "agentMessage",
      id: "answer-after-work",
      text: "完成。",
      phase: "final_answer",
      moderation: null, memoryCitation: null,
      questions: null,
      delivery: null,
    };
    const markup = renderTurn({ ...completedTurn(), items: [tool, fileChange, command, answer] });

    expect(markup).toContain("调用了工具、编辑了文件并运行了命令 · 8秒");
    expect(markup).toContain("pnpm test");
    expect(markup).not.toContain("加载了工具");
  });

  it.each([null, "initial-uuid"])("shows pre-turn compaction after initial user message (clientId %s)", clientId => {
    const compaction: ThreadItem = { type: "contextCompaction", id: "compact-before-user" };
    const user: ThreadItem = {
      type: "userMessage",
      id: "user-after-compaction",
      clientId,
      content: [{ type: "text", text: "当前是什么模型", text_elements: [] }],
    };
    const answer: ThreadItem = {
      type: "agentMessage",
      id: "answer-after-compaction",
      text: "当前使用 GPT 模型。",
      phase: "final_answer",
      moderation: null, memoryCitation: null,
      questions: null, delivery: null,
    };
    const markup = renderTurn({ ...completedTurn(), items: [compaction, user, answer] });

    expect(markup.indexOf("当前是什么模型")).toBeLessThan(markup.indexOf("用时 8秒"));
    expect(markup.indexOf("用时 8秒")).toBeLessThan(markup.indexOf("当前使用 GPT 模型。"));
    expect(markup).toContain("已压缩会话上下文");
  });

  it("renders multiple native process items as one continuous activity stream", () => {
    const reasoning: ThreadItem = {
      type: "reasoning",
      id: "reasoning-active",
      summary: ["正在确定修改范围"],
      content: [],
    };
    const command: ThreadItem = {
      type: "commandExecution",
      id: "command-active-grouped",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: "123",
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: null,
      exitCode: null,
      durationMs: null,
    };
    const turn = {
      ...completedTurn(),
      items: [reasoning, command],
      status: "inProgress",
    } as Turn;
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={turn}
        active
        canFork={false}
        activeItemTurnIds={{ "command-active-grouped": turn.id }}
        mcpProgressByItemId={{}}
      />,
    );

    expect(markup).toContain("正在处理");
    expect(markup).toContain("运行命令");
    expect(markup).not.toContain('class="turn-activity-group" open=""');
  });

  it("keeps the Turn status active when steer splits the activity stream", () => {
    const firstReasoning: ThreadItem = { type: "reasoning", id: "reasoning-before-steer", summary: ["正在检查"], content: [] };
    const steeredUser: ThreadItem = {
      type: "userMessage",
      id: "user-steer-active",
      clientId: "client-steer-active",
      content: [{ type: "text", text: "继续检查测试", text_elements: [] }],
    };
    const activeCommand: ThreadItem = {
      type: "commandExecution",
      id: "command-after-steer",
      pluginId: null,
      scriptPath: null,
      command: "pnpm test",
      cwd: "C:\\work",
      processId: "123",
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: null,
      exitCode: null,
      durationMs: null,
    };
    const turn = {
      ...completedTurn(),
      items: [firstReasoning, steeredUser, activeCommand],
      status: "inProgress",
      completedAt: null,
      durationMs: null,
    } as Turn;
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={turn}
        active
        canFork={false}
        activeItemTurnIds={{ "command-after-steer": turn.id }}
        mcpProgressByItemId={{}}
      />,
    );

    expect((markup.match(/正在处理/g) ?? []).length).toBe(1);
    expect((markup.match(/class="turn-activity-stream/g) ?? []).length).toBe(2);
    expect(markup.indexOf("正在检查")).toBeLessThan(markup.indexOf("继续检查测试"));
  });

  it("groups commentary and reasoning outside the final answer", () => {
    const commentary: ThreadItem = { type: "agentMessage", id: "commentary-1", text: "我先检查项目结构。", phase: "commentary", moderation: null, memoryCitation: null, questions: null, delivery: null };
    const reasoning: ThreadItem = { type: "reasoning", id: "reasoning-1", summary: ["定位核心模块"], content: [] };
    const answer: ThreadItem = { type: "agentMessage", id: "answer-1", text: "检查完成。", phase: "final_answer", moderation: null, memoryCitation: null, questions: null, delivery: null };
    const markup = renderTurn({ ...completedTurn(), items: [commentary, reasoning, answer], durationMs: null, startedAt: null });

    expect(markup).toContain("查看过程");
    expect(markup).not.toContain("用时");
    expect(markup).toMatch(/class="[^"]*\bturn-commentary\b[^"]*"/);
    expect(markup).toContain("我先检查项目结构。");
    expect(markup).toContain('class="activity-reasoning-note"');
    expect(markup.indexOf("我先检查项目结构。")).toBeLessThan(markup.indexOf("定位核心模块"));
    expect(markup).toMatch(/class="[^"]*\bagent-response\b[^"]*"/);
    expect(markup).toContain("检查完成。");
  });

  it("omits completed reasoning entries that contain no visible content", () => {
    const emptyReasoning: ThreadItem = {
      type: "reasoning",
      id: "reasoning-empty",
      summary: ["", "   "],
      content: [],
    };
    const commentary: ThreadItem = {
      type: "agentMessage",
      id: "commentary-visible",
      text: "正在核对实现。",
      phase: "commentary",
      moderation: null, memoryCitation: null,
      questions: null, delivery: null,
    };
    const markup = renderTurn({ ...completedTurn(), items: [emptyReasoning, commentary] });

    expect(markup).not.toContain("分析过程");
    expect(markup).toContain("正在核对实现。");
    expect(markup).toContain("已处理 8s");
  });

  it("keeps live progress for active reasoning even before it has content", () => {
    const emptyReasoning: ThreadItem = {
      type: "reasoning",
      id: "reasoning-active-empty",
      summary: [],
      content: [],
    };
    const turn = {
      ...completedTurn(),
      items: [emptyReasoning],
      status: "inProgress",
      completedAt: null,
      durationMs: null,
    } as Turn;
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={turn}
        active
        canFork={false}
        activeItemTurnIds={{ "reasoning-active-empty": turn.id }}
        mcpProgressByItemId={{}}
      />,
    );

    expect(markup).toContain("正在处理");
    expect(markup).not.toContain("分析过程");
    expect(markup).not.toContain("turn-activity-group");
  });

  it("keeps steered user messages in their native item order", () => {
    const firstUser: ThreadItem = {
      type: "userMessage",
      id: "user-first",
      clientId: null,
      content: [{ type: "text", text: "先检查项目", text_elements: [] }],
    };
    const firstReasoning: ThreadItem = { type: "reasoning", id: "reasoning-before", summary: ["正在检查"], content: [] };
    const steeredUser: ThreadItem = {
      type: "userMessage",
      id: "user-steered",
      clientId: "client-steer-1",
      content: [{ type: "text", text: "优先检查测试", text_elements: [] }],
    };
    const secondReasoning: ThreadItem = { type: "reasoning", id: "reasoning-after", summary: ["调整检查顺序"], content: [] };
    const answer: ThreadItem = { type: "agentMessage", id: "answer-steered", text: "检查完成", phase: "final_answer", moderation: null, memoryCitation: null, questions: null, delivery: null };
    const markup = renderTurn({ ...completedTurn(), items: [firstUser, firstReasoning, steeredUser, secondReasoning, answer] });

    expect(markup.indexOf("先检查项目")).toBeLessThan(markup.indexOf("正在检查"));
    expect(markup.indexOf("正在检查")).toBeLessThan(markup.indexOf("优先检查测试"));
    expect(markup.indexOf("优先检查测试")).toBeLessThan(markup.indexOf("调整检查顺序"));
    expect(markup.indexOf("调整检查顺序")).toBeLessThan(markup.indexOf("检查完成"));
    expect((markup.match(/2026\/08\/07 10:20:30/g) ?? []).length).toBe(1);
    expect((markup.match(/class="turn-activity-stream"/g) ?? []).length).toBe(2);
  });

  it("renders final answers as safe Markdown", () => {
    const answer: ThreadItem = {
      type: "agentMessage",
      id: "answer-markdown",
      text: "## 结果\n\n```powershell\ncodex --version\n```\n\n<script>alert(1)</script>",
      phase: "final_answer",
      moderation: null, memoryCitation: null,
      questions: null, delivery: null,
    };
    const markup = renderTurn({ ...completedTurn(), items: [answer] });

    expect(markup).toContain("<h2>结果</h2>");
    expect(markup).toContain("<pre><code class=\"language-powershell\">codex --version");
    expect(markup).not.toContain("<script>");
    expect(markup).not.toContain("```powershell");
  });

  it("keeps consecutive answers unframed and summarizes file changes at the end", () => {
    const firstAgent: ThreadItem = { type: "agentMessage", id: "agent-1", text: "第一段", phase: null, moderation: null, memoryCitation: null, questions: null, delivery: null };
    const secondAgent: ThreadItem = { type: "agentMessage", id: "agent-2", text: "第二段", phase: null, moderation: null, memoryCitation: null, questions: null, delivery: null };
    const fileChange: ThreadItem = {
      type: "fileChange",
      id: "file-1",
      status: "completed",
      changes: [{
        path: "src/App.tsx",
        kind: { type: "update", move_path: null },
        diff: "@@ -1 +1 @@\n-old\n+new",
      }],
    };
    const markup = renderTurn({ ...completedTurn(), items: [firstAgent, fileChange, secondAgent] });

    expect((markup.match(/class="agent-content"/g) ?? []).length).toBe(2);
    expect(markup).not.toContain('class="agent-accent"');
    expect(markup).not.toContain('class="agent-avatar"');
    expect(markup).not.toContain('class="agent-meta"');
    expect(markup).not.toContain("<strong>Codex</strong>");
    expect(markup).toContain("文件变更 · 1");
    expect(markup).toContain("修改");
    expect(markup.indexOf("文件变更 · 1")).toBeGreaterThan(markup.indexOf("第二段"));
    expect(markup).not.toContain("修改文件 · 1");
  });

  it("surfaces the native active item and MCP progress in the conversation", () => {
    const mcp: Extract<ThreadItem, { type: "mcpToolCall" }> = {
      type: "mcpToolCall",
      id: "mcp-1",
      server: "docs",
      tool: "search",
      status: "inProgress",
      arguments: { query: "app-server" },
      appContext: null,
      environmentId: null, mcpAppUi: null,
      pluginId: null,
      readOnlyHint: null,
      result: null,
      error: null,
      durationMs: null,
    };
    const turn = {
      ...completedTurn(),
      items: [mcp],
      status: "inProgress",
      completedAt: null,
      durationMs: null,
    } as Turn;
    const progress = {
      threadId: "thread-1",
      turnId: "turn-1",
      itemId: "mcp-1",
      message: "正在读取接口文档",
    };
    const markup = renderToStaticMarkup(
      <ConversationTurn
        turn={turn}
        active
        activeItemTurnIds={{ "mcp-1": "turn-1" }}
        mcpProgressByItemId={{ "mcp-1": progress }}
        canFork={false}
      />,
    );

    expect(markup).toContain("正在读取接口文档");
    expect(markup).toContain("正在处理");
    expect(markup).not.toContain("正在处理任务…");
    expect(markup).not.toContain("Codex 正在处理任务…");
    expect(markup).toContain("role=\"status\"");
  });
});
