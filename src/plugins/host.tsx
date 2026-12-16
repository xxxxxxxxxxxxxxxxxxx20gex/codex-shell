import { getCurrentWindow } from "@tauri-apps/api/window";
import { createContext, useCallback, useContext, useRef, useState, type PropsWithChildren } from "react";
import { createPortal } from "react-dom";
import type { PluginPageProps, ShellPlugin, WidgetSlot } from "./api";
import { PluginBoundary, PluginFailure } from "./PluginBoundary";
import { watchActivity } from "./workspaceActivity";
import "./host.css";

type PageTarget = PluginPageProps & { id: string; node: HTMLElement };
type Targets = Partial<Record<WidgetSlot, HTMLElement | null>> & { page?: PageTarget | null };
const Outlets = createContext<React.Dispatch<React.SetStateAction<Targets>> | null>(null);

export function PluginSlot({ slot }: { slot: WidgetSlot }) {
  const set = useContext(Outlets);
  const ref = useCallback((node: HTMLDivElement | null) => {
    set?.(prev => ({ ...prev, [slot]: node }));
  }, [set, slot]);
  return <div ref={ref} className={`plugin-slot plugin-${slot}`} />;
}

function PageOutlet({ id, onClose }: PluginPageProps & { id: string }) {
  const set = useContext(Outlets);
  const close = useRef(onClose);
  close.current = onClose;
  const ref = useCallback((node: HTMLDivElement | null) => {
    set?.(prev => ({ ...prev, page: node && { id, node, onClose: () => close.current() } }));
  }, [id, set]);
  return <div className="plugin-page-outlet" ref={ref} />;
}

// Each provider owns only its own portals. The application is never its child.
function PluginTree({ plugin, targets }: { plugin: ShellPlugin; targets: Targets }) {
  const { Provider, page, widgets } = plugin;
  const target = targets.page?.id === plugin.id ? targets.page : null;
  const failedPage = (retry: () => void) => target && createPortal(
    <PluginFailure retry={retry} onClose={target.onClose} />, target.node);
  const views = <>
    {page && target && createPortal(<PluginBoundary fallback={retry => <PluginFailure retry={retry} onClose={target.onClose} />}>
      <page.Panel onClose={target.onClose} />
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
  const [targets, setTargets] = useState<Targets>({});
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
    return View ? <PluginBoundary key={label} fallback={retry => <WindowFailure retry={retry} />}><View /></PluginBoundary> : null;
  }
  return { PluginHost, pluginPages, rejected };
}
