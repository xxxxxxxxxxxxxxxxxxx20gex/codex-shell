import { ChevronDown, Link2 } from "lucide-react";
import { useRef, useState } from "react";
import type { Model } from "../../generated/app-server/v2/Model";
import type { ModelSettings } from "./types";
import { modelIdDisplayName } from "./modelPresentation";
import { ModelQuickPicker } from "./ModelQuickPicker";

interface Props {
  scope: string;
  settings: ModelSettings;
  loadModels: () => Promise<Model[]>;
  followsMain: boolean;
  onChange: (model: ModelSettings | null) => void;
  disabled?: boolean;
  running?: boolean;
}

export function ScopedModelPicker({ scope, settings, loadModels, followsMain, onChange, disabled, running }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const model = modelIdDisplayName(settings.modelId) || "选择模型";
  const title = [followsMain ? "跟随主对话" : `仅当前${scope}`, model, settings.reasoningEffort, running && "下轮生效"].filter(Boolean).join(" · ");
  return <div className="model-picker-anchor" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button type="button" className="model-button" ref={trigger} disabled={disabled}
      title={title} aria-label={`${scope}模型：${title}`} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(value => !value)}>
      {followsMain && <Link2 aria-hidden="true" size={14} />}
      <span>{model}</span>{settings.reasoningEffort && <small>{settings.reasoningEffort}</small>}
      <ChevronDown className="chevron-icon" aria-hidden="true" />
    </button>
    {open && <ModelQuickPicker settings={settings} loadModels={loadModels}
      onChange={onChange} onClose={() => setOpen(false)}
      followMain={{ scope, active: followsMain, select: () => {
        onChange(null);
        setOpen(false);
        trigger.current?.focus();
      } }} />}
  </div>;
}
