import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * The background pi package (extension) update (owner, 2026-11-30): with its own switch on, newer
 * extensions are installed without asking, and put back when they do not come up.
 *
 * It is separate from PI WEB's own background update on purpose: an extension runs inside every
 * session of the account, so one bad release can stop them all. That is what the snapshot and the
 * retries are for: the agent's `package.json` and lockfile are copied first, a failure restores them
 * and reinstalls, and the version is tried three times a day before the reader is told.
 */

export const PACKAGES_UPDATE_ATTEMPTS = 3;
const RETRY_MS = 5 * 60 * 1000;

export interface PackagesUpdateRecord {
  /** The `source@version` pairs this run set out to install. */
  readonly pairs: readonly string[];
  readonly at: string;
  /** How many times this batch has been tried. */
  readonly attempts: number;
  /** Set when it was given up on, in the reader's words. */
  readonly failed?: string;
}

export interface PackagesUpdateFiles {
  readonly record: string;
  readonly backup: string;
}

export function packagesUpdateFiles(dataDir: string): PackagesUpdateFiles {
  return { record: join(dataDir, "packages-update.json"), backup: join(dataDir, "packages-update-backup") };
}

export async function readPackagesUpdate(file: string): Promise<PackagesUpdateRecord | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return undefined;
    const pairs: unknown = Reflect.get(parsed, "pairs");
    const at: unknown = Reflect.get(parsed, "at");
    const attempts: unknown = Reflect.get(parsed, "attempts");
    const failed: unknown = Reflect.get(parsed, "failed");
    if (!Array.isArray(pairs) || typeof at !== "string" || typeof attempts !== "number") return undefined;
    return { pairs: pairs.filter((pair): pair is string => typeof pair === "string"), at, attempts, ...(typeof failed === "string" ? { failed } : {}) };
  } catch {
    return undefined;
  }
}

/** Whether a record still blocks its own versions: tried today, or given up on. */
export function packagesUpdateHolds(record: PackagesUpdateRecord | undefined, now: number): boolean {
  if (record === undefined || record.failed !== undefined) return false;
  const age = now - Date.parse(record.at);
  return age < 0 || age < 24 * 60 * 60 * 1000;
}

/** Copies the agent's manifest and lockfile beside the data directory, so a failed install can be undone. */
export async function snapshotPackages(agentDir: string, files: PackagesUpdateFiles): Promise<void> {
  await mkdir(files.backup, { recursive: true });
  for (const name of ["package.json", "package-lock.json"]) {
    await copyFile(join(agentDir, "npm", name), join(files.backup, name)).catch(() => undefined);
  }
}

/** Puts the manifest and lockfile back and reinstalls from them; rejects when even that fails. */
export async function restorePackages(agentDir: string, files: PackagesUpdateFiles, reinstall: () => Promise<void>): Promise<void> {
  for (const name of ["package.json", "package-lock.json"]) {
    await copyFile(join(files.backup, name), join(agentDir, "npm", name)).catch(() => undefined);
  }
  await reinstall();
}

export async function writePackagesUpdate(file: string, record: PackagesUpdateRecord): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(record)}\n`);
}

export async function clearPackagesUpdate(files: PackagesUpdateFiles): Promise<void> {
  await rm(files.record, { force: true });
  await rm(files.backup, { recursive: true, force: true });
}

export interface PackagesUpdaterDeps {
  readonly enabled: () => boolean;
  /** The `source@version` pairs that are newer, from the status' package check. */
  readonly newer: () => Promise<readonly string[]>;
  /** What each source is installed at now, so an update that changed nothing is seen as one. */
  readonly installed: () => Promise<ReadonlyMap<string, string | undefined>>;
  readonly agentDir: string;
  readonly files: PackagesUpdateFiles;
  /** Installs every pending update. */
  readonly update: () => Promise<void>;
  /** Reinstalls from the restored manifest. */
  readonly reinstall: () => Promise<void>;
  /** False on a phone that is not on Wi-Fi. */
  readonly unmetered: () => boolean;
  readonly notify: (words: string, level: "info" | "warning") => void;
  readonly log: { info: (obj: unknown, msg: string) => void; warn: (obj: unknown, msg: string) => void };
  readonly now?: () => number;
}

export interface PackagesUpdater {
  check(): Promise<void>;
  stop(): void;
}

export function createPackagesUpdater(deps: PackagesUpdaterDeps): PackagesUpdater {
  const now = deps.now ?? Date.now;
  let busy: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async (): Promise<void> => {
    if (!deps.enabled() || !deps.unmetered()) return;
    const record = await readPackagesUpdate(deps.files.record);
    if (packagesUpdateHolds(record, now())) return;
    const pairs = await deps.newer();
    if (pairs.length === 0) return;
    const sources = pairs.map((pair) => pair.slice(0, pair.lastIndexOf("@")));
    const before = await deps.installed();
    await snapshotPackages(deps.agentDir, deps.files);
    const attempts = (record?.attempts ?? 0) + 1;
    try {
      await deps.update();
      /** The manager returns even when it installed nothing: a source still where it was is a failure to this run. */
      const after = await deps.installed();
      const moved = sources.filter((source) => before.get(source) !== after.get(source));
      if (moved.length === 0) throw new Error("The update ran, but no package changed version.");
      await clearPackagesUpdate(deps.files);
      deps.log.info({ pairs }, "background pi package update installed");
      deps.notify(`${pairs.length === 1 ? "A pi package was updated" : `${String(pairs.length)} pi packages were updated`}; it applies to the next session.`, "info");
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      await restorePackages(deps.agentDir, deps.files, deps.reinstall).catch((restoreError: unknown) => {
        deps.log.warn({ err: restoreError }, "could not restore the pi packages after a failed background update");
      });
      const givenUp = attempts >= PACKAGES_UPDATE_ATTEMPTS;
      await writePackagesUpdate(deps.files.record, { pairs, at: new Date(now()).toISOString(), attempts, ...(givenUp ? { failed: reason } : {}) });
      if (givenUp) {
        deps.log.warn({ err: error, pairs }, "background pi package update given up");
        deps.notify(`Updating ${pairs.join(", ")} failed ${String(attempts)} times; the previous versions are back. ${reason}`, "warning");
      } else {
        timer = setTimeout(() => { void check(); }, RETRY_MS);
        timer.unref();
      }
    }
  };

  const check = async (): Promise<void> => {
    busy ??= run().finally(() => { busy = undefined; });
    return busy;
  };

  return {
    check,
    stop: () => { if (timer !== undefined) clearTimeout(timer); },
  };
}
