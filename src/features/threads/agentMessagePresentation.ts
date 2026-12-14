import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";
import type { Turn } from "../../generated/app-server/v2/Turn";

function canShowBody({ moderation }: Extract<ThreadItem, { type: "agentMessage" }>) {
  return moderation?.display ? moderation.display.mode === "show" : !moderation?.moderated;
}

export function presentedItem(item: ThreadItem): ThreadItem {
  if (item.type !== "agentMessage" || !item.moderation) return item;
  const { display } = item.moderation;
  if (canShowBody(item)) {
    if (display?.mode !== "show" || !display.annotation) return item;
    return { ...item, text: `${item.text}\n\n如需帮助，可以联系信任的人或当地心理援助热线。` };
  }
  const text = display?.mode === "hide"
    ? "这条回复已隐藏。如需帮助，可以联系信任的人或当地心理援助热线。"
    : "这条回复无法显示。";
  return { ...item, text, questions: null, memoryCitation: null };
}

// Plugins need the visible body without UI annotations, never an earlier substitute.
export function lastVisibleReply(turns: Turn[]) {
  const turn = turns[turns.length - 1];
  if (turn?.status !== "completed") return "";
  for (let i = turn.items.length - 1; i >= 0; i--) {
    const item = turn.items[i];
    if (item.type === "agentMessage" && item.phase !== "commentary") return canShowBody(item) ? item.text : "";
  }
  return "";
}
