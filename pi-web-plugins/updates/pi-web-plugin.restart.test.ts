// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { processStarts, replyLostToRestart, restartLanded } from "./pi-web-plugin.js";

/**
 * A restart started from the Updates page is followed until the process it restarted is back and
 * current; another restart due next (the daemon's, after the web's) is the page's next offer, not a
 * failure of this one (review r23 F4).
 */
describe("whether a page restart landed", () => {
  const answering = { components: { sessiond: { available: true } } };
  const silent = { components: { sessiond: { available: false } } };
  const status = (patch: Record<string, unknown>, daemon: object = answering) => ({ ...daemon, ...patch });

  it("takes the web back once it is current, even when the daemon's restart is due next or the daemon does not answer", () => {
    expect([
      restartLanded(status({ update: { kind: "restart-web" } }), "web"),
      restartLanded(status({ update: { kind: "restart-daemon", required: true } }), "web"),
      restartLanded(status({ update: { kind: "current" } }, silent), "web"),
      restartLanded(undefined, "web"),
    ]).toEqual([false, true, true, false]);
  });

  it("takes the daemon back once it answers on the installed version with nothing waiting", () => {
    expect([
      restartLanded(status({ update: { kind: "current" }, waitingForDaemonRestart: ["Goal"] }), "sessiond"),
      restartLanded(status({ update: { kind: "restart-daemon", required: true } }), "sessiond"),
      restartLanded(status({ update: { kind: "restart-daemon", required: false } }), "sessiond"),
      restartLanded(status({ update: { kind: "current" } }, silent), "sessiond"),
      restartLanded(undefined, "sessiond"),
      restartLanded(status({ update: { kind: "current" } }), "sessiond"),
    ]).toEqual([false, false, false, false, false, true]);
  });

  it("takes both back only when both are", () => {
    expect([
      restartLanded(status({ update: { kind: "restart-web" } }), "all"),
      restartLanded(status({ update: { kind: "current" }, waitingForDaemonRestart: ["Goal"] }), "all"),
      restartLanded(status({ update: { kind: "current" } }), "all"),
    ]).toEqual([false, false, true]);
  });
});

/** A restart of the web server can take the connection down before its own reply arrives. */
describe("a restart request that failed", () => {
  const refused = Object.assign(new Error("PI WEB runs in a container"), { status: 409 });
  const gatewayLostIt = Object.assign(new Error("Bad gateway"), { status: 502 });
  const noAnswer = new TypeError("Failed to fetch");

  it("is followed like one that was taken when the web server went away before it answered", () => {
    expect([replyLostToRestart("web", noAnswer), replyLostToRestart("all", noAnswer), replyLostToRestart("web", gatewayLostIt), replyLostToRestart("all", "aborted")]).toEqual([true, true, true, true]);
  });

  it("is a failure when the server answered with a refusal, and always for the daemon alone, whose restart leaves the web server up", () => {
    expect([replyLostToRestart("web", refused), replyLostToRestart("all", refused), replyLostToRestart("sessiond", noAnswer), replyLostToRestart("sessiond", gatewayLostIt)]).toEqual([false, false, false, false]);
  });
});

/**
 * A restart nothing was due for leaves the status as it was: only another start time says the
 * process is a new one (review r47, r49, bob).
 */
describe("a restart that changes nothing the status asks for", () => {
  const at = (web: number | undefined, sessiond: number | undefined) => ({
    update: { kind: "current" },
    components: { web: { available: true, ...(web === undefined ? {} : { startedAt: web }) }, sessiond: { available: true, ...(sessiond === undefined ? {} : { startedAt: sessiond }) } },
  });
  const before = processStarts(at(100, 200));

  it("reads each process's start time, and none where the machine reports none", () => {
    expect([before, processStarts(at(undefined, undefined)), processStarts(undefined)]).toEqual([{ web: 100, sessiond: 200 }, {}, {}]);
  });

  it("is back only once the restarted process started anew", () => {
    expect([
      restartLanded(at(100, 200), "web", before),
      restartLanded(at(150, 200), "web", before),
      restartLanded(at(100, 200), "sessiond", before),
      restartLanded(at(100, 250), "sessiond", before),
      restartLanded(at(150, 200), "all", before),
      restartLanded(at(150, 250), "all", before),
    ]).toEqual([false, true, false, true, false, true]);
  });

  it("falls back to the status alone for a machine that reports no start time, before or after", () => {
    expect([
      restartLanded(at(100, 200), "all", {}),
      restartLanded(at(undefined, undefined), "all", before),
      restartLanded(at(undefined, 200), "web", before),
    ]).toEqual([true, true, true]);
  });
});
