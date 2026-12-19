import { html, nothing, render, type TemplateResult } from "lit";
import type { ConversationPart, DrawingResult, FrontendViews, OfferedAction, OfferedPage } from "../../../plugin-api";
import "../components/ExtensionDialogCard";
import type { ChatPart, ToolExecutionPart } from "../components/shared";
import { WorkspacePanel } from "../components/WorkspacePanel";
import { selectedMachineId } from "../controllers/types";
import { machineSessionKey } from "../machineKeys";
import type { ActionContexts } from "../plugins/actionContexts";
import type { GlobalPageContexts } from "../plugins/globalPageContexts";
import type { OfferedPages } from "../plugins/offeredPages";
import { askPluginOr, reportPluginFailure } from "../plugins/pluginContainment";
import type { PluginHost } from "../plugins/pluginHost";
import type { PluginSessions } from "../plugins/pluginSessions";
import { followingIndex, messageRendererView, toolRendererView, type FollowingIndex } from "../plugins/rendererViews";
import { runPluginAction } from "../plugins/runPluginAction";
import type { QualifiedContributionId } from "../plugins/types";
import type { WorkspacePageContexts } from "../plugins/workspacePageContexts";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { notifyAll } from "../runtime/notifyAll";
import type { FrontendConversations } from "./frontendConversation";

type CustomPart = Extract<ChatPart, { type: "custom" }>;
type Rows = NonNullable<ReturnType<NonNullable<ReturnType<ClientRuntime["conversations"]["current"]>>["snapshot"]>>["messages"];

interface ViewSources {
  readonly client: Pick<ClientRuntime, "state" | "conversations">;
  readonly host: Pick<PluginHost, "registry">;
  readonly sessions: Pick<PluginSessions, "ofRenderer">;
  readonly workspacePages: Pick<WorkspacePageContexts, "page" | "invalidate">;
  readonly globalPages: Pick<GlobalPageContexts, "page">;
  readonly offered: OfferedPages;
  readonly actions: Pick<ActionContexts, "context">;
  readonly conversations: Pick<FrontendConversations, "takesWords" | "offer" | "sendFromRenderer">;
  /** Tell the reader, on the client's notice. */
  readonly say: (words: string) => void;
}

/** A renderer threw: the part is the frontend's to draw, and the frontend is told so. */
const FAILED = Symbol("failed");
const failed = (): typeof FAILED => FAILED;

function isCustomPart(part: ConversationPart): part is ConversationPart & CustomPart {
  return part.type === "custom";
}

function isToolPart(part: ConversationPart): part is ConversationPart & ToolExecutionPart {
  return part.type === "toolExecution";
}

/**
 * What the other plugins draw, placed by a frontend that is not the default app (`FrontendViews`).
 * The host owns the drawing: a page is the same `workspace-panel` element the default frontend
 * shows, fed the same contexts and offered pages, and it reports the page on screen to the
 * registry itself, so `host.shown()`, `page-shown` and `page-hidden` cannot be forgotten by a
 * frontend. A row's part is drawn through the renderer chosen for it, with the view every
 * frontend hands a renderer (plugins/rendererViews.ts). An extension's question is the card the
 * default frontend draws, bound to the visit it was read in. The frontend names elements and
 * never sees a template.
 */
export class FrontendViewHost {
  private readonly changeListeners = new Set<() => void>();
  private readonly pageRequests = new Set<(pageId: QualifiedContributionId) => void>();
  private readonly drawn = new WeakSet<HTMLElement>();
  private shown: { readonly pageId: QualifiedContributionId; readonly panel: WorkspacePanel } | undefined;
  private following: { readonly rows: Rows; readonly index: FollowingIndex } | undefined;
  private queued = false;

  constructor(private readonly sources: ViewSources) {}

  readonly api: FrontendViews = Object.freeze({
    pages: () => this.pages(),
    showPage: (pageId: QualifiedContributionId, element: HTMLElement) => this.showPage(pageId, element),
    shownPage: () => (this.shown?.panel.isConnected === true ? this.shown.pageId : undefined),
    onDidRequestPage: (listener: (pageId: QualifiedContributionId) => void) => {
      const told = (pageId: QualifiedContributionId): void => { listener(pageId); };
      this.pageRequests.add(told);
      return () => { this.pageRequests.delete(told); };
    },
    drawPart: (element: HTMLElement, part: ConversationPart) => this.drawPart(element, part),
    drawDialog: (element: HTMLElement, dialogId: string) => this.drawDialog(element, dialogId),
    drawCode: (language: string, source: string) => this.drawCode(language, source),
    actions: () => this.actions(),
    runAction: (actionId: string) => this.runAction(actionId),
    onDidChange: (listener: () => void) => {
      const told = (): void => { listener(); };
      this.changeListeners.add(told);
      return () => { this.changeListeners.delete(told); };
    },
  });

  /**
   * Something a view depends on changed (the client's state, a plugin's own redraw, the plugins
   * loaded): the page on screen is fed again and the frontend is told once per burst, after the
   * change that caused it has settled.
   */
  changed(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.feed();
      notifyAll(this.changeListeners, undefined, "frontend views");
    });
  }

  /** A plugin asked for a page by id or by a name pages answer to; an address nothing answers is dropped. */
  requestPage(value: string): void {
    const machineId = selectedMachineId(this.sources.client.state);
    const registry = this.sources.host.registry;
    const pageId = registry.resolveWorkspacePanelRouteId(value, machineId) ?? registry.resolveGlobalPanelRouteId(value, machineId);
    if (pageId !== undefined) notifyAll(this.pageRequests, pageId, "frontend page request");
  }

  /** The work on screen settled: the page on screen reads again what it shows. */
  refreshShownPage(): void {
    if (this.shown !== undefined) void this.sources.workspacePages.invalidate(this.shown.pageId);
  }

  private pages(): readonly OfferedPage[] {
    const { offered } = this.sources;
    const page = (scope: OfferedPage["scope"]) => (panel: { readonly id: QualifiedContributionId; readonly title: string }): OfferedPage => {
      const badge = offered.badge(panel.id);
      return Object.freeze({ id: panel.id, title: panel.title, scope, ...(badge === undefined || badge === "" ? {} : { badge }) });
    };
    return Object.freeze([...offered.workspace().map(page("workspace")), ...offered.global().map(page("global"))]);
  }

  private showPage(pageId: QualifiedContributionId, element: HTMLElement): () => void {
    this.closePage();
    if (!this.offers(pageId)) return () => undefined;
    const panel = new WorkspacePanel();
    panel.emptyState = { kind: "unknown" };
    panel.onShownPageChange = (page) => {
      if (this.draws(panel) && this.sources.host.registry.showPage(page)) this.feed();
    };
    this.shown = { pageId, panel };
    this.feed();
    if (!this.draws(panel)) return () => undefined;
    element.replaceChildren(panel);
    return () => { if (this.draws(panel)) this.closePage(); };
  }

  /** Whether this panel is still the page on screen: feeding it can end it, when its plugin stops offering it between two asks. */
  private draws(panel: WorkspacePanel): boolean {
    return this.shown?.panel === panel;
  }

  private offers(pageId: QualifiedContributionId): boolean {
    const { offered } = this.sources;
    return offered.workspace().some((panel) => panel.id === pageId) || offered.activeGlobal().some((panel) => panel.id === pageId);
  }

  /** The page on screen is given what the default frontend gives it on each draw; a page no longer offered is closed. */
  private feed(): void {
    const shown = this.shown;
    if (shown === undefined) return;
    if (!this.offers(shown.pageId)) {
      this.closePage();
      return;
    }
    const { client, offered, workspacePages, globalPages } = this.sources;
    const { panel } = shown;
    panel.workspace = client.state.selectedWorkspace;
    panel.panelContext = workspacePages.page();
    panel.tool = shown.pageId;
    panel.panels = offered.workspace().filter((candidate) => candidate.id === shown.pageId);
    panel.globalPanels = offered.activeGlobal();
    panel.globalContext = globalPages.page();
  }

  private closePage(): void {
    const shown = this.shown;
    if (shown === undefined) return;
    this.shown = undefined;
    shown.panel.remove();
    this.sources.host.registry.showPage(undefined);
  }

  private drawPart(element: HTMLElement, part: ConversationPart): DrawingResult {
    const template = this.partTemplate(part);
    if (template === undefined) return this.leave(element, "none");
    if (template === FAILED) return this.leave(element, "failed");
    return this.draw(element, template);
  }

  /**
   * A question is drawn by the card PI WEB's own frontend draws it with, and answered through the
   * visit it was read in: an answer given late cannot reach the conversation that came on screen
   * after. The card keeps a half-given answer under the session's key, as it does there.
   */
  private drawDialog(element: HTMLElement, dialogId: string): DrawingResult {
    const handle = this.sources.client.conversations.current();
    const snapshot = handle?.snapshot();
    const dialog = snapshot?.pendingDialogs.find((candidate) => candidate.dialogId === dialogId);
    if (handle === undefined || snapshot === undefined || dialog === undefined) return this.leave(element, "none");
    return this.draw(element, html`<extension-dialog-card
      .dialog=${dialog}
      .onAnswer=${handle.answer}
      .onCancel=${handle.cancel}
      .onKey=${handle.key}
      .onLine=${handle.line}
      .onWidth=${handle.resize}
      .draftSessionId=${machineSessionKey(snapshot.machineId, snapshot.sessionId)}
    ></extension-dialog-card>`);
  }

  private draw(element: HTMLElement, template: TemplateResult): DrawingResult {
    render(template, element);
    this.drawn.add(element);
    return "drawn";
  }

  /** Nothing of the host's stays in an element it does not draw in now. */
  private leave(element: HTMLElement, result: "none" | "failed"): DrawingResult {
    if (this.drawn.has(element)) render(nothing, element);
    this.drawn.delete(element);
    return result;
  }

  private partTemplate(part: ConversationPart): TemplateResult | typeof FAILED | undefined {
    const { client, host, sessions, conversations } = this.sources;
    const handle = client.conversations.current();
    const snapshot = handle?.snapshot();
    if (handle === undefined || snapshot === undefined) return undefined;
    const streaming = snapshot.status?.isStreaming === true;
    const sessionOf = (renderer: { readonly pluginId: string; readonly sourcePluginId?: string | undefined }) => client.conversations.current() === handle ? sessions.ofRenderer(renderer.sourcePluginId ?? renderer.pluginId, renderer) : undefined;
    if (isCustomPart(part)) {
      const renderer = host.registry.findMessageRenderer(part.tag, snapshot.machineId);
      if (renderer === undefined) return undefined;
      const scope = { machineId: snapshot.machineId, sessionId: snapshot.sessionId };
      return askPluginOr(renderer, "render", "the frontend draws the row itself", () => renderer.render(messageRendererView(part, {
        sessionId: snapshot.sessionId,
        streaming,
        following: this.followingOf(snapshot.messages),
        session: sessionOf(renderer),
        insertIntoComposer: conversations.takesWords() ? (text: string) => { conversations.offer(scope, text, "insert"); } : undefined,
        sendMessage: (text: string) => conversations.sendFromRenderer(handle, text),
      })), failed);
    }
    if (isToolPart(part)) {
      const renderer = host.registry.findToolRenderer(part.toolName, snapshot.machineId);
      if (renderer === undefined) return undefined;
      return askPluginOr(renderer, "render", "the frontend draws the row itself", () => renderer.render(toolRendererView(part, { streaming, session: sessionOf(renderer) })), failed);
    }
    return undefined;
  }

  private followingOf(rows: Rows): FollowingIndex {
    if (this.following?.rows !== rows) this.following = { rows, index: followingIndex(rows) };
    return this.following.index;
  }

  private drawCode(language: string, source: string): Promise<Node> | undefined {
    const renderer = this.sources.host.registry.findCodeFenceRenderer(language, selectedMachineId(this.sources.client.state));
    if (renderer === undefined) return undefined;
    return Promise.resolve().then(() => renderer.render(source)).catch((error: unknown) => {
      reportPluginFailure(renderer, renderer.id, "render", "the plain code block stays", error);
      throw error;
    });
  }

  private actions(): readonly OfferedAction[] {
    return Object.freeze(this.sources.host.registry.getActions(this.sources.actions.context()).map((action): OfferedAction => Object.freeze({
      id: action.id,
      title: action.title,
      ...(action.description === undefined ? {} : { description: action.description }),
      ...(action.group === undefined ? {} : { group: action.group }),
      ...(action.shortcut === undefined ? {} : { shortcut: action.shortcut }),
      enabled: action.enabled !== false,
      ...(action.disabledReason === undefined ? {} : { disabledReason: action.disabledReason }),
    })));
  }

  private async runAction(actionId: string): Promise<void> {
    const action = this.sources.host.registry.getActions(this.sources.actions.context()).find((candidate) => candidate.id === actionId);
    if (action === undefined || action.enabled === false) return;
    await runPluginAction(action, this.sources.say);
  }
}
