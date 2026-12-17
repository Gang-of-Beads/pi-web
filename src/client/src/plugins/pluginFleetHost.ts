import type { Machine, SessionInfo } from "../api";
import type { RealtimeEvent, SessionUiEvent } from "../../../shared/apiTypes";
import type { FleetMachine, FleetMachineActionResult, FleetMachinesSnapshot, FleetOpenResult, FleetReachability, FleetSessionsSnapshot, PluginFleet, SessionRunAskedBy, SessionRunOutcome } from "../../../shared/pluginApiTypes";
import type { FleetDirectory, FleetRoster } from "../runtime/fleetDirectory";
import { machineSessionKey } from "../machineKeys";
import type { PluginFactBus } from "./pluginFacts";
import type { RunStartTranscript } from "./runAskedBy";

/** The host's own machine dialogs and checks, each acting on the machine it is handed. */
export interface FleetMachineManagement {
  /** Open the add-machine dialog; false when no plugin provides one. */
  addMachine(): boolean;
  renameMachine(machine: Machine): void;
  removeMachine(machine: Machine): void;
  openMachine(machine: Machine): void;
  refreshMachine(machine: Machine): void;
}

export interface PluginFleetHostDependencies {
  roster(): FleetRoster;
  directory: FleetDirectory;
  /** An owner starting to want the states checks every machine once. */
  watchReachability(owner: object, wanted: boolean): void;
  /** Where a session no board lists is: the session, gone, or a throw when the machine did not answer. */
  locateSession(machineId: string, sessionId: string): Promise<SessionInfo | "gone">;
  /** The host's navigation to a session (the quick switcher's path). */
  openSession(machineId: string, session: SessionInfo): Promise<FleetOpenResult>;
  /** Begin waiting on the reader's behalf: true while no other navigation has begun since. */
  navigationIntent(): () => boolean;
  /** What the session's transcript on screen holds as a run starts; see runAskedBy. */
  runStartTranscript(machineId: string, sessionId: string): RunStartTranscript;
  /** Which device sent the newest user message a run that just ended took; `atStart` is undefined when the page did not see the run start. See runAskedBy. */
  askedBy(machineId: string, sessionId: string, atStart: RunStartTranscript | undefined): SessionRunAskedBy;
  management: FleetMachineManagement;
  facts: Pick<PluginFactBus, "emit">;
}

/** How long `openSession` waits for the machine list to first load before it answers `machinesUnloaded`. */
const ROSTER_WAIT_MS = 10_000;

/** The plugin adapter owns navigation, management actions, transcript attribution and fact delivery, not the directory's subscriptions. */
export class PluginFleetHost {
  /** Opens waiting for the machine list to first load. */
  private readonly rosterWaiters = new Set<() => void>();
  private readonly answeredReachability = new Map<string, FleetReachability>();
  private readonly handles = new Set<() => void>();
  private disposed = false;
  /** The checks' owner for reachability fact listeners, apart from the fleet machines listeners'. */
  private readonly reachabilityListening = {};
  /** Per session (`machineSessionKey`), the transcript as each run the page saw start began. */
  private readonly runStarts = new Map<string, RunStartTranscript>();

  constructor(private readonly deps: PluginFleetHostDependencies) {}

  runStarted(machineId: string, sessionId: string): void {
    this.runStarts.set(machineSessionKey(machineId, sessionId), this.deps.runStartTranscript(machineId, sessionId));
    this.deps.facts.emit("session.run-started", { session: this.deps.directory.sessionScope(machineId, sessionId) });
  }

  runEnded(machineId: string, sessionId: string, outcome: SessionRunOutcome): void {
    const key = machineSessionKey(machineId, sessionId);
    const atStart = this.runStarts.get(key);
    this.runStarts.delete(key);
    this.deps.facts.emit("session.run-ended", { session: this.deps.directory.sessionScope(machineId, sessionId), outcome, askedBy: this.deps.askedBy(machineId, sessionId, atStart) });
  }

  dispose(): void {
    this.disposed = true;
    this.deps.watchReachability(this.reachabilityListening, false);
    for (const dispose of this.handles) dispose();
    this.runStarts.clear();
    this.answeredReachability.clear();
  }

  /** One plugin's fleet; `dispose` drops every subscription it made. */
  open(): { readonly fleet: PluginFleet; readonly dispose: () => void } {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const disposers = new Set<() => void>();
    const dispose = () => {
      lifetime.abort();
      this.handles.delete(dispose);
      for (const release of disposers) release();
    };
    if (this.disposed) dispose();
    else this.handles.add(dispose);
    const active = () => !signal.aborted;
    const held = <T>(listener: (value: T) => void, subscribe: (notify: (value: T) => void) => () => void): (() => void) => {
      if (!active()) return () => undefined;
      const unsubscribe = subscribe((value) => { if (active()) listener(value); });
      if (!active()) {
        unsubscribe();
        return () => undefined;
      }
      const once = () => {
        if (!disposers.delete(once)) return;
        unsubscribe();
      };
      disposers.add(once);
      return once;
    };
    const fleet: PluginFleet = Object.freeze({
      machines: () => this.deps.directory.machines(),
      onDidChangeMachines: (listener: (snapshot: FleetMachinesSnapshot) => void) => held(listener, (notify) => this.deps.directory.onDidChangeMachines(notify)),
      sessions: (machineId: string) => this.deps.directory.sessions(machineId),
      onDidChangeSessions: (machineId: string, listener: (snapshot: FleetSessionsSnapshot) => void) => held(listener, (notify) => this.deps.directory.onDidChangeSessions(machineId, notify)),
      refreshSessions: (machineId: string, caller?: AbortSignal) => active() ? this.deps.directory.refreshSessions(machineId, caller) : Promise.resolve(),
      openSession: (target: { readonly machineId: string; readonly sessionId: string }) => this.openSession(target.machineId, target.sessionId, signal),
      addMachine: () => (active() && this.deps.management.addMachine() ? "started" : "unsupported"),
      renameMachine: (machineId: string) => this.onListed(signal, machineId, (machine) => this.started(() => { this.deps.management.renameMachine(machine); })),
      removeMachine: (machineId: string) => this.onListed(signal, machineId, (machine) => (machine.kind === "local" ? "unsupported" : this.started(() => { this.deps.management.removeMachine(machine); }))),
      openMachine: (machineId: string) => this.onListed(signal, machineId, (machine) => (machine.kind === "remote" && machine.baseUrl !== undefined ? this.started(() => { this.deps.management.openMachine(machine); }) : "unsupported")),
      refreshMachine: (machineId: string) => this.onListed(signal, machineId, (machine) => this.started(() => { this.deps.management.refreshMachine(machine); })),
    });
    return { fleet, dispose };
  }

  /**
   * A plugin starting to listen to reachability facts checks every machine once, as a Machines list
   * coming into view does (owner, 2026-10-23): the fact is a diff of the checks, so without one it
   * would stay silent. `fleet.refreshMachine` checks one again.
   */
  watchReachability(wanted: boolean): void {
    if (!this.disposed) this.deps.watchReachability(this.reachabilityListening, wanted);
  }

  /** A frame of a machine's announcements. */
  machineFrame(machineId: string, event: RealtimeEvent): void {
    if (event.type === "session.created") this.deps.facts.emit("session.created", { session: this.deps.directory.sessionScope(machineId, event.session.id, event.session.cwd) });
    else if (event.type === "session.name") this.deps.facts.emit("session.renamed", { session: this.deps.directory.sessionScope(machineId, event.sessionId), name: event.name });
  }

  /** A frame of the session on screen's own stream. */
  streamFrame(machineId: string, event: SessionUiEvent): void {
    if (event.type === "session.replaced") {
      this.deps.facts.emit("session.replaced", { from: this.deps.directory.sessionScope(machineId, event.sessionId), to: this.deps.directory.sessionScope(machineId, event.session.id, event.session.cwd), reason: "new" });
    }
  }

  private started(act: () => void): FleetMachineActionResult {
    act();
    return "started";
  }

  /** A management call decides from the loaded machine list only: before it loads, nothing is known about the machine. */
  private onListed(signal: AbortSignal, machineId: string, act: (machine: Machine) => FleetMachineActionResult): FleetMachineActionResult {
    if (signal.aborted) return "unsupported";
    const roster = this.deps.roster();
    if (!roster.loaded) return "machinesUnloaded";
    const machine = roster.machines.find((candidate) => candidate.id === machineId);
    return machine === undefined ? "machineUnknown" : act(machine);
  }

  /** Whether the machine list has loaded, waiting for its first load up to `ROSTER_WAIT_MS`. */
  private untilRosterLoaded(signal: AbortSignal): Promise<boolean> {
    if (this.deps.roster().loaded) return Promise.resolve(true);
    return new Promise((resolve) => {
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        this.rosterWaiters.delete(loaded);
        signal.removeEventListener("abort", cancelled);
        resolve(ready);
      };
      const loaded = () => { finish(true); };
      const cancelled = () => { finish(false); };
      const timer = setTimeout(cancelled, ROSTER_WAIT_MS);
      signal.addEventListener("abort", cancelled, { once: true });
      this.rosterWaiters.add(loaded);
    });
  }

  private releaseRosterWaiters(): void {
    const waiters = [...this.rosterWaiters];
    this.rosterWaiters.clear();
    for (const loaded of waiters) loaded();
  }

  /**
   * Open a session the plugin names by machine and id. The session is the one that machine's board
   * lists, or else the one the machine locates; a machine no longer listed, or a reader who moved on
   * while the machine list loaded or the session was located, opens nothing. "Not listed" is
   * decided only from a loaded machine list.
   */
  private async openSession(machineId: string, sessionId: string, signal: AbortSignal): Promise<FleetOpenResult> {
    if (signal.aborted) return "superseded";
    const intent = this.deps.navigationIntent();
    const current = () => !signal.aborted && intent();
    const loaded = await this.untilRosterLoaded(signal);
    if (!current()) return "superseded";
    if (!loaded) return "machinesUnloaded";
    if (!this.deps.directory.listed(machineId)) return "machineUnknown";
    let session = this.deps.directory.knownSession(machineId, sessionId);
    if (session === undefined) {
      const located = await this.deps.locateSession(machineId, sessionId).catch(() => undefined);
      if (!current()) return "superseded";
      if (!this.deps.directory.listed(machineId)) return "machineUnknown";
      if (located === undefined) return "machineUnreachable";
      if (located === "gone") return "sessionGone";
      session = located;
    }
    return this.deps.openSession(machineId, session);
  }

  /** Machines added after the list first loaded, machines removed, and each machine whose answered reachability changed. */
  machinesChanged(previous: FleetMachinesSnapshot, next: FleetMachinesSnapshot, removed: readonly FleetMachine[]): void {
    if (!next.loaded) return;
    this.releaseRosterWaiters();
    const before = new Map(previous.machines.map((machine) => [machine.id, machine]));
    for (const machine of next.machines) {
      if (previous.loaded && !before.has(machine.id)) this.deps.facts.emit("machine.added", { machine });
      if (machine.reachability === "checking") continue;
      const answered = this.answeredReachability.get(machine.id);
      this.answeredReachability.set(machine.id, machine.reachability);
      if (answered !== undefined && answered !== machine.reachability) this.deps.facts.emit("machine.reachability-changed", { machine, previous: answered });
    }
    for (const machine of removed) {
      this.answeredReachability.delete(machine.id);
      if (previous.loaded) this.deps.facts.emit("machine.removed", { machineId: machine.id, name: machine.name });
    }
  }
}
