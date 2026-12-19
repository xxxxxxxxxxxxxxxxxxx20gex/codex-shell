import { useState } from "react";
import { Check, Plus } from "lucide-react";
import type { DiscoveredModel, ModelProtocol, ModelRoute } from "./types";
import "./GatewayDirectory.css";

const protocols: Record<ModelProtocol, string> = {
  responses: "Responses", chat: "Chat Completions", claude: "Claude Messages", gemini: "Gemini",
};

interface Props {
  rows: DiscoveredModel[];
  enabled: ModelRoute[];
  modelId: string;
  onChange: (enabled: ModelRoute[], modelId: string, added?: DiscoveredModel) => void;
}

export function GatewayDirectory({ rows, enabled, modelId, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const needle = query.trim();
  const visible = rows.filter(row => row.id.toLowerCase().includes(needle.toLowerCase()));
  const selected = new Map(enabled.map(route => [route.id, route.protocol]));
  const regular = visible.filter((row): row is DiscoveredModel & ModelRoute => !row.toolOnly && !!row.protocol);
  const other = visible.filter(row => !row.toolOnly && !row.protocol);
  const tools = visible.filter(row => row.toolOnly);

  function toggle(row: DiscoveredModel, protocol?: ModelProtocol) {
    const next = !protocol ? enabled.filter(route => route.id !== row.id) : selected.has(row.id)
      ? enabled.map(item => item.id === row.id ? {id: row.id, protocol} : item)
      : [...enabled, { id: row.id, protocol }];
    const current = next.some(route => route.id === modelId) ? modelId : next[0]?.id ?? "";
    onChange(next, current, rows.includes(row) ? undefined : row);
  }

  function line(row: DiscoveredModel) {
    const chosen = selected.get(row.id);
    const isDefault = modelId === row.id && !!chosen;
    return <div key={row.id} className="gateway-row">
      <label title={row.id}>
        <input type="checkbox" checked={!!chosen} onChange={() => toggle(row, chosen ? undefined : row.protocol ?? "chat")} />
        <span>{row.id}</span>
      </label>
      {(advanced || !row.protocol) && <select aria-label={row.id + " 协议"} value={chosen ?? row.protocol ?? ""}
        onChange={e => toggle(row, e.target.value as ModelProtocol)}>
        {!chosen && !row.protocol && <option value="" disabled>选择协议</option>}
        {Object.entries(protocols).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      {chosen && <button type="button" className="gateway-default" aria-pressed={isDefault}
        aria-label={row.id + " 设为默认"} onClick={() => onChange(enabled, row.id)}>
        {isDefault && <Check aria-hidden="true" />}{isDefault ? "默认" : "设为默认"}
      </button>}
    </div>;
  }

  return <section className="gateway-directory" aria-label="渠道模型">
    <header><strong>对话模型 · 已选 {enabled.length}</strong>
      {regular.some(row => !selected.has(row.id)) && <button type="button" className="secondary-button" onClick={() => {
        const next = [...enabled, ...regular.filter(row => !selected.has(row.id)).map(({id, protocol}) => ({id, protocol}))];
        onChange(next, next.some(item => item.id === modelId) ? modelId : next[0].id);
      }}>{needle ? "选中匹配项" : "全选对话模型"}</button>}
      <button type="button" className="secondary-button" aria-pressed={advanced} onClick={() => setAdvanced(!advanced)}>
        {advanced ? "收起协议" : "调整协议"}
      </button>
    </header>
    <input type="search" maxLength={256} value={query} onChange={e => setQuery(e.target.value)} aria-label="搜索或添加模型" placeholder="搜索或添加模型 ID" />
    <div className="gateway-list">
      {regular.map(line)}
      {other.length > 0 && <details open={!!needle || other.some(row => selected.has(row.id)) || regular.length === 0}>
        <summary>更多模型 · {other.length}</summary>
        <small>未声明协议，勾选后先按 Chat Completions 使用。</small>
        {other.map(line)}
      </details>}
      {tools.length > 0 && <details><summary>工具模型 · {tools.length}</summary>
        <small>不参与对话选模。生图使用「通用生图」技能的独立配置。</small>
        {tools.map(row => <div className="gateway-tool" key={row.id}>{row.id}</div>)}
      </details>}
      {needle && !rows.some(row => row.id === needle) && rows.length < 1000 &&
        <button type="button" className="secondary-button" onClick={() => {
          toggle({ id: needle, protocol: null, toolOnly: false }, "responses");
          setQuery("");
        }}><Plus aria-hidden="true" />添加此 ID</button>}
    </div>
    {enabled.some(item => item.protocol !== "responses") &&
      <small className="preferences-hint">此渠道使用本机协议转换，原生请求透传。切换兼容模式会重启执行核心。</small>}
  </section>;
}
