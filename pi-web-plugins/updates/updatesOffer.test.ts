import { describe, expect, it } from "vitest";
import { extensionsModeOf, offerAnswerWrites, piPackagesFrom, updatesOffer, type UpdatesOfferMemory } from "./updatesOffer";

const memory: UpdatesOfferMemory = { answeredVersions: [], answeredPackages: [], packagesEnabled: true };

function listed(packages: readonly Record<string, unknown>[]) {
  return piPackagesFrom({ piPackages: { listing: "listed", checking: false, packages } });
}

const row = (source: string, patch: Record<string, unknown> = {}) => ({ source, displayName: source, kind: "npm", installed: "1.0.0", available: "2.0.0", state: "newer", serverPluginProcesses: [], ...patch });

describe("which pi packages the update pop-up offers", () => {
  it("offers a newer version, but not one the machine installs by itself in the background", () => {
    const verdict = updatesOffer({ piWeb: { kind: "none", reason: "not-available" }, piPackages: listed([row("npm:a"), row("npm:b", { background: true })]), memory, extensionsMode: "ask", now: 0 });
    expect(verdict.kind === "offer" ? verdict.packages.map((update) => update.source) : verdict).toEqual(["npm:a"]);
  });

  it("offers nothing when every newer version is the background's", () => {
    expect(updatesOffer({ piWeb: { kind: "none", reason: "not-available" }, piPackages: listed([row("npm:b", { background: true })]), memory, extensionsMode: "ask", now: 0 })).toEqual({ kind: "none", reason: "nothing-new" });
  });
});

describe("each subject's mode in the pop-up", () => {
  const none = { kind: "none", reason: "not-available" } as const;

  it("lists no extension in Quiet, and in Auto only what the background does not take", () => {
    const packages = listed([row("npm:a"), row("git:b", { kind: "git", background: undefined }), row("npm:c", { background: true })]);
    const offered = (extensionsMode: "quiet" | "ask" | "auto") => {
      const verdict = updatesOffer({ piWeb: none, piPackages: packages, memory, extensionsMode, now: 0 });
      return verdict.kind === "offer" ? verdict.packages.map((update) => update.source) : verdict.reason;
    };
    expect([offered("quiet"), offered("ask"), offered("auto")]).toEqual(["nothing-new", ["npm:a", "git:b"], ["npm:a", "git:b"]]);
  });

  it("reads a machine older than the modes by its old pop-up switch", () => {
    expect([
      extensionsModeOf(undefined, memory),
      extensionsModeOf(undefined, { ...memory, packagesEnabled: false }),
      extensionsModeOf({ piWeb: "ask", extensions: "auto" }, { ...memory, packagesEnabled: false }),
    ]).toEqual(["ask", "quiet", "auto"]);
  });

  it("asks again tomorrow on Not now and on close, and settles the versions on Skip", () => {
    const lines = { piWeb: { running: "1", latest: "2", by: { kind: "update" } } as const, packages: listed([row("npm:a")])?.packages ?? [] };
    expect([offerAnswerWrites(lines, "close", 0), offerAnswerWrites(lines, "not-now", 0), offerAnswerWrites(lines, "skip", 0)]).toEqual([
      { remindAfter: 86_400_000, packagePairs: [] },
      { remindAfter: 86_400_000, packagePairs: [] },
      { piWebVersion: "2", packagePairs: ["npm:a@2.0.0"] },
    ]);
  });
});
