import { describe, expect, it, vi } from "vitest";
import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import type { PiWebUpdateModes, PiWebUpdateState } from "../../../shared/pluginApiTypes.js";
import type { DaemonActivity } from "../../shared/runningSessions.js";
import { createIdleDaemonRestarter, idleDaemonRestartDecision, type IdleDaemonRestarterDeps } from "./idleDaemonRestart.js";

const restartDue: PiWebUpdateState = { kind: "restart-daemon", installed: "2.202612.1", running: "2.202612.0", required: false };
const IDLE: DaemonActivity = { runningSessions: [], openTerminals: 0 };

interface Patch {
  readonly modes?: PiWebUpdateModes;
  readonly update?: PiWebUpdateState;
  readonly waiting?: readonly string[];
  readonly activity?: DaemonActivity;
  readonly restart?: boolean;
  readonly autoUpdate?: boolean;
}

function status(patch: Patch): PiWebStatusResponse {
  const activity = patch.activity ?? {};
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-12-02T16:00:00.000Z",
    components: { web: { component: "web", label: "Web/UI", stale: false, available: true, installedVersion: "2.202612.1" }, sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true } },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false },
    commands: {
      ...(patch.restart === false ? {} : { restartSessiond: "systemctl --user restart pi-web-sessiond.service" }),
      ...(patch.autoUpdate === false ? {} : { autoUpdate: "npm install -g @gang-of-beads/pi-web && systemctl --user restart pi-web.service" }),
    },
    messages: [],
    updateModes: patch.modes ?? { piWeb: "auto", extensions: "ask" },
    ...(patch.update === undefined ? {} : { update: patch.update }),
    ...(patch.waiting === undefined ? {} : { waitingForDaemonRestart: patch.waiting }),
    ...(activity.runningSessions === undefined ? {} : { runningSessions: activity.runningSessions }),
    ...(activity.openTerminals === undefined ? {} : { openTerminals: activity.openTerminals }),
  };
}

describe("when Auto restarts the session daemon by itself", () => {
  it("restarts it once nothing runs and no terminal is open, for what an Auto subject installed", () => {
    expect([
      idleDaemonRestartDecision(status({ update: restartDue, activity: IDLE })),
      idleDaemonRestartDecision(status({ modes: { piWeb: "ask", extensions: "auto" }, waiting: ["goals"], activity: IDLE })),
    ]).toEqual(["restart", "restart"]);
  });

  it("waits while a session runs, a terminal is open, an update is under way, or the daemon does not say", () => {
    expect([
      idleDaemonRestartDecision(status({ update: restartDue, activity: { runningSessions: ["api · fix"], openTerminals: 0 } })),
      idleDaemonRestartDecision(status({ update: restartDue, activity: { runningSessions: [], openTerminals: 1 } })),
      idleDaemonRestartDecision(status({ modes: { piWeb: "auto", extensions: "auto" }, update: { kind: "updating", version: "2.202612.2", startedAt: "t", by: "background" }, waiting: ["goals"], activity: IDLE })),
      idleDaemonRestartDecision(status({ update: restartDue, activity: { runningSessions: [] } })),
      idleDaemonRestartDecision(status({ update: restartDue })),
    ]).toEqual(["busy", "busy", "busy", "busy", "busy"]);
  });

  it("leaves alone what Auto did not install, what Auto cannot install here, what cannot be restarted here, and a machine without Auto", () => {
    expect([
      idleDaemonRestartDecision(status({ modes: { piWeb: "ask", extensions: "auto" }, update: restartDue, activity: IDLE })),
      idleDaemonRestartDecision(status({ modes: { piWeb: "auto", extensions: "ask" }, waiting: ["goals"], activity: IDLE })),
      idleDaemonRestartDecision(status({ update: restartDue, activity: IDLE, autoUpdate: false })),
      idleDaemonRestartDecision(status({ update: restartDue, activity: IDLE, restart: false })),
      idleDaemonRestartDecision(status({ update: { kind: "current" }, activity: IDLE })),
      idleDaemonRestartDecision(status({ modes: { piWeb: "ask", extensions: "quiet" }, update: restartDue, activity: IDLE })),
    ]).toEqual(["nothing-due", "nothing-due", "nothing-due", "nothing-due", "nothing-due", "off"]);
  });
});

describe("the idle restarter", () => {
  const log = { info: vi.fn(), warn: vi.fn() };
  const due = status({ update: restartDue, activity: IDLE });

  function restarter(patch: Partial<IdleDaemonRestarterDeps>): ReturnType<typeof createIdleDaemonRestarter> {
    return createIdleDaemonRestarter({
      enabled: () => true,
      status: () => Promise.resolve(due),
      freshStatus: () => Promise.resolve(due),
      activity: () => Promise.resolve(IDLE),
      busy: () => false,
      restartSupported: () => true,
      restart: () => Promise.resolve(),
      log,
      ...patch,
    });
  }

  async function checkOnce(patch: Partial<IdleDaemonRestarterDeps>): Promise<string> {
    const subject = restarter(patch);
    try {
      return await subject.check();
    } finally {
      subject.stop();
    }
  }

  it("restarts only when the fresh status and the daemon's last answer still find nothing running, and nothing of its own under way", async () => {
    const restart = vi.fn(() => Promise.resolve());
    expect([
      await checkOnce({ restart }),
      await checkOnce({ restart, freshStatus: () => Promise.resolve(status({ update: restartDue, activity: { runningSessions: ["api · fix"], openTerminals: 0 } })) }),
      await checkOnce({ restart, activity: () => Promise.resolve({ runningSessions: [], openTerminals: 1 }) }),
      await checkOnce({ restart, activity: () => Promise.resolve({}) }),
      await checkOnce({ restart, busy: () => true }),
    ]).toEqual(["restart", "busy", "busy", "busy", "busy"]);
    expect(restart).toHaveBeenCalledOnce();
  });

  it("reads nothing with neither mode on Auto, or where this deployment cannot restart its daemon", async () => {
    const read = vi.fn(() => Promise.resolve(due));
    expect([await checkOnce({ enabled: () => false, status: read }), await checkOnce({ restartSupported: () => false, status: read })]).toEqual(["off", "nothing-due"]);
    expect(read).not.toHaveBeenCalled();
  });

  it("does not read the fresh status while the cached one has nothing due", async () => {
    const freshStatus = vi.fn(() => Promise.resolve(due));
    expect(await checkOnce({ status: () => Promise.resolve(status({ update: { kind: "current" }, activity: IDLE })), freshStatus })).toBe("nothing-due");
    expect(freshStatus).not.toHaveBeenCalled();
  });

  it("does not retry a refused restart for the same due state, and retries once something else is due", async () => {
    const restart = vi.fn(() => Promise.reject(new Error("the installed services do not run this PI WEB")));
    let current = due;
    const subject = restarter({ restart, status: () => Promise.resolve(current), freshStatus: () => Promise.resolve(current) });
    await expect(subject.check()).rejects.toThrow("do not run this PI WEB");
    expect(await subject.check()).toBe("nothing-due");
    current = status({ update: { ...restartDue, installed: "2.202612.2" }, activity: IDLE });
    await expect(subject.check()).rejects.toThrow("do not run this PI WEB");
    subject.stop();
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it("restarts once for a due state that the restart does not settle, and again for the next one", async () => {
    const restart = vi.fn(() => Promise.resolve());
    let current = due;
    const subject = restarter({ restart, status: () => Promise.resolve(current), freshStatus: () => Promise.resolve(current) });
    const stillDue = [await subject.check(), await subject.check(), await subject.check()];
    current = status({ update: { kind: "current" }, activity: IDLE });
    const settled = await subject.check();
    current = due;
    const dueAgain = [await subject.check(), await subject.check()];
    subject.stop();
    expect([stillDue, settled, dueAgain]).toEqual([["restart", "nothing-due", "nothing-due"], "nothing-due", ["restart", "nothing-due"]]);
    expect(restart).toHaveBeenCalledTimes(2);
  });

  it("runs one check at a time", async () => {
    const restart = vi.fn(() => Promise.resolve());
    const subject = restarter({ restart });
    const [first, second] = await Promise.all([subject.check(), subject.check()]);
    subject.stop();
    expect([first, second]).toEqual(["restart", "restart"]);
    expect(restart).toHaveBeenCalledOnce();
  });
});
