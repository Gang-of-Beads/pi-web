import type { SessionUiEvent } from "../../../shared/apiTypes";
import type { FleetMachine, FleetMachinesSnapshot, SessionRunOutcome } from "../../../shared/pluginApiTypes";
import { sessionsApi, type Machine, type MachineHealth, type SessionInfo, type TerminalUiEvent } from "../api";
import { HttpError } from "../api/http";
import { busResourceUrl } from "../api/urls";
import { initialAppState, type AppState } from "../appState";
import { AuthController } from "../controllers/authController";
import { MachineController } from "../controllers/machineController";
import { MachineProbeController } from "../controllers/machineProbeController";
import { MachineStatusController } from "../controllers/machineStatusController";
import { ProjectController } from "../controllers/projectController";
import { SessionBoardController } from "../controllers/sessionBoardController";
import { SessionController, type SelectedSessionReady, type SessionControllerDependencies } from "../controllers/sessionController";
import { SessionStorageSessionSelectionMemory } from "../controllers/sessionSelection";
import { TrailingRefreshCoordinator } from "../controllers/trailingRefreshCoordinator";
import { selectedMachineId, type UpdateUrl } from "../controllers/types";
import { WorkspaceController } from "../controllers/workspaceController";
import { SessionStorageWorkspaceSelectionMemory } from "../controllers/workspaceSelection";
import { machineRoutes } from "../machineRoutes";
import { NavigationIntents } from "../navigationIntent";
import { messageStatusUnanswered } from "../sendVerification";
import { RealtimeSocket, type BrowserRealtimeEvent } from "../sessionSocket";
import type { SocketPhase } from "../socketAnchoredRead";
import { browserBoardMemory } from "../sync/boardMemory";
import { boardEventOf, boardSessionsOf } from "../sync/sessionBoard";
import { oneRowPerIdentity } from "../transcriptInvariant";
import { ConversationSelection } from "./conversationSelection";
import { SessionPins } from "./sessionPins";
import type { MachinePins } from "../api/clients";
import { SessionUnreadController } from "../sessionUnread";
import { ChatTranscriptStore, type ReadFence } from "../chatTranscriptStore";
import type { RestoreWords } from "./conversationDelivery";
import { FleetDirectory, type FleetRoster } from "./fleetDirectory";
import { SessionBusHost } from "./sessionBusHost";
import { SessionOpener } from "./sessionOpener";
import { SessionRunWatch } from "./sessionRunWatch";
import { WorkspaceVisits } from "./workspaceVisits";

/**
 * How often an open tab checks that its sockets are still alive.
 *
 * A socket dropped by a proxy, a NAT table, or a tunnel that blinked stays
 * OPEN in the browser and fires no close event, so nothing arrives and nothing
 * complains: the page simply stops updating until it is reloaded. Resuming the
 * tab already triggers this check, which left the case nobody thought about -
 * the tab that never went away. The check itself is a comparison against the
 * last frame's timestamp; the socket's own 50s staleness window decides.
 *
 * Surface backed up: every socket's liveness - the check that turns a dead
 * but OPEN connection into the reconnect that refetches state.
 */
const SOCKET_LIVENESS_CHECK_MS = 5_000;

/** Announcements the client hears but does not own. What a machine keeps for the reader, on any machine: its pins, its unread set, its plugins. */
type MachineKeepsEvent = Extract<BrowserRealtimeEvent, { type: "pins.changed" | "plugins.changed" | "sessions.unread" }>;
/** And what the selected machine says of a workspace: its files changed, or one of its terminals did. */
type WorkspaceEvent = Extract<BrowserRealtimeEvent, { type: "workspace.changed" }> | TerminalUiEvent;

function isMachineKeepsEvent(event: BrowserRealtimeEvent): event is MachineKeepsEvent {
  return event.type === "pins.changed" || event.type === "plugins.changed" || event.type === "sessions.unread";
}

function isWorkspaceEvent(event: BrowserRealtimeEvent): event is WorkspaceEvent {
  return event.type === "workspace.changed" || event.type === "terminal.created" || event.type === "terminal.exited" || event.type === "terminal.closed";
}

/**
 * What the client asks of whoever composes it: the default app, another frontend's bootstrap, or a
 * caller with no interface at all. Every member is optional; an owner answers what it has, and the
 * client does its own part either way.
 *
 * The notifications are called at fixed places in the client's own work, in the order listed, so an
 * owner that layers lists, unread marks, plugins or terminals on top sees each change exactly once
 * and after the client's services already reflect it.
 */
export interface ClientPorts extends Pick<SessionControllerDependencies, "replacePromptEditorText" | "returnQueuedToComposer" | "urlSessionId"> {
  /** Something a reader may be looking at changed: the state, a pending open, a reachability answer, a channel's value. Draw again. */
  changed?(): void;
  readFence?: ReadFence;
  unreadChanged?(machineId: string): void;
  readPins?: (machineId: string) => Promise<MachinePins>;
  pinsChanged?(machineId: string, pins: MachinePins | undefined): void;
  /** Whether the page is in view; a hidden page leaves its sockets alone until it returns. Omitted, the page counts as always in view and its sockets are asked while hidden too. */
  visible?(): boolean;
  /** With `urlSessionId`, for an owner that names the open session in an address; omitted, a late placement corrects no address because there is none. */
  updateUrl?: UpdateUrl;
  /**
   * Words of this device that will not be sent go back to their session's draft. An owner that lets
   * the reader write answers this: omitted, the words of a withdrawn or refused message are kept
   * nowhere, while its row still says they went back.
   */
  returnWords?: RestoreWords & NonNullable<SessionControllerDependencies["returnToComposer"]>;
  /** The session on screen has its transcript and status: an owner that restores a scroll position or a focus does it now. */
  selectedSessionReady?(selection: SelectedSessionReady): void;
  /** A sign-in dialog is about to open: an owner whose dialogs take a history entry pushes it. Omitted, nothing is pushed, and an owner that draws no sign-in dialog shows none. */
  noteDialogOpening?(): void;
  /** Whether choosing a workspace also opens its preferred session; a layout that shows one column at a time says no. */
  opensPreferredSession?(): boolean;
  /** The projects of a machine were listed again. */
  projectsListingChanged?(): void;
  /** How this owner moves to a machine, shows the session it opened and records it (runtime/sessionOpener.ts). Without `move` the client selects the machine itself. */
  opening?: {
    move?(machineId: string): Promise<boolean>;
    present?(session: SessionInfo): void;
    recordSelection?(): void;
    reconcileMove?(): void;
  };

  streamFrame?(machineId: string, event: SessionUiEvent): void;
  machineFrame?(machineId: string, event: BrowserRealtimeEvent): void;
  runStarted?(machineId: string, sessionId: string): void;
  runEnded?(machineId: string, sessionId: string, outcome: SessionRunOutcome): void;
  fleetMachinesChanged?(previous: FleetMachinesSnapshot, next: FleetMachinesSnapshot, removed: readonly FleetMachine[]): void;

  /** The conversation on screen is another one, or none. */
  conversationLeft?(): void;
  selectionChanged?(previous: AppState, next: AppState): void;
  activityChanged?(previous: AppState, next: AppState): void;
  workspaceChanged?(previous: AppState, next: AppState): void;
  /** The selected machine is another one: before the client drops the session it had open, and after it started listening to the new machine. */
  machineLeaving?(): void;
  machineEntered?(): void;
  rosterChanged?(previous: AppState, next: AppState): void;

  /** The selected machine's announcements: about to connect, open, and open for the first time this page heard the machine. */
  realtimeConnecting?(machineId: string): void;
  realtimeOpened?(machineId: string): void;
  realtimeFirstOpen?(machineId: string): void;
  /** Another machine's announcements opened for the first time. */
  activityFirstOpen?(machineId: string): void;
  /** A machine's announcements were lost: start reading again what the owner keeps of it. */
  rereadAnnounced?(machineId: string): readonly Promise<unknown>[];
  machineKeepsChanged?(machineId: string, event: MachineKeepsEvent): void;
  /** Only from the selected machine. */
  workspaceEvent?(machineId: string, event: WorkspaceEvent): void;
}

/**
 * The client a frontend runs on: one state, the controllers that read and write the machines, and
 * the scoped services over them (docs/design/frontend-runtime.md). It draws nothing and names no
 * route; whoever composes it supplies those through `ClientPorts`. The default app is one such
 * owner, and nothing here needs it.
 *
 * One per page. It is the browser's outbox sender, its watch on the link and its memory of what was
 * selected: a second one beside it would send every queued operation twice. An owner calls `start`
 * once and `dispose` once, after it let go of what it holds of the client.
 */
export class ClientRuntime {
  /** Replaced by `setState` only; the default app's tests seed it through the app. */
  state: AppState = initialAppState();
  private disposed = false;

  private live(): boolean { return !this.disposed; }
  private rosterChangeQueued = false;
  private stopLivenessChecks: (() => void) | undefined;
  /** The announcements of the machines other than the selected one, whose socket is `realtime`. */
  private readonly machineRealtimeSockets = new Map<string, RealtimeSocket>();
  /** The machines a socket of this page has opened for. */
  private readonly machinesHeard = new Set<string>();
  private readonly announcedRereads = new TrailingRefreshCoordinator<string>();

  /** `ports` is assigned before the fields below, which read it while they are built. */
  constructor(private readonly ports: ClientPorts = {}) {}

  /** Where the reader is going: one counter for every navigation, and the tapped item's pending state (D8). */
  readonly navigation = new NavigationIntents(() => { this.ports.changed?.(); });
  readonly sessions: SessionController = new SessionController(
    () => this.state,
    (patch) => { this.setState(patch); },
    (options) => { this.ports.updateUrl?.(options); },
    new SessionStorageSessionSelectionMemory(),
    {
      transcripts: new ChatTranscriptStore(undefined, { readFence: this.ports.readFence }),
      ...(this.ports.urlSessionId === undefined ? {} : { urlSessionId: this.ports.urlSessionId }),
      onStreamFrame: (scope, event) => {
        this.sessionRuns.streamFrame(scope.machineId, scope.sessionId, event);
        this.ports.streamFrame?.(scope.machineId, event);
        if (event.type === "pi.event" && event.bus !== undefined) this.sessionBus.frame(scope.machineId, scope.sessionId, event.bus);
      },
      onStreamLost: (scope) => {
        this.sessionRuns.streamLost(scope.machineId, scope.sessionId);
        this.sessionBus.refresh(scope.machineId, scope.sessionId);
      },
      onSelectedSessionReady: (selection) => {
        if (selection.session.archived !== true) this.sessionBus.sessionReady(selection.machineId, selection.session.id);
        this.ports.selectedSessionReady?.(selection);
      },
      replacePromptEditorText: (replacement) => this.ports.replacePromptEditorText?.(replacement),
      returnToComposer: (scope, words) => { this.ports.returnWords?.(scope, words); },
      returnQueuedToComposer: (scope, messages, lines) => this.ports.returnQueuedToComposer?.(scope, messages, lines) ?? Promise.resolve(),
      catalogue: {
        projects: (machineId, wanted) => this.projects.answeredProjects(machineId, wanted),
        workspaces: (machineId, projectId, wanted) => this.workspaces.answeredWorkspaces(machineId, projectId, wanted),
      },
    },
  );
  readonly machineStatus = new MachineStatusController(
    () => this.state,
    (patch) => { this.setState(patch); },
  );
  readonly auth = new AuthController(
    () => this.state,
    (patch) => { this.setState(patch); },
    (status) => { this.sessions.applySessionStatus(status); },
    { noteDialogOpening: () => { this.ports.noteDialogOpening?.(); } },
  );
  readonly workspaces: WorkspaceController = new WorkspaceController(
    () => this.state,
    (patch) => { this.setState(patch); },
    (options) => { this.ports.updateUrl?.(options); },
    this.sessions,
    new SessionStorageWorkspaceSelectionMemory(),
    { opensPreferredSession: () => this.ports.opensPreferredSession?.() ?? true, rememberedSessions: (machineId, path) => boardSessionsOf(this.sessionBoards.known(machineId), path) },
  );
  readonly projects: ProjectController = new ProjectController(
    () => this.state,
    (patch) => { this.setState(patch); },
    this.workspaces,
    { onListingChange: () => { this.ports.projectsListingChanged?.(); } },
  );
  readonly machines = new MachineController(
    () => this.state,
    (patch) => { this.setState(patch); },
    (options) => { this.ports.updateUrl?.(options); },
    this.projects,
  );
  /** The machine-wide session board the navigation page and the quick switcher list (B48, P1 slice 5). */
  readonly sessionBoards: SessionBoardController = new SessionBoardController({
    knownProjects: (machineId) => machineId === selectedMachineId(this.state) && this.state.projectsLoad === "loaded" ? this.state.projects : undefined,
    memory: browserBoardMemory(),
  });
  readonly sessionUnread = new SessionUnreadController({
    onChange: id => { this.ports.unreadChanged?.(id); },
    onBackgroundError: (operation, id, error) => { console.warn(`Failed to ${operation} session unread state for ${id}`, error); },
  });
  readonly pins = new SessionPins((id, answer) => { this.ports.pinsChanged?.(id, answer); }, this.ports.readPins);
  readonly realtime = new RealtimeSocket();
  readonly machineProbes = new MachineProbeController(() => {
    this.scheduleRosterChange();
    this.ports.changed?.();
  }, () => this.state.machines);

  readonly roster = (): FleetRoster => ({ loaded: this.state.machinesLoad === "loaded", machines: this.state.machines, selectedMachineId: selectedMachineId(this.state) });
  readonly sessionRuns: SessionRunWatch = new SessionRunWatch({
    changed: (machineId) => { this.directory.runsChanged(machineId); },
    started: (machineId, sessionId) => { this.ports.runStarted?.(machineId, sessionId); },
    ended: (machineId, sessionId, outcome) => { this.ports.runEnded?.(machineId, sessionId, outcome); },
  }, (machineId, sessionId) => selectedMachineId(this.state) === machineId && this.state.selectedSession?.id === sessionId);
  readonly directory: FleetDirectory = new FleetDirectory({
    roster: this.roster,
    reachability: (machine) => this.machineProbes.confirmedView(machine),
    watchReachability: (owner, wanted) => { this.machineProbes.setVisible(owner, wanted); },
    boards: this.sessionBoards,
    runs: this.sessionRuns,
    machinesChanged: (previous, next, removed) => { this.ports.fleetMachinesChanged?.(previous, next, removed); },
  });
  readonly conversations = new ConversationSelection(() => this.state, this.sessions, (scope, words) => { this.ports.returnWords?.(scope, words); });
  readonly sessionOpener: SessionOpener = new SessionOpener({
    navigation: this.navigation,
    directory: this.directory,
    sessions: this.sessions,
    locate: (ref, machineId) => sessionsApi.locateSession(ref, machineId),
    selection: () => ({ selectedMachineId: selectedMachineId(this.state), selectedSessionId: this.state.selectedSession?.id, sessionTarget: this.state.sessionTarget }),
    move: (machineId) => this.ports.opening?.move?.(machineId) ?? this.openMachine(machineId),
    present: (session) => { this.ports.opening?.present?.(session); },
    recordSelection: () => { this.ports.opening?.recordSelection?.(); },
    reconcileMove: () => { this.ports.opening?.reconcileMove?.(); },
  });
  readonly workspaceVisits = new WorkspaceVisits(() => this.state);
  readonly sessionBus = new SessionBusHost({
    current: () => {
      const session = this.state.selectedSession;
      return session === undefined ? undefined : { machineId: selectedMachineId(this.state), sessionId: session.id, cwd: session.cwd };
    },
    read: (scope) => sessionsApi.extensionBus({ id: scope.sessionId, cwd: scope.cwd }, scope.machineId).catch((error: unknown) => { if (error instanceof HttpError && error.status === 404) return undefined; throw error; }),
    ask: (scope, channel, input, pluginId) => sessionsApi.extensionBusRequest({ id: scope.sessionId, cwd: scope.cwd }, channel, input, pluginId, scope.machineId),
    resourceUrl: (scope, channel, input, pluginId, options) => busResourceUrl({ id: scope.sessionId, cwd: scope.cwd }, channel, input, pluginId, scope.machineId, { download: options?.download === true }),
    changed: () => { this.ports.changed?.(); },
  });

  /**
   * Every write of the state passes here. The client's services follow the change first; an owner
   * that draws or keeps more is told at the places `ClientPorts` names.
   */
  setState(patch: Partial<AppState>): void {
    if (this.disposed) return;
    if (patch.messages !== undefined) patch = { ...patch, messages: oneRowPerIdentity(patch.messages) };
    if (!patchChangesState(this.state, patch)) return;
    const previous = this.state;
    this.state = { ...this.state, ...patch };
    this.sessionBus.changed(this.state.selectedSession?.archived === true);
    this.conversations.changed(previous);
    this.ports.changed?.();
    if (!this.live()) return;
    this.workspaceVisits.changed(previous);
    if (patch.machines !== undefined) {
      const listed = new Set(patch.machines.map(machine => machine.id));
      if (this.state.machinesLoad !== "loaded") listed.add(selectedMachineId(this.state));
      this.pins.retainMachines(listed);
      this.sessionUnread.retainMachines(listed);
      machineRoutes.follow(patch.machines);
      this.machineProbes.reconcile();
    }
    if (previous.machines !== this.state.machines || previous.machinesLoad !== this.state.machinesLoad || previous.selectedMachine !== this.state.selectedMachine) this.scheduleRosterChange();
    if (selectedChatIdentity(previous) !== selectedChatIdentity(this.state)) {
      this.ports.conversationLeft?.();
      this.endMessageStatusClaimOffScreen();
    }
    this.ports.selectionChanged?.(previous, this.state);
    this.releaseHeldStream(previous, this.state);
    if (previous.sessionStatuses !== this.state.sessionStatuses) this.sessionRuns.knownStatuses(selectedMachineId(this.state), Object.values(this.state.sessionStatuses));
    this.ports.activityChanged?.(previous, this.state);
    if (listingSelectionChanged(previous, this.state)) this.workspaces.selectionChanged();
    this.ports.workspaceChanged?.(previous, this.state);
    this.followMachineChange(previous, this.state);
    if (machineActivitySubscriptionInputsChanged(previous, this.state)) this.syncMachineActivitySubscriptions();
    this.ports.rosterChanged?.(previous, this.state);
  }

  /** Listens to the selected machine, starts this browser's outbox, and keeps asking the sockets whether they are alive while the page is in view. A second call starts the three again and leaves one of each. */
  start(): void {
    this.connectRealtime();
    this.sessions.startOutbox();
    this.stopLivenessChecks?.();
    // Surface backed up: every socket's liveness (SOCKET_LIVENESS_CHECK_MS).
    const timer = setInterval(() => { if (this.ports.visible?.() !== false) this.checkLiveness(); }, SOCKET_LIVENESS_CHECK_MS);
    this.stopLivenessChecks = () => { clearInterval(timer); };
  }

  /**
   * Every socket verifies itself: the selected machine's announcements, those of each other listed
   * machine, and the session's stream. A stale one closes and reconnects, and the reconnect is what
   * refetches whatever was missed. After its quiet window T of silence a socket also asks for what
   * was missed, without reconnecting (B7). The other machines' sockets were left out once: one the
   * network had dropped without a close kept looking open, and that machine's activity, unread
   * marks and pins stopped arriving until the page was loaded again.
   */
  checkLiveness(): void {
    this.realtime.checkLiveness();
    for (const socket of this.machineRealtimeSockets.values()) socket.checkLiveness();
    this.sessions.checkSocketLiveness();
  }

  /** Open again, now, every announcements socket that is waiting out a backoff. */
  private reconnectAnnouncementsNow(): void {
    this.realtime.reconnectNow();
    for (const socket of this.machineRealtimeSockets.values()) socket.reconnectNow();
  }

  /**
   * The OS says the network is back. Retry immediately rather than waiting out a backoff window
   * measured against a network that no longer exists, and let the liveness check retire any
   * socket that only looks alive. An owner with a plugin host wakes it beside this
   * (`PluginHost.wake`).
   */
  online(): void {
    machineRoutes.wake();
    this.projects.wake();
    this.workspaces.wake();
    this.machines.wake();
    this.machineProbes.wake();
    this.sessionBoards.wake();
    this.reconnectAnnouncementsNow();
    this.sessions.reconnectSocketNow();
    if (this.ports.visible?.() !== false) this.checkLiveness();
    void this.sessions.recheckTranscript();
  }

  /**
   * The page is in view again: its sockets reconnect now, what this browser still has to send is
   * sent, the transcript on screen is checked, and listings that gave up while hidden are read.
   * What the owner keeps beside the client (its plugin host, the PI WEB status, a folder that
   * changed meanwhile) the owner reads again itself.
   */
  shown(): void {
    machineRoutes.wake();
    this.reconnectAnnouncementsNow();
    this.sessions.reconnectSocketNow();
    this.sessions.kickOutbox();
    void this.sessions.recheckTranscript();
    this.projects.wake();
    this.workspaces.wake();
    this.machines.wake();
    this.sessionBoards.wake();
  }

  /** Ends the client for good; a new mount needs a new one. Plugins are disposed by their host before this. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLivenessChecks?.();
    this.stopLivenessChecks = undefined;
    this.navigation.dispose();
    this.workspaceVisits.dispose();
    this.sessionBus.dispose();
    this.conversations.dispose();
    this.auth.dispose();
    this.sessions.dispose();
    this.realtime.close();
    this.closeMachineActivitySockets();
    this.projects.dispose();
    this.workspaces.dispose();
    this.machines.dispose();
    this.directory.dispose();
    this.machineProbes.dispose();
    this.sessionBoards.dispose();
    this.pins.dispose();
    this.sessionUnread.retainMachines(new Set());
    this.sessions.stopOutbox();
  }

  socketPhaseOf(machineId: string): SocketPhase {
    return machineId === selectedMachineId(this.state) ? this.realtime.phaseFor(machineId) : this.machineRealtimeSockets.get(machineId)?.phaseFor(machineId) ?? { kind: "absent" };
  }

  private connectRealtime(): void {
    const machineId = selectedMachineId(this.state);
    this.ports.realtimeConnecting?.(machineId);
    this.realtime.connect(
      (event) => { this.handleRealtimeEvent(machineId, event); },
      () => {
        this.ports.realtimeOpened?.(machineId);
        void this.sessions.askAgainForUnnamedStarts(machineId);
        if (this.openMissedSome(machineId)) {
          this.rereadAnnounced(machineId);
          return;
        }
        this.ports.realtimeFirstOpen?.(machineId);
        // Status updates that landed during the gap are gone for good, so this
        // has to overwrite what the browser holds rather than fill gaps: a
        // session that finished while disconnected kept its "working" state
        // until the page was reloaded.
        void this.sessions.hydrateSessionStatuses(machineId, { replaceKnown: true });
        // The list itself can be stale too - sessions created, renamed or
        // archived during the gap were announced on the socket that was down.
        void this.sessions.refreshCurrentWorkspaceSessions(machineId);
      },
      machineId,
      () => { this.rereadAnnounced(machineId); },
    );
  }

  /**
   * A machine's global socket lost an announcement (state-diagram D5, "A lost announcement is
   * noticed"): read again everything its frames keep live, once. Each frame kind and what heals it:
   * `sessions.unread` the unread set; `pins.changed` the pins; `plugins.changed` the plugin manifest; `machine.status` (projects and
   * workspaces ride it) a fresh snapshot; `session.name` and `session.created` the board and, on
   * the machine in use, its workspace's sessions; `status.update` and `activity.update` its
   * statuses; terminal frames its terminals; `workspace.changed` its open workspace panels.
   * `notifications.summary` and `session.startup` keep nothing a read could restore.
   */
  private rereadAnnounced(machineId: string): void {
    void this.announcedRereads.request(machineId, () => this.readAnnounced(machineId)).catch(() => undefined);
  }

  private handleRealtimeEvent(machineId: string, event: BrowserRealtimeEvent): void {
    this.sessionRuns.machineFrame(machineId, event);
    this.ports.machineFrame?.(machineId, event);
    if (isMachineKeepsEvent(event)) this.ports.machineKeepsChanged?.(machineId, event);
    else if (isWorkspaceEvent(event)) this.ports.workspaceEvent?.(machineId, event);
    else if (event.type === "machine.status") this.machineStatus.apply(machineId, event.status);
    else {
      this.applyBoardEvent(machineId, event);
      this.sessions.applyGlobalEvent(event);
    }
  }

  /**
   * Move to a machine of the list, without the address or the reader's memory of where they were
   * on it. False when the list does not have it: nothing moved.
   */
  async openMachine(machineId: string): Promise<boolean> {
    if (machineId === selectedMachineId(this.state)) return true;
    const target = this.state.machines.find((candidate) => candidate.id === machineId);
    if (target === undefined) return false;
    await this.machines.selectMachine(target, { updateUrl: false });
    return true;
  }

  /** Settle the whole state patch or probe round before calling a reader that can navigate again. */
  private scheduleRosterChange(): void {
    if (this.rosterChangeQueued) return;
    this.rosterChangeQueued = true;
    queueMicrotask(() => {
      this.rosterChangeQueued = false;
      this.directory.rosterChanged();
    });
  }

  /**
   * A message-status claim belongs to the session it was about. When the reader leaves that
   * session the episode ends, so coming back never shows a claim counted from before: it would skip
   * the row's grace on a link that may well have recovered meanwhile (review of b469d48b).
   */
  private endMessageStatusClaimOffScreen(): void {
    const claim = this.state.messageStatusUnanswered;
    if (claim === undefined) return;
    if (messageStatusUnanswered(claim, { machineId: selectedMachineId(this.state), sessionId: this.state.selectedSession?.id }) !== undefined) return;
    this.setState({ messageStatusUnanswered: undefined });
  }

  /** Leaving a session ends the page's hold on its stream, so a run of it still open is no longer heard throughout. */
  private releaseHeldStream(previous: AppState, next: AppState): void {
    const left = previous.selectedSession;
    if (left === undefined) return;
    const machineId = selectedMachineId(previous);
    if (machineId !== selectedMachineId(next) || left.id !== next.selectedSession?.id) this.sessionRuns.streamLost(machineId, left.id);
  }

  private followMachineChange(previous: AppState, next: AppState): void {
    if ((previous.selectedMachine?.id ?? "local") === (next.selectedMachine?.id ?? "local")) return;
    this.ports.machineLeaving?.();
    this.sessions.clearActiveSession();
    this.realtime.close();
    this.connectRealtime();
    this.ports.machineEntered?.();
  }

  /**
   * Whether this open follows a time the page heard the machine before (state-diagram D5, "A reopen
   * is a miss too"): a reopen of the same socket, or a handoff between the machine's sockets on a
   * machine switch, when frames went to no socket for one handshake. The page's first open of a
   * machine is not: the boot reads its board once already.
   */
  private openMissedSome(machineId: string): boolean {
    const heard = this.machinesHeard.has(machineId);
    this.machinesHeard.add(machineId);
    return heard;
  }

  /** One pass of `rereadAnnounced`: a burst of losses on a lossy link shares it, and asks for at most one more after it (review of 2dcf8caa). */
  private async readAnnounced(machineId: string): Promise<void> {
    this.sessionRuns.forgetMachine(machineId);
    const owners = this.ports.rereadAnnounced?.(machineId) ?? [];
    this.sessionBoards.missedAnnouncements(machineId);
    const reads: Promise<unknown>[] = [...owners, this.machineStatus.refresh(machineId)];
    if (machineId === selectedMachineId(this.state)) reads.push(this.sessions.hydrateSessionStatuses(machineId, { replaceKnown: true }), this.sessions.refreshCurrentWorkspaceSessions(machineId));
    await Promise.allSettled(reads);
  }

  private syncMachineActivitySubscriptions(): void {
    const desiredMachineIds = this.machineActivitySubscriptionIds();
    for (const [machineId, socket] of this.machineRealtimeSockets.entries()) {
      if (desiredMachineIds.has(machineId)) continue;
      socket.close();
      this.machineRealtimeSockets.delete(machineId);
    }
    for (const machineId of desiredMachineIds) {
      if (this.machineRealtimeSockets.has(machineId)) continue;
      const socket = new RealtimeSocket();
      socket.connect(
        (event) => { this.handleMachineActivityEvent(machineId, event); },
        () => {
          if (this.openMissedSome(machineId)) {
            this.rereadAnnounced(machineId);
            return;
          }
          this.ports.activityFirstOpen?.(machineId);
        },
        machineId,
        () => { this.rereadAnnounced(machineId); },
      );
      this.machineRealtimeSockets.set(machineId, socket);
    }
  }

  private closeMachineActivitySockets(): void {
    for (const socket of this.machineRealtimeSockets.values()) socket.close();
    this.machineRealtimeSockets.clear();
  }

  private machineActivitySubscriptionIds(): Set<string> {
    const selected = selectedMachineId(this.state);
    return new Set(this.state.machines
      .filter((machine) => machine.id !== selected)
      .filter((machine) => shouldRefreshMachineActivity(machine, this.state.machineStatuses[machine.id]))
      .map((machine) => machine.id));
  }

  private handleMachineActivityEvent(machineId: string, event: BrowserRealtimeEvent): void {
    this.sessionRuns.machineFrame(machineId, event);
    this.ports.machineFrame?.(machineId, event);
    this.applyBoardEvent(machineId, event);
    if (event.type === "machine.status") this.machineStatus.apply(machineId, event.status);
    else if (isMachineKeepsEvent(event)) this.ports.machineKeepsChanged?.(machineId, event);
  }

  private applyBoardEvent(machineId: string, event: BrowserRealtimeEvent): void {
    const boardEvent = boardEventOf(event);
    if (boardEvent !== undefined) this.sessionBoards.applyEvent(machineId, boardEvent);
  }
}

/** A conversation as one value: the machine, the session and its folder. */
export function chatIdentity(machineId: string, session: Pick<SessionInfo, "id" | "cwd">): string {
  return JSON.stringify([machineId, session.id, session.cwd]);
}

/** The conversation a state shows, or none. */
export function selectedChatIdentity(state: Pick<AppState, "selectedMachine" | "selectedSession">): string | undefined {
  const session = state.selectedSession;
  return session === undefined ? undefined : chatIdentity(selectedMachineId(state), session);
}

/** The selection the workspace listings follow moved: machine, project or workspace, by any writer. */
function listingSelectionChanged(previous: AppState, next: AppState): boolean {
  return selectedMachineId(previous) !== selectedMachineId(next)
    || previous.selectedProject?.id !== next.selectedProject?.id
    || previous.selectedWorkspace?.id !== next.selectedWorkspace?.id;
}

function machineActivitySubscriptionInputsChanged(previous: AppState, next: AppState): boolean {
  return previous.machines !== next.machines
    || previous.machineStatuses !== next.machineStatuses
    || (previous.selectedMachine?.id ?? "local") !== (next.selectedMachine?.id ?? "local");
}

/** A remote whose web answered with its session daemon down keeps its activity socket, which reconnects once the daemon is back. */
export function shouldRefreshMachineActivity(machine: Machine, health: MachineHealth | undefined): boolean {
  if (machine.kind === "local") return true;
  const status = health?.status ?? machine.status;
  if (status === "error") return health?.web?.available === true;
  return status === undefined || status === "unknown" || status === "online";
}

function patchChangesState(state: AppState, patch: Partial<AppState>): boolean {
  return Object.entries(patch).some(([key, value]) => Reflect.get(state, key) !== value);
}
