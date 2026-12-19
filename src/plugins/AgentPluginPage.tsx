import { useCallback, useState, type ComponentType } from "react";
import type { Model } from "../generated/app-server/v2/Model";
import type { ModelSettings } from "../features/models/types";
import { ScopedModelPicker } from "../features/models/ScopedModelPicker";
import type { PluginAgent, PluginPageProps } from "./api";

interface Props {
  Panel: ComponentType<PluginPageProps>;
  onClose: () => void;
  channelId: string | null;
  settings: ModelSettings;
  loadModels: () => Promise<Model[]>;
  askAgent: (request: Parameters<PluginAgent>[0], settings: ModelSettings) => Promise<string>;
}

export function AgentPluginPage({ Panel, onClose, channelId, settings, loadModels, askAgent }: Props) {
  const [choice, setChoice] = useState<{ channelId: string | null; model: ModelSettings }>();
  const override = choice?.channelId === channelId ? choice.model : undefined;
  const model = override ?? settings;
  const renderModelPicker = useCallback<NonNullable<PluginPageProps["renderModelPicker"]>>(
    options => <ScopedModelPicker {...options} key={channelId} settings={model} loadModels={loadModels}
      followsMain={!override} onChange={next => setChoice(next ? { channelId, model: next } : undefined)} />,
    [channelId, model, loadModels, override]);
  return <Panel onClose={onClose} renderModelPicker={renderModelPicker} askAgent={request => askAgent(request, model)} />;
}
