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
  /** The update stops the session daemon here (Windows) and work runs on it, or whether any does is not known. */
  readonly busy?: boolean;
  /** The oldest session daemon build this web build works with; an older one must be restarted. */
  readonly daemonRequired: string | undefined;
  readonly run: PiWebUpdateRun | undefined;
  /** When the web process that answers started (epoch ms, taken once at its start): a failure that ended before it, for the version it runs, is over, and a daemon still behind a day after it is overdue. */
  readonly webStartedMs?: number;
  /** A git checkout's version moves with `git pull`, before its build: a version there says nothing about an install finishing. */
  readonly versionFollowsInstall?: boolean;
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
  /** A command that said it failed failed, until its version runs in a web process started after it ended (`supersededFailure`). */
  if (run.exitCode !== undefined) return run.exitCode === 0 && facts.installed !== undefined && !facts.newer(run.version, facts.installed) ? "installed" : supersededFailure(facts, run);
  /** A stamp from the future (a corrected clock) is no timeout: the run may well be going. */
  const age = facts.nowMs - Date.parse(run.startedAt);
  if (age < 0 || age < UPDATE_RUN_TIMEOUT_MS) return "running";
  /** A run whose shell died before it could write its status (a reboot) may still have installed its version. */
  return facts.installed !== undefined && !facts.newer(run.version, facts.installed) ? "installed" : "failed";
}

/**
 * A failed run is over once its version runs in a web process started after the run ended (owner,
 * 2026-12-02: the page kept "did not install" beside the version it named, installed by hand
 * since). A failed reinstall of the version already running still reads as failed: no restart
 * followed it. A git checkout never: its version moves with the pull, before the build that can
 * still fail.
 */
function supersededFailure(facts: PiWebUpdateFacts, run: PiWebUpdateRun): RunVerdict {
  const started = facts.webStartedMs;
  const running = facts.webRunning;
  const ended = run.endedAt === undefined ? Number.NaN : Date.parse(run.endedAt);
  if (facts.versionFollowsInstall === false || started === undefined || running === undefined || Number.isNaN(ended) || facts.newer(run.version, running)) return "failed";
  return started > ended ? "installed" : "failed";
}

/**
 * The exit status PI WEB records for an update it refused or could not start (`updateRun.ts`); its
 * log says why. No shell exits with it, so a command's own status (127 for one not found) never reads
 * as an update that did not start.
 */
export const UPDATE_NOT_STARTED_EXIT = -1;

function failureReason(run: PiWebUpdateRun): string {
  if (run.exitCode === undefined) return "The update did not finish within 30 minutes.";
  if (run.exitCode === UPDATE_NOT_STARTED_EXIT) return "The update did not start.";
  return run.exitCode === 0 ? "The update command finished, but the new version is not installed." : `The update command failed (exit ${String(run.exitCode)}).`;
}

function backgroundWait(facts: PiWebUpdateFacts): { waiting?: "wifi" | "idle" } {
  if (!facts.unmetered) return { waiting: "wifi" };
  return facts.busy === true ? { waiting: "idle" } : {};
}

/**
 * How long a daemon may stay behind the installed build before the reader is asked. A daemon one
 * build behind serves the same page, and Auto restarts it once nothing runs; on a machine where
 * something always runs that moment never comes and nothing said so (owner, 2026-12-07: remind
 * after a day). Counted from the start of the web process, which an update restarts. Any other
 * restart of the web process starts the day again, so a machine whose web process restarts more
 * often than daily is not reminded: the time the daemon fell behind is not kept anywhere.
 */
export const DAEMON_RESTART_REMINDER_MS = 24 * 60 * 60 * 1000;

export function piWebUpdateState(facts: PiWebUpdateFacts): PiWebUpdateState {
  const run = facts.run;
  const verdict = runVerdict(facts);
  if (run !== undefined && verdict === "running") return { kind: "updating", version: run.version, startedAt: run.startedAt, by: run.by, ...(run.tail === undefined ? {} : { tail: run.tail }) };
  /** A failure is about the newest release: once a newer one is out, that one is what there is to say. */
  if (run !== undefined && verdict === "failed" && (facts.latest === undefined || !facts.newer(facts.latest, run.version))) {
    return { kind: "failed", version: run.version, at: run.endedAt ?? run.startedAt, reason: failureReason(run), ...(run.tail === undefined ? {} : { tail: run.tail }) };
  }
  const installed = facts.installed;
  if (installed === undefined) return { kind: "unknown", reason: "no-version" };
  if (facts.webRunning !== undefined && facts.newer(installed, facts.webRunning)) return { kind: "restart-web", installed, running: facts.webRunning };
  if (facts.daemonRunning !== undefined && facts.newer(installed, facts.daemonRunning)) {
    const overdue = facts.webStartedMs !== undefined && facts.nowMs - facts.webStartedMs >= DAEMON_RESTART_REMINDER_MS;
    return { kind: "restart-daemon", installed, running: facts.daemonRunning, required: facts.daemonRequired !== undefined && facts.newer(facts.daemonRequired, facts.daemonRunning), ...(overdue ? { overdue: true as const } : {}) };
  }
  /** A newer release needs no answer from the daemon: it is said before a silent daemon is. */
  if (facts.release === "newer" && facts.latest !== undefined) {
    if (facts.canUpdateInBackground && facts.backgroundEnabled) return { kind: "background", version: facts.latest, ...backgroundWait(facts) };
    return facts.canUpdate ? { kind: "available", version: facts.latest } : { kind: "manual", version: facts.latest };
  }
  if (facts.release === "skipped") return { kind: "unknown", reason: "not-checked" };
  if (facts.release === "failed") return { kind: "unknown", reason: "check-failed" };
  /** A daemon that does not answer has no version to compare: say so rather than call it current (its row in Services says it is silent). */
  if (facts.daemonRunning === undefined && facts.webRunning === installed) return { kind: "unknown", reason: "daemon-silent" };
  return { kind: "current" };
}
