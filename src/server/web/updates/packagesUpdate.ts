import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PiPackageServerProcess, PiPackageUpdate, PiPackageUpdates, PiWebStatusMessage } from "../../../shared/apiTypes.js";
import type { ExtensionLoadCheck } from "./extensionLoadProbe.js";

/**
 * The background pi package (extension) update (owner, 2026-11-30): with its own switch on, newer
 * extensions are installed without asking, through pi's own package manager, and nothing restarts:
 * a verified version also reaches affected open sessions when they are idle.
 *
 * It is separate from PI WEB's own background update because an extension runs inside every session
 * of the account. What it updates is what it can put back exactly: npm packages of the user's scope,
 * whose previous version pi installs again without touching the settings, and git checkouts (owner,
 * 2026-12-01), whose previous commit pi fetches back into the same checkout. A checkout with changes
 * of its own is never taken: pi's update resets it. Each one is read again just before its turn.
 *
 * A version that installs is loaded once the way a new session would load it (`extensionLoadProbe.ts`):
 * one that does not come up is a failed try like an install that failed.
 *
 * Each `source@version` gets three tries a day, five minutes apart (owner: retry three times, then
 * tell; a failed day counts). A try that left another version installed puts the previous one back,
 * also tried three times. The third failure is told, and the version waits for the next day.
 */

export const PACKAGES_UPDATE_TRIES = 3;
export const PACKAGES_RETRY_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One version's tries today. */
export interface PackageTries {
  /** When the first try of this day started. */
  readonly since: string;
  /** When the latest try ended. */
  readonly last: string;
  readonly tries: number;
  readonly reason?: string;
}

/**
 * What a package's failure leaves to tell: a third failure today, or a version that could not be put
 * back. It stands while the version it left installed still is, whatever is published meanwhile, so a
 * later success, a manual update or a removal retires it, and another package's run does not.
 */
export interface PackageFailure {
  readonly words: string;
  readonly at: string;
  /** The version the failure left installed; absent when it left none. */
  readonly installed?: string;
}

/** The latest run that installed something, told for a day while what it installed stays installed. */
export interface PackagesInstalled {
  readonly words: string;
  readonly at: string;
  /** Source → the version the run installed. */
  readonly versions: Readonly<Record<string, string>>;
}

export interface PackagesUpdateRecord {
  readonly tries: Readonly<Record<string, PackageTries>>;
  /** Keyed by source. */
  readonly failures: Readonly<Record<string, PackageFailure>>;
  readonly installed?: PackagesInstalled;
}

const EMPTY_RECORD: PackagesUpdateRecord = { tries: {}, failures: {} };

/** A version that may be tried now, one that waits for its retry, or one given up on until tomorrow. */
export type PackageTryVerdict = "try" | "wait" | "held";

/** A version's tries when they are today's; a day later, or a stamp from the future (a clock set back), they count no more. */
function todaysTries(tries: PackageTries | undefined, now: number): PackageTries | undefined {
  if (tries === undefined) return undefined;
  const since = Date.parse(tries.since);
  const last = Date.parse(tries.last);
  return Number.isFinite(since) && Number.isFinite(last) && since <= now && last <= now && now - since < DAY_MS ? tries : undefined;
}

/** Whether a version may be tried now. */
export function packageTryVerdict(tries: PackageTries | undefined, now: number): PackageTryVerdict {
  const today = todaysTries(tries, now);
  if (today === undefined) return "try";
  if (today.tries >= PACKAGES_UPDATE_TRIES) return "held";
  return now - Date.parse(today.last) >= PACKAGES_RETRY_MS ? "try" : "wait";
}

/** A package the background update would install: a package of the user's scope with a newer version. */
export interface PackageCandidate {
  readonly source: string;
  readonly kind: "npm" | "git";
  /** What is installed, exactly: an npm version, or a git checkout's full commit, which a failed try puts back. */
  readonly installed: string;
  readonly available: string;
  /** The processes that may need attention if a server plugin cannot be replaced live. */
  readonly restarts: readonly PiPackageServerProcess[];
}

/** Whether a row has this version installed: a git checkout by its full or its short commit. */
function isInstalled(entry: PiPackageUpdate, version: string | undefined): boolean {
  return version !== undefined && (entry.installed === version || exactInstalled(entry) === version);
}

/** Why an update that left the same version in place says so, by where the new one comes from. */
const NOTHING_NEW: Readonly<Record<"npm" | "git", string>> = {
  npm: "the update installed nothing new; the registry may not have the release yet",
  git: "the update installed nothing new; the remote may not have the commit yet",
};

/** A version as the reader reads it: a full commit by its short form. */
const shownVersion = (version: string): string => (/^[0-9a-f]{40}$/u.test(version) ? version.slice(0, 7) : version);

/** What a row says is installed, exactly: a git checkout's full commit, else the version. */
export function exactInstalled(entry: PiPackageUpdate): string | undefined {
  return entry.kind === "git" ? entry.revision : entry.installed;
}

/**
 * Whether the background update takes a package: an npm package, or a git checkout (owner,
 * 2026-12-01: the version is the commit), of the user's scope with a newer version. A checkout with
 * changes of its own is left to the reader: pi's update resets it. A pinned one is never newer.
 */
function takenInBackground(entry: PiPackageUpdate): boolean {
  if (entry.state !== "newer" || exactInstalled(entry) === undefined || entry.available === undefined) return false;
  return entry.kind === "npm" || (entry.kind === "git" && entry.localChanges !== true);
}

export function packageCandidates(packages: readonly PiPackageUpdate[]): PackageCandidate[] {
  return packages.flatMap((entry) => {
    const installed = exactInstalled(entry);
    return takenInBackground(entry) && installed !== undefined && entry.available !== undefined
      ? [{ source: entry.source, kind: entry.kind === "git" ? "git" as const : "npm" as const, installed, available: entry.available, restarts: entry.serverPluginProcesses }]
      : [];
  });
}

/**
 * The package rows with the ones the background update will install marked, while it is on, so the
 * update pop-up leaves them to it (owner, 2026-11-30: what the background installs is not offered).
 */
export function withBackgroundRows(listed: PiPackageUpdates, inBackground: boolean): PiPackageUpdates {
  if (!inBackground) return listed;
  return { ...listed, packages: listed.packages.map((entry) => takenInBackground(entry) ? { ...entry, background: true } : entry) };
}

export function candidatePair(candidate: PackageCandidate): string {
  return `${candidate.source}@${candidate.available}`;
}

/**
 * The status messages of the background update: the failures that still stand, and the latest
 * install for a day. Packages that could not be listed cannot retire anything, so each is told.
 */
export function packagesUpdateMessages(record: PackagesUpdateRecord, packages: readonly PiPackageUpdate[] | undefined, now: number): PiWebStatusMessage[] {
  const stillInstalled = (source: string, version: string | undefined): boolean => packages === undefined || packages.some((entry) => entry.source === source && isInstalled(entry, version));
  const standing = Object.entries(record.failures).filter(([source, failure]) => stillInstalled(source, failure.installed));
  const installed = record.installed;
  const age = installed === undefined ? Number.NaN : now - Date.parse(installed.at);
  const told = installed !== undefined && age >= 0 && age < DAY_MS && Object.entries(installed.versions).some(([source, version]) => stillInstalled(source, version));
  return [
    ...(standing.length === 0 ? [] : [{ id: "pi-packages-update-failed", severity: "warning" as const, title: "Background pi package update failed", body: standing.map(([, failure]) => failure.words).join(" ") }]),
    ...(told ? [{ id: "pi-packages-update", severity: "info" as const, title: "Background pi package update", body: installed.words }] : []),
  ];
}

export async function readPackagesUpdate(file: string): Promise<PackagesUpdateRecord> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
    return parsedRecord(parsed);
  } catch {
    return EMPTY_RECORD;
  }
}

function parsedRecord(value: unknown): PackagesUpdateRecord {
  if (typeof value !== "object" || value === null) return EMPTY_RECORD;
  const installed = parsedInstalled(Reflect.get(value, "installed"));
  return {
    tries: parsedEntries(Reflect.get(value, "tries"), parsedTries),
    failures: parsedEntries(Reflect.get(value, "failures"), parsedFailure),
    ...(installed === undefined ? {} : { installed }),
  };
}

function parsedEntries<T>(value: unknown, parse: (entry: unknown) => T | undefined): Record<string, T> {
  if (typeof value !== "object" || value === null) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => {
    const parsed = parse(entry);
    return parsed === undefined ? [] : [[key, parsed] as const];
  }));
}

function parsedTries(value: unknown): PackageTries | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const since: unknown = Reflect.get(value, "since");
  const last: unknown = Reflect.get(value, "last");
  const tries: unknown = Reflect.get(value, "tries");
  const reason: unknown = Reflect.get(value, "reason");
  if (typeof since !== "string" || typeof last !== "string" || typeof tries !== "number") return undefined;
  return { since, last, tries, ...(typeof reason === "string" ? { reason } : {}) };
}

function parsedFailure(value: unknown): PackageFailure | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const words: unknown = Reflect.get(value, "words");
  const at: unknown = Reflect.get(value, "at");
  const installed: unknown = Reflect.get(value, "installed");
  if (typeof words !== "string" || typeof at !== "string") return undefined;
  return { words, at, ...(typeof installed === "string" ? { installed } : {}) };
}

function parsedInstalled(value: unknown): PackagesInstalled | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const words: unknown = Reflect.get(value, "words");
  const at: unknown = Reflect.get(value, "at");
  if (typeof words !== "string" || typeof at !== "string") return undefined;
  return { words, at, versions: parsedEntries(Reflect.get(value, "versions"), (version) => typeof version === "string" ? version : undefined) };
}

/** Written whole and renamed into place, so a reader never sees half a record. */
export async function writePackagesUpdate(file: string, record: PackagesUpdateRecord): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const partial = `${file}.${String(process.pid)}.tmp`;
  await writeFile(partial, `${JSON.stringify(record)}\n`);
  await rename(partial, file);
}

export function packagesUpdateFile(dataDir: string): string {
  return join(dataDir, "packages-update.json");
}

export interface PackagesUpdaterDeps {
  /** The reader's switch, read first: off costs nothing. */
  readonly enabled: () => boolean;
  /** True while something must not be cut off by an install, or would cut it off (a PI WEB update under way). */
  readonly blocked?: () => Promise<boolean>;
  /** False on a phone that is not on Wi-Fi. */
  readonly unmetered: () => boolean;
  /** This machine's package rows as the status has them; undefined when they could not be listed. */
  readonly packages: () => Promise<readonly PiPackageUpdate[] | undefined>;
  /** Installs the newest version of one configured source, through pi's package manager. */
  readonly update: (source: string) => Promise<void>;
  /** Installs one exact version of a source without touching the settings. */
  readonly installAt: (source: string, version: string) => Promise<void>;
  /** Whether an installed source's extensions load, as a new session would load them. */
  readonly loads?: (source: string) => Promise<ExtensionLoadCheck>;
  readonly adopted?: (source: string) => Promise<void>;
  readonly file: string;
  /** Told after each record is written, so the status reads it at once. */
  readonly changed: () => void;
  readonly log: { info: (obj: unknown, msg: string) => void; warn: (obj: unknown, msg: string) => void };
  readonly now?: () => number;
}

export interface PackagesUpdater {
  check(): Promise<void>;
  /** Whether a run is under way now. */
  busy(): boolean;
  stop(): void;
}

export interface TryOutcome {
  readonly candidate: PackageCandidate;
  readonly installed: boolean;
  readonly reason?: string;
  /** The previous version could not be put back: the reader is told at once. */
  readonly stranded?: string;
  /** The version a failed try left installed; absent when it left none. */
  readonly left?: string;
}

export function createPackagesUpdater(deps: PackagesUpdaterDeps): PackagesUpdater {
  const now = deps.now ?? Date.now;
  let busy: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const installedVersion = async (source: string): Promise<string | undefined> => {
    const entry = (await deps.packages())?.find((candidate) => candidate.source === source);
    return entry === undefined ? undefined : exactInstalled(entry);
  };

  /** Puts the previous version back, three times at most; the words why it could not, or nothing. */
  const putBack = async (candidate: PackageCandidate): Promise<string | undefined> => {
    let reason = "";
    for (let attempt = 0; attempt < PACKAGES_UPDATE_TRIES; attempt += 1) {
      try {
        await deps.installAt(candidate.source, candidate.installed);
        if (await installedVersion(candidate.source) === candidate.installed) return undefined;
        reason = `${shownVersion(candidate.installed)} did not come back`;
      } catch (error: unknown) {
        reason = errorWords(error);
      }
    }
    return reason;
  };

  /**
   * A checkout is read again just before its turn, since the run before it can take minutes: one the
   * reader changed meanwhile, or that moved, is left for the next run, its try not spent.
   */
  const stillAsListed = async (candidate: PackageCandidate): Promise<boolean> => {
    const entry = (await deps.packages())?.find((listed) => listed.source === candidate.source);
    return entry !== undefined && entry.localChanges !== true && exactInstalled(entry) === candidate.installed;
  };

  const verified = new Set<string>();
  const tryOne = async (candidate: PackageCandidate): Promise<TryOutcome> => {
    let reason: string | undefined;
    try {
      await deps.update(candidate.source);
    } catch (error: unknown) {
      reason = errorWords(error);
    }
    const after = await installedVersion(candidate.source);
    const moved = after !== undefined && after !== candidate.installed;
    if (reason === undefined && moved) {
      const check = await (deps.loads?.(candidate.source) ?? Promise.resolve<ExtensionLoadCheck>({ kind: "loads" }));
      if (check.kind === "unknown") deps.log.warn({ source: candidate.source, reason: check.reason }, "background pi package update could not check that the new version loads");
      if (check.kind !== "fails") {
        if (check.kind === "loads") verified.add(candidate.source);
        return { candidate, installed: true };
      }
      reason = check.reason;
    }
    const why = reason ?? (after === candidate.installed ? NOTHING_NEW[candidate.kind] : "the package is not installed after the update");
    if (after === candidate.installed) return { candidate, installed: false, reason: why, left: candidate.installed };
    const stranded = await putBack(candidate);
    if (stranded === undefined) return { candidate, installed: false, reason: why, left: candidate.installed };
    const left = await installedVersion(candidate.source).catch(() => undefined);
    return { candidate, installed: false, reason: why, stranded, ...(left === undefined ? {} : { left }) };
  };

  /**
   * A try that threw still ends with an outcome, so a counted try is never left without its reason;
   * what it left installed is read again, since it may have thrown after npm installed, and is not
   * claimed when that cannot be read.
   */
  const tryOneSafely = (candidate: PackageCandidate): Promise<TryOutcome> =>
    tryOne(candidate).catch(async (error: unknown) => {
      const left = await installedVersion(candidate.source).catch(() => undefined);
      return { candidate, installed: false, reason: errorWords(error), ...(left === undefined ? {} : { left }) };
    });

  const run = async (): Promise<void> => {
    if (!deps.enabled() || !deps.unmetered()) return;
    /** A PI WEB update under way restarts this process; a retry waiting for it looks again in five minutes, not at the next hour. */
    if ((await deps.blocked?.()) === true) {
      retryIn(PACKAGES_RETRY_MS);
      return;
    }
    const packages = await deps.packages();
    if (packages === undefined) return;
    const candidates = packageCandidates(packages);
    const record = await readPackagesUpdate(deps.file);
    const at = now();
    const due = candidates.filter((candidate) => packageTryVerdict(record.tries[candidatePair(candidate)], at) === "try");
    if (due.length === 0) {
      retryLater(candidates, record);
      return;
    }
    /** The tries are counted before they start: a process cut off mid-install (a restart) has still spent one. */
    const counted = nextRecord(record, packages, due.map((candidate) => ({ candidate, installed: false, reason: "the run was cut off before it ended", left: candidate.installed })), at, new Date(at).toISOString());
    await writePackagesUpdate(deps.file, counted);
    const outcomes: TryOutcome[] = [];
    verified.clear();
    for (const candidate of due) {
      if (candidate.kind === "git" && !(await stillAsListed(candidate))) continue;
      outcomes.push(await tryOneSafely(candidate));
    }
    for (const source of verified) {
      await deps.adopted?.(source).catch((error: unknown) => {
        deps.log.warn({ source, error }, "Installed package but could not schedule session reloads");
      });
    }
    const next = nextRecord(record, packages, outcomes, at, new Date(now()).toISOString());
    await writePackagesUpdate(deps.file, next);
    deps.changed();
    for (const outcome of outcomes) {
      if (outcome.installed) deps.log.info({ source: outcome.candidate.source, version: outcome.candidate.available }, "background pi package update installed");
      else deps.log.warn({ source: outcome.candidate.source, version: outcome.candidate.available, reason: outcome.reason, stranded: outcome.stranded }, "background pi package update failed");
    }
    retryLater(candidates, next);
  };

  /** One timer for the earliest retry due today; the hourly check covers everything else. */
  const retryLater = (candidates: readonly PackageCandidate[], record: PackagesUpdateRecord): void => {
    if (candidates.some((candidate) => packageTryVerdict(record.tries[candidatePair(candidate)], now()) === "wait")) retryIn(PACKAGES_RETRY_MS);
  };

  const retryIn = (delayMs: number): void => {
    if (stopped) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => { timer = undefined; void check(); }, delayMs);
    timer.unref();
  };

  const check = async (): Promise<void> => {
    busy ??= run().catch((error: unknown) => {
      deps.log.warn({ err: error }, "background pi package update could not run");
    }).finally(() => { busy = undefined; });
    return busy;
  };

  return {
    check,
    busy: () => busy !== undefined,
    stop: () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}

/**
 * The record after a run: tries for the versions still not installed, none for the ones that went
 * in or are no longer offered; the failures that still stand, with this run's; and what it installed.
 */
export function nextRecord(record: PackagesUpdateRecord, packages: readonly PiPackageUpdate[], outcomes: readonly TryOutcome[], startedAt: number, endedAt: string): PackagesUpdateRecord {
  const offered = new Set(packageCandidates(packages).map(candidatePair));
  const tried = new Map(outcomes.map((outcome) => [candidatePair(outcome.candidate), outcome]));
  const tries: Record<string, PackageTries> = {};
  for (const pair of offered) {
    const outcome = tried.get(pair);
    const previous = record.tries[pair];
    if (outcome === undefined) {
      if (previous !== undefined) tries[pair] = previous;
      continue;
    }
    if (outcome.installed) continue;
    const today = todaysTries(previous, startedAt);
    tries[pair] = {
      since: today?.since ?? new Date(startedAt).toISOString(),
      last: endedAt,
      tries: (today?.tries ?? 0) + 1,
      ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    };
  }
  /** Failures retired before this run (their version is no longer the installed one) are dropped, so the record does not grow. */
  const failures: Record<string, PackageFailure> = Object.fromEntries(Object.entries(record.failures).filter(([source, failure]) => packages.some((entry) => entry.source === source && isInstalled(entry, failure.installed))));
  for (const outcome of outcomes) {
    const source = outcome.candidate.source;
    if (outcome.installed) {
      Reflect.deleteProperty(failures, source);
      continue;
    }
    const words = failureWords(outcome, tries[candidatePair(outcome.candidate)]?.tries ?? 0, endedAt);
    if (words !== undefined) failures[source] = { words, at: endedAt, ...(outcome.left === undefined ? {} : { installed: outcome.left }) };
  }
  const installed = installedNotice(outcomes, endedAt) ?? record.installed;
  return { tries, failures, ...(installed === undefined ? {} : { installed }) };
}

/**
 * What a failure tells, when it tells: a version that could not be put back at once, otherwise the
 * third failure of a day. The day is named, so a failure told yesterday does not read as today's.
 */
function failureWords(outcome: TryOutcome, triesToday: number, endedAt: string): string | undefined {
  const { source, available, installed } = outcome.candidate;
  if (outcome.stranded !== undefined) return `${source} ${available} failed (${outcome.reason ?? "unknown"}), and ${shownVersion(installed)} could not be put back: ${outcome.stranded}. ${outcome.left === undefined ? "What is installed now could not be read." : `${shownVersion(outcome.left)} stays installed.`}`;
  if (triesToday < PACKAGES_UPDATE_TRIES) return undefined;
  const left = outcome.left === undefined ? "the installed version could not be read" : `${shownVersion(outcome.left)} stays installed`;
  return `${source} ${available} failed ${String(PACKAGES_UPDATE_TRIES)} times on ${endedAt.slice(0, 10)}; ${left}. ${outcome.reason ?? ""}`.trim();
}

function installedNotice(outcomes: readonly TryOutcome[], at: string): PackagesInstalled | undefined {
  const installed = outcomes.filter((outcome) => outcome.installed);
  if (installed.length === 0) return undefined;
  const names = installed.map((outcome) => `${outcome.candidate.source} ${outcome.candidate.available}`).join(", ");
  const restarts = [...new Set(installed.flatMap((outcome) => outcome.candidate.restarts))].map((process) => RESTART_WORDS[process]);
  const plugin = restarts.length === 0 ? "" : ` Check PI WEB Plugins before restarting the ${restarts.join(" and the ")}.`;
  return {
    words: `Updated ${names}. Check loaded sessions for pending or failed reloads.${plugin}`,
    at,
    versions: Object.fromEntries(installed.map((outcome) => [outcome.candidate.source, outcome.candidate.available])),
  };
}

const RESTART_WORDS: Readonly<Record<PiPackageServerProcess, string>> = { web: "web process", sessiond: "session daemon" };

function errorWords(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
