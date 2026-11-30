import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PACKAGES_UPDATE_ATTEMPTS, createPackagesUpdater, packagesUpdateFiles, packagesUpdateHolds, readPackagesUpdate } from "./packagesUpdate.js";

const NOW = Date.parse("2026-11-30T10:00:00.000Z");

async function world(patch: { update?: () => Promise<void>; newer?: readonly string[]; unmetered?: boolean; enabled?: boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "packages-update-"));
  const agentDir = join(dir, "agent");
  await mkdir(join(agentDir, "npm"), { recursive: true });
  await writeFile(join(agentDir, "npm", "package.json"), JSON.stringify({ name: "agent", version: "1.0.0", dependencies: { "pi-tool": "^1.0.0" } }));
  await writeFile(join(agentDir, "npm", "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {} }));
  const installed = new Map<string, string | undefined>([["npm:pi-tool", "1.0.0"]]);
  const said: string[] = [];
  const reinstalls: number[] = [];
  const updater = createPackagesUpdater({
    enabled: () => patch.enabled ?? true,
    newer: () => Promise.resolve(patch.newer ?? ["npm:pi-tool@2.0.0"]),
    installed: () => Promise.resolve(new Map(installed)),
    agentDir,
    files: packagesUpdateFiles(dir),
    update: patch.update ?? (() => { installed.set("npm:pi-tool", "2.0.0"); return Promise.resolve(); }),
    reinstall: () => { reinstalls.push(1); return Promise.resolve(); },
    unmetered: () => patch.unmetered ?? true,
    notify: (words) => { said.push(words); },
    log: { info: () => undefined, warn: () => undefined },
    now: () => NOW,
  });
  return { updater, files: packagesUpdateFiles(dir), agentDir, said, reinstalls, installed };
}

describe("the background pi package update", () => {
  it("installs a newer version once, says so, and has nothing left afterwards", async () => {
    const newer = ["npm:pi-tool@2.0.0"];
    const w = await world({ newer });
    await w.updater.check();
    expect(w.said[0]).toContain("applies to the next session");
    newer.length = 0;
    await w.updater.check();
    expect(await readPackagesUpdate(w.files.record)).toBeUndefined();
    expect(w.said).toHaveLength(1);
  });

  it("enabled matters: nothing happens with the switch off, or off Wi-Fi", async () => {
    const off = await world({ enabled: false });
    await off.updater.check();
    expect(await readPackagesUpdate(off.files.record)).toBeUndefined();
    const metered = await world({ unmetered: false });
    await metered.updater.check();
    expect(await readPackagesUpdate(metered.files.record)).toBeUndefined();
  });

  it("does nothing when no version is newer", async () => {
    const w = await world({ newer: [] });
    await w.updater.check();
    expect(await readPackagesUpdate(w.files.record)).toBeUndefined();
  });

  it("puts the manifest and lockfile back after a failure, and reports the reason", async () => {
    const w = await world({
      update: async () => {
        await writeFile(join(w.agentDir, "npm", "package.json"), JSON.stringify({ name: "agent", version: "2.0.0", dependencies: {} }));
        w.installed.set("npm:pi-tool", "2.0.0");
        throw new Error("npm ERR! 404");
      },
    });
    await w.updater.check();
    const restored: unknown = JSON.parse(await readFile(join(w.agentDir, "npm", "package.json"), "utf8"));
    expect(typeof restored === "object" && restored !== null && Reflect.get(restored, "version")).toBe("1.0.0");
    expect(w.reinstalls).toHaveLength(1);
    expect((await readPackagesUpdate(w.files.record))?.failed).toBeUndefined();
  });

  it("gives up after three tries, keeps the reason and tells the reader", async () => {
    const w = await world({ update: () => Promise.reject(new Error("npm ERR! 404")) });
    for (let attempt = 0; attempt < PACKAGES_UPDATE_ATTEMPTS; attempt += 1) {
      await writeFile(w.files.record, JSON.stringify({ pairs: ["npm:pi-tool@2.0.0"], at: new Date(NOW - 3 * 24 * 60 * 60 * 1000).toISOString(), attempts: attempt }));
      await w.updater.check();
    }
    const record = await readPackagesUpdate(w.files.record);
    expect(record?.attempts).toBe(PACKAGES_UPDATE_ATTEMPTS);
    expect(record?.failed).toContain("npm ERR! 404");
    expect(w.said.at(-1)).toContain("3 times");
  });

  it("holds a batch tried today, and releases a given-up one", () => {
    expect([
      packagesUpdateHolds({ pairs: [], at: new Date(NOW - 60_000).toISOString(), attempts: 1 }, NOW),
      packagesUpdateHolds({ pairs: [], at: new Date(NOW - 60_000).toISOString(), attempts: 3, failed: "x" }, NOW),
      packagesUpdateHolds(undefined, NOW),
    ]).toEqual([true, false, false]);
  });
});
