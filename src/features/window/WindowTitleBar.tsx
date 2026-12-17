import { useEffect, useState, type ReactNode } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { ProductMark } from "../../shared/ProductMark";
import "./WindowTitleBar.css";

function isTauri() {
  return "__TAURI_INTERNALS__" in window;
}

export function WindowTitleBar({ children }: { children?: ReactNode }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    const appWindow = getCurrentWindow();
    let active = true;
    let dispose: (() => void) | undefined;
    const updateMaximized = () => {
      void appWindow.isMaximized().then((value) => {
        if (active) setMaximized(value);
      }).catch(() => undefined);
    };
    updateMaximized();
    void appWindow.onResized(updateMaximized).then((unlisten) => {
      if (active) dispose = unlisten;
      else unlisten();
    });
    return () => {
      active = false;
      dispose?.();
    };
  }, []);

  function run(action: "minimize" | "toggle" | "close" | "quit") {
    if (!isTauri()) return;
    const appWindow = getCurrentWindow();
    if (action === "minimize") void appWindow.minimize().catch(() => undefined);
    else if (action === "toggle") void invoke("toggle_window_maximized").then(() => appWindow.isMaximized()).then(setMaximized).catch((error: unknown) => console.error("切换窗口大小失败", error));
    else if (action === "quit") void invoke("quit_application").catch((error: unknown) => console.error("退出失败", error));
    else void appWindow.close().catch((error: unknown) => console.error("收起窗口失败", error));
  }

  return (
    <header className="window-titlebar">
      <div className="window-title" data-tauri-drag-region onDoubleClick={() => run("toggle")}>
        <ProductMark className="window-title-mark" />
        <span data-tauri-drag-region>栖舟</span>
      </div>
      {children}
      <div className="window-controls">
        <button type="button" onClick={() => run("minimize")} aria-label="最小化窗口" title="最小化"><Minus aria-hidden="true" /></button>
        <button type="button" onClick={() => run("toggle")} aria-label={maximized ? "还原窗口" : "最大化窗口"} title={maximized ? "还原" : "最大化"}>{maximized ? <Copy aria-hidden="true" /> : <Square aria-hidden="true" />}</button>
        <button type="button" className="window-close" onClick={(event) => run(event.shiftKey ? "quit" : "close")} aria-label="收起到后台，按住 Shift 点击退出栖舟" title="收起到后台（按住 Shift 点击退出栖舟）"><X aria-hidden="true" /></button>
      </div>
    </header>
  );
}
