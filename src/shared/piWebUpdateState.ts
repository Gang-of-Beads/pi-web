/**
 * The one state of a machine's PI WEB update (owner, 2026-11-29; docs/design/updates.md).
 *
 * The strip, the update pop-up, the Updates page, Settings and the background updater each read part
 * of a machine's status and decided for themselves, so they contradicted each other on one screen,
 * and none knew an update was under way: the command left and nobody followed it. The machine now
 * says one state, first match wins, and every surface reads it.
 */

import type { PiWebUpdateRun, PiWebUpdateState } from "./pluginApiTypes.js";

export type { PiWebUpdateRun, PiWebUpdateState } from "./pluginApiTypes.js";

export interface PiWebUpdateFacts {
  readonly installed: string | undefined;
  readonly webRunning: string | undefined;
  /** Undefined while the session daemon does not answer: unknown, not current. */
  readonly daemonRunning: string | undefined;
  readonly latest: string | undefined;
  readonly release: "newer" | "current" | "skipped" | "failed";
  /** The reader can start an update here. */
  readonly canUpdate: boolean;
  /** The machine can update itself unattended, and the reader's switch for it. */
  readonly canUpdateInBackground: boolean;
  readonly backgroundEnabled: boolean;
  /** False on a phone that is not on Wi-Fi. */
  readonly unmetered: boolean;
  /** The oldest session daemon build this web build works with; an older one must be restarted. */
  readonly daemonRequired: string | undefined;
  readonly run: PiWebUpdateRun | undefined;
  readonly nowMs: number;
  readonly newer: (left: string, right: string) => boolean;
}

/** A command still running after this long is taken as failed: nothing a reader waits for takes longer. */
export const UPDATE_RUN_TIMEOUT_MS = 30 * 60 * 1000;

type RunVerdict = "none" | "running" | "failed" | "installed";

/**
 * A run is under way until its command says it ended: the status is written by the shell that ran
 * the command, after it, so a successful update's own restart cannot lose it. An exit status answers
 * it; no status for longer than the timeout is a failure.
 */
function runVerdict(facts: PiWebUpdateFacts): RunVerdict {
  const run = facts.run;
  if (run === undefined) return "none";
  /** A command that said it failed failed, whatever the versions look like: the same version can be reinstalled. */
  if (run.exitCode !== undefined) return run.exitCode === 0 && facts.installed !== undefined && !facts.newer(run.version, facts.installed) ? "installed" : "failed";
  /** A stamp from the future (a corrected clock) is no timeout: the run may well be going. */
  const age = facts.nowMs - Date.parse(run.startedAt);
  if (age < 0 || age < UPDATE_RUN_TIMEOUT_MS) return "running";
  /** A run whose shell died before it could write its status (a reboot) may still have installed its version. */
  return facts.installed !== undefined && !facts.newer(run.version, facts.installed) ? "installed" : "failed";
}

function failureReason(run: PiWebUpdateRun): string {
  if (run.exitCode === undefined) return "The update did not finish within 30 minutes.";
  return run.exitCode === 0 ? "The update command finished, but the new version is not installed." : `The update command failed (exit ${String(run.exitCode)}).`;
}

export function piWebUpdateState(facts: PiWebUpdateFacts): PiWebUpdateState {
  const run = facts.run;
  const verdict = runVerdict(facts);
  if (run !== undefined && verdict === "running") return { kind: "updating", version: run.version, startedAt: run.startedAt, by: run.by, ...(run.tail === undefined ? {} : { tail: run.tail }) };
  /** A failure is about the newest release: once a newer one is out, that one is what there is to say. */
  if (run !== undefined && verdict === "failed" && (facts.latest === undefined || !facts.newer(facts.latest, run.version))) {
    return { kind: "failed", version: run.version, at: run.startedAt, reason: failureReason(run), ...(run.tail === undefined ? {} : { tail: run.tail }) };
  }
  const installed = facts.installed;
  if (installed === undefined) return { kind: "unknown", reason: "no-version" };
  if (facts.webRunning !== undefined && facts.newer(installed, facts.webRunning)) return { kind: "restart-web", installed, running: facts.webRunning };
  if (facts.daemonRunning !== undefined && facts.newer(installed, facts.daemonRunning)) {
    return { kind: "restart-daemon", installed, running: facts.daemonRunning, required: facts.daemonRequired !== undefined && facts.newer(facts.daemonRequired, facts.daemonRunning) };
  }
  /** A newer release needs no answer from the daemon: it is said before a silent daemon is. */
  if (facts.release === "newer" && facts.latest !== undefined) {
    if (facts.canUpdateInBackground && facts.backgroundEnabled) return { kind: "background", version: facts.latest, ...(facts.unmetered ? {} : { waiting: "wifi" as const }) };
    return facts.canUpdate ? { kind: "available", version: facts.latest } : { kind: "manual", version: facts.latest };
  }
  if (facts.release === "skipped") return { kind: "unknown", reason: "not-checked" };
  if (facts.release === "failed") return { kind: "unknown", reason: "check-failed" };
  /** A daemon that does not answer has no version to compare: say so rather than call it current (its row in Services says it is silent). */
  if (facts.daemonRunning === undefined && facts.webRunning === installed) return { kind: "unknown", reason: "daemon-silent" };
  return { kind: "current" };
}
