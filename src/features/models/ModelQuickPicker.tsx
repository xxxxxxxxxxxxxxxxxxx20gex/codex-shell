import { useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import type { Model } from "../../generated/app-server/v2/Model";
import type { ModelSettings } from "./types";
import { useDismissiblePopover } from "../../shared/useDismissiblePopover";
import { modelIdDisplayName } from "./modelPresentation";
import { CompactIconButton } from "../../shared/CompactIconButton";

interface Props {
  settings: ModelSettings;
  loadModels: () => Promise<Model[]>;
  onChange: (settings: ModelSettings) => void;
  onDisplayName?: (displayName: string | null) => void;
  onAdvanced?: () => void;
  followMain?: { scope: string; active: boolean; select: () => void };
  onClose: () => void;
}

export function ModelQuickPicker({ settings, loadModels, onChange, onDisplayName, onAdvanced, onClose, followMain }: Props) {
  const [models, setModels] = useState<Model[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const rootRef = useDismissiblePopover<HTMLDivElement>({
    open: true,
    onClose,
    isInside: (target): boolean => Boolean(rootRef.current?.closest(".model-picker-anchor")?.contains(target)),
  });
  useEffect(() => {
    let active = true;
    setModels(null);
    setFailed(false);
    void loadModels().then((items) => {
      if (active) setModels(items.filter((model) => !model.hidden));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [loadModels, attempt]);

  const selected = useMemo(() => models?.find((model) => model.model === settings.modelId || model.id === settings.modelId), [models, settings.modelId]);
  useEffect(() => {
    if (models) onDisplayName?.(selected ? modelIdDisplayName(selected.model) : null);
  }, [models, selected, onDisplayName]);
  const efforts = selected?.supportedReasoningEfforts
    ?? (settings.reasoningEffort ? [{ reasoningEffort: settings.reasoningEffort, description: settings.reasoningEffort }] : []);

  const searchable = models && models.length > 12;
  const visibleModels = searchable ? models.filter(item => item.model.toLowerCase().includes(query.trim().toLowerCase())) : models;
  return (
    <div ref={rootRef} className="model-picker-popover" role="dialog" aria-label={`${followMain?.scope ?? ""}模型选择`}>
      <div className="model-picker-section">
        <span className="model-picker-label">模型</span>
        {searchable && <input className="model-filter" type="search" aria-label="搜索模型" placeholder="搜索模型" value={query} onChange={e => setQuery(e.target.value)} />}
        <div className="model-picker-options">
          {followMain && <button type="button" aria-pressed={followMain.active} onClick={followMain.select}>跟随主对话{followMain.active && <Check size={16} aria-hidden="true" />}</button>}
          {failed ? <button type="button" onClick={() => setAttempt(value => value + 1)}>目录加载失败，点击重试</button>
            : !visibleModels?.length && <span className="model-picker-empty" role="status">{models ? "暂无可选模型" : "正在加载模型…"}</span>}
          {visibleModels?.map((model) => <button type="button" key={model.id} title={model.model} aria-pressed={model === selected && !followMain?.active} className={model === selected ? "active" : ""} onClick={() => {
            onDisplayName?.(modelIdDisplayName(model.model));
            onChange({
              ...settings,
              modelId: model.model,
              reasoningEffort: model === selected ? settings.reasoningEffort : model.supportedReasoningEfforts.length ? model.defaultReasoningEffort : null,
              serviceTier: settings.serviceTier === "default" || model.serviceTiers.some((tier) => tier.id === settings.serviceTier)
                ? settings.serviceTier
                : "default",
            });
          }}>{modelIdDisplayName(model.model)}</button>)}
        </div>
      </div>
      {efforts.length > 0 && <div className="model-picker-section">
        <span className="model-picker-label">推理强度</span>
        <div className="model-picker-options compact">
          {efforts.map((option) => <button type="button" key={option.reasoningEffort} title={option.description} aria-pressed={settings.reasoningEffort === option.reasoningEffort} className={settings.reasoningEffort === option.reasoningEffort ? "active" : ""} onClick={() => onChange({ ...settings, reasoningEffort: option.reasoningEffort })}>{option.reasoningEffort}</button>)}
        </div>
      </div>}
      {onAdvanced && <button type="button" className="model-picker-advanced" onClick={onAdvanced}>高级设置 <ChevronRight aria-hidden="true" /></button>}
      <CompactIconButton className="model-picker-close" label="关闭模型选择" icon={<X aria-hidden="true" />} onClick={onClose} />
    </div>
  );
}
