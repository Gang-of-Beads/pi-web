import type { NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { describe, expect, it } from "vitest";
import type { PiWebStatusResponse } from "../../../shared/apiTypes";
import type { AutoUpdateStatusFacts } from "./autoUpdate.js";
import { autoUpdateDecision, unmeteredNetwork } from "./autoUpdate.js";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");

const windowsComponents: PiWebStatusResponse["components"] = {
  web: { component: "web", label: "Web/UI", stale: false, available: true, platform: "win32" },
  sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true },
};

function status(update: PiWebStatusResponse["update"] | undefined, autoUpdate = { enabled: true }, command = "update-me"): AutoUpdateStatusFacts {
  return { ...(update === undefined ? {} : { update }), autoUpdate, commands: command === "" ? {} : { autoUpdate: command } };
}

describe("when the background updater starts an update", () => {
  it("starts only where the machine says a background update is due", () => {
    expect([
      autoUpdateDecision(status({ kind: "background", version: "2.0.0" }), NOW),
      autoUpdateDecision(status({ kind: "background", version: "2.0.0", waiting: "wifi" }), NOW),
      autoUpdateDecision(status({ kind: "available", version: "2.0.0" }), NOW),
    ]).toEqual(["start", "wait", "wait"]);
  });

  it("stays out of the way of a restart that is already due, of a run, and of an unknown", () => {
    expect([
      autoUpdateDecision(status({ kind: "restart-web", installed: "2.0.0", running: "1.0.0" }), NOW),
      autoUpdateDecision(status({ kind: "updating", version: "2.0.0", startedAt: "2026-11-29T09:59:00.000Z", by: "reader" }), NOW),
      autoUpdateDecision(status(undefined), NOW),
      autoUpdateDecision(status({ kind: "current" }), NOW),
    ]).toEqual(["wait", "wait", "off", "wait"]);
  });

  it("tries a failed update again only after a day, not while the clock says the attempt is ahead, and only when a first try would start", () => {
    expect([
      autoUpdateDecision(status({ kind: "failed", version: "2.0.0", at: "2026-11-29T09:00:00.000Z", reason: "x" }), NOW),
      autoUpdateDecision(status({ kind: "failed", version: "2.0.0", at: "2026-11-28T09:00:00.000Z", reason: "x" }), NOW),
      autoUpdateDecision(status({ kind: "failed", version: "2.0.0", at: "2027-01-01T09:00:00.000Z", reason: "x" }), NOW),
      autoUpdateDecision({ ...status({ kind: "failed", version: "2.0.0", at: "2026-11-28T09:00:00.000Z", reason: "x" }), onMobileData: true }, NOW),
      autoUpdateDecision({ ...status({ kind: "failed", version: "2.0.0", at: "2026-11-28T09:00:00.000Z", reason: "x" }), components: windowsComponents, runningSessions: ["api · fix"] }, NOW),
      autoUpdateDecision({ ...status({ kind: "failed", version: "2.0.0", at: "2026-11-28T09:00:00.000Z", reason: "x" }), components: windowsComponents, runningSessions: [], openTerminals: 0 }, NOW),
    ]).toEqual(["wait", "start", "start", "wait", "wait", "start"]);
  });

  it("does nothing with the switch off, without a command, or without a state", () => {
    expect([
      autoUpdateDecision(status({ kind: "background", version: "2.0.0" }, { enabled: false }), NOW),
      autoUpdateDecision(status({ kind: "background", version: "2.0.0" }, { enabled: true }, ""), NOW),
      autoUpdateDecision({ autoUpdate: { enabled: true }, commands: { autoUpdate: "x" } }, NOW),
    ]).toEqual(["off", "off", "off"]);
  });
});

describe("whether a phone is on Wi-Fi", () => {
  const address = (value: string, internal = false): NetworkInterfaceInfo => ({
    address: value, internal, netmask: "", mac: "", cidr: null, family: value.includes(":") ? "IPv6" : "IPv4", scopeid: 0,
  });
  const links = (patch: Record<string, NetworkInterfaceInfo[] | undefined>) => (): ReturnType<typeof networkInterfaces> => patch;

  it("reads wlan0 with a routable address as Wi-Fi, and a link-local one as not", () => {
    expect([
      unmeteredNetwork("termux", links({ wlan0: [address("192.168.0.2")] })),
      unmeteredNetwork("termux", links({ wlan0: [address("fe80::1")] })),
      unmeteredNetwork("termux", links({ wlan0: [address("127.0.0.1", true)] })),
    ]).toEqual([true, false, false]);
  });

  it("does not take the phone's own hotspot for its uplink", () => {
    expect(unmeteredNetwork("termux", links({ wlan1: [address("192.168.43.1")], rmnet0: [address("10.0.0.2")] }))).toBe(false);
  });

  it("waits when the interfaces cannot be read, and never judges another machine", () => {
    expect([
      unmeteredNetwork("termux", () => { throw new Error("EACCES"); }),
      unmeteredNetwork("systemd", links({})),
      unmeteredNetwork(undefined, links({})),
    ]).toEqual([false, true, true]);
  });
});
