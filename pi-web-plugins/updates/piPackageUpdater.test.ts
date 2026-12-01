import { describe, expect, it } from "vitest";
import { createPiPackageUpdater } from "./piPackageUpdater";
import type { PiPackageUpdateFact } from "./updatesOffer";

const pkg = (name: string): PiPackageUpdateFact => ({ source: `npm:${name}`, displayName: name, kind: "npm", installed: "1.0.0", available: "1.1.0", state: "newer", serverPluginProcesses: [] });

/** On a phone machine on mobile data an update asks first (owner, 2026-12-01): once for Update all, never a run without a yes. */
describe("an extension update that asks first", () => {
  function updater(answer: () => Promise<boolean>) {
    const posted: unknown[] = [];
    const asked: string[] = [];
    const created = createPiPackageUpdater({
      machineId: "local",
      fetchJson: (_path, init) => { posted.push(init?.body); return Promise.resolve({}); },
      describeError: String,
      askFirst: () => { asked.push("ask"); return answer(); },
    });
    return { created, posted, asked };
  }

  it("runs nothing when the reader says no, and everything after one yes for Update all", async () => {
    const no = updater(() => Promise.resolve(false));
    await no.created.update(pkg("a"));
    const yes = updater(() => Promise.resolve(true));
    await yes.created.updateAll([pkg("a"), pkg("b")]);
    expect([no.posted, no.asked, yes.posted, yes.asked]).toEqual([[], ["ask"], [{ source: "npm:a" }, { source: "npm:b" }], ["ask"]]);
  });

  it("is busy while it asks, and refuses a second question meanwhile", async () => {
    let answer: (value: boolean) => void = () => undefined;
    const pending = updater(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const first = pending.created.update(pkg("a"));
    const busyWhileAsking = pending.created.busy();
    await pending.created.update(pkg("b"));
    answer(true);
    await first;
    expect([busyWhileAsking, pending.asked, pending.posted, pending.created.busy()]).toEqual([true, ["ask"], [{ source: "npm:a" }], false]);
  });

  it("asks before resetting checkouts with changes of their own, and updates only the others on a no", async () => {
    const posted: unknown[] = [];
    const asked: string[][] = [];
    const created = createPiPackageUpdater({
      machineId: "local",
      fetchJson: (_path, init) => { posted.push(init?.body); return Promise.resolve({}); },
      describeError: String,
      askLocalChanges: (targets) => { asked.push(targets.map((target) => target.source)); return Promise.resolve(false); },
    });
    const mine = { ...pkg("mine"), source: "git:github.com/me/mine", kind: "git" as const, localChanges: true as const };
    await created.updateAll([pkg("a"), mine]);
    await created.update(pkg("b"));
    expect([asked, posted]).toEqual([[["git:github.com/me/mine"]], [{ source: "npm:a" }, { source: "npm:b" }]]);
  });
});
