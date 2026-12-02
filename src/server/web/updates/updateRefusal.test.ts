import { describe, expect, it } from "vitest";
import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import type { PiWebUpdateState } from "../../../shared/pluginApiTypes.js";
import { updateRefusal } from "./updateRefusal.js";

const status = (update: PiWebUpdateState | undefined): PiWebStatusResponse => ({
  packageName: "@gang-of-beads/pi-web",
  generatedAt: "2026-12-02T10:00:00.000Z",
  components: { web: { component: "web", label: "Web/UI", stale: false, available: true }, sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true } },
  release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false },
  commands: { update: "u" },
  messages: [],
  ...(update === undefined ? {} : { update }),
});

/** A page read before the version was installed another way pressed Try again: the machine refuses a reinstall nobody asked for (review r26 F8). */
describe("whether the machine starts an update a reader asked for", () => {
  it("starts one where there is something to install, or the release check could not say", () => {
    const starts: PiWebUpdateState[] = [{ kind: "available", version: "2" }, { kind: "failed", version: "2", at: "t", reason: "r" }, { kind: "background", version: "2" }, { kind: "unknown", reason: "check-failed" }];
    expect([...starts.map((update) => updateRefusal(status(update))), updateRefusal(status(undefined))]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("refuses with its reason everywhere else", () => {
    expect([
      updateRefusal(status({ kind: "current" })),
      updateRefusal(status({ kind: "updating", version: "2", startedAt: "t", by: "reader" })),
      updateRefusal(status({ kind: "restart-web", installed: "2", running: "1" })),
      updateRefusal(status({ kind: "manual", version: "2" })),
    ]).toEqual([
      "there is nothing to install: this is the newest release",
      "an update to 2 is already under way",
      "PI WEB 2 is already installed; restart PI WEB to finish",
      "this machine updates by hand",
    ]);
  });

  it("starts one on Windows, which stops PI WEB to update, only while no session runs and no terminal is open there, and not when that is unknown", () => {
    const windows = (runningSessions: readonly string[] | undefined, openTerminals: number | "absent" = 0): PiWebStatusResponse => {
      const base = status({ kind: "available", version: "2" });
      return { ...base, release: { ...base.release, latestVersion: "2" }, components: { ...base.components, web: { ...base.components.web, platform: "win32" } }, ...(runningSessions === undefined ? {} : { runningSessions }), ...(openTerminals === "absent" ? {} : { openTerminals }) };
    };
    expect([windows([]), windows(["api · fix"]), windows(["a", "b"]), windows([], 2), windows(undefined), windows([], "absent")].map(updateRefusal)).toEqual([
      undefined,
      "PI WEB stops while it updates on Windows; try again once nothing runs there (now: api · fix)",
      "PI WEB stops while it updates on Windows; try again once nothing runs there (now: a, b)",
      "PI WEB stops while it updates on Windows; try again once nothing runs there (now: 2 open terminals)",
      "PI WEB stops while it updates on Windows, and the session daemon did not say whether a session is running or a terminal is open",
      "PI WEB stops while it updates on Windows, and the session daemon did not say whether a session is running or a terminal is open",
    ]);
    expect(updateRefusal({ ...windows(["a"]), update: { kind: "current" } })).toBe("there is nothing to install: this is the newest release");
  });

  it("starts none on Windows without a release check that named the version, which would only reinstall the one it has", () => {
    const base = status({ kind: "unknown", reason: "check-failed" });
    const windows: PiWebStatusResponse = { ...base, components: { ...base.components, web: { ...base.components.web, platform: "win32" } }, runningSessions: [], openTerminals: 0 };
    expect([updateRefusal(windows), updateRefusal({ ...windows, release: { ...windows.release, latestVersion: "2" } }), updateRefusal(base)]).toEqual(["the newest release is not known; check for updates first", undefined, undefined]);
  });
});
