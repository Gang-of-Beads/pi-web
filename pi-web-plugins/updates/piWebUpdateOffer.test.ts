import { describe, expect, it } from "vitest";
import type { PiWebStatusResponse, PiWebUpdateState } from "@gang-of-beads/pi-web/plugin-api";
import { answeredVersionsFrom, piWebOfferFacts, piWebUpdateOffer, withAnsweredVersion } from "./piWebUpdateOffer";

/** The answer shape is the plugin API's own type, so a change to it on the server breaks this file's typecheck. */
describe("the offer's facts, read from a machine's pi-web/status answer", () => {
  const status = (update: PiWebStatusResponse["update"]) => ({
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-10-01T14:09:11.652Z",
    components: {
      web: { component: "web", label: "Web/UI", stale: false, available: true },
      sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true },
    },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false, checkedAt: "2026-10-01T13:41:34.536Z" },
    commands: { update: "pi-web update" },
    messages: [],
    ...(update === undefined ? {} : { update }),
  }) satisfies PiWebStatusResponse;

  it("reads the state the machine gives, and the version it runs", () => {
    const withVersions = { ...status({ kind: "available", version: "2.202610.1" }), components: { web: { component: "web", label: "Web/UI", stale: false, available: true, runtimeVersion: "2.202609.28", installedVersion: "2.202609.28" } } };
    expect(piWebOfferFacts(withVersions)).toEqual({ updateState: { kind: "available", version: "2.202610.1" }, running: "2.202609.28" });
  });

  it("reads a PI WEB older than the state by its release check and update command", () => {
    const old = { ...status(undefined), release: { packageName: "@gang-of-beads/pi-web", updateAvailable: true, latestVersion: "2.202610.1" } };
    expect([piWebOfferFacts(old).updateState, piWebOfferFacts({ ...old, commands: {} }).updateState]).toEqual([{ kind: "available", version: "2.202610.1" }, { kind: "manual", version: "2.202610.1" }]);
  });

  it("keeps only the two states the pop-up acts on", () => {
    expect([
      piWebOfferFacts(status({ kind: "manual", version: "2.202610.1" })).updateState,
      piWebOfferFacts(status({ kind: "background", version: "2.202610.1" })).updateState,
      piWebOfferFacts(status({ kind: "updating", version: "2.202610.1", startedAt: "2026-10-01T13:00:00.000Z", by: "reader" })).updateState,
    ]).toEqual([{ kind: "manual", version: "2.202610.1" }, undefined, undefined]);
  });

  it("reads the answered versions, and none from an answer of another shape", () => {
    expect([answeredVersionsFrom({ answeredVersions: ["2.202609.9", 3, "2.202610.1"] }), answeredVersionsFrom({ answeredVersions: "x" }), answeredVersionsFrom(undefined)])
      .toEqual([["2.202609.9", "2.202610.1"], [], []]);
  });

  it("knows nothing from an answer of another shape", () => {
    expect([piWebOfferFacts(undefined), piWebOfferFacts({ version: "1.0.0", release: "x", components: [] })])
      .toEqual([{ updateState: undefined, running: undefined }, { updateState: undefined, running: undefined }]);
  });
});

/**
 * Owner's rulings: one popup per version per machine, a version is answered by "Don't remind me about
 * these versions" (closing it reminds a day later), and the popup asks only where the machine's own
 * update state says a reader may act (2026-11-29).
 */
describe("the PI WEB update offer", () => {
  it("offers an available version nobody has answered", () => {
    expect(piWebUpdateOffer({ state: { kind: "available", version: "2.202609.7" }, running: "2.202609.6", answeredVersions: [] }))
      .toEqual({ kind: "offer", running: "2.202609.6", latest: "2.202609.7" });
  });

  it("stays quiet in every state that is not the reader's to act on", () => {
    const states: PiWebUpdateState[] = [{ kind: "background", version: "2.202609.7", waiting: "wifi" }, { kind: "updating", version: "2.202609.7", startedAt: "2026-10-01T13:00:00.000Z", by: "reader" }, { kind: "restart-web", installed: "2.202609.7", running: "2.202609.6" }, { kind: "current" }, { kind: "manual", version: "2.202609.7" }];
    expect(states.map((state) => piWebUpdateOffer({ state, answeredVersions: [] }))).toEqual(Array.from({ length: 5 }, () => ({ kind: "none", reason: "not-available" })));
  });

  it("stays quiet about a version this machine already answered", () => {
    expect(piWebUpdateOffer({ state: { kind: "available", version: "2.202609.7" }, answeredVersions: ["2.202609.7"] }))
      .toEqual({ kind: "none", reason: "answered" });
  });

  it("says it does not know rather than claiming up to date", () => {
    expect(piWebUpdateOffer({ state: undefined, answeredVersions: [] })).toEqual({ kind: "none", reason: "unknown" });
  });

  it("offers again when a newer version appears", () => {
    const answered = withAnsweredVersion([], "2.202609.7");
    expect(piWebUpdateOffer({ state: { kind: "available", version: "2.202609.8" }, answeredVersions: answered }))
      .toMatchObject({ kind: "offer", latest: "2.202609.8" });
  });

  it("keeps one entry per version and bounds what it remembers", () => {
    expect(withAnsweredVersion(["a", "b"], "a")).toEqual(["b", "a"]);
    expect(withAnsweredVersion(Array.from({ length: 20 }, (_, index) => `v${String(index)}`), "next").length).toBe(16);
  });
});
