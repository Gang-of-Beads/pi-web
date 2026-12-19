import type { PiWebStatusResponse } from "../api";
import { PI_WEB_STATUS_FRESH_MS, PiWebStatusController } from "../controllers/piWebStatusController";
import { selectedMachineId } from "../controllers/types";
import type { ClientRuntime } from "./clientRuntime";

/** Nothing announces a change of the status (header health, the self-update banner): it is read again on this slow cadence. */
const REFRESH_MS = 15 * 60 * 1000;
const DEFER_MS = 750;
/** A failed status read is asked again this soon: the Updates page hides while the status is unknown, and the periodic refresh is 15 minutes away. */
const RETRY_MS = 15_000;
/** A status saying the pi package check runs is read again once the shared answer has gone stale, so the read reaches the machine. */
const PACKAGE_CHECK_REREAD_MS = PI_WEB_STATUS_FRESH_MS + 1_000;
/** While an update runs, how soon its status is read again, past the shared answer: its end shows within this. */
const UPDATE_REREAD_MS = 10_000;

/**
 * The PI WEB status of the machine on screen (`state.piWebStatus`), kept read for whichever
 * frontend owns the page: plugins read it from their contexts, and the Updates page is offered
 * only once it is known. One read is waiting at a time, so a burst of reasons to read costs one
 * request; what a status still owes (the end of an update, the answer of a package check) and a
 * failed read are followed by a read of their own.
 */
export class PiWebStatusWatch {
  /**
   * The reads an owner passes on as they are: `read` for a plugin that asks for a machine's status
   * and `checkForUpdates` for the release check. `refresh` is this watch's own: an owner calls
   * `schedule`, which keeps one read waiting.
   */
  readonly controller: PiWebStatusController;
  private deferred: number | undefined;
  private periodic: number | undefined;

  constructor(private readonly client: Pick<ClientRuntime, "state" | "setState">, onStatus?: (machineId: string, status: PiWebStatusResponse) => void) {
    this.controller = new PiWebStatusController(() => client.state, (patch) => { client.setState(patch); }, {
      onRefreshError: (machineId, error) => {
        console.warn(`Failed to refresh PI WEB status for ${machineId}`, error);
        this.schedule(RETRY_MS);
      },
      onPackageCheckRunning: () => { this.schedule(PACKAGE_CHECK_REREAD_MS); },
      onUpdateRunning: () => { this.schedule(UPDATE_REREAD_MS, { fresh: true }); },
      ...(onStatus === undefined ? {} : { onStatus }),
    });
  }

  /** Read the status after `delayMs`, in place of a read that was waiting. */
  schedule(delayMs = DEFER_MS, options: { readonly fresh?: boolean } = {}): void {
    this.unschedule();
    this.deferred = window.setTimeout(() => {
      this.deferred = undefined;
      void this.controller.refresh(options);
    }, delayMs);
  }

  /**
   * An update a plugin started (the Updates page or its pop-up) is shown at once: the machine's
   * status is read again, so the page says "updating" without waiting for the regular read (owner,
   * 2026-12-02: after Try again nothing showed it was installing).
   */
  updateStarted(machineId: string): void {
    if (selectedMachineId(this.client.state) !== machineId) return;
    void this.controller.refresh({ fresh: true }).catch(() => undefined);
  }

  /**
   * Keep the status read at its regular cadence until `stop`. The cadence is all this starts: the
   * owner asks for the first read (`schedule`) once its first listings are in, and on entering
   * another machine clears `state.piWebStatus` and asks again, so one machine's status is never
   * shown as another's.
   */
  start(): void {
    if (this.periodic !== undefined) return;
    // Surface backed up: the pi-web runtime status readout (REFRESH_MS).
    this.periodic = window.setInterval(() => { this.schedule(); }, REFRESH_MS);
  }

  stop(): void {
    if (this.periodic !== undefined) window.clearInterval(this.periodic);
    this.periodic = undefined;
    this.unschedule();
  }

  private unschedule(): void {
    if (this.deferred === undefined) return;
    window.clearTimeout(this.deferred);
    this.deferred = undefined;
  }
}
