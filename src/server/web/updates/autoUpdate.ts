import { networkInterfaces } from "node:os";
import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import type { NativeServiceBackendKind } from "../../../nativeServices/servicePlan.js";
import { UpdateRefusedError } from "../../shared/releaseNodeRequirement.js";
import { windowsBusyRefusal } from "./updateRefusal.js";

/**
 * The background update (owner, 2026-11-28): with the machine's `autoUpdate` switch on, a new PI WEB
 * release is installed without a question and without a pop-up.
 *
 * It decides nothing of its own: the machine's update state (`piWebUpdateState`) says when an update
 * will be installed in the background, and this starts it, as a tracked run like one the reader
 * starts. A run that failed is tried again a day later, not at every check.
 */

export type AutoUpdateDecision = "off" | "start" | "wait";

export const AUTO_UPDATE_RETRY_MS = 24 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 2 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** How soon an update that had to wait for something else under way is tried again. */
export const AUTO_UPDATE_BUSY_RETRY_MS = 5 * 60 * 1000;

/**
 * A background update that could not start because something else is under way that the update
 * would cut off (a pi package update). It is tried again every five minutes while that lasts, not
 * at the next hour:
 * the package updater runs on the same hourly beat, so the next hour found it under way again, and
 * a machine with extensions on Auto never installed a PI WEB release by itself (2.202612.3 fleet,
 * 2026-12-09).
 */
export class AutoUpdateWaits extends Error {
  override name = "AutoUpdateWaits";
}

/** The parts of a status this reads, so a caller can hand it a literal. */
export type AutoUpdateStatusFacts = Pick<PiWebStatusResponse, "update" | "autoUpdate" | "commands"> & Partial<Pick<PiWebStatusResponse, "components" | "runningSessions" | "openTerminals" | "onMobileData">>;

/** Whether the state asks for a background update now. */
export function autoUpdateDecision(status: AutoUpdateStatusFacts, nowMs: number): AutoUpdateDecision {
  const state = status.update;
  const command = status.commands.autoUpdate;
  if (status.autoUpdate?.enabled !== true || command === undefined || command === "" || state === undefined) return "off";
  if (state.kind === "background") return state.waiting === undefined ? "start" : "wait";
  if (state.kind !== "failed") return "wait";
  /** A retry waits as a first try does (`background`'s `waiting`): for Wi-Fi on a phone, for no session running on Windows. */
  if (status.onMobileData === true || windowsBusyRefusal(status) !== undefined) return "wait";
  /** A stamp from the future (a clock since corrected) is no attempt, or it would hold the version back until the clock caught up. */
  const age = nowMs - Date.parse(state.at);
  return age >= 0 && age < AUTO_UPDATE_RETRY_MS ? "wait" : "start";
}

type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * Whether a download here is not on a phone's mobile data. Only Termux is a phone (owner): there
 * `wlan0` with a routable address means Wi-Fi carries the traffic, since Android prefers it, and
 * without one the update waits. Other `wlan` interfaces are the phone's own hotspot. Interfaces that
 * cannot be read are not Wi-Fi: waiting is the mistake that costs nothing. Every other machine has
 * no mobile data to spare.
 */
export function unmeteredNetwork(backend: NativeServiceBackendKind | undefined, interfaces: () => Interfaces = networkInterfaces): boolean {
  if (backend !== "termux") return true;
  try {
    return (interfaces()["wlan0"] ?? []).some((address) => !address.internal && !address.address.toLowerCase().startsWith("fe80:"));
  } catch {
    return false;
  }
}

export interface AutoUpdaterDeps {
  /** The reader's switch, read before anything is asked of the registry or the daemon: off costs nothing. */
  readonly enabled: () => boolean;
  readonly status: () => Promise<PiWebStatusResponse>;
  /** Starts the background update as a tracked run for `version`; rejects with AutoUpdateWaits when something under way makes it wait (retried after AUTO_UPDATE_BUSY_RETRY_MS), or with any other error when it could not be started. */
  readonly start: (version: string, command: string) => Promise<void>;
  readonly log: { info: (obj: unknown, msg: string) => void; warn: (obj: unknown, msg: string) => void };
  readonly now?: () => number;
}

export interface AutoUpdater {
  /** One check now; resolves with what it decided. */
  check(): Promise<AutoUpdateDecision>;
  stop(): void;
}

export function createAutoUpdater(deps: AutoUpdaterDeps): AutoUpdater {
  let checking: Promise<AutoUpdateDecision> | undefined;

  const decide = async (): Promise<AutoUpdateDecision> => {
    if (!deps.enabled()) return "off";
    const status = await deps.status();
    const decision = autoUpdateDecision(status, (deps.now ?? Date.now)());
    const version = status.release.latestVersion;
    const command = status.commands.autoUpdate;
    if (decision !== "start" || version === undefined || command === undefined) return decision === "start" ? "wait" : decision;
    await deps.start(version, command);
    deps.log.info({ version }, "background update started");
    return decision;
  };

  const check = (): Promise<AutoUpdateDecision> => {
    checking ??= decide().finally(() => { checking = undefined; });
    return checking;
  };
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const tick = (): void => {
    check().catch((error: unknown) => {
      if (error instanceof AutoUpdateWaits) {
        deps.log.info({ reason: error.message }, "background update waits");
        retrySoon();
        return;
      }
      /** On record as a failed run with its reason; it waits a day like any failure (`autoUpdateDecision`). */
      if (error instanceof UpdateRefusedError) {
        deps.log.info({ reason: error.message }, "background update refused before it started");
        return;
      }
      deps.log.warn({ err: error }, "background update check failed");
    });
  };
  const retrySoon = (): void => {
    if (stopped || retry !== undefined) return;
    retry = setTimeout(() => { retry = undefined; tick(); }, AUTO_UPDATE_BUSY_RETRY_MS);
    retry.unref();
  };
  const first = setTimeout(tick, FIRST_CHECK_MS);
  const every = setInterval(tick, CHECK_EVERY_MS);
  first.unref();
  every.unref();
  return {
    check,
    stop: () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(every);
      if (retry !== undefined) clearTimeout(retry);
    },
  };
}
