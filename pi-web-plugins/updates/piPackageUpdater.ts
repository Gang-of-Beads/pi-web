import { packagePair, type PiPackageUpdateFact } from "./updatesOffer.js";

/**
 * Pi package updates run from the Updates page and the pop-up, one machine each.
 *
 * An update goes through the machine-scoped core route the Settings page uses, inline: the page
 * survives a package update, so no terminal is needed. "Update all" runs one source at a time, so
 * each row reports its own outcome and nothing but the rows asked for is touched. Outcomes are kept
 * per `source@version`: a newer version on the next check is a new row, not this one's result.
 */
export type PackageUpdateOutcome =
  | { readonly kind: "updating" }
  | { readonly kind: "updated"; readonly from: string | undefined; readonly to: string | undefined }
  | { readonly kind: "failed"; readonly error: string };

export interface PiPackageUpdater {
  outcome(update: PiPackageUpdateFact): PackageUpdateOutcome | undefined;
  readonly busy: () => boolean;
  update(update: PiPackageUpdateFact): Promise<void>;
  updateAll(updates: readonly PiPackageUpdateFact[]): Promise<void>;
  /** Called on every outcome change; the returned function unsubscribes. */
  onChange(listener: () => void): () => void;
}

export interface PiPackageUpdaterPorts {
  readonly adopt?: () => boolean;
  readonly installed?: () => void;
  readonly adoptBatch?: (sources: string[]) => Promise<void>;
  readonly machineId: string;
  readonly fetchJson: (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
  readonly describeError: (error: unknown) => string;
  /** Asked once before an update or an "Update all" starts (a machine on mobile data); `false` starts nothing. */
  readonly askFirst?: () => Promise<boolean>;
  /**
   * Asked before updating git checkouts with changes of their own, which the update resets (owner,
   * 2026-12-01); `false` updates only the others.
   */
  readonly askLocalChanges?: (targets: readonly PiPackageUpdateFact[]) => Promise<boolean>;
}

function piPackageUpdatePath(machineId: string): string {
  return `api/machines/${encodeURIComponent(machineId)}/pi-packages/update`;
}

export function createPiPackageUpdater(ports: PiPackageUpdaterPorts): PiPackageUpdater {
  const outcomes = new Map<string, PackageUpdateOutcome>();
  const listeners = new Set<() => void>();
  const set = (update: PiPackageUpdateFact, outcome: PackageUpdateOutcome): void => {
    outcomes.set(packagePair(update), outcome);
    for (const listener of listeners) listener();
  };
  /** A question being asked holds the updater busy, so a second key cannot start a run beside the first. */
  let asking = false;
  const ask = async (question: () => Promise<boolean>): Promise<boolean> => {
    if (asking) return false;
    asking = true;
    for (const listener of listeners) listener();
    try {
      return await question();
    } finally {
      asking = false;
      for (const listener of listeners) listener();
    }
  };
  /** The targets the reader lets run: none when a question is already open or mobile data is refused; a checkout with changes only after its own yes. */
  const approved = async (targets: readonly PiPackageUpdateFact[]): Promise<readonly PiPackageUpdateFact[]> => {
    if (asking) return [];
    const askFirst = ports.askFirst;
    if (askFirst !== undefined && !(await ask(askFirst))) return [];
    const changed = targets.filter((target) => target.localChanges === true);
    const askLocal = ports.askLocalChanges;
    if (changed.length === 0 || askLocal === undefined) return targets;
    return (await ask(() => askLocal(changed))) ? targets : targets.filter((target) => target.localChanges !== true);
  };
  const run = async (target: PiPackageUpdateFact, adopt: boolean): Promise<void> => {
    if (outcomes.get(packagePair(target))?.kind === "updating") return;
    set(target, { kind: "updating" });
    try {
      await ports.fetchJson(piPackageUpdatePath(ports.machineId), { method: "POST", body: { source: target.source, ...(!adopt ? { adopt } : {}) } });
      ports.installed?.();
      set(target, { kind: "updated", from: target.installed, to: target.available });
    } catch (error) {
      set(target, { kind: "failed", error: ports.describeError(error) });
    }
  };
  return {
    outcome: (target) => outcomes.get(packagePair(target)),
    busy: () => asking || [...outcomes.values()].some((outcome) => outcome.kind === "updating"),
    update: async (target) => {
      const adopt = ports.adopt?.() !== false;
      for (const allowed of await approved([target])) await run(allowed, adopt);
    },
    updateAll: async (targets) => {
      const adopt = ports.adopt?.() !== false;
      const allowed = await approved(targets);
      const batch = adopt && allowed.length > 1 ? ports.adoptBatch : undefined;
      const updated: PiPackageUpdateFact[] = [];
      for (const item of allowed) {
        await run(item, adopt && !batch);
        if (outcomes.get(packagePair(item))?.kind === "updated") updated.push(item);
      }
      if (!batch || updated.length === 0) return;
      try {
        await batch(updated.map((item) => item.source));
        ports.installed?.();
      } catch (error) {
        const reason = `Installed, but session reloads were not confirmed: ${ports.describeError(error)}`;
        for (const item of updated) set(item, { kind: "failed", error: reason });
      }
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
