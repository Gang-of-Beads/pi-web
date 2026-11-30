import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PiPackageUpdate } from "../../../shared/apiTypes.js";
import { npmSourceAt } from "../piPackageService.js";
import { probeVerdict, type ExtensionLoadCheck } from "./extensionLoadProbe.js";
import {
  PACKAGES_RETRY_MS,
  PACKAGES_UPDATE_TRIES,
  createPackagesUpdater,
  packageCandidates,
  packageTryVerdict,
  packagesUpdateFile,
  packagesUpdateMessage,
  readPackagesUpdate,
  type PackagesUpdateRecord,
} from "./packagesUpdate.js";

const START = Date.parse("2026-11-30T10:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const SOURCE = "npm:@acme/tool";
const PAIR = `${SOURCE}@2.0.0`;

function row(patch: Partial<PiPackageUpdate> = {}, without: readonly ("installed" | "available")[] = []): PiPackageUpdate {
  const { installed = "1.0.0", available = "2.0.0", ...rest } = patch;
  return {
    source: SOURCE,
    displayName: "@acme/tool",
    kind: "npm",
    state: "newer",
    serverPluginProcesses: [],
    ...rest,
    ...(without.includes("installed") ? {} : { installed }),
    ...(without.includes("available") ? {} : { available }),
  };
}

interface WorldOptions {
  /** What `update` does to the installed version, or the error it throws after doing it. */
  readonly update?: (installed: Map<string, string>) => void;
  readonly installAt?: (installed: Map<string, string>, version: string) => void;
  readonly loads?: ExtensionLoadCheck;
  readonly enabled?: boolean;
  readonly unmetered?: boolean;
  readonly listed?: boolean;
}

async function world(options: WorldOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "packages-update-"));
  const installed = new Map([[SOURCE, "1.0.0"]]);
  let clock = START;
  const calls: string[] = [];
  let changes = 0;
  const updater = createPackagesUpdater({
    enabled: () => options.enabled ?? true,
    unmetered: () => options.unmetered ?? true,
    packages: () => Promise.resolve(options.listed === false ? undefined : [row({ installed: installed.get(SOURCE) ?? "", state: installed.get(SOURCE) === "2.0.0" ? "current" : "newer" })]),
    update: (source) => {
      calls.push(`update ${source}`);
      (options.update ?? ((map) => { map.set(SOURCE, "2.0.0"); }))(installed);
      return Promise.resolve();
    },
    installAt: (source, version) => {
      calls.push(`installAt ${source} ${version}`);
      (options.installAt ?? ((map, at) => { map.set(SOURCE, at); }))(installed, version);
      return Promise.resolve();
    },
    ...(options.loads === undefined ? {} : { loads: () => Promise.resolve(options.loads ?? { kind: "loads" as const }) }),
    file: packagesUpdateFile(dir),
    changed: () => { changes += 1; },
    log: { info: () => undefined, warn: () => undefined },
    now: () => clock,
  });
  return {
    updater,
    installed,
    calls,
    file: packagesUpdateFile(dir),
    changes: () => changes,
    advance: (ms: number) => { clock += ms; },
    now: () => clock,
    record: () => readPackagesUpdate(packagesUpdateFile(dir)),
  };
}

function failing(message: string, moveTo?: string) {
  return (installed: Map<string, string>) => {
    if (moveTo !== undefined) installed.set(SOURCE, moveTo);
    throw new Error(message);
  };
}

describe("when a version may be tried", () => {
  const tries = (count: number, sinceAgo: number, lastAgo: number) => ({ since: new Date(START - sinceAgo).toISOString(), last: new Date(START - lastAgo).toISOString(), tries: count });

  it.each([
    ["never tried", undefined, "try"],
    ["tried a minute ago", tries(1, MINUTE, MINUTE), "wait"],
    ["tried more than the retry interval ago", tries(1, PACKAGES_RETRY_MS + MINUTE, PACKAGES_RETRY_MS + MINUTE), "try"],
    ["tried three times today", tries(PACKAGES_UPDATE_TRIES, 2 * HOUR, HOUR), "held"],
    ["tried three times yesterday", tries(PACKAGES_UPDATE_TRIES, 25 * HOUR, 24.5 * HOUR), "try"],
    ["stamped in the future (a clock set back)", tries(PACKAGES_UPDATE_TRIES, -HOUR, -HOUR), "try"],
    ["stamped with junk", { since: "soon", last: "later", tries: 3 }, "try"],
  ] as const)("%s: %s", (_name, entry, verdict) => {
    expect(packageTryVerdict(entry, START)).toBe(verdict);
  });
});

describe("which packages the background update takes", () => {
  it("takes npm packages with a newer version only: never git, pinned, local, missing or failed ones", () => {
    expect(packageCandidates([
      row(),
      row({ source: "git:github.com/acme/repo", kind: "git", installed: "abc1234", available: "def5678" }),
      row({ source: "npm:pinned@1.0.0", state: "pinned" }),
      row({ source: "npm:current", state: "current", available: "1.0.0" }),
      row({ source: "npm:missing", state: "missing" }, ["installed"]),
      row({ source: "npm:failed", state: "failed" }, ["available"]),
    ]).map((candidate) => candidate.source)).toEqual([SOURCE]);
  });

  it("names one exact npm version the way pi installs it, and refuses anything else", () => {
    expect([
      npmSourceAt("npm:@acme/tool", "1.0.0"),
      npmSourceAt("npm:@acme/tool@^1.2.0", "1.0.0"),
      npmSourceAt("npm:tool", "1.0.0"),
      npmSourceAt("npm:tool@latest", "1.0.0"),
      npmSourceAt("git:github.com/acme/repo", "1.0.0"),
    ]).toEqual(["npm:@acme/tool@1.0.0", "npm:@acme/tool@1.0.0", "npm:tool@1.0.0", "npm:tool@1.0.0", undefined]);
  });
});

describe("the background pi package update", () => {
  it("installs a newer version through pi, says so for a day, and keeps no tries", async () => {
    const w = await world();
    await w.updater.check();
    const record = await w.record();
    expect(w.calls).toEqual([`update ${SOURCE}`]);
    expect(record.tries).toEqual({});
    expect(record.notice?.level).toBe("info");
    expect(w.changes()).toBe(1);
    expect(packagesUpdateMessage(record, [row({ installed: "2.0.0", state: "current" })], w.now())?.body).toContain("New sessions use the new version; a running one keeps its own until /reload.");
    expect(packagesUpdateMessage(record, [row({ installed: "2.0.0", state: "current" })], w.now() + 25 * HOUR)).toBeUndefined();
  });

  it("does nothing with the switch off, off Wi-Fi, or when the packages could not be listed", async () => {
    for (const options of [{ enabled: false }, { unmetered: false }, { listed: false }]) {
      const w = await world(options);
      await w.updater.check();
      expect(w.calls).toEqual([]);
      expect((await w.record()).tries).toEqual({});
    }
  });

  it("counts a failure without telling, waits for the retry, and tells at the third", async () => {
    const w = await world({ update: failing("npm ERR! 404") });
    await w.updater.check();
    expect((await w.record()).tries[PAIR]?.tries).toBe(1);
    expect((await w.record()).notice).toBeUndefined();

    await w.updater.check();
    expect(w.calls).toHaveLength(1);

    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    const record = await w.record();
    expect(record.tries[PAIR]?.tries).toBe(PACKAGES_UPDATE_TRIES);
    expect(record.notice?.level).toBe("warning");
    expect(record.notice?.words).toContain("failed 3 times today; 1.0.0 stays installed. npm ERR! 404");
    expect(w.calls).toEqual([`update ${SOURCE}`, `update ${SOURCE}`, `update ${SOURCE}`]);

    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    expect(w.calls).toHaveLength(PACKAGES_UPDATE_TRIES);
    expect(packagesUpdateMessage(record, [row()], w.now())?.severity).toBe("warning");
    expect(packagesUpdateMessage(record, [row({ installed: "2.0.0", state: "current" })], w.now())).toBeUndefined();
  });

  it("tries again the next day, and a success there clears the day's tries", async () => {
    let fail = true;
    const w = await world({ update: (installed) => { if (fail) throw new Error("offline"); installed.set(SOURCE, "2.0.0"); } });
    for (let attempt = 0; attempt < PACKAGES_UPDATE_TRIES; attempt += 1) {
      await w.updater.check();
      w.advance(PACKAGES_RETRY_MS);
    }
    expect(packageTryVerdict((await w.record()).tries[PAIR], w.now())).toBe("held");
    fail = false;
    w.advance(24 * HOUR);
    await w.updater.check();
    const record = await w.record();
    expect(record.tries).toEqual({});
    expect(record.notice?.level).toBe("info");
  });

  it("puts the previous version back when a failed update left another one installed", async () => {
    const w = await world({ update: failing("postinstall failed", "2.0.0") });
    await w.updater.check();
    expect(w.calls).toEqual([`update ${SOURCE}`, `installAt ${SOURCE} 1.0.0`]);
    expect(w.installed.get(SOURCE)).toBe("1.0.0");
    expect((await w.record()).tries[PAIR]?.reason).toBe("postinstall failed");
    expect((await w.record()).notice).toBeUndefined();
  });

  it("tells at once when the previous version cannot be put back, after three tries", async () => {
    const w = await world({ update: failing("postinstall failed", "2.0.0"), installAt: () => { throw new Error("EACCES"); } });
    await w.updater.check();
    expect(w.calls.filter((call) => call.startsWith("installAt"))).toHaveLength(PACKAGES_UPDATE_TRIES);
    const notice = (await w.record()).notice;
    expect(notice?.level).toBe("warning");
    expect(notice?.words).toContain("1.0.0 could not be put back: EACCES");
  });

  it("puts back a version that installs but whose extension does not load, as a failed try", async () => {
    const w = await world({ loads: { kind: "fails", reason: "its extension does not load: boom" } });
    await w.updater.check();
    expect(w.calls).toEqual([`update ${SOURCE}`, `installAt ${SOURCE} 1.0.0`]);
    expect(w.installed.get(SOURCE)).toBe("1.0.0");
    expect((await w.record()).tries[PAIR]).toMatchObject({ tries: 1, reason: "its extension does not load: boom" });
  });

  it("keeps a version whose load could not be checked", async () => {
    const w = await world({ loads: { kind: "unknown", reason: "no active agent profile" } });
    await w.updater.check();
    expect(w.installed.get(SOURCE)).toBe("2.0.0");
    expect((await w.record()).tries).toEqual({});
  });

  it("counts an update that installed nothing new as a failed try", async () => {
    const w = await world({ update: () => undefined });
    await w.updater.check();
    expect((await w.record()).tries[PAIR]?.reason).toContain("npm installed nothing new");
    expect(w.calls).toEqual([`update ${SOURCE}`]);
  });

  it("reads a damaged record as an empty one", async () => {
    const w = await world();
    await writeFile(w.file, "{ not json");
    expect(await w.record()).toEqual({ tries: {} });
    await writeFile(w.file, JSON.stringify({ tries: { [PAIR]: { since: 1, tries: "x" } }, notice: { level: "loud" } }));
    expect(await w.record()).toEqual({ tries: {} });
  });

  it("keeps a warning only while one of its versions is still not installed", () => {
    const record: PackagesUpdateRecord = { tries: {}, notice: { level: "warning", words: "failed", at: new Date(START).toISOString(), pairs: [PAIR] } };
    expect(packagesUpdateMessage(record, [row()], START + 3 * 24 * HOUR)?.severity).toBe("warning");
    expect(packagesUpdateMessage(record, [row({ installed: "2.0.0", state: "current", available: "2.0.0" })], START)).toBeUndefined();
    expect(packagesUpdateMessage(record, [row({ available: "3.0.0" })], START)).toBeUndefined();
  });
});

describe("the load check's answer", () => {
  it.each([
    ["no error after loading something", JSON.stringify({ paths: 1, loaded: 1, errors: [] }), { kind: "loads" }],
    ["a load error", JSON.stringify({ paths: 1, loaded: 0, errors: [{ path: "/x/index.ts", error: "Failed to load extension: boom" }] }), { kind: "fails", reason: "its extension does not load: Failed to load extension: boom" }],
    ["nothing found to load", JSON.stringify({ paths: 0, loaded: 0, errors: [] }), { kind: "unknown", reason: "pi found no extension of this package to load" }],
    ["output it cannot read", "Segmentation fault", { kind: "unknown", reason: "the load check printed nothing it could read" }],
  ] as const)("%s", (_name, output, verdict) => {
    expect(probeVerdict(output)).toEqual(verdict);
  });
});
