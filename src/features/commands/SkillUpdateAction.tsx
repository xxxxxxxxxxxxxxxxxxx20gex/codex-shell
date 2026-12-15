import { useRef } from "react";

export type SkillUpdate =
  | { state: "current" | "modified" }
  | { state: "available" | "untracked"; installed: string; bundled: string }
  | { state: "failed"; error: string };

interface Props {
  title: string;
  installedTitle: string;
  update: SkillUpdate;
  busy: boolean;
  onUpdate: () => void;
}

export function SkillUpdateAction({ title, installedTitle, update, busy, onUpdate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  if (update.state === "current" || update.state === "failed") return null;
  if (update.state === "modified") return <span className="skill-scope-badge">本地已修改</span>;

  const untracked = update.state === "untracked";
  const label = installedTitle === title ? "更新" : `更新为${title}`;
  return <>
    <button type="button" className="skill-management-install" disabled={busy} aria-label={installedTitle === title ? `更新${title}` : label}
      onClick={() => untracked ? dialog.current?.showModal() : onUpdate()}>{label}{untracked && "…"}</button>
    {untracked && <dialog ref={dialog} className="skill-update-confirm" aria-label={`更新${title}？`}
      onKeyDown={(event) => event.stopPropagation()}>
      <h2>更新{title}？</h2>
      <p>这份技能没有安装记录，无法判断是否改过。将先备份原目录，再换成随包版本，不会合并本地修改。</p>
      <footer>
        <button type="button" className="skill-management-install" autoFocus onClick={() => dialog.current?.close()}>取消</button>
        <button type="button" className="skill-management-install" disabled={busy} onClick={() => {
          dialog.current?.close();
          onUpdate();
        }}>备份并更新</button>
      </footer>
    </dialog>}
  </>;
}
