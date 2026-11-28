import { mkdir, readFile, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { piWebDataDir } from "../../../config.js";
import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import type { NativeServiceBackendKind } from "../../../nativeServices/servicePlan.js";

/**
 * The automatic update (owner, 2026-11-28): with the machine's `autoUpdate` switch on, a new PI WEB
 * release is installed in the background, without a question and without a pop-up.
 *
 * It runs the status' `commands.autoUpdate`, which leaves the session daemon alone, so no running
 * session is ended by an update nobody watched; the daemon is restarted by the reader, from the
 * notice that says a restart is due. The web process only decides and starts the command; the
 * command outlives it (it restarts this process).
 *
 * One attempt a version a day: an update that fails (a build error, a registry that lists a version
 * before it serves it) must not be run again on every check, and one whose command restarts this
 * process must not loop. The attempt is remembered on disk for that reason.
 */

export type AutoUpdateDecision = "off" | "current" | "no-command" | "mobile-data" | "tried" | "update";

export interface AutoUpdateFacts {
  readonly enabled: boolean;
  readonly latestVersion: string | undefined;
  readonly updateAvailable: boolean;
  readonly command: string | undefined;
  /** False on a phone that is not on Wi-Fi; true wherever the network is not a phone's. */
  readonly unmetered: boolean;
  readonly lastAttempt: AutoUpdateAttempt | undefined;
  readonly nowMs: number;
}

export interface AutoUpdateAttempt {
  readonly version: string;
  readonly at: string;
}

export const AUTO_UPDATE_RETRY_MS = 24 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 2 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

export function autoUpdateDecision(facts: AutoUpdateFacts): AutoUpdateDecision {
  if (!facts.enabled) return "off";
  if (!facts.updateAvailable || facts.latestVersion === undefined) return "current";
  if (facts.command === undefined) return "no-command";
  if (!facts.unmetered) return "mobile-data";
  const attempted = facts.lastAttempt;
  /** A stamp from the future (a clock since corrected) is no attempt, or it would hold the version back until the clock caught up. */
  const age = attempted === undefined ? Number.NaN : facts.nowMs - Date.parse(attempted.at);
  if (attempted?.version === facts.latestVersion && age >= 0 && age < AUTO_UPDATE_RETRY_MS) return "tried";
  return "update";
}

type Interfaces = ReturnType<typeof networkInterfaces>;

/**
 * Whether a download here is not on a phone's mobile data. Only Termux is a phone (owner): there
 * `wlan0` with a routable address means Wi-Fi carries the traffic, since Android prefers it, and
 * without one the update waits. Other `wlan` interfaces are the phone's own hotspot. Interfaces that
 * cannot be read are not Wi-Fi: waiting is the mistake that costs nothing. Every other machine has
 * no mobile data to spare.
 */
export function unmeteredNetwork(backend: NativeServiceBackendKind | undefined, interfaces: () => Interfaces): boolean {
  if (backend !== "termux") return true;
  try {
    return (interfaces()["wlan0"] ?? []).some((address) => !address.internal && !address.address.toLowerCase().startsWith("fe80:"));
  } catch {
    return false;
  }
}

export function autoUpdateAttemptFile(): string {
  return join(piWebDataDir(), "auto-update.json");
}

export async function readAutoUpdateAttempt(file: string): Promise<AutoUpdateAttempt | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const version: unknown = Reflect.get(parsed, "version");
    const at: unknown = Reflect.get(parsed, "at");
    return typeof version === "string" && typeof at === "string" && !Number.isNaN(Date.parse(at)) ? { version, at } : undefined;
  } catch {
    return undefined;
  }
}

export interface AutoUpdaterDeps {
  /** The reader's switch, read before anything is asked of the registry or the daemon: off costs nothing. */
  readonly enabled: () => boolean;
  readonly status: () => Promise<PiWebStatusResponse>;
  /** Starts the command detached; rejects when it could not be started. */
  readonly start: (command: string) => Promise<void>;
  readonly backend: () => NativeServiceBackendKind | undefined;
  readonly attemptFile: string;
  readonly log: { info: (obj: unknown, msg: string) => void; warn: (obj: unknown, msg: string) => void };
  readonly now?: () => number;
  readonly interfaces?: () => Interfaces;
}

export interface AutoUpdater {
  /** One check now; resolves with what it decided. */
  check(): Promise<AutoUpdateDecision>;
  stop(): void;
}

export function createAutoUpdater(deps: AutoUpdaterDeps): AutoUpdater {
  const now = deps.now ?? Date.now;
  let checking: Promise<AutoUpdateDecision> | undefined;

  const decide = async (): Promise<AutoUpdateDecision> => {
    if (!deps.enabled()) return "off";
    const status = await deps.status();
    const latestVersion = status.release.latestVersion;
    const command = status.commands.autoUpdate;
    const decision = autoUpdateDecision({
      enabled: status.autoUpdate?.enabled === true,
      latestVersion,
      updateAvailable: status.release.updateAvailable,
      command,
      unmetered: unmeteredNetwork(deps.backend(), deps.interfaces ?? networkInterfaces),
      lastAttempt: await readAutoUpdateAttempt(deps.attemptFile),
      nowMs: now(),
    });
    if (decision !== "update" || latestVersion === undefined || command === undefined) return decision;
    /** Written before the start: a command that restarts this process must find its attempt recorded. */
    await mkdir(dirname(deps.attemptFile), { recursive: true });
    await writeFile(deps.attemptFile, `${JSON.stringify({ version: latestVersion, at: new Date(now()).toISOString() })}\n`);
    await deps.start(command);
    deps.log.info({ version: latestVersion }, "automatic update started");
    return decision;
  };

  const check = (): Promise<AutoUpdateDecision> => {
    checking ??= decide().finally(() => { checking = undefined; });
    return checking;
  };
  const tick = (): void => { check().catch((error: unknown) => { deps.log.warn({ err: error }, "automatic update check failed"); }); };
  const first = setTimeout(tick, FIRST_CHECK_MS);
  const every = setInterval(tick, CHECK_EVERY_MS);
  first.unref();
  every.unref();
  return { check, stop: () => { clearTimeout(first); clearInterval(every); } };
}
