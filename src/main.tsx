import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css";
import "./styles/tokens.css";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PluginHost } from "./plugins/registry";

const label = isTauri() ? getCurrentWindow().label : "main";
const App = React.lazy(() => import("./App"));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PluginHost label={label}>
      <React.Suspense fallback={null}><App /></React.Suspense>
    </PluginHost>
  </React.StrictMode>,
);
