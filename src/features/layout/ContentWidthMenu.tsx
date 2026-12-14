import { Check, GalleryHorizontal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../../shared/errors";
import { moveMenuFocus } from "../../shared/menuNavigation";
import { TransientNotice } from "../../shared/TransientNotice";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import type { PersonalizationSettings } from "../models/types";
import "./ContentWidthMenu.css";

type Width = PersonalizationSettings["contentWidth"];
const options = ["standard", "wide", "full"] as const;
const labels: Record<Width, string> = { standard: "标准", wide: "宽屏", full: "铺满" };

interface Props {
  value: Width;
  busy: boolean;
  onChange: (width: Width) => Promise<void>;
}

export function ContentWidthMenu({ value, busy, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const clearError = useCallback(() => setError(""), []);
  const root = useDismissiblePopover<HTMLDivElement>({ open, onClose: () => changeOpen(false) });

  function changeOpen(next: boolean) {
    clearError();
    setOpen(next);
  }

  useEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open, root]);

  async function select(width: Width) {
    if (busy) return;
    clearError();
    try {
      if (width !== value) await onChange(width);
      if (root.current?.contains(document.activeElement)) {
        root.current.querySelector<HTMLButtonElement>("button")?.focus();
      }
      setOpen(false);
    } catch (reason) {
      setError(`未能保存宽度：${errorMessage(reason)}`);
    }
  }

  return <div className="content-width" ref={root}>
    <button type="button" className="content-width-trigger" aria-label={`预览宽度：${labels[value]}`} title={`预览宽度：${labels[value]}`}
      aria-haspopup="menu" aria-expanded={open} aria-disabled={busy}
      onClick={() => { if (!busy) changeOpen(!open); }}>
      <GalleryHorizontal aria-hidden="true" />预览宽度
    </button>
    {open && <div className="content-width-popover">
      <div role="menu" aria-label="预览宽度" aria-busy={busy} onKeyDown={event => {
        if (event.key === "Tab") changeOpen(false);
        else moveMenuFocus(event, event.currentTarget);
      }}>
        {options.map(width => <button key={width} type="button" role="menuitemradio" tabIndex={-1}
          aria-checked={width === value} aria-disabled={busy} onClick={() => void select(width)}>
          <span aria-hidden="true" className={`width-sample ${width}`} />
          {labels[width]}
          {width === value && <Check aria-hidden="true" />}
        </button>)}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>}
    {!open && error && <TransientNotice message={error} onDismiss={clearError} />}
  </div>;
}
