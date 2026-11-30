import type { Machine, Project, SessionInfo, Workspace } from "./api";
import { browserLocalStorage } from "./browserLocalStorage";
import { machineSessionKey } from "./machineKeys";
import { sessionLabel } from "./sessionLabels";
import { quickSwitcherProjectName } from "./quickSwitcher";
import { modifiedMs, sessionRowKind, type SessionRowKind } from "./sessionOrder";
import { sessionMatchesSearch } from "./sessionSearch";

/**
 * Quick open (Cmd/Ctrl+P) as VS Code's Ctrl+P (owner, 2026-11-30): it searches every machine unless
 * the reader narrows it to one, starts on the session most likely wanted, and never moves a row
 * the reader may be about to press.
 *
 * - With no query, the keyboard starts on the session opened before the one on screen, so
 *   Cmd+P, Enter goes back to it.
 * - With a query, rows are ranked by how well they match (title start, a word start, the title,
 *   the project or machine, the first message), then live before archived, then by how recently the
 *   reader opened them, then by their last activity. The best match is preselected.
 * - Rows are drawn from what this browser already knows and refreshed from each machine. While the
 *   query stands (an empty one too), a refresh keeps the rows on screen where they are and adds new
 *   ones below, as VS Code appends its slower results; a new query or scope ranks everything again.
 */

/** One session as quick open lists it: where it lives and what the reader knows it by. */
export interface QuickOpenRow {
  readonly machineId: string;
  readonly machineName: string;
  readonly session: SessionInfo;
  /** The project its folder belongs to, by name, when known. */
  readonly project?: string;
}

/** A session the reader opened, newest first. */
export interface RecentOpen {
  readonly machineId: string;
  readonly sessionId: string;
  readonly at: number;
}

/** Which machines quick open searches; kept per browser. */
export type QuickOpenScope = "all" | "machine";

/** The one way a session becomes a quick open row, on whichever machine it lives: its project named from that machine's lists. */
export function quickOpenRow(session: SessionInfo, machine: Pick<Machine, "id" | "name">, workspaces: readonly Workspace[], projects: readonly Project[]): QuickOpenRow {
  const project = quickSwitcherProjectName(workspaces.find((workspace) => workspace.path === session.cwd), projects);
  return { machineId: machine.id, machineName: machine.name, session, ...(project === undefined ? {} : { project }) };
}

export function quickOpenRowKey(row: Pick<QuickOpenRow, "machineId" | "session">): string {
  return machineSessionKey(row.machineId, row.session.id);
}

const WORD_BREAK = /[\s\-_./:,;()[\]{}'"`|]/u;

/** How well one token matches a row, 0 best; undefined when it does not. */
function tokenTier(row: QuickOpenRow, token: string): number | undefined {
  const title = sessionLabel(row.session).toLowerCase();
  if (title.startsWith(token)) return 0;
  const at = title.indexOf(token);
  if (at > 0 && wordStartAt(title, token)) return 1;
  if (at >= 0) return 2;
  if ([row.project ?? "", row.machineName, folderName(row.session.cwd)].some((place) => place.toLowerCase().includes(token))) return 3;
  return sessionMatchesSearch(row.session, token) ? 4 : undefined;
}

function wordStartAt(text: string, token: string): boolean {
  for (let at = text.indexOf(token); at >= 0; at = text.indexOf(token, at + 1)) {
    if (at === 0 || WORD_BREAK.test(text.charAt(at - 1))) return true;
  }
  return false;
}

function folderName(path: string): string {
  return path.split(/[\\/]/u).filter(Boolean).at(-1) ?? "";
}

function queryTokens(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
}

/** How well a row matches the whole query, lower is better: every token must match. */
export function quickOpenMatch(row: QuickOpenRow, query: string): number | undefined {
  let total = 0;
  for (const token of queryTokens(query)) {
    const tier = tokenTier(row, token);
    if (tier === undefined) return undefined;
    total += tier;
  }
  return total;
}

/**
 * Where a row stands apart from its match: a live session first; an archived one, or one whose
 * folder is gone (it opens its menu, to continue in another folder), only for a query.
 */
const ROW_STANDING: Readonly<Record<SessionRowKind, number>> = { live: 0, "project-gone": 0, archived: 1, "folder-gone": 1 };

/**
 * The rows in the order quick open ranks them. With no query: the live sessions, the ones the
 * reader opened most recently first, then by last activity. With one: every match, by match (the
 * owner's first key), then live before archived, then as with no query.
 */
export function rankQuickOpen(rows: readonly QuickOpenRow[], query: string, recent: readonly RecentOpen[]): QuickOpenRow[] {
  const opened = new Map(recent.map((entry, index) => [machineSessionKey(entry.machineId, entry.sessionId), index]));
  const searching = queryTokens(query).length > 0;
  const ranked = rows.flatMap((row) => {
    const standing = ROW_STANDING[sessionRowKind(row.session)];
    if (!searching && standing > 0) return [];
    const match = searching ? quickOpenMatch(row, query) : 0;
    return match === undefined ? [] : [{ row, match, standing, opened: opened.get(quickOpenRowKey(row)) ?? Number.POSITIVE_INFINITY, at: modifiedMs(row.session.modified) }];
  });
  ranked.sort((left, right) => left.match - right.match || left.standing - right.standing || left.opened - right.opened || right.at - left.at);
  return ranked.map((entry) => entry.row);
}

/**
 * The row the keyboard starts on. With no query, the most recently opened session that is not the
 * one on screen, so Cmd+P, Enter goes back to it; otherwise, and when none is listed, the first row.
 */
export function quickOpenPreselect(keys: readonly string[], query: string, recent: readonly RecentOpen[], currentKey: string | undefined): string | undefined {
  if (queryTokens(query).length > 0) return keys[0];
  const listed = new Set(keys);
  const previous = recent.map((entry) => machineSessionKey(entry.machineId, entry.sessionId)).find((key) => key !== currentKey && listed.has(key));
  return previous ?? keys.find((key) => key !== currentKey) ?? keys[0];
}

/**
 * The order to draw while one query stands (the empty one too: rows move only for the reader's own
 * change, owner, 2026-11-30): the rows already on screen where they were, less the ones gone, and the
 * newly known ones after them in ranked order.
 */
export function heldQuickOpenOrder(shown: readonly string[] | undefined, ranked: readonly string[]): string[] {
  if (shown === undefined) return [...ranked];
  const present = new Set(ranked);
  const kept = shown.filter((key) => present.has(key));
  const keptKeys = new Set(kept);
  return [...kept, ...ranked.filter((key) => !keptKeys.has(key))];
}

/** The key the keyboard moves to: `step` rows on from `from`, staying inside the list. */
export function movedQuickOpenKey(keys: readonly string[], from: string | undefined, step: number): string | undefined {
  if (keys.length === 0) return undefined;
  const index = from === undefined ? -1 : keys.indexOf(from);
  const next = index === -1 ? (step > 0 ? 0 : keys.length - 1) : Math.min(keys.length - 1, Math.max(0, index + step));
  return keys[next];
}

const RECENT_KEY = "pi-web.quick-open.recent";
const SCOPE_KEY = "pi-web.quick-open.scope";
const RECENT_LIMIT = 50;

type QuickOpenStorage = Pick<Storage, "getItem" | "setItem">;

/** The sessions this browser opened, newest first; nothing when storage cannot be read. */
export function readRecentOpens(storage: QuickOpenStorage | undefined = browserLocalStorage()): RecentOpen[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown): RecentOpen[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const machineId: unknown = Reflect.get(entry, "machineId");
      const sessionId: unknown = Reflect.get(entry, "sessionId");
      const at: unknown = Reflect.get(entry, "at");
      return typeof machineId === "string" && typeof sessionId === "string" && typeof at === "number" ? [{ machineId, sessionId, at }] : [];
    });
  } catch {
    return [];
  }
}

/** Notes that the reader opened a session; it moves to the front. */
export function noteRecentOpen(machineId: string, sessionId: string, at: number, storage: QuickOpenStorage | undefined = browserLocalStorage()): RecentOpen[] {
  const next = [{ machineId, sessionId, at }, ...readRecentOpens(storage).filter((entry) => entry.machineId !== machineId || entry.sessionId !== sessionId)].slice(0, RECENT_LIMIT);
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    return next;
  }
  return next;
}

/** Every machine unless the reader chose one (owner: on by default, and remembered). */
export function readQuickOpenScope(storage: QuickOpenStorage | undefined = browserLocalStorage()): QuickOpenScope {
  try {
    return storage?.getItem(SCOPE_KEY) === "machine" ? "machine" : "all";
  } catch {
    return "all";
  }
}

export function writeQuickOpenScope(scope: QuickOpenScope, storage: QuickOpenStorage | undefined = browserLocalStorage()): void {
  try {
    storage?.setItem(SCOPE_KEY, scope);
  } catch {
    return;
  }
}
