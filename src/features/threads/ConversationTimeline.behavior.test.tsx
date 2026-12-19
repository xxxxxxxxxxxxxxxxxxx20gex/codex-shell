// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { Turn } from "../../generated/app-server/v2/Turn";
import { ConversationTimeline } from "./ConversationTimeline";
import { ConversationTurn } from "./ConversationTurn";
import { parseQuestionReply } from "./asyncQuestionReply";

function turn(id: string, text: string, answered = false): Turn {
  const message: ThreadItem = {
    type: "userMessage",
    id: `message-${id}`,
    clientId: null,
    content: [{ type: "text", text, text_elements: [] }],
  };
  const items: ThreadItem[] = [message];
  if (answered) items.push({ type: "agentMessage", id: `answer-${id}`, text: `回答 ${text}`, phase: null, moderation: null, memoryCitation: null, questions: null, delivery: null });
  return { id, items, clientTurnId: null, rootTurnId: null, itemsView: "full", status: "completed", error: null, startedAt: null, completedAt: null, durationMs: null };
}

function sizeScroller() {
  const scroller = screen.getByTestId("timeline-scroller");
  Object.defineProperties(scroller, {
    clientHeight: { configurable: true, value: 400 },
    scrollHeight: { configurable: true, value: 1000 },
    scrollTop: { configurable: true, writable: true, value: 600 },
  });
  act(() => vi.advanceTimersByTime(20));
  return scroller;
}

describe("ConversationTimeline native scroll controller", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    cleanup();
  });

  it("batches only streaming appends, flushing replacements and final text immediately", () => {
    const stream = (text: string, running = true) => <ConversationTimeline running={running}
      turns={[{ ...turn("1", text, true), status: running ? "inProgress" : "completed" }]} />;
    const view = render(stream("甲"));
    const answer = () => view.container.querySelector(".agent-response")?.textContent;
    view.rerender(stream("甲乙"));
    act(() => vi.advanceTimersByTime(30));
    view.rerender(stream("甲乙丙"));
    expect(answer()).toBe("回答 甲");
    act(() => vi.advanceTimersByTime(10));
    expect(answer()).toBe("回答 甲乙丙");
    view.rerender(stream("甲乙丙丁"));
    view.rerender(stream("替换"));
    expect(answer()).toBe("回答 替换");
    view.rerender(stream("替换后"));
    view.rerender(stream("替换后结束", false));
    expect(answer()).toBe("回答 替换后结束");
    act(() => vi.advanceTimersByTime(100));
    expect(answer()).toBe("回答 替换后结束");
  });

  it("uses the current fork handler for an unchanged historical turn", () => {
    const first = vi.fn(), next = vi.fn();
    const turns = [turn("1", "问题", true)];
    const view = render(<ConversationTimeline turns={turns} running={false} threadId="a" onFork={first} />);
    view.rerender(<ConversationTimeline turns={turns} running={false} threadId="a" onFork={next} />);
    fireEvent.click(screen.getByRole("button", { name: "分叉 Session" }));
    expect(next).toHaveBeenCalledWith("a", "1");
    expect(first).not.toHaveBeenCalled();
  });

  it("shares only pending attachment requests and releases offscreen previews", async () => {
    const observe: Array<(visible: boolean) => void> = [];
    const disconnect = vi.fn();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
        observe.push(visible => cb([{ isIntersecting: visible }]));
      }
      observe() {}
      disconnect = disconnect;
    });
    const turns = ["1", "2"].map(id => turn(id, "[图片](C:/out/p.png) [代码](C:/out/f.ts)", true));
    const pathExists = vi.fn(async () => true);
    const readFile = vi.fn(async () => "AA==");
    const view = render(<ConversationTimeline turns={turns} running={false} pathExists={pathExists} readFile={readFile} />);
    await act(async () => {});
    expect(pathExists).toHaveBeenCalledTimes(1);
    expect(pathExists).toHaveBeenCalledWith("C:/out/p.png");
    expect(readFile).not.toHaveBeenCalled();
    expect(observe).toHaveLength(2);
    await act(async () => observe.forEach(notify => notify(true)));
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(view.container.querySelectorAll(".attachment-thumbnail img")).toHaveLength(2);
    act(() => observe.forEach(notify => notify(false)));
    expect(view.container.querySelectorAll(".attachment-thumbnail img")).toHaveLength(0);
    await act(async () => observe[0](true));
    expect(readFile).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a visible finished reply once, never a manual mark or a background window", () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const onMarkRead = vi.fn(async () => {});
    const receipt = { firstUnread: { type: "turn" as const, turnId: "1" }, revision: "r" };
    const props = { turns: [turn("1", "test")], running: false, threadId: "t", onMarkRead };
    const { rerender } = render(<ConversationTimeline {...props} readState={receipt} />);
    sizeScroller();
    expect(onMarkRead).not.toHaveBeenCalled();
    focus.mockReturnValue(true);
    fireEvent.focus(window);
    fireEvent.focus(window);
    expect(onMarkRead).toHaveBeenCalledWith("t", receipt, true);
    rerender(<ConversationTimeline {...props} readState={{ firstUnread: { type: "threadStart" }, revision: "manual" }} />);
    fireEvent.focus(window);
    expect(onMarkRead).toHaveBeenCalledTimes(1);
  });

  it("uses one native scroll container and starts at the bottom", () => {
    render(<ConversationTimeline turns={[turn("1", "第一问"), turn("2", "第二问")]} running={false} />);
    const scroller = sizeScroller();

    expect(scroller.className).toBe("timeline");
    expect(scroller.scrollTop).toBe(600);
    expect(screen.queryByRole("button", { name: "返回最新" })).toBeNull();
  });

  it("navigates directly between user turns without smooth-scroll retries", () => {
    render(<ConversationTimeline turns={[turn("1", "第一问"), turn("2", "第二问")]} running={false} />);
    const scroller = sizeScroller();
    const first = scroller.querySelector<HTMLElement>('[data-turn-index="0"]');
    const second = scroller.querySelector<HTMLElement>('[data-turn-index="1"]');
    Object.defineProperty(first, "offsetTop", { configurable: true, value: 0 });
    Object.defineProperty(second, "offsetTop", { configurable: true, value: 500 });

    fireEvent.click(screen.getByRole("button", { name: "跳到消息：第一问" }));

    expect(scroller.scrollTop).toBe(0);
    expect(screen.getByRole("button", { name: "返回最新" })).toBeTruthy();
  });

  it("returns to the latest message with an immediate bottom assignment", () => {
    render(<ConversationTimeline turns={[turn("1", "第一问"), turn("2", "第二问")]} running={false} />);
    const scroller = sizeScroller();
    scroller.scrollTop = 240;
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "返回最新" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "返回最新" }));

    expect(scroller.scrollTop).toBe(600);
    expect(screen.queryByRole("button", { name: "返回最新" })).toBeNull();
  });

  it("navigates to the previous and next user messages with boundary-disabled controls", () => {
    render(<ConversationTimeline turns={[turn("1", "第一问"), turn("2", "第二问"), turn("3", "第三问")]} running={false} />);
    const scroller = sizeScroller();
    const first = scroller.querySelector<HTMLElement>('[data-turn-index="0"]');
    const second = scroller.querySelector<HTMLElement>('[data-turn-index="1"]');
    const third = scroller.querySelector<HTMLElement>('[data-turn-index="2"]');
    Object.defineProperty(first, "offsetTop", { configurable: true, value: 0 });
    Object.defineProperty(second, "offsetTop", { configurable: true, value: 500 });
    Object.defineProperty(third, "offsetTop", { configurable: true, value: 1000 });
    scroller.scrollTop = 240;
    fireEvent.scroll(scroller);

    const previous = screen.getByRole<HTMLButtonElement>("button", { name: "跳转到上一个用户消息" });
    const next = screen.getByRole<HTMLButtonElement>("button", { name: "跳转到下一个用户消息" });
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    fireEvent.click(next);
    expect(scroller.scrollTop).toBe(500);
  });

  it("does not reassert the bottom position for completed history", () => {
    const view = render(<ConversationTimeline turns={[turn("1", "第一问", true)]} running={false} />);
    const scroller = sizeScroller();
    scroller.scrollTop = 220;
    fireEvent.scroll(scroller);

    view.rerender(<ConversationTimeline turns={[turn("1", "第一问（已完成）", true)]} running={false} />);

    expect(scroller.scrollTop).toBe(220);
  });

  it("resets the scroll policy when switching sessions", () => {
    const view = render(<ConversationTimeline turns={[turn("old", "旧会话", true)]} threadId="old-thread" running={false} />);
    const scroller = sizeScroller();
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);

    view.rerender(<ConversationTimeline turns={[turn("new", "新会话", true), turn("new-2", "新会话第二问", true)]} threadId="new-thread" running={false} />);

    expect(scroller.scrollTop).toBe(600);
    expect(screen.queryByRole("button", { name: "返回最新" })).toBeNull();
  });

  it("follows delayed content growth only while pinned to the bottom", () => {
    let resize!: () => void;
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: () => void) { resize = cb; }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    render(<ConversationTimeline turns={[turn("1", "第一问", true)]} running={false} />);
    const scroller = sizeScroller();
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1200 });
    act(() => resize());
    expect(scroller.scrollTop).toBe(800);
    fireEvent.pointerDown(scroller);
    scroller.scrollTop = 200;
    fireEvent.scroll(scroller);
    act(() => resize());
    expect(scroller.scrollTop).toBe(200);
  });

  it("keeps following a running Turn only when the reader has not scrolled away", () => {
    const view = render(<ConversationTimeline turns={[turn("1", "第一问")]} running />);
    const scroller = sizeScroller();

    view.rerender(<ConversationTimeline turns={[turn("1", "第一问，回答继续增长")]} running />);
    expect(scroller.scrollTop).toBe(600);

    scroller.scrollTop = 240;
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "返回最新" })).toBeTruthy();
    view.rerender(<ConversationTimeline turns={[turn("1", "第一问，用户正在阅读历史")]} running />);

    expect(scroller.scrollTop).toBe(240);
  });

  it("does not jump while repeated completed-history scroll events are settling", () => {
    const view = render(<ConversationTimeline turns={[turn("1", "第一问", true), turn("2", "第二问", true)]} running={false} />);
    const scroller = sizeScroller();
    for (const top of [520, 420, 320, 220]) {
      scroller.scrollTop = top;
      fireEvent.scroll(scroller);
      view.rerender(<ConversationTimeline turns={[turn("1", "第一问", true), turn("2", "第二问", true)]} running={false} />);
      expect(scroller.scrollTop).toBe(top);
    }
  });

  it("shows new activity without taking the reader away from history", () => {
    const initialTurns = [turn("1", "第一问", true), turn("2", "第二问", true)];
    const view = render(<ConversationTimeline turns={initialTurns} running={false} />);
    const scroller = sizeScroller();
    scroller.scrollTop = 200;
    fireEvent.scroll(scroller);

    view.rerender(<ConversationTimeline turns={[...initialTurns, turn("3", "第三问")]} running />);

    expect(screen.getByRole("button", { name: "返回最新" }).getAttribute("title")).toBe("有新内容 · 返回最新");
    expect(scroller.scrollTop).toBe(200);
  });

  it("resumes following only after a manual scroll reaches bottom and settles", () => {
    const view = render(<ConversationTimeline turns={[turn("1", "第一问")]} running />);
    const scroller = sizeScroller();
    scroller.scrollTop = 200;
    fireEvent.scroll(scroller);
    scroller.scrollTop = 600;
    fireEvent.scroll(scroller);
    view.rerender(<ConversationTimeline turns={[turn("1", "第一问，仍在底部")]} running />);
    expect(scroller.scrollTop).toBe(600);

    act(() => vi.advanceTimersByTime(320));
    view.rerender(<ConversationTimeline turns={[turn("1", "第一问，底部继续增长")]} running />);
    expect(scroller.scrollTop).toBe(600);
  });

  it("keeps the message rail synchronized with the visible turn", () => {
    render(<ConversationTimeline turns={[turn("1", "第一问"), turn("2", "第二问")]} running={false} />);
    const scroller = sizeScroller();
    const first = scroller.querySelector<HTMLElement>('[data-turn-index="0"]');
    const second = scroller.querySelector<HTMLElement>('[data-turn-index="1"]');
    Object.defineProperty(first, "offsetTop", { configurable: true, value: 0 });
    Object.defineProperty(second, "offsetTop", { configurable: true, value: 500 });
    scroller.scrollTop = 500;
    fireEvent.scroll(scroller);

    expect(screen.getByRole("button", { name: "跳到消息：第二问" }).className).toBe("active");
  });
});

describe("async model questions", () => {
  it("submits selected and free-form answers once", async () => {
    const onAnswerQuestions = vi.fn<(text: string) => Promise<boolean>>().mockResolvedValue(true);
    const turn: Turn = {
      id: "question-turn",
      items: [
        { type: "userMessage", id: "question-user", clientId: null, content: [{ type: "text", text: "搜索项目", text_elements: [] }] },
        {
          type: "agentMessage", id: "question-agent", text: "我需要一点方向。", phase: "final_answer", moderation: null, memoryCitation: null, delivery: "async",
          questions: [{ title: "查哪类项目？", options: ["成品工具", "开源项目"] }, { title: "补充说明", options: null }],
        },
      ],
      clientTurnId: null, rootTurnId: null, itemsView: "full", status: "completed", error: null, startedAt: null, completedAt: null, durationMs: null,
    };
    render(<ConversationTurn turn={turn} active={false} canFork={false} activeItemTurnIds={{}} mcpProgressByItemId={{}} onAnswerQuestions={onAnswerQuestions} />);

    fireEvent.click(screen.getByRole("button", { name: "开源项目" }));
    fireEvent.input(screen.getByPlaceholderText("输入回答"), { target: { value: "优先中文项目" } });
    fireEvent.click(screen.getByRole("button", { name: "发送回答" }));
    await vi.waitFor(() => expect(onAnswerQuestions).toHaveBeenCalledTimes(1));
    expect(parseQuestionReply(onAnswerQuestions.mock.calls[0][0])).toEqual([
      { questionItemId: '["request_user_input_async","question-agent",0]', question: "查哪类项目？", answer: "开源项目" },
      { questionItemId: '["request_user_input_async","question-agent",1]', question: "补充说明", answer: "优先中文项目" },
    ]);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "已发送回答" })).toBeTruthy());
  });
});
