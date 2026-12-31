/**
 * Which page of the browser an outbox record belongs to (docs/design/message-states.md, "Devices").
 *
 * Every page of a browser profile reads and writes one outbox, and each used to send every record
 * at once. The machine ran an operation once, but its answer was settled by whichever page was
 * first on the wire, seldom the one the reader had acted in, and what an answer does to a page
 * happened there or nowhere: a `!` command's row stayed "Not confirmed yet" for a command that had
 * run, a typed command's answer and a refused message's words arrived in another tab, and one
 * message cost a request per open page (owner, 2026-12-21). A record names the page that wrote
 * it; that page sends it and settles its answer, and another page takes it over once it has stood
 * unanswered (`takeoverWaitMs`).
 */

/** The page that wrote an operation, and when, in epoch milliseconds. */
export interface OutboxWriter {
  readonly page: string;
  readonly at: number;
}

export function isOutboxWriter(value: unknown): value is OutboxWriter {
  return typeof value === "object" && value !== null && typeof Reflect.get(value, "page") === "string" && typeof Reflect.get(value, "at") === "number";
}

const LINEAGE_KEY = "pi-web:outbox-pages";
const LINEAGE_LENGTH = 16;

/**
 * This page's identity, new with every load, and the identities this tab had before. Session
 * storage belongs to one tab and outlives its reloads, so what a reloaded page left unsent is its
 * successor's at once, while another tab's is not. A duplicated tab copies it and so inherits from
 * the tab it was made from. A tab that cannot read it inherits nothing, and one that cannot write
 * it leaves nothing to its next load: what such a page left unsent waits the takeover wait, like
 * another page's.
 */
function loadPage(): { readonly id: string; readonly earlier: ReadonlySet<string> } {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const earlier = earlierLoads();
  rememberLoads([...earlier, id].slice(-LINEAGE_LENGTH));
  return { id, earlier: new Set(earlier) };
}

function rememberLoads(lineage: readonly string[]): void {
  try {
    sessionStorage.setItem(LINEAGE_KEY, JSON.stringify(lineage));
  } catch {
    return;
  }
}

function earlierLoads(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(LINEAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

const THIS_PAGE = loadPage();

/** This page as the writer of an operation written now. */
export function writtenHere(now: number): OutboxWriter {
  return { page: THIS_PAGE.id, at: now };
}

/**
 * How long an operation is left to the page that wrote it before another page sends it: the
 * longest wait between two resends, so a writer that is still trying has tried at every step
 * before another page joins it. A page that was closed, or that the browser froze, with something
 * unsent has it sent by another open page after this long.
 */
export const TAKEOVER_MS = 15_000;

/**
 * Whose a record is to this page: its own; inherited, from this tab's earlier load or from a build
 * that named no writer; or another page's.
 */
type RecordStanding = "own" | "inherited" | "anothers";

export function recordStanding(writer: OutboxWriter | undefined): RecordStanding {
  if (writer === undefined || THIS_PAGE.earlier.has(writer.page)) return "inherited";
  return writer.page === THIS_PAGE.id ? "own" : "anothers";
}

/**
 * How long this page still leaves a record to the page that wrote it; 0 when the record is this
 * page's to send and settle now. A write time ahead of the clock (the clock was set back) measures
 * nothing, and the record is taken over rather than left for as long as that lasts.
 */
export function takeoverWaitMs(writer: OutboxWriter | undefined, now: number): number {
  if (writer === undefined || recordStanding(writer) !== "anothers" || writer.at > now) return 0;
  return Math.max(0, writer.at + TAKEOVER_MS - now);
}
