import type { SessionInfo, SessionRef } from "../../../shared/apiTypes";
import type { FleetOpenResult } from "../../../shared/pluginApiTypes";
import type { SessionLocation } from "../api/clients";
import type { SessionController } from "../controllers/sessionController";
import { isOpenableSession } from "../controllers/sessionSelection";
import { LOCAL_MACHINE_ID, machineSessionKey } from "../machineKeys";
import type { NavigationIntents } from "../navigationIntent";
import { sessionLabel } from "../sessionLabels";
import { locatedTarget, MACHINE_WIDE_LOCATE_START, PENDING_SESSION_PREFIX, targetFromLocateError } from "../sessionTarget";
import type { FleetDirectory } from "./fleetDirectory";
import { sessionOpenVerdict, TARGET_OPEN_RESULT, type OpenSelection } from "./sessionOpenVerdict";

interface OpenSources {
  navigation: NavigationIntents;
  directory: Pick<FleetDirectory, "membership" | "knownSession">;
  sessions: Pick<SessionController, "canOpenAtOnce" | "readFirstPage" | "placePendingStartRow" | "selectSession" | "untilSelectionSettles" | "untilGoneLocated">;
  locate(ref: SessionRef, machineId: string): Promise<SessionLocation>;
  selection(): OpenSelection;
  move(machineId: string): Promise<boolean>;
  present?(session: SessionInfo): void;
  recordSelection?(): void;
  reconcileMove?(): void;
}

type OpenRequest = { readonly machineId: string } & ({ readonly session: SessionInfo } | { readonly sessionId: string });

/**
 * A reader's open, from a scoped row or an ID the machine can resolve. The caller owns
 * presentation and history. Until selection commits, a newer intent or a released caller
 * can retire the attempt without cancelling a shared transcript read.
 */
export class SessionOpener {
  constructor(private readonly deps: OpenSources) {}

  async open(request: OpenRequest, signal?: AbortSignal): Promise<FleetOpenResult> {
    const { machineId } = request;
    const { navigation, directory } = this.deps;
    const sessionId = "session" in request ? request.session.id : request.sessionId;
    const key = machineSessionKey(machineId, sessionId);
    if (signal?.aborted === true || navigation.isOpening(key)) return "superseded";
    let session = "session" in request ? request.session : directory.knownSession(machineId, sessionId);
    const seq = navigation.begin({ key, label: session === undefined ? "session" : sessionLabel(session) });
    const missing = this.unavailable(machineId);
    if (missing !== undefined) return this.fail(seq, missing);
    const current = () => navigation.isCurrent(seq) && signal?.aborted !== true;
    const cancel = () => { navigation.settle(seq); };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      if (session === undefined) {
        if (sessionId === "" || sessionId.startsWith(PENDING_SESSION_PREFIX)) return this.fail(seq, "notListed");
        const target = await locatedTarget(sessionId, this.deps.locate({ id: sessionId, cwd: MACHINE_WIDE_LOCATE_START }, machineId));
        if (!current()) return "superseded";
        const unavailable = this.unavailable(machineId);
        if (unavailable !== undefined) return this.fail(seq, unavailable);
        if (target.kind !== "open" && target.kind !== "archived") return this.fail(seq, TARGET_OPEN_RESULT[target.kind]);
        if (!target.session.id.startsWith(sessionId)) return this.fail(seq, "notListed");
        session = target.session;
        navigation.resolved(seq, { key: machineSessionKey(machineId, session.id), label: sessionLabel(session) });
      }
      if (!current()) return "superseded";
      if (!isOpenableSession(session)) return this.fail(seq, "folderMissing");
      return await this.openRow(machineId, session, seq, current);
    } catch (error) {
      if (!current()) return "superseded";
      navigation.fail(seq);
      throw error;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }

  /** A remembered local row can open while the roster loads. An unknown remote has no transport yet. */
  private unavailable(machineId: string): "machineUnknown" | "machinesUnloaded" | undefined {
    const membership = this.deps.directory.membership(machineId);
    if (membership === "absent") return "machineUnknown";
    if (membership === "unknown" && (machineId !== LOCAL_MACHINE_ID || this.deps.selection().selectedMachineId !== machineId)) return "machinesUnloaded";
    return undefined;
  }

  private fail(seq: number, outcome: FleetOpenResult): FleetOpenResult {
    this.deps.navigation.fail(seq);
    this.deps.reconcileMove?.();
    return outcome;
  }

  private async openRow(machineId: string, session: SessionInfo, seq: number, current: () => boolean): Promise<FleetOpenResult> {
    const { sessions, navigation } = this.deps;
    const sessionId = session.id;
    if (!sessions.canOpenAtOnce(session, machineId)) {
      try {
        await sessions.readFirstPage(session, machineId);
      } catch (error) {
        if (!current()) return "superseded";
        const target = targetFromLocateError(sessionId, error);
        if (target.kind !== "gone") return this.fail(seq, TARGET_OPEN_RESULT[target.kind]);
      }
      if (!current()) return "superseded";
    }
    const unavailable = this.unavailable(machineId);
    if (unavailable !== undefined) return this.fail(seq, unavailable);
    const before = this.deps.selection().selectedMachineId;
    const moved = await this.deps.move(machineId);
    if (!current()) {
      if (this.deps.selection().selectedMachineId !== before) this.deps.reconcileMove?.();
      return "superseded";
    }
    if (!moved || this.unavailable(machineId) !== undefined) return this.fail(seq, "machineUnknown");
    const inScope = () => current() && this.deps.selection().selectedMachineId === machineId && this.unavailable(machineId) === undefined;
    if (inScope()) await sessions.placePendingStartRow(session, inScope);
    if (inScope()) this.deps.present?.(session);
    if (!inScope()) {
      navigation.settle(seq);
      return "superseded";
    }
    const selecting = sessions.selectSession(session, { updateUrl: false });
    this.deps.recordSelection?.();
    const ready = sessions.untilSelectionSettles({ machineId, cwd: session.cwd, sessionId });
    await Promise.all([selecting, ready.then(() => { navigation.settle(seq); })]);
    if (!inScope()) return "superseded";
    await sessions.untilGoneLocated();
    return sessionOpenVerdict({ current: inScope(), machineId, sessionId, ...this.deps.selection() });
  }
}
