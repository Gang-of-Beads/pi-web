import { describe, expect, it } from "vitest";
import type { PiWebPluginServerInfo } from "../../shared/apiTypes.js";
import { pluginRestartVerdict, readablePluginId, type PluginRestartFacts } from "./pluginRestartVerdict.js";

const SIDES = {
  current: { state: "active", staleRevision: false },
  stale: { state: "active", staleRevision: true },
  "not loaded": { state: "missing", staleRevision: false },
  "turned off since": { state: "disabled", staleRevision: false },
  failed: { state: "failed", staleRevision: false },
  "failed, newer on disk": { state: "failed", staleRevision: true },
  incompatible: { state: "incompatible", staleRevision: false },
  unhealthy: { state: "active", staleRevision: false, health: { status: "unhealthy" } },
  silent: { state: "unknown", staleRevision: false },
} as const satisfies Record<string, Pick<PiWebPluginServerInfo, "state" | "staleRevision" | "health">>;

type Side = keyof typeof SIDES;

function info(side: Side): PiWebPluginServerInfo {
  return { ...SIDES[side], restartRequired: false, disableCommand: "pi-web plugins disable x --restart" };
}

function facts(runs: PluginRestartFacts["runs"], daemon: Side, web: Side, hasPage = true): PluginRestartFacts {
  return { hasPage, runs, daemon: () => info(daemon), web: () => info(web) };
}

describe("which restart brings a plugin's page back", () => {
  it("answers for the process the plugin runs in, for every state of it", () => {
    const sides = Object.keys(SIDES).filter((key): key is Side => key in SIDES);
    expect({
      daemon: Object.fromEntries(sides.map((side) => [side, pluginRestartVerdict(facts(undefined, side, "silent"))])),
      web: Object.fromEntries(sides.map((side) => [side, pluginRestartVerdict(facts("web", "silent", side))])),
    }).toEqual({
      daemon: {
        current: "none",
        stale: "daemon",
        "not loaded": "daemon",
        "turned off since": "daemon",
        failed: "fault",
        "failed, newer on disk": "daemon",
        incompatible: "fault",
        unhealthy: "fault",
        silent: "unknown",
      },
      web: {
        current: "none",
        stale: "web",
        "not loaded": "web",
        "turned off since": "web",
        failed: "fault",
        "failed, newer on disk": "web",
        incompatible: "fault",
        unhealthy: "fault",
        silent: "unknown",
      },
    });
  });

  it("asks a plugin both processes run for the daemon only when the web process runs the current copy", () => {
    expect([
      pluginRestartVerdict(facts("both", "stale", "current")),
      pluginRestartVerdict(facts("both", "stale", "stale")),
      pluginRestartVerdict(facts("both", "current", "stale")),
      pluginRestartVerdict(facts("both", "stale", "failed")),
      pluginRestartVerdict(facts("both", "silent", "stale")),
      pluginRestartVerdict(facts("both", "current", "current")),
    ]).toEqual(["daemon", "both", "web", "fault", "unknown", "none"]);
  });

  it("brings nothing back for a plugin without a page", () => {
    expect(pluginRestartVerdict(facts(undefined, "stale", "stale", false))).toBe("none");
  });

  it("reads an id as a name until the server half says its own", () => {
    expect(["background-runs", "edge_model", "voice", "pi.web.thing", "--"].map(readablePluginId)).toEqual(["Background runs", "Edge model", "Voice", "Pi web thing", "--"]);
  });
});
