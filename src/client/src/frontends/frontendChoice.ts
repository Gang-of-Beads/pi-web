import { browserLocalStorage } from "../browserLocalStorage";
import { readMachineAccessRequestId } from "../machineAccessRoute";
import type { QualifiedContributionId } from "../plugins/types";

/**
 * Which frontend draws this page (docs/design/frontend-plugin-host.md, "The second owner is a
 * frontend from a plugin").
 *
 * The reader's choice belongs to this browser, like its theme: a phone and a desk may want
 * different ones, and a frontend that does not work here must not follow the reader to every
 * device. `?frontend=default` in the address runs PI WEB's own frontend for as long as the address
 * says so, whatever is stored: the way back when a chosen frontend cannot be used to change the
 * choice.
 *
 * A chosen frontend that does not start gives the page back for one load. The address carries the
 * decision, so a page that cannot write storage still cannot loop; the note carries the reason and
 * marks the load as that one-time fallback, after which the address is cleaned and the next load
 * tries the chosen frontend again. The choice itself is never changed for the reader.
 *
 * An address that names a page only PI WEB's own frontend has is drawn by it for that load,
 * whatever is chosen: the page on which this machine approves another machine's access
 * (`?machine-access=`), which a link from that machine opens and which must not depend on what a
 * chosen frontend draws.
 */
export const FRONTEND_PARAM = "frontend";
export const DEFAULT_FRONTEND = "default";

const CHOICE_KEY = "pi-web:frontend:v1";
const NOTE_KEY = "pi-web:frontend-fallback:v1";

/** How long a chosen frontend may take from the page's start until it has mounted. */
export const FRONTEND_START_TIMEOUT_MS = 20_000;

export type FrontendChoice =
  | { readonly kind: "default"; readonly why: "notChosen" | "forced" | "ownPage" }
  | { readonly kind: "plugin"; readonly id: QualifiedContributionId };

/** Why a chosen frontend does not draw this load: not there, broke while starting, took too long, asked to step aside for one load, or asked to be this browser's choice no longer. */
export type FrontendFallbackReason = "missing" | "failed" | "slow" | "asked" | "forgotten";

export interface FrontendFallback {
  readonly id: string;
  readonly reason: FrontendFallbackReason;
  /** The frontend's own name, when it was found. */
  readonly title?: string;
  /** What it threw, for `failed`. */
  readonly detail?: string;
}

function isFrontendId(value: string): value is QualifiedContributionId {
  return /^[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*$/u.test(value);
}

export function frontendChoice(search: string, stored: string | undefined): FrontendChoice {
  if (new URLSearchParams(search).get(FRONTEND_PARAM) === DEFAULT_FRONTEND) return { kind: "default", why: "forced" };
  if (readMachineAccessRequestId(search) !== undefined) return { kind: "default", why: "ownPage" };
  return stored !== undefined && isFrontendId(stored) ? { kind: "plugin", id: stored } : { kind: "default", why: "notChosen" };
}

/** This browser's chosen frontend, or undefined for PI WEB's own; a store that cannot be read has no choice. */
export function storedFrontend(storage: Pick<Storage, "getItem"> | undefined = browserLocalStorage()): string | undefined {
  try {
    return storage?.getItem(CHOICE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Keep the reader's choice in this browser; undefined chooses PI WEB's own. False when it could not be kept, or names no frontend. */
export function storeFrontend(id: string | undefined, storage: Pick<Storage, "setItem" | "removeItem"> | undefined = browserLocalStorage()): boolean {
  if (storage === undefined || (id !== undefined && !isFrontendId(id))) return false;
  try {
    if (id === undefined) storage.removeItem(CHOICE_KEY);
    else storage.setItem(CHOICE_KEY, id);
    return true;
  } catch {
    return false;
  }
}

function sessionStore(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Leave the reason for the load that follows. False when it could not be left: that load then has only the address to go by. */
export function leaveFallbackNote(note: FrontendFallback, storage: Pick<Storage, "setItem"> | undefined = sessionStore()): boolean {
  if (storage === undefined) return false;
  try {
    storage.setItem(NOTE_KEY, JSON.stringify(note));
    return true;
  } catch {
    return false;
  }
}

const REASONS: ReadonlySet<string> = new Set<FrontendFallbackReason>(["missing", "failed", "slow", "asked", "forgotten"]);

function isFallbackReason(value: unknown): value is FrontendFallbackReason {
  return typeof value === "string" && REASONS.has(value);
}

/** The note the previous load left, read once. */
export function takeFallbackNote(storage: Pick<Storage, "getItem" | "removeItem"> | undefined = sessionStore()): FrontendFallback | undefined {
  if (storage === undefined) return undefined;
  try {
    const stored = storage.getItem(NOTE_KEY);
    if (stored === null) return undefined;
    storage.removeItem(NOTE_KEY);
    const value: unknown = JSON.parse(stored);
    if (typeof value !== "object" || value === null) return undefined;
    const id: unknown = Reflect.get(value, "id");
    const reason: unknown = Reflect.get(value, "reason");
    const title: unknown = Reflect.get(value, "title");
    const detail: unknown = Reflect.get(value, "detail");
    if (typeof id !== "string" || !isFallbackReason(reason)) return undefined;
    return { id, reason, ...(typeof title === "string" ? { title } : {}), ...(typeof detail === "string" ? { detail } : {}) };
  } catch {
    return undefined;
  }
}

const CHANGE = "Change the choice in Settings, PI WEB Plugins.";
const afterwards = (name: string): string => `PI WEB's own frontend is shown for this load; the next load tries ${name} again. ${CHANGE}`;

const FALLBACK_WORDS: Readonly<Record<FrontendFallbackReason, (name: string, detail: string | undefined) => string | undefined>> = {
  missing: (name) => `The frontend ${name} is not loaded: its plugin is off, not installed, or failed to load. ${afterwards(name)}`,
  failed: (name, detail) => `The frontend ${name} could not start${detail === undefined || detail === "" ? "" : ` (${detail})`}. ${afterwards(name)}`,
  slow: (name) => `The frontend ${name} did not start within ${String(FRONTEND_START_TIMEOUT_MS / 1000)} seconds. ${afterwards(name)}`,
  asked: (name) => `The frontend ${name} asked for PI WEB's own frontend, which is shown for this load; the next load is ${name} again. ${CHANGE}`,
  forgotten: () => undefined,
};

/** What the reader is told on the load a fallback gave them; nothing when the frontend is no longer this browser's choice, as it asked. */
export function fallbackWords(note: FrontendFallback): string | undefined {
  return FALLBACK_WORDS[note.reason](note.title === undefined ? `"${note.id}"` : `"${note.title}"`, note.detail);
}

/** What Settings shows of the choice: the frontends this server's plugins bring and what this browser chose. */
export interface FrontendChoiceView {
  readonly options: readonly { readonly id: string; readonly title: string }[];
  /** This browser's choice; "" for PI WEB's own. */
  readonly chosen: string;
  /** The address asks for PI WEB's own, whatever is chosen. */
  readonly forced: boolean;
  choose(id: string): void;
}

/** `away`: the chosen frontend's plugin is not loaded, so the choice is kept and PI WEB's own draws. `forced`: it is loaded, and the address overrides it. */
export type FrontendChoiceVerdict = "own" | "chosen" | "away" | "forced";

export function frontendChoiceVerdict(view: Pick<FrontendChoiceView, "options" | "chosen" | "forced">): FrontendChoiceVerdict {
  if (view.chosen === "") return "own";
  if (!view.options.some((option) => option.id === view.chosen)) return "away";
  return view.forced ? "forced" : "chosen";
}

/** The address with `frontend=default` set or removed, keeping everything else. */
export function frontendAddress(href: string, forced: boolean): string {
  const url = new URL(href);
  if (forced) url.searchParams.set(FRONTEND_PARAM, DEFAULT_FRONTEND);
  else url.searchParams.delete(FRONTEND_PARAM);
  return url.toString();
}
