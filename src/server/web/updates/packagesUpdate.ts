import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PiPackageServerProcess, PiPackageUpdate, PiWebStatusMessage } from "../../../shared/apiTypes.js";
import type { ExtensionLoadCheck } from "./extensionLoadProbe.js";

/**
 * The background pi package (extension) update (owner, 2026-11-30): with its own switch on, newer
 * extensions are installed without asking, through pi's own package manager, and nothing restarts:
 * a new version reaches the next session, so the sessions running keep the modules they loaded.
 *
 * It is separate from PI WEB's own background update because an extension runs inside every session
 * of the account. What it updates is what it can put back exactly: npm packages of the user's scope,
 * whose previous version pi installs again without touching the settings. A git checkout has no such
 * way back, so it stays with the Updates page's Update.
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

/** What the reader is told about the latest run, kept until another run replaces it. */
export interface PackagesNotice {
  readonly level: "info" | "warning";
  readonly words: string;
  readonly at: string;
  /** The `source@version` pairs a warning is about: it stands while one of them is still not installed. */
  readonly pairs: readonly string[];
}

export interface PackagesUpdateRecord {
  readonly tries: Readonly<Record<string, PackageTries>>;
  readonly notice?: PackagesNotice;
}

const EMPTY_RECORD: PackagesUpdateRecord = { tries: {} };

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

/** A package the background update would install: an npm package of the user's scope with a newer version. */
export interface PackageCandidate {
  readonly source: string;
  readonly installed: string;
  readonly available: string;
  /** The PI WEB processes that load a server plugin the package brings: they keep the old one until restarted. */
  readonly restarts: readonly PiPackageServerProcess[];
}

export function packageCandidates(packages: readonly PiPackageUpdate[]): PackageCandidate[] {
  return packages.flatMap((entry) => entry.kind === "npm" && entry.state === "newer" && entry.installed !== undefined && entry.available !== undefined
    ? [{ source: entry.source, installed: entry.installed, available: entry.available, restarts: entry.serverPluginProcesses }]
    : []);
}

export function candidatePair(candidate: PackageCandidate): string {
  return `${candidate.source}@${candidate.available}`;
}

/**
 * The status message for the latest run: a success for a day, a warning while one of its versions
 * is still not installed. Nothing when there is nothing to tell.
 */
export function packagesUpdateMessage(record: PackagesUpdateRecord, packages: readonly PiPackageUpdate[] | undefined, now: number): PiWebStatusMessage | undefined {
  const notice = record.notice;
  if (notice === undefined) return undefined;
  const age = now - Date.parse(notice.at);
  if (notice.level === "info" && !(age >= 0 && age < DAY_MS)) return undefined;
  if (notice.level === "warning" && packages !== undefined) {
    const pending = new Set(packageCandidates(packages).map(candidatePair));
    if (!notice.pairs.some((pair) => pending.has(pair))) return undefined;
  }
  return { id: "pi-packages-update", severity: notice.level, title: "Background pi package update", body: notice.words };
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
  const tries: unknown = Reflect.get(value, "tries");
  const notice: unknown = Reflect.get(value, "notice");
  const entries = typeof tries === "object" && tries !== null ? Object.entries(tries).flatMap(([pair, entry]) => {
    const parsed = parsedTries(entry);
    return parsed === undefined ? [] : [[pair, parsed] as const];
  }) : [];
  const parsedNotice = parsedNoticeOf(notice);
  return { tries: Object.fromEntries(entries), ...(parsedNotice === undefined ? {} : { notice: parsedNotice }) };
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

function parsedNoticeOf(value: unknown): PackagesNotice | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const level: unknown = Reflect.get(value, "level");
  const words: unknown = Reflect.get(value, "words");
  const at: unknown = Reflect.get(value, "at");
  const pairs: unknown = Reflect.get(value, "pairs");
  if ((level !== "info" && level !== "warning") || typeof words !== "string" || typeof at !== "string" || !Array.isArray(pairs)) return undefined;
  return { level, words, at, pairs: pairs.filter((pair): pair is string => typeof pair === "string") };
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
}

export function createPackagesUpdater(deps: PackagesUpdaterDeps): PackagesUpdater {
  const now = deps.now ?? Date.now;
  let busy: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const installedVersion = async (source: string): Promise<string | undefined> => (await deps.packages())?.find((entry) => entry.source === source)?.installed;

  /** Puts the previous version back, three times at most; the words why it could not, or nothing. */
  const putBack = async (candidate: PackageCandidate): Promise<string | undefined> => {
    let reason = "";
    for (let attempt = 0; attempt < PACKAGES_UPDATE_TRIES; attempt += 1) {
      try {
        await deps.installAt(candidate.source, candidate.installed);
        if (await installedVersion(candidate.source) === candidate.installed) return undefined;
        reason = `${candidate.installed} did not come back`;
      } catch (error: unknown) {
        reason = errorWords(error);
      }
    }
    return reason;
  };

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
      if (check.kind !== "fails") return { candidate, installed: true };
      reason = check.reason;
    }
    const why = reason ?? (after === candidate.installed ? "npm installed nothing new; the registry may not have the release yet" : "the package is not installed after the update");
    if (after === candidate.installed) return { candidate, installed: false, reason: why };
    const stranded = await putBack(candidate);
    return { candidate, installed: false, reason: why, ...(stranded === undefined ? {} : { stranded }) };
  };

  const run = async (): Promise<void> => {
    if (!deps.enabled() || !deps.unmetered() || (await deps.blocked?.()) === true) return;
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
    const startedAt = new Date(at).toISOString();
    const counted = nextRecord(record, candidates, due.map((candidate) => ({ candidate, installed: false, reason: "the run was cut off before it ended" })), at, startedAt);
    await writePackagesUpdate(deps.file, { tries: counted.tries, ...(record.notice === undefined ? {} : { notice: record.notice }) });
    const outcomes: TryOutcome[] = [];
    for (const candidate of due) outcomes.push(await tryOne(candidate));
    const next = nextRecord(record, candidates, outcomes, at, new Date(now()).toISOString());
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
    if (stopped) return;
    if (!candidates.some((candidate) => packageTryVerdict(record.tries[candidatePair(candidate)], now()) === "wait")) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => { timer = undefined; void check(); }, PACKAGES_RETRY_MS);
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
 * in or are no longer offered, and what the reader is told.
 */
export function nextRecord(record: PackagesUpdateRecord, candidates: readonly PackageCandidate[], outcomes: readonly TryOutcome[], startedAt: number, endedAt: string): PackagesUpdateRecord {
  const offered = new Set(candidates.map(candidatePair));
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
  const notice = runNotice(outcomes, tries, endedAt) ?? record.notice;
  return { tries, ...(notice === undefined ? {} : { notice }) };
}

/** What a run tells: a version that could not be put back at once, a third failure, or what went in. */
function runNotice(outcomes: readonly TryOutcome[], tries: Readonly<Record<string, PackageTries>>, at: string): PackagesNotice | undefined {
  const stranded = outcomes.filter((outcome) => outcome.stranded !== undefined);
  const givenUp = outcomes.filter((outcome) => !outcome.installed && outcome.stranded === undefined && (tries[candidatePair(outcome.candidate)]?.tries ?? 0) >= PACKAGES_UPDATE_TRIES);
  const installed = outcomes.filter((outcome) => outcome.installed);
  const warnings = [
    ...stranded.map((outcome) => `${outcome.candidate.source} ${outcome.candidate.available} failed (${outcome.reason ?? "unknown"}), and ${outcome.candidate.installed} could not be put back: ${outcome.stranded ?? ""}. Update it from the Updates page.`),
    ...givenUp.map((outcome) => `${outcome.candidate.source} ${outcome.candidate.available} failed ${String(PACKAGES_UPDATE_TRIES)} times today; ${outcome.candidate.installed} stays installed. ${outcome.reason ?? ""}`.trim()),
  ];
  if (warnings.length > 0) return { level: "warning", words: warnings.join(" "), at, pairs: [...stranded, ...givenUp].map((outcome) => candidatePair(outcome.candidate)) };
  if (installed.length === 0) return undefined;
  const names = installed.map((outcome) => `${outcome.candidate.source} ${outcome.candidate.available}`).join(", ");
  const restarts = [...new Set(installed.flatMap((outcome) => outcome.candidate.restarts))].map((process) => RESTART_WORDS[process]);
  const plugin = restarts.length === 0 ? "" : ` Its PI WEB plugin changes after a restart of the ${restarts.join(" and the ")}.`;
  return { level: "info", words: `Updated ${names}. New sessions use the new version; a running one keeps its own until /reload.${plugin}`, at, pairs: installed.map((outcome) => candidatePair(outcome.candidate)) };
}

const RESTART_WORDS: Readonly<Record<PiPackageServerProcess, string>> = { web: "web process", sessiond: "session daemon" };

function errorWords(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
