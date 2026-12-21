import type { FrontendHost, FrontendNotice, FrontendNotices } from "../../../plugin-api";
import { configApi, effectiveWorkspaceUploadFolder } from "../api";
import { observeTransportRecovery } from "../api/transportHealth";
import type { AppState } from "../appState";
import { selectedMachineId } from "../controllers/types";
import { clearErrorPatch, NOTICE_ON_ROW, noticePatch, noticeScope } from "../errorNotice";
import { noticeForReader, RetiredBy } from "../notice";
import { ActionContexts } from "../plugins/actionContexts";
import { GlobalPageContexts } from "../plugins/globalPageContexts";
import { OfferedPages } from "../plugins/offeredPages";
import { PluginHost, pluginClientPorts } from "../plugins/pluginHost";
import { PluginSessions } from "../plugins/pluginSessions";
import { runPluginAction } from "../plugins/runPluginAction";
import type { PluginContributionKind, PluginPromptEditor, QualifiedContributionId, QualifiedFrontendContribution } from "../plugins/types";
import { WorkspacePageContexts } from "../plugins/workspacePageContexts";
import { workspaceTargetKey } from "../runtime/workspaceVisits";
import { ActiveTerminals } from "../runtime/activeTerminals";
import { ClientRuntime } from "../runtime/clientRuntime";
import { notifyAll } from "../runtime/notifyAll";
import { PiWebStatusWatch } from "../runtime/piWebStatusWatch";
import { sessionWorkSettled } from "../sessionWorkSettled";
import { refreshOnReturn, workspaceChangeVerdict, type WorkspaceScope } from "../workspaceChange";
import { FrontendConversations } from "./frontendConversation";
import { FrontendPlaces } from "./frontendPlace";
import { FrontendViewHost } from "./frontendViews";
import { PluginDialogLayer } from "./pluginDialogLayer";

/** The folder on screen with the machine it is reached at, or undefined: another key is another folder, with other shells. */
function folderOnScreen(state: AppState): string | undefined {
  return state.selectedWorkspace === undefined ? undefined : workspaceTargetKey(state, state.selectedWorkspace);
}

/**
 * The kinds of contribution a frontend from a plugin is handed through `FrontendViews`: pages, the
 * plugins' actions and what draws a row or a block of code. No other kind is shown or offered on
 * such a page, which is what `PluginActivationContext.presents` tells its plugin; the theme the
 * reader chose is painted all the same (`Appearance`), only its picker is missing.
 */
const HANDED_KINDS: ReadonlySet<PluginContributionKind> = new Set<PluginContributionKind>(["workspacePanels", "globalPanels", "actions", "messageRenderers", "toolRenderers", "codeFenceRenderers"]);

/** What became of handing the page to a frontend: it mounted, no loaded plugin brings it, or it broke while starting. */
export type FrontendStart =
  | { readonly kind: "mounted" }
  | { readonly kind: "missing" }
  | { readonly kind: "failed"; readonly detail: string };

interface FrontendPagePorts {
  /** The frontend asked for PI WEB's own frontend; `forget` also drops this browser's choice. */
  useDefaultFrontend(options: { readonly forget: boolean }): void;
  /** The plugin that brought the frontend on screen is no longer loaded, so the frontend's activation has ended under it. */
  frontendGone(title: string): void;
}

/**
 * A page drawn by a frontend from a plugin (docs/design/frontend-plugin-host.md, "The second owner
 * is a frontend from a plugin"): the one client, the one plugin host and the contexts plugins are
 * handed, owned here instead of by the default app, with the frontend's public host on top.
 *
 * It answers the ports the same for every such frontend. What a frontend decides (which page is on
 * screen, where the reader writes) reaches it through the public host's events; what no frontend
 * was asked (the rename and remove dialogs of a machine, the canvas, the default composer) stays
 * unanswered, and the client and the plugin host do what they document for an absent port. Plugin
 * dialogs are drawn by this page's own layer.
 */
export class FrontendPage {
  private readonly lifetime = new AbortController();
  private readonly noticeListeners = new Set<(notice: FrontendNotice | undefined) => void>();
  private notice: FrontendNotice | undefined;
  private workspaceChangedWhileHidden: WorkspaceScope | undefined;
  private found: QualifiedFrontendContribution | undefined;
  /** Where an upload goes in a folder whose machine resolved no place for it: this PI WEB's configured default, the built-in one until it is read. */
  private uploadFolder = effectiveWorkspaceUploadFolder(undefined);
  /** False while the members below are still being built: a change the client reports then has no reader yet. */
  private composed = false;

  private readonly client: ClientRuntime = new ClientRuntime({
    ...pluginClientPorts(() => this.host),
    changed: () => { this.changed(); },
    visible: () => this.container.ownerDocument.visibilityState === "visible",
    opensPreferredSession: () => false,
    returnWords: (scope, words) => { this.conversations.returned(scope, words); },
    returnQueuedToComposer: (scope, messages, lines) => this.conversations.returnQueued(scope, messages, lines),
    replacePromptEditorText: ({ machineId, sessionId, text, mode }) => {
      this.conversations.offer({ machineId, sessionId }, text, mode === "paste" ? "insert" : "replace");
      return Promise.resolve();
    },
    activityChanged: (previous, next) => {
      if (!sessionWorkSettled(previous, next)) return;
      this.views.refreshShownPage();
      this.host.workSettled();
    },
    workspaceChanged: (previous, next) => {
      if (folderOnScreen(previous) === folderOnScreen(next)) return;
      this.terminals.clear();
      this.client.setState({ activeTerminalCount: 0 });
      if (next.selectedWorkspace !== undefined) void this.terminals.refresh(next.selectedWorkspace);
    },
    machineEntered: () => {
      this.terminals.clear();
      this.client.setState({ piWebStatus: undefined });
      this.status.schedule();
      void this.host.loadPluginsForSelectedMachine();
    },
    realtimeFirstOpen: () => {
      const workspace = this.client.state.selectedWorkspace;
      if (workspace !== undefined) void this.terminals.refresh(workspace);
    },
    rereadAnnounced: (machineId) => {
      this.host.followPluginChanges(machineId);
      const workspace = machineId === selectedMachineId(this.client.state) ? this.client.state.selectedWorkspace : undefined;
      if (workspace === undefined) return [];
      this.workspaceChanged(machineId, workspace.path);
      return [this.terminals.refresh(workspace)];
    },
    machineKeepsChanged: (machineId, event) => { if (event.type === "plugins.changed") this.host.followPluginChanges(machineId); },
    workspaceEvent: (machineId, event) => {
      if (event.type === "workspace.changed") this.workspaceChanged(machineId, event.cwd);
      else if (this.terminals.note(event)) this.terminals.publish();
    },
  });

  private readonly terminals = new ActiveTerminals(this.client);
  private readonly status = new PiWebStatusWatch(this.client);
  private readonly dialogs: PluginDialogLayer;
  private readonly host: PluginHost;
  private readonly sessions: PluginSessions;
  private readonly workspacePages: WorkspacePageContexts;
  private readonly globalPages: GlobalPageContexts;
  private readonly conversations: FrontendConversations;
  private readonly places: FrontendPlaces;
  private readonly actions: ActionContexts;
  private readonly views: FrontendViewHost;

  constructor(private readonly container: HTMLElement, private readonly ports: FrontendPagePorts) {
    this.dialogs = new PluginDialogLayer(container.ownerDocument.body);
    this.conversations = new FrontendConversations(this.client);
    this.places = new FrontendPlaces(this.client);
    this.host = new PluginHost(this.client, {
      pluginsChanged: () => {
        this.views.changed();
        this.leaveWhenFrontendGone();
      },
      failuresChanged: () => { this.views.changed(); },
      dialogs: this.dialogs,
      openPage: (pageId) => { this.views.requestPage(pageId); },
      presents: (kind) => HANDED_KINDS.has(kind),
      rereadConfig: () => this.readConfig(),
      management: { addMachine: () => this.addMachine() },
      readPiWebStatus: (machineId, options) => this.status.controller.read(machineId, options),
      updateStarted: (machineId) => { this.status.updateStarted(machineId); },
    });
    this.sessions = new PluginSessions(this.client, this.host.registry);
    const redraw = {
      requestRender: () => { this.views.changed(); },
      refreshAppData: async () => { await Promise.all([this.client.workspaces.refreshSelectedProjectTopology(), this.readConfig()]); },
    };
    const prompt = (): PluginPromptEditor => this.conversations.prompt;
    this.workspacePages = new WorkspacePageContexts(this.client, this.host, this.sessions, { ...redraw, prompt, uploadFolderFallback: () => this.uploadFolder });
    const checkForPiWebUpdates = (): Promise<void> => this.status.controller.checkForUpdates();
    this.globalPages = new GlobalPageContexts(this.client, this.host, { ...redraw, checkForPiWebUpdates });
    this.actions = new ActionContexts(this.client, this.host, this.workspacePages, { checkForPiWebUpdates, prompt });
    this.views = new FrontendViewHost({
      client: this.client,
      host: this.host,
      sessions: this.sessions,
      workspacePages: this.workspacePages,
      globalPages: this.globalPages,
      offered: new OfferedPages(this.client, this.host, this.workspacePages, this.globalPages),
      actions: this.actions,
      conversations: this.conversations,
      say: this.say,
    });
    this.composed = true;
  }

  /**
   * Start the client, load the plugins this server serves, and hand the page to the frontend they
   * bring under `frontendId`. Resolves once the frontend has mounted, or says why it has not; the
   * caller bounds the wait and decides what follows.
   */
  async start(frontendId: QualifiedContributionId): Promise<FrontendStart> {
    const document = this.container.ownerDocument;
    this.client.realtime.watchPhase(() => {
      this.changed();
      this.host.connectionChanged();
    });
    observeTransportRecovery((machineId) => { this.transportRecovered(machineId); });
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("focus", this.onFocus);
    window.addEventListener("online", this.onOnline);
    window.addEventListener("pagehide", this.onPageHide);
    this.host.appearance.start();
    this.client.start();
    this.status.start();
    void this.client.machines.loadMachines().then(() => this.client.projects.loadProjects()).finally(() => { this.status.schedule(); });
    void this.readConfig();
    await this.host.ensureGatewayPluginsLoaded();
    const frontend = this.host.registry.findFrontend(frontendId);
    if (frontend === undefined) return { kind: "missing" };
    this.found = frontend;
    return this.mount(frontend);
  }

  /** What this page takes from PI WEB's configuration: where uploads go, and the theme its browsers share. A read that fails keeps what it had. */
  private async readConfig(): Promise<void> {
    const adoptSharedTheme = this.host.appearance.configRead();
    try {
      const config = (await configApi.config()).effectiveConfig;
      this.uploadFolder = effectiveWorkspaceUploadFolder(config);
      adoptSharedTheme(config.theme);
    } catch (error) {
      console.warn("Failed to load PI WEB config", error);
    }
  }

  /**
   * A plugin turned off while its frontend has the page takes its subscriptions and dialogs with
   * it. The page is handed back then, rather than left to a frontend that hears nothing any more.
   */
  private leaveWhenFrontendGone(): void {
    const running = this.found;
    if (running !== undefined && this.host.registry.findFrontend(running.id) !== running) this.ports.frontendGone(running.title);
  }

  /** The name of the frontend `start` found, for a caller that stops waiting for it to mount. */
  foundTitle(): string | undefined {
    return this.found?.title;
  }

  /**
   * The page is about to be loaded again with PI WEB's own frontend: the frontend's signal ends first.
   * Nothing else is torn down, since the load that follows replaces the whole page.
   */
  end(): void {
    this.lifetime.abort();
  }

  private async mount(frontend: QualifiedFrontendContribution): Promise<FrontendStart> {
    try {
      await frontend.mount(this.publicHost());
      return { kind: "mounted" };
    } catch (error) {
      console.error(`Frontend ${frontend.id} failed while mounting`, error);
      return { kind: "failed", detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private publicHost(): FrontendHost {
    const notices: FrontendNotices = Object.freeze({
      read: () => this.readNotice(),
      onDidChange: (listener: (notice: FrontendNotice | undefined) => void) => {
        const told = (notice: FrontendNotice | undefined): void => { listener(notice); };
        this.noticeListeners.add(told);
        return () => { this.noticeListeners.delete(told); };
      },
      dismiss: () => { this.client.setState(clearErrorPatch()); },
    });
    return Object.freeze({
      apiVersion: 1 as const,
      container: this.container,
      signal: this.lifetime.signal,
      place: this.places.api,
      conversation: this.conversations.api,
      views: this.views.api,
      notices,
      useDefaultFrontend: (options?: { readonly forget?: boolean }) => { this.ports.useDefaultFrontend({ forget: options?.forget === true }); },
    });
  }

  /**
   * A plugin asked for the add-machine dialog: the one a plugin registered as `add-machine` opens,
   * on this page's dialog layer. False when no loaded plugin provides one.
   */
  private addMachine(): boolean {
    const action = this.host.registry.getReservedAction(this.actions.context(), "add-machine");
    if (action === undefined) return false;
    void runPluginAction(action, this.say);
    return true;
  }

  private readonly say = (words: string): void => {
    this.client.setState(noticePatch(noticeForReader(words)));
  };

  /** The client's state changed: each reader hears it only when what it reads is another value. */
  private changed(): void {
    if (!this.composed) return;
    this.places.changed();
    const before = this.notice;
    const notice = this.readNotice();
    if (notice !== before) notifyAll(this.noticeListeners, notice, "frontend notice");
    this.views.changed();
  }

  /**
   * The client keeps one notice with the machine and session it speaks of (errorNotice.ts): one
   * about another machine or another conversation than the one on screen is not shown here.
   */
  private readNotice(): FrontendNotice | undefined {
    const state = this.client.state;
    const shown = state.error !== "" && NOTICE_ON_ROW[noticeScope(state, { machineId: selectedMachineId(state), sessionId: state.selectedSession?.id })];
    if (!shown) this.notice = undefined;
    else if (this.notice?.text !== state.error || this.notice.tone !== state.noticeTone) this.notice = Object.freeze({ text: state.error, tone: state.noticeTone });
    return this.notice;
  }

  /** A complaint about the link is withdrawn by the exchange that disproves it, for the machine it spoke of. */
  private transportRecovered(machineId: string | undefined): void {
    const state = this.client.state;
    if (state.error === "" || state.errorRetiredBy !== RetiredBy.reply) return;
    if (state.errorMachineId === "page" || state.errorMachineId === machineId) this.client.setState(clearErrorPatch());
  }

  /** The folder on screen changed on disk: its pages read again now, or when the page is looked at again. */
  private workspaceChanged(machineId: string, cwd: string): void {
    const verdict = workspaceChangeVerdict({
      eventMachineId: machineId,
      eventCwd: cwd,
      selectedMachineId: selectedMachineId(this.client.state),
      selectedWorkspacePath: this.client.state.selectedWorkspace?.path,
      visible: this.container.ownerDocument.visibilityState === "visible",
    });
    if (verdict.kind === "refresh") void this.workspacePages.invalidate();
    if (verdict.kind === "defer") this.workspaceChangedWhileHidden = verdict.scope;
  }

  /**
   * The page is in view again. A socket a proxy dropped while it was hidden stays open and silent,
   * so the client checks its sockets, asks for what it missed and confirms what it sent; plugins
   * that did not load are tried again, and a folder that changed meanwhile is read.
   */
  private readonly onVisibilityChange = (): void => {
    if (this.container.ownerDocument.visibilityState !== "visible") return;
    this.client.shown();
    this.client.checkLiveness();
    this.host.wake();
    this.status.schedule();
    void Promise.all([this.client.sessions.catchUp(), this.client.sessions.verifyUnansweredSends()]).catch((error: unknown) => { console.warn("Failed to catch up after the page came back", error); });
    const deferred = this.workspaceChangedWhileHidden;
    this.workspaceChangedWhileHidden = undefined;
    if (refreshOnReturn(deferred, { selectedMachineId: selectedMachineId(this.client.state), selectedWorkspacePath: this.client.state.selectedWorkspace?.path })) void this.workspacePages.invalidate();
  };

  private readonly onFocus = (): void => {
    this.client.checkLiveness();
  };

  private readonly onOnline = (): void => {
    this.host.wake();
    this.client.online();
  };

  /** A page going away cuts its reachability checks off; let go first, their failure is not remembered as the machines' (machineProbeController.ts). */
  private readonly onPageHide = (): void => {
    this.client.machineProbes.pageHidden();
  };
}
