// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { restartLanded } from "./pi-web-plugin.js";

/**
 * A restart started from the Updates page is followed until the process it restarted is back and
 * current; another restart due next (the daemon's, after the web's) is the page's next offer, not a
 * failure of this one (review r23 F4).
 */
describe("whether a page restart landed", () => {
  const answering = { components: { sessiond: { available: true } } };
  const silent = { components: { sessiond: { available: false } } };
  const status = (patch: Record<string, unknown>, daemon: object = answering) => ({ ...daemon, ...patch });

  it("takes the web back once it is current, even when the daemon's restart is due next", () => {
    expect([
      restartLanded(status({ update: { kind: "restart-web" } }), "web"),
      restartLanded(status({ update: { kind: "restart-daemon", required: true } }), "web"),
      restartLanded(status({ update: { kind: "current" } }, silent), "web"),
    ]).toEqual([false, true, false]);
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
