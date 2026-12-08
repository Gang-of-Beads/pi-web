import { describe, expect, it } from "vitest";
import { parseSeenVersions, reloadedVersions, restartHasLanded, reloadOffer, storedReloadedVersions, versionNews, versionNotice } from "./versionSkew";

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

describe("the news of a server that changed since this browser last saw it", () => {
  const server = (web: string, daemon?: string) => ({ runtimeVersion: web, ...(daemon === undefined ? {} : { daemonVersion: daemon }) });

  it("is nothing on a first visit, which only remembers what it saw", () => {
    expect(versionNews("2.0.0", undefined, server("2.0.0", "2.0.0"))).toEqual({ seen: { web: "2.0.0", daemon: "2.0.0" }, news: undefined });
  });

  it("names both versions after an update, and says what restarted", () => {
    const seen = { web: "1.0.0", daemon: "1.0.0" };
    expect([
      versionNews("2.0.0", seen, server("2.0.0", "2.0.0")),
      versionNews("2.0.0", seen, server("2.0.0", "1.0.0")),
      versionNews("2.0.0", seen, server("2.0.0")),
    ]).toEqual([
      { seen: { web: "2.0.0", daemon: "2.0.0" }, news: "PI WEB is now 2.0.0 (was 1.0.0). The web server and the session daemon both restarted; the daemon now runs 2.0.0 (was 1.0.0)." },
      { seen: { web: "2.0.0", daemon: "1.0.0" }, news: "PI WEB is now 2.0.0 (was 1.0.0). The web server restarted; the session daemon still runs 1.0.0." },
      { seen: { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, news: "PI WEB is now 2.0.0 (was 1.0.0)." },
    ]);
  });

  it("says of the daemon only what it saw: one already on the new build did not restart, and one never seen before just runs what it runs", () => {
    expect([
      versionNews("2.0.0", { web: "1.0.0", daemon: "2.0.0" }, server("2.0.0", "2.0.0")).news,
      versionNews("2.0.0", { web: "1.0.0" }, server("2.0.0", "2.0.0")).news,
    ]).toEqual([
      "PI WEB is now 2.0.0 (was 1.0.0). The web server restarted; the session daemon still runs 2.0.0.",
      "PI WEB is now 2.0.0 (was 1.0.0). The web server restarted; the session daemon runs 2.0.0.",
    ]);
  });

  it("keeps, and does not say, that the session daemon alone caught up later: one update is said once", () => {
    expect(versionNews("2.0.0", { web: "2.0.0", daemon: "1.0.0" }, server("2.0.0", "2.0.0"))).toEqual({
      seen: { web: "2.0.0", daemon: "2.0.0" },
      news: undefined,
    });
  });

  it("completes, once, an update that was said before the session daemon answered", () => {
    const silent = server("2.0.0", undefined);
    const said = versionNews("2.0.0", { web: "1.0.0", daemon: "1.0.0" }, silent);
    const waiting = versionNews("2.0.0", said.seen, silent);
    const back = versionNews("2.0.0", waiting.seen, server("2.0.0", "2.0.0"));
    const after = versionNews("2.0.0", back.seen, server("2.0.0", "2.0.0"));
    expect([said, waiting, back, after]).toEqual([
      { seen: { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, news: "PI WEB is now 2.0.0 (was 1.0.0)." },
      { seen: { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, news: undefined },
      { seen: { web: "2.0.0", daemon: "2.0.0" }, news: "The session daemon restarted too and now runs 2.0.0 (was 1.0.0)." },
      { seen: { web: "2.0.0", daemon: "2.0.0" }, news: undefined },
    ]);
    expect([
      versionNews("2.0.0", { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, server("2.0.0", "1.0.0")),
      versionNews("2.0.0", { web: "2.0.0", daemonOwed: true }, server("2.0.0", "2.0.0")),
      versionNews("3.0.0", { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, server("3.0.0", "3.0.0")),
      parseSeenVersions(JSON.stringify({ web: "2.0.0", daemonOwed: true })),
      parseSeenVersions(JSON.stringify({ web: "2.0.0", daemonOwed: "yes" })),
      versionNews("3.0.0", { web: "2.0.0", daemon: "1.0.0", daemonOwed: true }, server("3.0.0")),
    ]).toEqual([
      { seen: { web: "2.0.0", daemon: "1.0.0" }, news: "The session daemon still runs 1.0.0." },
      { seen: { web: "2.0.0", daemon: "2.0.0" }, news: "The session daemon runs 2.0.0." },
      { seen: { web: "3.0.0", daemon: "3.0.0" }, news: "PI WEB is now 3.0.0 (was 2.0.0). The web server and the session daemon both restarted; the daemon now runs 3.0.0 (was 1.0.0)." },
      { web: "2.0.0", daemonOwed: true },
      { web: "2.0.0" },
      { seen: { web: "3.0.0", daemon: "1.0.0", daemonOwed: true }, news: "PI WEB is now 3.0.0 (was 2.0.0)." },
    ]);
  });

  it("says a web version that went down as it says one that went up", () => {
    expect(versionNews("1.0.0", { web: "2.0.0", daemon: "2.0.0" }, server("1.0.0", "2.0.0")).news).toBe("PI WEB is now 1.0.0 (was 2.0.0). The web server restarted; the session daemon still runs 2.0.0.");
  });

  it("says nothing, and keeps what it knew, while the page is not the server's build or the server does not know its version", () => {
    const seen = { web: "1.0.0", daemon: "1.0.0" };
    expect([
      versionNews("1.0.0", seen, server("2.0.0", "2.0.0")),
      versionNews("2.0.0", seen, { runtimeVersion: undefined }),
      versionNews("0.0.0-dev", seen, server("0.0.0-dev")),
    ]).toEqual([{ seen: undefined, news: undefined }, { seen: undefined, news: undefined }, { seen: undefined, news: undefined }]);
  });

  it("says nothing when nothing changed, or when the daemon merely does not answer", () => {
    const seen = { web: "2.0.0", daemon: "2.0.0" };
    expect([versionNews("2.0.0", seen, server("2.0.0", "2.0.0")).news, versionNews("2.0.0", seen, server("2.0.0"))]).toEqual([undefined, { seen, news: undefined }]);
    expect(versionNews("2.0.0", { web: "2.0.0" }, server("2.0.0", "2.0.0"))).toEqual({ seen, news: undefined });
  });

  it("reads what it kept, and takes anything else as a first visit", () => {
    expect([
      parseSeenVersions(JSON.stringify({ web: "2.0.0", daemon: "1.0.0" })),
      parseSeenVersions(JSON.stringify({ web: "2.0.0" })),
      parseSeenVersions("not json"),
      parseSeenVersions(JSON.stringify({ daemon: "1.0.0" })),
      parseSeenVersions("null"),
      parseSeenVersions(undefined),
    ]).toEqual([{ web: "2.0.0", daemon: "1.0.0" }, { web: "2.0.0" }, undefined, undefined, undefined, undefined]);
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
