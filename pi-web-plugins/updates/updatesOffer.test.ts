import { describe, expect, it } from "vitest";
import { piPackagesFrom, updatesOffer, type UpdatesOfferMemory } from "./updatesOffer";

const memory: UpdatesOfferMemory = { answeredVersions: [], answeredPackages: [], packagesEnabled: true };

function listed(packages: readonly Record<string, unknown>[]) {
  return piPackagesFrom({ piPackages: { listing: "listed", checking: false, packages } });
}

const row = (source: string, patch: Record<string, unknown> = {}) => ({ source, displayName: source, kind: "npm", installed: "1.0.0", available: "2.0.0", state: "newer", serverPluginProcesses: [], ...patch });

describe("which pi packages the update pop-up offers", () => {
  it("offers a newer version, but not one the machine installs by itself in the background", () => {
    const verdict = updatesOffer({ piWeb: { kind: "none", reason: "not-available" }, piPackages: listed([row("npm:a"), row("npm:b", { background: true })]), memory, now: 0 });
    expect(verdict.kind === "offer" ? verdict.packages.map((update) => update.source) : verdict).toEqual(["npm:a"]);
  });

  it("offers nothing when every newer version is the background's", () => {
    expect(updatesOffer({ piWeb: { kind: "none", reason: "not-available" }, piPackages: listed([row("npm:b", { background: true })]), memory, now: 0 })).toEqual({ kind: "none", reason: "nothing-new" });
  });
});
