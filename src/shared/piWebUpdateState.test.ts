import { describe, expect, it } from "vitest";
import type { PiWebUpdateFacts, PiWebUpdateRun } from "./piWebUpdateState.js";
import { DAEMON_RESTART_REMINDER_MS, UPDATE_RUN_TIMEOUT_MS, piWebUpdateState } from "./piWebUpdateState.js";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");
const newer = (left: string, right: string): boolean => left.localeCompare(right, "en", { numeric: true }) > 0;

const base: PiWebUpdateFacts = {
  installed: "2.202611.10",
  webRunning: "2.202611.10",
  daemonRunning: "2.202611.10",
  latest: "2.202611.10",
  release: "current",
  canUpdate: true,
  canUpdateInBackground: true,
  backgroundEnabled: false,
  unmetered: true,
  daemonRequired: undefined,
  run: undefined,
  nowMs: NOW,
  newer,
};

const facts = (patch: Partial<PiWebUpdateFacts>): PiWebUpdateFacts => ({ ...base, ...patch });
const newerRelease = { installed: "2.202611.10", webRunning: "2.202611.10", daemonRunning: "2.202611.10", latest: "2.202611.11", release: "newer" as const };
const run = (patch: Partial<PiWebUpdateRun> = {}): PiWebUpdateRun => ({ version: "2.202611.11", startedAt: new Date(NOW - 60_000).toISOString(), by: "reader", ...patch });

describe("the machine's update state", () => {
  it("puts every state where the ladder puts it: an update under way beats everything", () => {
    expect(piWebUpdateState(facts({ ...newerRelease, run: run(), release: "newer" }))).toEqual({
      kind: "updating", version: "2.202611.11", startedAt: run().startedAt, by: "reader",
    });
  });

  it("takes a run as over once its command ended, and a real version installed as done", () => {
    expect([
      piWebUpdateState(facts({ run: run({ exitCode: 0 }) })).kind,
      piWebUpdateState(facts({ installed: "2.202611.11", run: run({ exitCode: 0 }) })).kind,
      piWebUpdateState(facts({ installed: "2.202611.11", webRunning: "2.202611.11", daemonRunning: "2.202611.11", release: "current", latest: "2.202611.11", run: run({ exitCode: 0 }) })).kind,
    ]).toEqual(["failed", "restart-web", "current"]);
  });

  it("says why a failed run failed, in the reader's words", () => {
    expect([
      piWebUpdateState(facts({ run: run({ exitCode: 2 }) })),
      piWebUpdateState(facts({ run: run({ exitCode: 0 }) })),
      piWebUpdateState(facts({ run: run({ startedAt: new Date(NOW - UPDATE_RUN_TIMEOUT_MS - 1).toISOString() }) })),
    ].map((state) => (state.kind === "failed" ? state.reason : state.kind))).toEqual([
      "The update command failed (exit 2).",
      "The update command finished, but the new version is not installed.",
      "The update did not finish within 30 minutes.",
    ]);
  });

  it("drops a failure once its version runs in a web process started after it ended, and keeps one no restart followed or a git checkout's", () => {
    const failedRun = run({ exitCode: 1, endedAt: new Date(NOW - 30_000).toISOString() });
    const installedSince = { installed: "2.202611.11", webRunning: "2.202611.11", daemonRunning: "2.202611.11", latest: "2.202611.11" };
    const ended = Date.parse(failedRun.endedAt ?? "");
    expect([
      piWebUpdateState(facts({ ...installedSince, run: failedRun, webStartedMs: ended + 60_000 })).kind,
      piWebUpdateState(facts({ ...installedSince, run: failedRun, webStartedMs: ended - 10_000 })).kind,
      piWebUpdateState(facts({ ...installedSince, run: failedRun })).kind,
      piWebUpdateState(facts({ ...installedSince, run: run({ exitCode: 1 }), webStartedMs: NOW })).kind,
      piWebUpdateState(facts({ ...installedSince, run: failedRun, webStartedMs: ended + 60_000, versionFollowsInstall: false })).kind,
      piWebUpdateState(facts({ ...newerRelease, run: failedRun, webStartedMs: ended + 60_000 })).kind,
    ]).toEqual(["current", "failed", "failed", "failed", "failed", "failed"]);
  });

  it("dates a failure by when its command ended", () => {
    const state = piWebUpdateState(facts({ ...newerRelease, run: run({ exitCode: 1, endedAt: "2026-11-29T09:59:30.000Z" }) }));
    expect(state.kind === "failed" ? state.at : state.kind).toBe("2026-11-29T09:59:30.000Z");
  });

  it("takes a run that never said it ended as done once its version is installed (a reboot killed its shell)", () => {
    const longAgo = run({ startedAt: new Date(NOW - UPDATE_RUN_TIMEOUT_MS - 1).toISOString() });
    expect(piWebUpdateState(facts({ installed: "2.202611.11", webRunning: "2.202611.11", daemonRunning: "2.202611.11", latest: "2.202611.11", run: longAgo })).kind).toBe("current");
  });

  it("offers a newer release while the session daemon is silent, and says silent only when there is no release to offer", () => {
    expect([
      piWebUpdateState(facts({ ...newerRelease, daemonRunning: undefined })).kind,
      piWebUpdateState(facts({ daemonRunning: undefined })),
    ]).toEqual(["available", { kind: "unknown", reason: "daemon-silent" }]);
  });

  it("leaves a run from a clock that stepped back as running, not as failed", () => {
    expect(piWebUpdateState(facts({ run: run({ startedAt: new Date(NOW + 3_600_000).toISOString() }) })).kind).toBe("updating");
  });

  it("keeps a running command's last lines for the row", () => {
    expect(piWebUpdateState(facts({ run: run({ tail: "a\nb" }) }))).toMatchObject({ kind: "updating", tail: "a\nb" });
  });

  it("lets a failure speak only for the newest release", () => {
    const failed = facts({ run: run({ exitCode: 1 }) });
    expect([
      piWebUpdateState(failed).kind,
      piWebUpdateState({ ...failed, latest: "2.202611.12", release: "newer", backgroundEnabled: false }).kind,
    ]).toEqual(["failed", "available"]);
  });

  it("asks for a restart, web before session daemon, before any new release", () => {
    expect([
      piWebUpdateState(facts({ ...newerRelease, webRunning: "2.202611.9" })),
      piWebUpdateState(facts({ ...newerRelease, daemonRunning: "2.202611.9" })),
    ]).toEqual([
      { kind: "restart-web", installed: "2.202611.10", running: "2.202611.9" },
      { kind: "restart-daemon", installed: "2.202611.10", running: "2.202611.9", required: false },
    ]);
  });

  it("marks a daemon restart as required only when the web build needs a newer daemon", () => {
    expect([
      piWebUpdateState(facts({ daemonRunning: "2.202611.9", daemonRequired: "2.202611.8" })),
      piWebUpdateState(facts({ daemonRunning: "2.202611.9", daemonRequired: "2.202611.10" })),
    ].map((state) => state.kind === "restart-daemon" && state.required)).toEqual([false, true]);
  });

  it("calls a daemon overdue once the web process has run the installed build for a day, and not before or without knowing when it started", () => {
    const behind = { daemonRunning: "2.202611.9" };
    expect([
      piWebUpdateState(facts({ ...behind, webStartedMs: NOW - DAEMON_RESTART_REMINDER_MS })),
      piWebUpdateState(facts({ ...behind, webStartedMs: NOW - DAEMON_RESTART_REMINDER_MS + 1 })),
      piWebUpdateState(facts(behind)),
    ]).toEqual([
      { kind: "restart-daemon", installed: "2.202611.10", running: "2.202611.9", required: false, overdue: true },
      { kind: "restart-daemon", installed: "2.202611.10", running: "2.202611.9", required: false },
      { kind: "restart-daemon", installed: "2.202611.10", running: "2.202611.9", required: false },
    ]);
  });

  it("reads a new release by who may install it, background first", () => {
    expect([
      piWebUpdateState(facts({ ...newerRelease, canUpdateInBackground: true, backgroundEnabled: true })),
      piWebUpdateState(facts({ ...newerRelease, backgroundEnabled: true, unmetered: false })),
      piWebUpdateState(facts({ ...newerRelease, backgroundEnabled: true, busy: true })),
      piWebUpdateState(facts({ ...newerRelease, backgroundEnabled: true, busy: true, unmetered: false })),
      piWebUpdateState(facts(newerRelease)),
      piWebUpdateState(facts({ ...newerRelease, canUpdate: false })),
    ]).toEqual([
      { kind: "background", version: "2.202611.11" },
      { kind: "background", version: "2.202611.11", waiting: "wifi" },
      { kind: "background", version: "2.202611.11", waiting: "idle" },
      { kind: "background", version: "2.202611.11", waiting: "wifi" },
      { kind: "available", version: "2.202611.11" },
      { kind: "manual", version: "2.202611.11" },
    ]);
  });

  it("never claims a release when the check said nothing, and says why", () => {
    expect([
      piWebUpdateState(facts({ release: "skipped", latest: undefined })),
      piWebUpdateState(facts({ release: "failed", latest: undefined })),
      piWebUpdateState(facts({ release: "newer", latest: undefined })),
      piWebUpdateState(facts({ installed: undefined, release: "current" })),
    ]).toEqual([
      { kind: "unknown", reason: "not-checked" },
      { kind: "unknown", reason: "check-failed" },
      { kind: "current" },
      { kind: "unknown", reason: "no-version" },
    ]);
  });

  it("does not call a daemon that did not answer current", () => {
    expect(piWebUpdateState(facts({ daemonRunning: undefined, installed: "2.202611.11", webRunning: "2.202611.11" }))).toEqual({ kind: "unknown", reason: "daemon-silent" });
    expect(piWebUpdateState(facts({ daemonRunning: undefined, installed: "2.202611.11", webRunning: "2.202611.11", release: "skipped" }))).toEqual({ kind: "unknown", reason: "not-checked" });
    expect(piWebUpdateState(facts({ daemonRunning: undefined, installed: "2.202611.11", webRunning: "2.202611.10" })).kind).toBe("restart-web");
  });
});
