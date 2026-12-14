export type ResizablePanel = "sidebar" | "inspector";
export type InspectorView = "home" | "files" | "chat";

export const DEFAULT_SIDEBAR_WIDTH = 248;
export const DEFAULT_INSPECTOR_WIDTH = 288;
const FILE_INSPECTOR_WIDTH = 400;
const THREE_PANEL_BREAKPOINT = 1180;

const MIN_CONVERSATION_WIDTH = 440;
export const PANEL_LIMITS: Record<ResizablePanel, { minimum: number; maximum: number }> = {
  sidebar: { minimum: 200, maximum: 420 },
  inspector: { minimum: 240, maximum: 760 },
};

interface WorkspaceBounds {
  left: number;
  right: number;
  width: number;
}

export function defaultInspectorWidth(view: InspectorView) {
  return view === "files" ? FILE_INSPECTOR_WIDTH : DEFAULT_INSPECTOR_WIDTH;
}

export function resizedPanelWidth(
  panel: ResizablePanel,
  pointerX: number,
  bounds: WorkspaceBounds,
  oppositePanelWidth: number,
) {
  const limits = PANEL_LIMITS[panel];
  const desiredWidth = panel === "sidebar" ? pointerX - bounds.left : bounds.right - pointerX;
  const availableMaximum = Math.min(
    limits.maximum,
    bounds.width - (bounds.width >= THREE_PANEL_BREAKPOINT ? oppositePanelWidth : 0) - MIN_CONVERSATION_WIDTH,
  );
  return Math.min(
    Math.max(desiredWidth, limits.minimum),
    Math.max(limits.minimum, availableMaximum),
  );
}
