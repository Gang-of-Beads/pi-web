import { describe, expect, it } from "vitest";
import { daemonRestartLanded, daemonStripWords, stripRunning, stripChoice, stripDismissalKey, updateStateKey, updateStrip, waitingDismissalSpent } from "./updateStateWords.js";

describe("what the version strip speaks about", () => {
  it("shows an update under way, a failure, and a web restart", () => {
    expect([
      updateStrip({ kind: "updating", version: "2.0.0", startedAt: "", by: "reader" }),
      updateStrip({ kind: "failed", version: "2.0.0", at: "", reason: "x" }),
      updateStrip({ kind: "restart-web", installed: "2.0.0", running: "1.0.0" }),
    ]).toEqual(["updating", "failed", "restart-web"]);
  });

  it("asks for a session-daemon restart only when the web build needs it", () => {
    expect([
      updateStrip({ kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: true }),
      updateStrip({ kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
    ]).toEqual(["restart-daemon", "none"]);
  });

  it("leaves news to the pop-up and the Updates page", () => {
    expect([
      updateStrip({ kind: "available", version: "2.0.0" }),
      updateStrip({ kind: "manual", version: "2.0.0" }),
      updateStrip({ kind: "background", version: "2.0.0" }),
      updateStrip({ kind: "current" }),
      updateStrip({ kind: "unknown", reason: "not-checked" }),
      updateStrip(undefined),
    ]).toEqual(["none", "none", "none", "none", "none", "none"]);
  });

  it("takes a page older than its server from the version answer, and every restart from the state", () => {
    expect([
      stripChoice("reload", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
      stripChoice("restart", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
      stripChoice("restart", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: true }),
      stripChoice("restart", { kind: "restart-web", installed: "2.0.0", running: "1.0.0" }),
      stripChoice("restart", { kind: "current" }),
    ]).toEqual(["reload", "none", "restart-daemon", "restart-web", "none"]);
  });

  it("keys a dismissal by the state and what it is about", () => {
    expect([updateStateKey({ kind: "failed", version: "2.0.0", at: "", reason: "x" }), updateStateKey({ kind: "current" })])
      .toEqual(["failed:2.0.0", "current:"]);
  });
});

describe("what closing the strip hides", () => {
  const failed = { kind: "failed", version: "2.0.0", at: "2026-11-30T00:00:00.000Z", reason: "exit 1" } as const;

  it("hides the strip that is drawn: the state's, even while the page's versions say restart", () => {
    expect(stripDismissalKey(stripChoice("restart", failed), "restart:1.0.0:2.0.0", failed)).toBe(updateStateKey(failed));
  });

  it("hides a reload by the versions it is about", () => {
    expect(stripDismissalKey(stripChoice("reload", failed), "reload:1.0.0:2.0.0", failed)).toBe("reload:1.0.0:2.0.0");
  });
});

describe("plugins that wait for the session daemon", () => {
  const waiting = ["Background runs"];
  const STATES = [
    { kind: "updating", version: "2.202612.1", startedAt: "2026-12-01T10:00:00.000Z", by: "reader" },
    { kind: "failed", version: "2.202612.1", at: "2026-12-01T10:00:00.000Z", reason: "The update command failed (exit 1)." },
    { kind: "restart-web", installed: "2.202612.1", running: "2.202612.0" },
    { kind: "restart-daemon", installed: "2.202612.1", running: "2.202612.0", required: false },
    { kind: "background", version: "2.202612.1" },
    { kind: "available", version: "2.202612.1" },
    { kind: "manual", version: "2.202612.1" },
    { kind: "current" },
    { kind: "unknown", reason: "not-checked" },
  ] as const;

  it("make the daemon's restart a strip in every state but an update under way, a failure and a web restart", () => {
    expect(Object.fromEntries(STATES.map((state) => [state.kind, [updateStrip(state), updateStrip(state, waiting)]]))).toEqual({
      updating: ["updating", "updating"],
      failed: ["failed", "failed"],
      "restart-web": ["restart-web", "restart-web"],
      "restart-daemon": ["none", "restart-daemon"],
      background: ["none", "restart-daemon"],
      available: ["none", "restart-daemon"],
      manual: ["none", "restart-daemon"],
      current: ["none", "restart-daemon"],
      unknown: ["none", "restart-daemon"],
    });
    expect([updateStrip(undefined, waiting), stripChoice("reload", { kind: "current" }, waiting)]).toEqual(["restart-daemon", "reload"]);
    const background = { ...STATES[0], by: "background" } as const;
    expect([updateStrip(background), updateStrip(background, waiting)]).toEqual(["none", "restart-daemon"]);
  });

  it("key a closed strip by who waits, so a plugin that starts waiting later shows again", () => {
    const current = { kind: "current" } as const;
    expect([
      stripDismissalKey("restart-daemon", undefined, current, ["Background runs"]),
      stripDismissalKey("restart-daemon", undefined, current, ["Background runs", "Voice"]),
      stripDismissalKey("restart-daemon", undefined, { kind: "restart-daemon", installed: "2", running: "1", required: true }, []),
    ]).toEqual(["current:|waiting:Background runs", "current:|waiting:Background runs,Voice", "restart-daemon:2"]);
  });

  it("say what the restart finishes and what it stops", () => {
    expect([
      daemonStripWords({ kind: "current" }, ["Background runs"], ["pi web", "nix-config"]),
      daemonStripWords({ kind: "restart-daemon", installed: "2.202612.1", running: "2.202611.14", required: false }, ["Updates", "Goals"], []),
      daemonStripWords({ kind: "restart-daemon", installed: "2.202612.1", running: "2.202611.9", required: true }, [], []),
      daemonStripWords({ kind: "restart-daemon", installed: "2.202612.1", running: "2.202611.9", required: true }, ["Goals"], ["one"]),
      daemonStripWords({ kind: "current" }, ["Updates", "Goals", "Voice"], undefined),
    ]).toEqual([
      "Background runs waits for a restart, which stops 2 running sessions.",
      "Updates and Goals wait for a restart: nothing is running right now.",
      "PI WEB 2.202612.1 is installed. Restart to finish: nothing is running right now.",
      "PI WEB 2.202612.1 is installed and Goals waits for the restart. Restart to finish, which stops 1 running session.",
      "Updates, Goals and Voice wait for a restart.",
    ]);
  });

  it("take what runs from the live flag first, and never say a stale nothing or a stale count", () => {
    expect([
      stripRunning(false, ["old"]),
      stripRunning(true, ["a"]),
      stripRunning(true, []),
      stripRunning(true, undefined),
      stripRunning(undefined, []),
      stripRunning(undefined, undefined),
    ]).toEqual([[], undefined, undefined, undefined, [], undefined]);
  });
});

describe("after the session daemon restarted for waiting plugins", () => {
  it("forgets a closed waiting strip once nothing waits, and only a waiting one", () => {
    expect([
      waitingDismissalSpent("current:|waiting:Background runs", []),
      waitingDismissalSpent("current:|waiting:Background runs", ["Background runs"]),
      waitingDismissalSpent("restart-daemon:2", []),
      waitingDismissalSpent(undefined, []),
    ]).toEqual([true, false, false, false]);
  });

  it("asks for the daemon's restart once it has waited a day, as a strip of its own, in words that say so", () => {
    const waitedADay = { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false, overdue: true } as const;
    const behind = { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false } as const;
    expect([updateStrip(waitedADay), updateStrip(behind), updateStateKey(waitedADay), updateStateKey(behind)]).toEqual(["restart-daemon", "none", "restart-daemon:2.0.0:overdue", "restart-daemon:2.0.0"]);
    expect([daemonStripWords(waitedADay, [], []), daemonStripWords(waitedADay, ["Goal"], ["api · fix"])]).toEqual([
      "PI WEB 2.0.0 was installed at least a day ago and the session daemon still runs 1.0.0. Restart to finish: nothing is running right now.",
      "PI WEB 2.0.0 was installed at least a day ago and the session daemon still runs 1.0.0; Goal waits for its restart. Restart to finish, which stops 1 running session.",
    ]);
  });

  it("calls the restart landed once the daemon answers and none of the waited plugins still waits", () => {
    const daemon = (available: boolean, waiting?: readonly string[]) => ({ components: { sessiond: { available } }, ...(waiting === undefined ? {} : { waitingForDaemonRestart: waiting }) });
    expect([
      daemonRestartLanded(daemon(true, ["Goal"]), ["Goal"]),
      daemonRestartLanded(daemon(false), ["Goal"]),
      daemonRestartLanded(undefined, ["Goal"]),
      daemonRestartLanded(daemon(true), ["Goal"]),
      daemonRestartLanded(daemon(true, ["Voice"]), ["Goal"]),
    ]).toEqual([false, false, false, true, true]);
  });
});
