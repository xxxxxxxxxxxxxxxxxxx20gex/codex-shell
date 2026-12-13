import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DesktopPet, startPet } from "./features/desktopPet/DesktopPet";

const floating = isTauri() && getCurrentWindow().label === "desktop-pet";
void startPet(floating);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {floating ? <DesktopPet floating /> : <App />}
  </React.StrictMode>,
);
