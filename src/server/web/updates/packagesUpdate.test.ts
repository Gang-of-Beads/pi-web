import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PiPackageUpdate } from "../../../shared/apiTypes.js";
import { npmSourceAt, sourceAt } from "../piPackageService.js";
import { probeVerdict, type ExtensionLoadCheck } from "./extensionLoadProbe.js";
import {
  PACKAGES_RETRY_MS,
  PACKAGES_UPDATE_TRIES,
  createPackagesUpdater,
  packageCandidates,
  packageTryVerdict,
  packagesUpdateFile,
  packagesUpdateMessages,
  nextRecord,
  withBackgroundRows,
  readPackagesUpdate,
  type PackagesUpdateRecord,
} from "./packagesUpdate.js";

const START = Date.parse("2026-11-30T10:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const SOURCE = "npm:@acme/tool";
const OLD_COMMIT = "a".repeat(40);
const NEW_COMMIT = "b".repeat(40);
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
  it("takes npm packages and clean git checkouts with a newer version: never pinned, local, missing or failed ones", () => {
    expect(packageCandidates([
      row(),
      row({ source: "git:github.com/acme/repo", kind: "git", installed: "abc1234", available: "def5678", revision: OLD_COMMIT }),
      row({ source: "git:github.com/acme/changed", kind: "git", installed: "abc1234", available: "def5678", revision: OLD_COMMIT, localChanges: true }),
      row({ source: "git:github.com/acme/unread", kind: "git", installed: "abc1234", available: "def5678" }),
      row({ source: "npm:pinned@1.0.0", state: "pinned" }),
      row({ source: "npm:current", state: "current", available: "1.0.0" }),
      row({ source: "npm:missing", state: "missing" }, ["installed"]),
      row({ source: "npm:failed", state: "failed" }, ["available"]),
    ]).map((candidate) => [candidate.source, candidate.installed])).toEqual([[SOURCE, "1.0.0"], ["git:github.com/acme/repo", OLD_COMMIT]]);
  });

  it("puts a git checkout at its full commit, and never a pinned one", () => {
    expect([
      sourceAt("git:github.com/acme/repo", OLD_COMMIT),
      sourceAt("https://github.com/acme/repo", OLD_COMMIT),
      sourceAt("git:github.com/acme/repo@v1", OLD_COMMIT),
      sourceAt("git:github.com/acme/repo", "abc1234"),
      sourceAt("npm:tool", "1.0.0"),
    ]).toEqual([`git:github.com/acme/repo@${OLD_COMMIT}`, `https://github.com/acme/repo@${OLD_COMMIT}`, undefined, undefined, "npm:tool@1.0.0"]);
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
    expect(record.installed?.versions).toEqual({ [SOURCE]: "2.0.0" });
    expect(w.changes()).toBe(1);
    const updated = [row({ installed: "2.0.0", state: "current" })];
    const told = packagesUpdateMessages(record, updated, w.now());
    expect(told.map((message) => message.severity)).toEqual(["info"]);
    expect(told[0]?.body).toContain("New sessions use the new version; a running one keeps its own until /reload.");
    expect(packagesUpdateMessages(record, updated, w.now() + 25 * HOUR)).toEqual([]);
    expect(packagesUpdateMessages(record, [row({ installed: "1.0.0" })], w.now())).toEqual([]);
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
    expect((await w.record()).failures).toEqual({});

    await w.updater.check();
    expect(w.calls).toHaveLength(1);

    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    const record = await w.record();
    expect(record.tries[PAIR]?.tries).toBe(PACKAGES_UPDATE_TRIES);
    expect(record.failures[SOURCE]).toMatchObject({ installed: "1.0.0" });
    expect(record.failures[SOURCE]?.words).toContain("failed 3 times on 2026-11-30; 1.0.0 stays installed. npm ERR! 404");
    expect(w.calls).toEqual([`update ${SOURCE}`, `update ${SOURCE}`, `update ${SOURCE}`]);

    w.advance(PACKAGES_RETRY_MS);
    await w.updater.check();
    expect(w.calls).toHaveLength(PACKAGES_UPDATE_TRIES);
    expect(packagesUpdateMessages(record, [row()], w.now())).toEqual([expect.objectContaining({ id: "pi-packages-update-failed", severity: "warning" })]);
    expect(packagesUpdateMessages(record, [row({ available: "2.0.1" })], w.now() + 3 * 24 * HOUR)).toHaveLength(1);
    expect(packagesUpdateMessages(record, [row({ installed: "2.0.0", state: "current" })], w.now())).toEqual([]);
    expect(packagesUpdateMessages(record, [], w.now())).toEqual([]);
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
    expect(record.failures).toEqual({});
    expect(record.installed?.versions).toEqual({ [SOURCE]: "2.0.0" });
  });

  it("puts the previous version back when a failed update left another one installed", async () => {
    const w = await world({ update: failing("postinstall failed", "2.0.0") });
    await w.updater.check();
    expect(w.calls).toEqual([`update ${SOURCE}`, `installAt ${SOURCE} 1.0.0`]);
    expect(w.installed.get(SOURCE)).toBe("1.0.0");
    expect((await w.record()).tries[PAIR]?.reason).toBe("postinstall failed");
    expect((await w.record()).failures).toEqual({});
  });

  it("tells at once when the previous version cannot be put back, after three tries", async () => {
    const w = await world({ update: failing("postinstall failed", "2.0.0"), installAt: () => { throw new Error("EACCES"); } });
    await w.updater.check();
    expect(w.calls.filter((call) => call.startsWith("installAt"))).toHaveLength(PACKAGES_UPDATE_TRIES);
    const record = await w.record();
    expect(record.failures[SOURCE]).toMatchObject({ installed: "2.0.0" });
    expect(record.failures[SOURCE]?.words).toContain("1.0.0 could not be put back: EACCES");
    const stranded = [row({ installed: "2.0.0", state: "current" })];
    const warned = packagesUpdateMessages(record, stranded, w.now());
    expect(warned.map((message) => message.severity)).toEqual(["warning"]);
    expect(warned[0]?.body).toContain("could not be put back");
    expect(packagesUpdateMessages(record, [row({ installed: "1.0.0" })], w.now())).toEqual([]);
  });

  it("ends a try that threw with its reason", async () => {
    const w = await world({ update: () => { throw new Error("listing lost"); } });
    await w.updater.check();
    expect((await w.record()).tries[PAIR]).toMatchObject({ tries: 1, reason: "listing lost" });
  });

  it("does not claim the old version stays when a try threw after npm installed the new one", () => {
    const candidate = { source: SOURCE, kind: "npm" as const, installed: "1.0.0", available: "2.0.0", restarts: [] };
    const thirdTry: PackagesUpdateRecord = { tries: { [PAIR]: { since: new Date(START).toISOString(), last: new Date(START).toISOString(), tries: 2 } }, failures: {} };
    const at = new Date(START + 10 * MINUTE).toISOString();
    const read = nextRecord(thirdTry, [row()], [{ candidate, installed: false, reason: "status lost", left: "2.0.0" }], START + 10 * MINUTE, at);
    expect(read.failures[SOURCE]).toMatchObject({ installed: "2.0.0" });
    expect(read.failures[SOURCE]?.words).toContain("2.0.0 stays installed");
    const unread = nextRecord(thirdTry, [row()], [{ candidate, installed: false, reason: "status lost" }], START + 10 * MINUTE, at);
    expect(unread.failures[SOURCE]?.words).toContain("the installed version could not be read");
  });

  it("looks again five minutes after a PI WEB update held it", async () => {
    vi.useFakeTimers();
    try {
      let blocked = true;
      const calls: string[] = [];
      const dir = await mkdtemp(join(tmpdir(), "packages-update-"));
      const updater = createPackagesUpdater({
        enabled: () => true,
        unmetered: () => true,
        blocked: () => Promise.resolve(blocked),
        packages: () => Promise.resolve([row()]),
        update: () => { calls.push("update"); return Promise.reject(new Error("offline")); },
        installAt: () => Promise.resolve(),
        file: packagesUpdateFile(dir),
        changed: () => undefined,
        log: { info: () => undefined, warn: () => undefined },
      });
      await updater.check();
      expect(calls).toEqual([]);
      blocked = false;
      await vi.advanceTimersByTimeAsync(PACKAGES_RETRY_MS - 1);
      expect(updater.busy()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(updater.busy()).toBe(true);
      await updater.check();
      expect(calls).toEqual(["update"]);
      updater.stop();
    } finally {
      vi.useRealTimers();
    }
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
    expect((await w.record()).tries[PAIR]?.reason).toContain("the update installed nothing new");
    expect(w.calls).toEqual([`update ${SOURCE}`]);
  });

  it("reads a damaged record as an empty one", async () => {
    const w = await world();
    await writeFile(w.file, "{ not json");
    expect(await w.record()).toEqual({ tries: {}, failures: {} });
    await writeFile(w.file, JSON.stringify({ tries: { [PAIR]: { since: 1, tries: "x" } }, failures: { [SOURCE]: { words: 3 } }, installed: { at: 1 } }));
    expect(await w.record()).toEqual({ tries: {}, failures: {} });
  });

  it("keeps a package's warning while another package installs, and tells both", () => {
    const other = "npm:@acme/other";
    const failed: PackagesUpdateRecord = { tries: {}, failures: { [SOURCE]: { words: "tool failed", at: new Date(START).toISOString(), installed: "1.0.0" } } };
    const otherRow = row({ source: other, displayName: "@acme/other", installed: "1.0.0", available: "1.1.0" });
    const candidate = { source: other, kind: "npm" as const, installed: "1.0.0", available: "1.1.0", restarts: [] };
    const next = nextRecord(failed, [row(), otherRow], [{ candidate, installed: true }], START, new Date(START).toISOString());
    expect(next.failures[SOURCE]?.words).toBe("tool failed");
    const after = [row(), { ...otherRow, installed: "1.1.0", state: "current" as const }];
    expect(packagesUpdateMessages(next, after, START).map((message) => message.severity)).toEqual(["warning", "info"]);
  });

  it("drops a warning whose version is no longer installed when the next run writes", () => {
    const failed: PackagesUpdateRecord = { tries: {}, failures: { [SOURCE]: { words: "tool failed", at: new Date(START).toISOString(), installed: "1.0.0" } } };
    expect(nextRecord(failed, [row({ installed: "1.5.0" })], [], START, new Date(START).toISOString()).failures).toEqual({});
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

describe("the rows the background update installs", () => {
  it("marks the npm packages with a newer version while it is on, and nothing while it is off", () => {
    const listing = { listing: "listed" as const, checking: false, packages: [row(), row({ source: "git:github.com/acme/tool", kind: "git", revision: OLD_COMMIT }), row({ source: "git:github.com/acme/mine", kind: "git", revision: OLD_COMMIT, localChanges: true }), row({ source: "npm:@acme/pinned", state: "pinned" })] };
    expect(withBackgroundRows(listing, true).packages.map((entry) => entry.background === true)).toEqual([true, true, false, false]);
    expect(withBackgroundRows(listing, false)).toBe(listing);
  });
});

describe("a git checkout in the background", () => {
  const GIT = "git:github.com/acme/repo";

  async function gitWorld(update: (head: { value: string }) => void, loads?: ExtensionLoadCheck) {
    const dir = await mkdtemp(join(tmpdir(), "packages-update-git-"));
    const head = { value: OLD_COMMIT };
    const calls: string[] = [];
    const updater = createPackagesUpdater({
      enabled: () => true,
      unmetered: () => true,
      packages: () => Promise.resolve([row({ source: GIT, displayName: "acme/repo", kind: "git", installed: head.value.slice(0, 7), available: NEW_COMMIT.slice(0, 7), revision: head.value, state: head.value === NEW_COMMIT ? "current" : "newer" })]),
      update: (source) => { calls.push(`update ${source}`); update(head); return Promise.resolve(); },
      installAt: (source, version) => { calls.push(`installAt ${source} ${version}`); head.value = version; return Promise.resolve(); },
      ...(loads === undefined ? {} : { loads: () => Promise.resolve(loads) }),
      file: packagesUpdateFile(dir),
      changed: () => undefined,
      log: { info: () => undefined, warn: () => undefined },
      now: () => START,
    });
    return { updater, head, calls, record: () => readPackagesUpdate(packagesUpdateFile(dir)) };
  }

  it("updates to the new commit and counts its try by the commit", async () => {
    const w = await gitWorld((head) => { head.value = NEW_COMMIT; });
    await w.updater.check();
    expect([w.calls, w.head.value, (await w.record()).installed?.versions]).toEqual([[`update ${GIT}`], NEW_COMMIT, { [GIT]: NEW_COMMIT.slice(0, 7) }]);
  });

  it("puts the previous full commit back when the new one does not load, and says it by its short form", async () => {
    const w = await gitWorld((head) => { head.value = NEW_COMMIT; }, { kind: "fails", reason: "extension threw" });
    await w.updater.check();
    const record = await w.record();
    expect([w.calls, w.head.value, record.tries[`${GIT}@${NEW_COMMIT.slice(0, 7)}`]?.reason]).toEqual([[`update ${GIT}`, `installAt ${GIT} ${OLD_COMMIT}`], OLD_COMMIT, "extension threw"]);
  });

  it("leaves a checkout the reader changed after the run listed it, without spending its try", async () => {
    const dir = await mkdtemp(join(tmpdir(), "packages-update-git-"));
    let reads = 0;
    const calls: string[] = [];
    const updater = createPackagesUpdater({
      enabled: () => true,
      unmetered: () => true,
      packages: () => {
        reads += 1;
        return Promise.resolve([row({ source: GIT, kind: "git", installed: OLD_COMMIT.slice(0, 7), available: NEW_COMMIT.slice(0, 7), revision: OLD_COMMIT, ...(reads > 1 ? { localChanges: true as const } : {}) })]);
      },
      update: (source) => { calls.push(`update ${source}`); return Promise.resolve(); },
      installAt: () => Promise.resolve(),
      file: packagesUpdateFile(dir),
      changed: () => undefined,
      log: { info: () => undefined, warn: () => undefined },
      now: () => START,
    });
    await updater.check();
    expect([calls, (await readPackagesUpdate(packagesUpdateFile(dir))).tries]).toEqual([[], {}]);
  });

  it("keeps a failure standing while the old commit stays, reading it by its short form too", () => {
    const failures = { [GIT]: { words: "acme/repo failed", at: "2026-11-30T10:00:00.000Z", installed: OLD_COMMIT } };
    const listed = [row({ source: GIT, kind: "git", installed: OLD_COMMIT.slice(0, 7), revision: OLD_COMMIT })];
    expect(packagesUpdateMessages({ tries: {}, failures }, listed, START).map((message) => message.id)).toEqual(["pi-packages-update-failed"]);
  });
});
