import type { ExtensionUiStanding, PluginSurfacePresence } from "../../../shared/apiTypes";
import type { AppState } from "../appState";
import { extensionWidgetPanels } from "../components/ExtensionWidgetPage";
import { selectedMachineId } from "../controllers/types";
import { frontedPageShown } from "../frontedPage";
import type { ClientRuntime } from "../runtime/clientRuntime";
import type { GlobalPageContexts } from "./globalPageContexts";
import type { PluginHost } from "./pluginHost";
import type { QualifiedContributionId, QualifiedGlobalPanelContribution, QualifiedWorkspacePanelContribution } from "./types";
import type { WorkspacePageContexts } from "./workspacePageContexts";

type OpenSession = Pick<AppState, "selectedSession" | "status">;

/**
 * What the open session's extensions left standing, only while the status in hand is that
 * session's: a value read for one session never draws under another.
 */
export function openSessionStanding(state: OpenSession): ExtensionUiStanding | undefined {
  const session = state.selectedSession;
  if (session === undefined || state.status?.sessionId !== session.id) return undefined;
  return state.status.extensionUi;
}

/** Which plugin-backed surfaces the open session has, under the same rule as `openSessionStanding`. */
function openSessionSurfaces(state: OpenSession): PluginSurfacePresence | undefined {
  const session = state.selectedSession;
  if (session === undefined || state.status?.sessionId !== session.id) return undefined;
  return state.status.pluginSurfaces;
}

/**
 * The pages plugins offer where the reader is, for any frontend to list and draw. A page is
 * offered when its plugin says it shows (`visible`) and the surface it fronts is not known to be
 * absent from the open session (frontedPage.ts). The open session's extension pages follow the
 * folder's pages. Which page is on screen, and where, stays the frontend's.
 */
export class OfferedPages {
  constructor(
    private readonly client: Pick<ClientRuntime, "state">,
    private readonly host: Pick<PluginHost, "registry">,
    private readonly pages: Pick<WorkspacePageContexts, "page">,
    private readonly globals: Pick<GlobalPageContexts, "page">,
  ) {}

  /** The machine on screen's global pages, visible or not: a frontend draws a chosen one either way. */
  activeGlobal(): QualifiedGlobalPanelContribution[] {
    return this.host.registry.getActiveGlobalPanels(selectedMachineId(this.client.state));
  }

  /** The global pages offered on the machine on screen (docs/design/go-to-scopes.md). */
  global(): QualifiedGlobalPanelContribution[] {
    const context = this.globals.page();
    const surfaces = openSessionSurfaces(this.client.state);
    return this.activeGlobal().filter((panel) => (panel.visible?.(context) ?? true) && frontedPageShown(panel.fronts, surfaces));
  }

  /** The pages offered for the folder on screen; none without a folder. */
  workspace(): QualifiedWorkspacePanelContribution[] {
    const context = this.pages.page();
    if (context === undefined) return [];
    const surfaces = openSessionSurfaces(this.client.state);
    const declared = this.host.registry.getWorkspacePanels().filter((panel) => (panel.visible?.(context) ?? true) && frontedPageShown(panel.fronts, surfaces));
    const fronted = new Set([...declared, ...this.global()].flatMap((panel) => (panel.fronts === undefined ? [] : [panel.fronts])));
    return [...declared, ...extensionWidgetPanels(openSessionStanding(this.client.state)?.widgets, fronted)];
  }

  /** Text-safe badge for a page's line; rich badges stay in list rows. */
  badge(pageId: QualifiedContributionId): string | number | undefined {
    const badge: unknown = this.activeGlobal().some((panel) => panel.id === pageId) ? this.globalBadge(pageId) : this.workspaceBadge(pageId);
    if (typeof badge === "number") return badge;
    return typeof badge === "string" ? badge : undefined;
  }

  private globalBadge(pageId: QualifiedContributionId): unknown {
    return this.host.registry.getGlobalPanels().find((panel) => panel.id === pageId)?.badge?.(this.globals.page());
  }

  private workspaceBadge(pageId: QualifiedContributionId): unknown {
    const badge = this.host.registry.getWorkspacePanels().find((panel) => panel.id === pageId)?.badge;
    const context = badge === undefined ? undefined : this.pages.page();
    return badge === undefined || context === undefined ? undefined : badge(context);
  }
}
