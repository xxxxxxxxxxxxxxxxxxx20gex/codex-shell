import type { ThreadItem } from "../../generated/app-server/v2/ThreadItem";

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
