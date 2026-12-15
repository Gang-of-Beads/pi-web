import { describe, expect, it } from "vitest";
import { reloadedVersions, restartHasLanded, reloadOffer, storedReloadedVersions, versionNotice } from "./versionSkew";

/**
 * A tab keeps running the bundle it loaded across server upgrades, and every
 * client-side fix shipped in between reads as still broken. The offer names
 * the server version exactly when it differs; unknown answers offer nothing,
 * because absence is not evidence of staleness.
 */
describe("the reload offer", () => {
  it("offers the server version when it differs", () => {
    expect(reloadOffer("1.202609.12", "1.202609.13")).toBe("1.202609.13");
  });

  it("offers nothing when the versions agree", () => {
    expect(reloadOffer("1.202609.12", "1.202609.12")).toBeUndefined();
  });

  it("offers nothing when either side is unknown", () => {
    expect(reloadOffer("1.202609.12", undefined)).toBeUndefined();
    expect(reloadOffer("1.202609.12", "")).toBeUndefined();
    expect(reloadOffer("", "1.202609.13")).toBeUndefined();
  });

  it("treats the placeholder version as unknown rather than as an update", () => {
    expect(reloadOffer("1.202609.12", "0.0.0-dev")).toBeUndefined();
    expect(reloadOffer("0.0.0-dev", "1.202609.13")).toBeUndefined();
  });
});

describe("a restart asked from the strip", () => {
  const stale = (process: "web" | "sessiond") => ({ runtimeVersion: "2.0.0", pendingRestart: { process, installedVersion: "2.0.1", runningVersion: "2.0.0" } });

  it("has landed only once the named process is known to be current", () => {
    expect({
      webNoAnswer: restartHasLanded(undefined, "web"),
      webStillStale: restartHasLanded(stale("web"), "web"),
      webCurrentDaemonStale: restartHasLanded(stale("sessiond"), "web"),
      webCurrent: restartHasLanded({ runtimeVersion: "2.0.1" }, "web"),
      daemonStillStale: restartHasLanded(stale("sessiond"), "sessiond"),
      daemonDown: restartHasLanded({ runtimeVersion: "2.0.1", sessiondUnavailable: true }, "sessiond"),
      daemonCurrent: restartHasLanded({ runtimeVersion: "2.0.1" }, "sessiond"),
      webRestartWhileDaemonDown: restartHasLanded({ runtimeVersion: "2.0.1", sessiondUnavailable: true }, "web"),
    }).toEqual({ webNoAnswer: false, webStillStale: false, webCurrentDaemonStale: true, webCurrent: true, daemonStillStale: false, daemonDown: false, daemonCurrent: true, webRestartWhileDaemonDown: true });
  });
});

describe("the versions a tab reloaded itself for", () => {
  it("are every one it kept, so two versions answering in turn are each reloaded for once", () => {
    expect([reloadedVersions(undefined), reloadedVersions(""), reloadedVersions("2.202612.3"), reloadedVersions(storedReloadedVersions(["2.202612.3", "2.202612.4"]))]).toEqual([
      [],
      [],
      ["2.202612.3"],
      ["2.202612.3", "2.202612.4"],
    ]);
  });
});

describe("the strip a page shows about its server's version", () => {
  const daemonBehind = { process: "sessiond", installedVersion: "2.0.0", runningVersion: "1.0.0" } as const;
  const webBehind = { process: "web", installedVersion: "2.0.0", runningVersion: "1.0.0" } as const;

  it("reloads an old page although the session daemon still waits for its restart: the web process is the new build", () => {
    expect(versionNotice("1.0.0", { runtimeVersion: "2.0.0", pendingRestart: daemonBehind })).toEqual({ kind: "reload", serverVersion: "2.0.0" });
  });

  it("asks for a restart, never a reload, where the web process itself is behind its installed build", () => {
    expect(versionNotice("2.0.0", { runtimeVersion: "1.0.0", pendingRestart: webBehind })).toEqual({ kind: "restart", ...webBehind });
  });

  it("names the daemon's restart once the page is the server's build, and nothing when all agree or nothing is known", () => {
    expect([
      versionNotice("2.0.0", { runtimeVersion: "2.0.0", pendingRestart: daemonBehind }),
      versionNotice("2.0.0", { runtimeVersion: "2.0.0" }),
      versionNotice("2.0.0", undefined),
      versionNotice("2.0.0", { runtimeVersion: "2.0.0", pendingRestart: { process: "sessiond", installedVersion: "0.0.0-dev", runningVersion: "1.0.0" } }),
    ]).toEqual([{ kind: "restart", ...daemonBehind }, { kind: "none" }, { kind: "none" }, { kind: "none" }]);
  });
});
