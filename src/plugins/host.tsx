import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, lazy, Suspense, useCallback, useContext, useRef, useState, type ComponentType, type PropsWithChildren } from "react";
import { createPortal } from "react-dom";
import type { PluginEntry, PluginPageProps, ShellPlugin, WidgetSlot } from "./api";
import { PluginBoundary, PluginFailure } from "./PluginBoundary";
import { watchActivity } from "./workspaceActivity";
import "./host.css";

type PageTarget = PluginPageProps & { node: HTMLElement };
type Targets = Partial<Record<WidgetSlot, HTMLElement | null>> & { pages: Map<string, PageTarget> };
const Outlets = createContext<React.Dispatch<React.SetStateAction<Targets>> | null>(null);

export function PluginSlot({ slot }: { slot: WidgetSlot }) {
  const set = useContext(Outlets);
  const ref = useCallback((node: HTMLDivElement | null) => {
    set?.(prev => ({ ...prev, [slot]: node }));
  }, [set, slot]);
  return <div ref={ref} className={`plugin-slot plugin-${slot}`} />;
}

function PageOutlet({ id, active = true, setRetained, onClose, askAgent, renderModelPicker }: PluginPageProps & { id: string }) {
  const set = useContext(Outlets);
  const close = useRef(onClose);
  close.current = onClose;
  const agent = useRef(askAgent);
  agent.current = askAgent;
  const available = !!askAgent;
  const ref = useCallback((node: HTMLDivElement | null) => {
    set?.(prev => {
      const pages = new Map(prev.pages);
      if (node) pages.set(id, { node, active, setRetained, renderModelPicker, onClose: () => close.current(),
        askAgent: available ? request => agent.current!(request) : undefined });
      else pages.delete(id);
      return { ...prev, pages };
    });
  }, [id, set, active, setRetained, available, renderModelPicker]);
  return <div className="plugin-page-outlet" ref={ref} hidden={!active} inert={!active} />;
}

// Commit the loader above its Suspense boundary. Only an error retry or a new mount
// should create another lazy instance, never a normal re-render while loading.
function PluginView<P extends object>({ entry, props }: { entry: PluginEntry<P>; props: P }) {
  const [View] = useState<ComponentType<P>>(() =>
    typeof entry === "object" && "load" in entry ? lazy(entry.load) : entry);
  return <Suspense fallback={null}><View {...props} /></Suspense>;
}

// Each provider owns only its own portals. The application is never its child.
function PluginTree({ plugin, targets }: { plugin: ShellPlugin; targets: Targets }) {
  const { Provider, page, widgets } = plugin;
  const target = targets.pages.get(plugin.id);
  const failedPage = (retry: () => void) => target && createPortal(
    <PluginFailure retry={retry} onClose={target.onClose} />, target.node);
  const views = <>
    {page && target && createPortal(<PluginBoundary fallback={retry => <PluginFailure retry={retry} onClose={target.onClose} />}>
      <PluginView entry={page.Panel} props={{ active: target.active, setRetained: target.setRetained,
        onClose: target.onClose, askAgent: target.askAgent, renderModelPicker: target.renderModelPicker }} />
    </PluginBoundary>, target.node)}
    {(["welcome", "conversationDock"] as const).map(slot => {
      const Widget = widgets?.[slot];
      const node = targets[slot];
      return Widget && node ? createPortal(<PluginBoundary><Widget /></PluginBoundary>, node, slot) : null;
    })}
  </>;
  return <PluginBoundary fallback={failedPage}>
    {Provider ? <Provider subscribe={watchActivity}>{views}</Provider> : views}
  </PluginBoundary>;
}

function MainPlugins({ plugins, children }: PropsWithChildren<{ plugins: readonly ShellPlugin[] }>) {
  const [targets, setTargets] = useState<Targets>(() => ({ pages: new Map() }));
  return <Outlets.Provider value={setTargets}>
    {children}
    {plugins.map(plugin => <PluginTree key={plugin.id} plugin={plugin} targets={targets} />)}
  </Outlets.Provider>;
}

function WindowFailure({ retry }: { retry: () => void }) {
  const [failed, setFailed] = useState(false);
  return <><PluginFailure standalone retry={retry} onClose={() => void getCurrentWindow().close().catch(() => setFailed(true))} />
    {failed && <span role="alert">窗口关闭失败</span>}</>;
}

export function createPluginHost<const P extends readonly ShellPlugin[]>(entries: P) {
  const ids = new Set(["conversation", "skills", "main"]);
  const windows = new Set(["main"]);
  const rejected: string[] = [];
  const valid = (key: string) => /^[a-z][a-z0-9-]*$/.test(key);
  const plugins = entries.filter(({ apiVersion, id, window }) => {
    if (apiVersion !== 1 || !valid(id) || ids.has(id) || (window && (!valid(window.label) || windows.has(window.label)))) {
      rejected.push(id);
      return false;
    }
    ids.add(id);
    if (window) windows.add(window.label);
    return true;
  });

  const pluginPages = plugins.flatMap(({ id, page }) => {
    if (!page) return [];
    const Icon = () => <PluginBoundary><page.Icon aria-hidden="true" /></PluginBoundary>;
    const Panel = (props: PluginPageProps) => <PageOutlet {...props} id={id} />;
    return [{ id: id as P[number]["id"], label: page.label, Icon, Panel }];
  });

  function PluginHost({ label, children }: PropsWithChildren<{ label: string }>) {
    if (label === "main") return <MainPlugins plugins={plugins}>{children}</MainPlugins>;
    const View = plugins.find(plugin => plugin.window?.label === label)?.window?.View;
    return View ? <PluginBoundary key={label} fallback={retry => <WindowFailure retry={retry} />}>
      <PluginView entry={View} props={{}} />
    </PluginBoundary> : null;
  }
  return { PluginHost, pluginPages, rejected };
}
