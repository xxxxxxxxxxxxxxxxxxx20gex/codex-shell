import { useCallback, useState, type SetStateAction } from "react";
import type { FileMention, ImageAttachment, SkillMention } from "../runtime/sessionInput";
import type { QueuedTurnInput } from "../runtime/useQueuedTurns";

export function useComposerDraft() {
  // Identity distinguishes a retyped identical message from the submitted one.
  const [revision, setRevision] = useState({ text: "" });
  const [mentions, setMentions] = useState<FileMention[]>([]);
  const [images, setImages] = useState<ImageAttachment[]>([]);
  const [skills, setSkills] = useState<SkillMention[]>([]);
  const setDraft = useCallback((value: SetStateAction<string>) => {
    setRevision(current => ({ text: typeof value === "function" ? value(current.text) : value }));
  }, []);

  function clearSubmitted() {
    setRevision(current => current === revision ? { text: "" } : current);
    setMentions(current => current.filter(item => !mentions.includes(item)));
    setImages(current => current.filter(item => !images.includes(item)));
    setSkills(current => current.filter(item => !skills.includes(item)));
  }

  function restoreQueued(item: QueuedTurnInput) {
    setDraft(current => [current, item.text].filter(Boolean).join("\n\n"));
    setMentions(current => [...current, ...item.mentions]);
    setImages(current => [...current, ...(item.images ?? [])]);
    setSkills(current => [...current, ...item.skills]);
  }

  return { draft: revision.text, setDraft, mentions, setMentions, images, setImages, skills, setSkills, clearSubmitted, restoreQueued };
}
