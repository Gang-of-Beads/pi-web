import type { WorkspaceHost } from "./types";

/** A frontend's whole-canvas mode for the page on screen: answered together, or not at all. */
export interface PageCanvas {
  /** Whether the page on screen holds the whole canvas now. */
  holds(): boolean;
  /** Whether the window can show a page on the whole canvas. */
  available(): boolean;
  /** The page on screen asks for the whole canvas, or gives it back. */
  set(held: boolean): void;
}

/** What a page asks of the frontend it is drawn in. */
export interface PageHostPorts {
  /** A page said what it draws changed: draw it again. Every built-in page redraws through this after its own reads, so a frontend that draws pages answers it. */
  requestRender(): void;
  /** Without it no page is offered the whole canvas, and none holds it. */
  canvas?: PageCanvas;
  /** A page changed the machine, project or workspaces on disk: read again what the frontend shows of them. Without it a page is handed no such ask. */
  refreshAppData?(): void | Promise<void>;
}

/** What every page is handed of the frontend (`WorkspaceHost`). Each member answers only while `visit` lasts. */
export function pageHost(visit: AbortSignal | undefined, ports: PageHostPorts): WorkspaceHost {
  const live = (): boolean => visit?.aborted !== true;
  return {
    ...(visit === undefined ? {} : { visit }),
    requestRender: () => { if (live()) ports.requestRender(); },
    workspacePanelFullscreen: () => live() && ports.canvas?.holds() === true,
    workspacePanelFullscreenAvailable: () => live() && ports.canvas?.available() === true,
    setWorkspacePanelFullscreen: (fullscreen) => { if (live()) ports.canvas?.set(fullscreen); },
    ...(ports.refreshAppData === undefined ? {} : { refreshAppData: () => (live() ? ports.refreshAppData?.() : undefined) }),
  };
}
