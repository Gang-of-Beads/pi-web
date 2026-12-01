import { describe, expect, it } from "vitest";
import { createPiPackageUpdateCheck, ownChanges, type PiPackageVersionReaders } from "./piPackageUpdateCheck.js";

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);

/** A git checkout's row carries its full commit and whether it has changes of its own (owner, 2026-12-01: the background never resets those). */
describe("a git checkout's row", () => {
  function check(localChanges: boolean | "throws" | undefined, hasCommit = false) {
    const readers: PiPackageVersionReaders = {
      configuredUserPackages: () => [{ source: "git:github.com/acme/repo", installedPath: "/checkouts/acme/repo" }, { source: "npm:tool", installedPath: "/npm/tool" }],
      settingsStamp: () => Promise.resolve("1"),
      installedVersion: (kind) => Promise.resolve(kind === "git" ? OLD : "1.0.0"),
      serverPluginProcesses: () => Promise.resolve([]),
      newestVersion: (target) => Promise.resolve(target.kind === "git" ? NEW : "1.0.0"),
      ...(localChanges === undefined ? {} : { gitLocalChanges: () => (localChanges === "throws" ? Promise.reject(new Error("git failed")) : Promise.resolve(localChanges)) }),
      gitHasCommit: () => Promise.resolve(hasCommit),
    };
    return createPiPackageUpdateCheck({ readers, skipped: () => false });
  }

  const rows = async (localChanges: boolean | "throws" | undefined) => (await check(localChanges).status("/agent", { force: true })).packages
    .map((entry) => [entry.source, entry.installed, entry.available, entry.revision, entry.localChanges]);

  it("carries the full commit beside the short one, and only for git", async () => {
    expect(await rows(false)).toEqual([
      ["git:github.com/acme/repo", OLD.slice(0, 7), NEW.slice(0, 7), OLD, undefined],
      ["npm:tool", "1.0.0", "1.0.0", undefined, undefined],
    ]);
  });

  it("says a checkout has changes of its own, and nothing where no reader asks", async () => {
    expect([(await rows(true))[0]?.[4], (await rows(undefined))[0]?.[4]]).toEqual([true, undefined]);
  });

  it("is current when the checkout already holds the remote's commit, and then not read for changes", async () => {
    const entry = (await check(true, true).status("/agent", { force: true })).packages[0];
    expect([entry?.state, entry?.localChanges]).toEqual(["current", undefined]);
  });

  it("does not read a failing check as clean, and keeps the listing", async () => {
    expect((await rows("throws")).map((entry) => entry[4])).toEqual([true, undefined]);
  });
});

describe("a checkout's own changes", () => {
  it("are any change, untracked or ignored path but what pi's install leaves", () => {
    expect([
      ownChanges(""),
      ownChanges("?? package-lock.json\n"),
      ownChanges(" M package-lock.json\n"),
      ownChanges(" M src/index.ts\n"),
      ownChanges("?? package-lock.json\n?? notes.md\n"),
      ownChanges("?? sub/package-lock.json\n"),
      ownChanges("M package-lock.json"),
      ownChanges("!! node_modules/\n!! skills/dufs/scripts/__pycache__/\n"),
      ownChanges("!! .env\n"),
      ownChanges("!! dist/\n"),
      ownChanges("?? pnpm-lock.yaml\n?? bun.lockb\n?? yarn.lock\n?? bun.lock\n"),
    ]).toEqual([false, false, false, true, true, true, false, false, true, true, false]);
  });
});
