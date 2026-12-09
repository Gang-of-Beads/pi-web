import type { NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PiWebStatusResponse } from "../../../shared/apiTypes";
import type { AutoUpdateStatusFacts } from "./autoUpdate.js";
import { AUTO_UPDATE_BUSY_RETRY_MS, AutoUpdateWaits, autoUpdateDecision, createAutoUpdater, unmeteredNetwork } from "./autoUpdate.js";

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

/**
 * The pi package updater runs on the same hourly beat: a PI WEB update that found it under way waited
 * for the next hour and found it under way again, so a machine with extensions on Auto never updated
 * PI WEB by itself (2.202612.3 fleet, 2026-12-09).
 */
describe("a background update that has to wait for a pi package update", () => {
  afterEach(() => { vi.useRealTimers(); });

  const due = (): PiWebStatusResponse => ({
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-12-09T10:00:00.000Z",
    components: windowsComponents,
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: true, latestVersion: "2.0.0" },
    commands: { autoUpdate: "update-me" },
    messages: [],
    update: { kind: "background", version: "2.0.0" },
    autoUpdate: { enabled: true },
  });

  it("is tried again in five minutes, and starts when the package update is over", async () => {
    vi.useFakeTimers();
    let packagesBusy = true;
    const started: string[] = [];
    const waits: unknown[] = [];
    const updater = createAutoUpdater({
      enabled: () => true,
      status: () => Promise.resolve(due()),
      start: (version) => {
        if (packagesBusy) return Promise.reject(new AutoUpdateWaits("a pi package update is under way"));
        started.push(version);
        return Promise.resolve();
      },
      log: { info: (obj) => { waits.push(obj); }, warn: () => undefined },
    });
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    expect([started, waits.length]).toEqual([[], 1]);
    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_BUSY_RETRY_MS - 1000);
    expect(started).toEqual([]);
    packagesBusy = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(started).toEqual(["2.0.0"]);
    updater.stop();
  });

  it("keeps trying every five minutes while a long package update lasts", async () => {
    vi.useFakeTimers();
    const zero = Date.now();
    let busyUntil = zero + 2 * 60 * 1000 + 3 * AUTO_UPDATE_BUSY_RETRY_MS - 1000;
    const started: number[] = [];
    const updater = createAutoUpdater({
      enabled: () => true,
      status: () => Promise.resolve(due()),
      start: () => {
        if (Date.now() < busyUntil) return Promise.reject(new AutoUpdateWaits("a pi package update is under way"));
        started.push(Date.now());
        busyUntil = Number.POSITIVE_INFINITY;
        return Promise.resolve();
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + 2 * AUTO_UPDATE_BUSY_RETRY_MS);
    expect(started).toEqual([]);
    await vi.advanceTimersByTimeAsync(AUTO_UPDATE_BUSY_RETRY_MS);
    expect(started.map((at) => at - zero)).toEqual([2 * 60 * 1000 + 3 * AUTO_UPDATE_BUSY_RETRY_MS]);
    updater.stop();
  });

  it("does not retry soon after any other failure, and stops its retry when stopped", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const updater = createAutoUpdater({
      enabled: () => true,
      status: () => Promise.resolve(due()),
      start: () => {
        calls += 1;
        return Promise.reject(calls === 1 ? new Error("npm is missing") : new AutoUpdateWaits("busy"));
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + AUTO_UPDATE_BUSY_RETRY_MS);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000 - (2 * 60 * 1000 + AUTO_UPDATE_BUSY_RETRY_MS));
    expect(calls).toBe(2);
    updater.stop();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(calls).toBe(2);
  });

  it("never checks when stopped before the first check", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const updater = createAutoUpdater({
      enabled: () => true,
      status: () => Promise.resolve(due()),
      start: () => {
        calls += 1;
        return Promise.resolve();
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    updater.stop();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(calls).toBe(0);
  });
});
