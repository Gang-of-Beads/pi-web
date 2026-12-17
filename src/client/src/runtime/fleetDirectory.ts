import type { Machine, SessionInfo } from "../api";
import type { FleetCoverage, FleetMachine, FleetMachinesSnapshot, FleetReachability, FleetSession, FleetSessionsSnapshot, SessionFactScope } from "../../../shared/pluginApiTypes";
import type { SessionRunWatch } from "./sessionRunWatch";
import type { SessionBoardController } from "../controllers/sessionBoardController";
import type { MachineReachability, MachineReachabilityView } from "../machineReachability";
import { sessionLabel } from "../sessionLabels";
import { sessionLocationVerdict } from "../sessionLocationVerdict";
import type { BoardAnswer, SessionBoard } from "../sync/sessionBoard";
import type { ReadFact } from "../sync/readPhase";
import { deepFrozen } from "./deepFrozen";

/** The roster as the app holds it. */
export interface FleetRoster {
  readonly loaded: boolean;
  readonly machines: readonly Machine[];
  readonly selectedMachineId: string;
}

interface DirectorySources {
  roster(): FleetRoster;
  /** What the page's latest round of checks confirmed about the machine; a remembered state, or any state while nothing shows them, reads as checking. */
  reachability(machine: Machine): MachineReachabilityView;
  /** An owner starting to want the states checks every machine once. */
  watchReachability(owner: object, wanted: boolean): void;
  boards: Pick<SessionBoardController, "liveBoard" | "known" | "answer" | "readState" | "watch" | "read" | "subscribe" | "board">;
  runs?: Pick<SessionRunWatch, "running" | "forgetMachine">;
  machinesChanged?(previous: FleetMachinesSnapshot, next: FleetMachinesSnapshot, removed: readonly FleetMachine[]): void;
}

const FLEET_REACHABILITY: Readonly<Record<MachineReachability, FleetReachability>> = {
  checking: "checking",
  online: "online",
  error: "daemonDown",
  offline: "offline",
};

const REACHABILITY_WITH_REASON: ReadonlySet<FleetReachability> = new Set(["daemonDown", "offline"]);

const REFUSAL_WORDS: Readonly<Record<Exclude<ReadFact["kind"], "none">, string>> = {
  "signed-out": "PI WEB asked you to sign in before it lists this machine's sessions.",
  forbidden: "PI WEB refused to list this machine's sessions.",
  gone: "PI WEB answered that this machine's session list was not found.",
};

const NOT_LISTED_WORDS = "This machine is not in the machine list.";

/** How much of a board answered, for a plugin (`FleetCoverage`): a refusal ends it, an answer says how much, and otherwise whether anyone asked. */
function fleetCoverage(read: { readonly asked: boolean; readonly fact: ReadFact["kind"] }, answer: BoardAnswer): FleetCoverage {
  if (read.fact !== "none") return "failed";
  if (answer !== "none") return answer;
  return read.asked ? "loading" : "unloaded";
}

interface WatchedBoard {
  readonly listeners: Set<(snapshot: FleetSessionsSnapshot) => void>;
  release: (() => void) | undefined;
  inputs: readonly unknown[] | undefined;
  snapshot: FleetSessionsSnapshot | undefined;
}

/**
 * The read side of a client instance. A machine's board is shared across its readers; nobody
 * needs a rendered page or an activated plugin to keep it current. Only the browser adapter
 * knows how a roster or a reachability check is obtained.
 */
export class FleetDirectory {
  private readonly machineListeners = new Set<(snapshot: FleetMachinesSnapshot) => void>();
  private readonly boards = new Map<string, WatchedBoard>();
  private machinesSnapshot: FleetMachinesSnapshot;
  private readonly unsubscribeBoards: () => void;
  private disposed = false;

  constructor(private readonly deps: DirectorySources) {
    this.machinesSnapshot = deepFrozen(this.readMachines());
    this.unsubscribeBoards = deps.boards.subscribe(() => { this.refreshBoards(); });
  }

  /** The default list can also draw a remembered board before the first live answer. */
  displayBoard(machineId: string): { machineId: string; board: SessionBoard | undefined; answer: BoardAnswer } {
    return { machineId, board: this.deps.boards.board(machineId), answer: this.deps.boards.answer(machineId) };
  }

  machines(): FleetMachinesSnapshot {
    return this.machinesSnapshot;
  }

  /**
   * One listed machine as the fleet describes it now, read from the roster rather than the last
   * snapshot: a list drawn before the snapshot refreshes then describes the machine it draws.
   */
  listedMachine(machineId: string): FleetMachine | undefined {
    const roster = this.deps.roster();
    const machine = roster.machines.find((candidate) => candidate.id === machineId);
    return machine === undefined ? undefined : deepFrozen(this.fleetMachine(machine, roster.selectedMachineId));
  }

  /** The roster, its selection or the probes changed. Board changes arrive from the source. */
  rosterChanged(): void {
    if (this.disposed) return;
    this.refreshMachines();
    this.refreshBoards();
  }

  /** Statuses can arrive inside a selection patch. Notify only this machine, after the patch settles. */
  runsChanged(machineId: string): void {
    const watched = this.boards.get(machineId);
    if (watched?.inputs === undefined) return;
    watched.inputs = undefined;
    queueMicrotask(() => {
      if (this.boards.get(machineId) === watched && watched.inputs === undefined) this.refreshBoard(machineId, watched);
    });
  }

  private refreshBoards(): void {
    for (const [machineId, watched] of this.boards) this.refreshBoard(machineId, watched);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeBoards();
    if (this.machineListeners.size > 0) this.deps.watchReachability(this, false);
    this.machineListeners.clear();
    for (const watched of this.boards.values()) {
      watched.listeners.clear();
      watched.release?.();
    }
    this.boards.clear();
  }

  onDidChangeMachines(listener: (snapshot: FleetMachinesSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    const subscription = (snapshot: FleetMachinesSnapshot) => { listener(snapshot); };
    this.machineListeners.add(subscription);
    if (this.machineListeners.size === 1) this.deps.watchReachability(this, true);
    return () => {
      if (!this.machineListeners.delete(subscription)) return;
      if (this.machineListeners.size === 0) this.deps.watchReachability(this, false);
    };
  }

  onDidChangeSessions(machineId: string, listener: (snapshot: FleetSessionsSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    const watched = this.boards.get(machineId) ?? { listeners: new Set(), release: undefined, inputs: undefined, snapshot: undefined };
    this.boards.set(machineId, watched);
    const subscription = (snapshot: FleetSessionsSnapshot) => { listener(snapshot); };
    watched.listeners.add(subscription);
    this.refreshBoard(machineId, watched);
    return () => {
      if (!watched.listeners.delete(subscription) || watched.listeners.size > 0) return;
      watched.release?.();
      this.boards.delete(machineId);
    };
  }

  membership(machineId: string): "listed" | "absent" | "unknown" {
    if (this.listed(machineId)) return "listed";
    return this.deps.roster().loaded ? "absent" : "unknown";
  }

  private listed(machineId: string): boolean {
    return this.deps.roster().machines.some((machine) => machine.id === machineId);
  }

  /** One explicit attempt needs no retry watch. Only the caller can cancel its wait, not the shared read. */
  async refreshSessions(machineId: string, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (this.disposed || !this.listed(machineId)) return;
    await untilAborted(this.deps.boards.read(machineId, { force: true }), signal);
  }

  private readMachines(): FleetMachinesSnapshot {
    const roster = this.deps.roster();
    return {
      loaded: roster.loaded,
      machines: roster.machines.map((machine) => this.fleetMachine(machine, roster.selectedMachineId)),
    };
  }

  private refreshMachines(): void {
    const next = this.readMachines();
    const previous = this.machinesSnapshot;
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    this.machinesSnapshot = deepFrozen(next);
    const after = new Set(next.machines.map((machine) => machine.id));
    const removed = next.loaded ? previous.machines.filter((machine) => !after.has(machine.id)) : [];
    for (const machine of removed) this.deps.runs?.forgetMachine(machine.id);
    this.deps.machinesChanged?.(previous, next, removed);
    notifyAll(this.machineListeners, this.machinesSnapshot, "fleet machines");
  }

  private fleetMachine(machine: Machine, selectedMachineId: string): FleetMachine {
    const view = this.deps.reachability(machine);
    const reachability = FLEET_REACHABILITY[view.state];
    return {
      id: machine.id,
      name: machine.name,
      kind: machine.kind,
      selected: machine.id === selectedMachineId,
      reachability,
      ...(REACHABILITY_WITH_REASON.has(reachability) && view.reason !== undefined ? { reason: view.reason } : {}),
    };
  }

  /** Hold the board read while the machine is listed, and tell its listeners when its snapshot changed since the one they could read when they subscribed. */
  private refreshBoard(machineId: string, watched: WatchedBoard): void {
    const listed = this.listed(machineId);
    if (listed && watched.release === undefined) {
      watched.release = this.deps.boards.watch(machineId);
      void this.deps.boards.read(machineId);
    } else if (!listed && watched.release !== undefined) {
      watched.release();
      watched.release = undefined;
    }
    const read = this.deps.boards.readState(machineId);
    const inputs = [listed, this.deps.roster().loaded, this.deps.boards.known(machineId), this.deps.boards.answer(machineId), read.fact, read.asked];
    if (watched.inputs !== undefined && inputs.every((input, index) => input === watched.inputs?.[index])) return;
    watched.inputs = inputs;
    const snapshot = this.sessions(machineId);
    const baseline = watched.snapshot === undefined;
    if (!baseline && JSON.stringify(watched.snapshot) === JSON.stringify(snapshot)) return;
    watched.snapshot = snapshot;
    if (!baseline) notifyAll(watched.listeners, snapshot, `fleet sessions of ${machineId}`);
  }

  /**
   * One machine's board for an independent reader. Rows come from what answered: a `partial` board's rows include
   * those this browser remembers for the listings that did not answer (`remembered`), and a
   * refusal keeps the last rows the page held, with the refusal's words.
   */
  sessions(machineId: string): FleetSessionsSnapshot {
    if (this.membership(machineId) === "absent") return deepFrozen({ machineId, coverage: "failed", sessions: [], error: NOT_LISTED_WORDS });
    const read = this.deps.boards.readState(machineId);
    const answer = this.deps.boards.answer(machineId);
    const coverage = fleetCoverage(read, answer);
    const board = answer === "none" ? undefined : this.deps.boards.liveBoard(machineId);
    const answered = new Set(boardSessions(this.deps.boards.known(machineId)).map((session) => session.id));
    const sessions = board === undefined ? [] : boardSessions(board).map((session) => this.fleetSession(machineId, board, session, !answered.has(session.id)));
    return deepFrozen({ machineId, coverage, sessions, ...(read.fact === "none" ? {} : { error: REFUSAL_WORDS[read.fact] }) });
  }

  private fleetSession(machineId: string, board: SessionBoard, session: SessionInfo, remembered: boolean): FleetSession {
    const streaming = this.deps.runs?.running(machineId, session.id);
    return {
      machineId,
      sessionId: session.id,
      cwd: session.cwd,
      title: sessionLabel(session),
      updatedAt: session.modified,
      ...placement(board, session.cwd),
      ...(streaming === undefined ? {} : { streaming }),
      ...(session.archived === true ? { archived: true } : {}),
      ...(remembered ? { remembered: true } : {}),
    };
  }

  knownSession(machineId: string, sessionId: string): SessionInfo | undefined {
    return boardSession(this.deps.boards.known(machineId), sessionId);
  }

  /** A session's scope as far as the page knows it: its folder from the fact or the board, and the workspace that holds it. */
  sessionScope(machineId: string, sessionId: string, cwd?: string): SessionFactScope {
    const board = this.deps.boards.known(machineId);
    const folder = cwd ?? boardSession(board, sessionId)?.cwd;
    return {
      machineId,
      sessionId,
      ...(folder === undefined ? {} : { cwd: folder }),
      ...(folder === undefined || board === undefined ? {} : placement(board, folder)),
    };
  }
}

function boardSession(board: SessionBoard | undefined, sessionId: string): SessionInfo | undefined {
  return board?.sessions.find((session) => session.id === sessionId) ?? board?.pinnedElsewhere?.find((session) => session.id === sessionId);
}

function boardSessions(board: SessionBoard | undefined): readonly SessionInfo[] {
  if (board === undefined) return [];
  const listed = new Set(board.sessions.map((session) => session.id));
  return [...board.sessions, ...(board.pinnedElsewhere ?? []).filter((session) => !listed.has(session.id))];
}

/** The deepest workspace the board lists whose folder holds `cwd`. */
function placement(board: SessionBoard, cwd: string): { projectId?: string; workspaceId?: string } {
  const holding = board.workspaces
    .filter((workspace) => sessionLocationVerdict(cwd, workspace.path) === "described")
    .sort((left, right) => right.path.length - left.path.length)[0];
  return holding === undefined ? {} : { projectId: holding.projectId, workspaceId: holding.id };
}

function notifyAll<T>(listeners: ReadonlySet<(value: T) => void>, value: T, label: string): void {
  for (const listener of [...listeners]) {
    if (!listeners.has(listener)) continue;
    try {
      listener(value);
    } catch (error) {
      console.error(`A ${label} listener failed`, error);
    }
  }
}

/** Stop waiting on abort, preserving non-Error reasons as the cause. Other readers still get the answer. */
async function untilAborted(read: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) {
    await read;
    return;
  }
  signal.throwIfAborted();
  let stop: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => { reject(abortError(signal)); };
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    await Promise.race([read, aborted]);
  } finally {
    if (stop !== undefined) signal.removeEventListener("abort", stop);
  }
}

/** The signal's reason, which an abort sets to an Error unless the caller gave another value. */
function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error("The read was aborted.", { cause: reason });
}
