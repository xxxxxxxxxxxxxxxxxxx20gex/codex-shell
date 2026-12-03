import { ListChecks, PencilLine, Target } from "lucide-react";
import animatedWorkspaceDogs from "../../../assets/illustrations/empty-workspace-dogs.svg";
import type { ComposerIntent } from "../composer/composerIntent";
import "./EmptyWorkspace.css";

const modes = [
  { id: "default", label: "直接开始", icon: PencilLine },
  { id: "plan", label: "制定计划", icon: ListChecks },
  { id: "goal", label: "设定目标", icon: Target },
] as const;

export function EmptyWorkspace({ intent = "default", onSelect }: { intent?: ComposerIntent; onSelect?: (mode: ComposerIntent) => void }) {
  return <section className="conversation-empty" aria-labelledby="workspace-welcome">
    <img className="conversation-empty-mark" src={animatedWorkspaceDogs} width={162} height={123} alt="" draggable={false} />
    <h2 id="workspace-welcome">有什么想一起完成的？</h2>
    {onSelect && <fieldset className="workspace-modes" aria-label="任务模式">
      {modes.map(({ id, label, icon: Icon }) => <label key={id}>
        <input type="radio" name="workspace-mode" checked={intent === id} onChange={() => onSelect(id)} />
        <Icon aria-hidden="true" /><strong>{label}</strong>
      </label>)}
    </fieldset>}
  </section>;
}
