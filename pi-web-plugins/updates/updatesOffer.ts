import type { PiWebStatusResponse, PiWebUpdateMode, PiWebUpdateModes } from "@gang-of-beads/pi-web/plugin-api";
import type { PiWebOfferBy, PiWebUpdateVerdict } from "./piWebUpdateOffer.js";

/**
 * Whether a machine's "Updates on <machine>" pop-up opens, what it lists, and what each answer
 * records (owner, 2026-10-21).
 *
 * One dialog carries PI WEB's own update and the extension updates, each as its mode asks (owner,
 * 2026-12-01). The machine's web process remembers which PI WEB versions and which `source@version`
 * pairs were answered, its old switch for the package lines, and until when the reader asked to be
 * reminded later (`src/server/web/updates/updateOffer.ts`). A newer version is a new pair, so it is
 * offered again.
 */

export type PiPackageUpdateFact = NonNullable<PiWebStatusResponse["piPackages"]>["packages"][number];

/** What the machine remembers about the pop-up, from its `pi-web/update/offer` route. */
export interface UpdatesOfferMemory {
  readonly answeredVersions: readonly string[];
  readonly answeredPackages: readonly string[];
  readonly packagesEnabled: boolean;
  /** Epoch milliseconds before which the pop-up stays closed. */
  readonly remindAfter?: number;
}

export function updatesOfferMemoryFrom(answer: unknown): UpdatesOfferMemory {
  const record = recordAt(answer);
  const remindAfter = typeof record["remindAfter"] === "string" ? Date.parse(record["remindAfter"]) : Number.NaN;
  return {
    answeredVersions: stringsAt(record["answeredVersions"]),
    answeredPackages: stringsAt(record["answeredPackages"]),
    packagesEnabled: record["packagesEnabled"] !== false,
    ...(Number.isNaN(remindAfter) ? {} : { remindAfter }),
  };
}

/** The pair a package answer is remembered by: one version of one source. */
export const packagePair = (update: PiPackageUpdateFact): string => `${update.source}@${update.available ?? ""}`;

export interface UpdatesOfferLines {
  readonly piWeb: { readonly running: string | undefined; readonly latest: string; readonly by: PiWebOfferBy } | undefined;
  readonly packages: readonly PiPackageUpdateFact[];
}

export type UpdatesOfferVerdict =
  | { readonly kind: "none"; readonly reason: "reminding-later" | "nothing-new" }
  | ({ readonly kind: "offer" } & UpdatesOfferLines);

/**
 * The extensions' mode where the machine says it, else its old pop-up switch: off is Quiet. Auto
 * lists what it cannot install itself, which the status marks by leaving out `background`.
 */
export function extensionsModeOf(modes: PiWebUpdateModes | undefined, memory: UpdatesOfferMemory): PiWebUpdateMode {
  return modes?.extensions ?? (memory.packagesEnabled ? "ask" : "quiet");
}

export function updatesOffer(input: {
  readonly piWeb: PiWebUpdateVerdict;
  readonly piPackages: PiWebStatusResponse["piPackages"];
  readonly memory: UpdatesOfferMemory;
  readonly extensionsMode: PiWebUpdateMode;
  readonly now: number;
}): UpdatesOfferVerdict {
  if (input.memory.remindAfter !== undefined && input.memory.remindAfter > input.now) return { kind: "none", reason: "reminding-later" };
  const piWeb = input.piWeb.kind === "offer" ? { running: input.piWeb.running, latest: input.piWeb.latest, by: input.piWeb.by } : undefined;
  const answered = new Set(input.memory.answeredPackages);
  /** A version the machine installs by itself in the background is not offered (owner, 2026-11-30). */
  const packages = input.extensionsMode === "quiet"
    ? []
    : (input.piPackages?.packages ?? []).filter((update) => update.state === "newer" && update.available !== undefined && update.background !== true && !answered.has(packagePair(update)));
  if (piWeb === undefined && packages.length === 0) return { kind: "none", reason: "nothing-new" };
  return { kind: "offer", piWeb, packages };
}

const REMIND_AFTER_MS = 24 * 60 * 60 * 1000;

/** How the reader left the dialog (owner, 2026-12-01): closed it, "Not now", or "Skip these versions". */
export type UpdatesOfferAnswer = "close" | "not-now" | "skip";

/** What an answer records for every line it offered: a reminder tomorrow, or these versions settled. */
const OFFER_ANSWER_RECORDS: Readonly<Record<UpdatesOfferAnswer, "remind" | "answer">> = { close: "remind", "not-now": "remind", skip: "answer" };

/** The writes an answer makes for the lines the dialog offered: a reminder, or the versions it settles. */
export interface OfferAnswerWrites {
  readonly remindAfter?: number;
  readonly piWebVersion?: string;
  readonly packagePairs: readonly string[];
}

export function offerAnswerWrites(lines: UpdatesOfferLines, answer: UpdatesOfferAnswer, now: number): OfferAnswerWrites {
  if (OFFER_ANSWER_RECORDS[answer] === "remind") return { remindAfter: now + REMIND_AFTER_MS, packagePairs: [] };
  return {
    ...(lines.piWeb === undefined ? {} : { piWebVersion: lines.piWeb.latest }),
    packagePairs: lines.packages.map(packagePair),
  };
}

type PiPackages = NonNullable<PiWebStatusResponse["piPackages"]>;

const LISTINGS: readonly PiPackages["listing"][] = ["listed", "skipped", "no-profile", "failed"];
const UPDATE_STATES: readonly PiPackageUpdateFact["state"][] = ["newer", "current", "checking", "pinned", "local", "missing", "failed"];
const SOURCE_KINDS: readonly PiPackageUpdateFact["kind"][] = ["npm", "git", "local"];
const SERVER_PROCESSES: readonly PiPackageUpdateFact["serverPluginProcesses"][number][] = ["web", "sessiond"];
const UNNAMED_PACKAGE = "Unnamed package";

/**
 * The package block of a `pi-web/status` answer. One that is not shaped like it, or whose listing
 * this page does not know (a reason a newer machine adds), is absent, never "no updates"; an entry
 * this page cannot read is kept by its name in `unreadable`, so the package still shows.
 */
export function piPackagesFrom(status: unknown): PiWebStatusResponse["piPackages"] {
  const block = recordAt(status)["piPackages"];
  if (typeof block !== "object" || block === null) return undefined;
  const record = recordAt(block);
  const listing = LISTINGS.find((candidate) => candidate === record["listing"]);
  if (listing === undefined || typeof record["checking"] !== "boolean" || !Array.isArray(record["packages"])) return undefined;
  const checkedAt = optionalString(record["checkedAt"]);
  const listingError = optionalString(record["listingError"]);
  const entries: unknown[] = record["packages"];
  const packages: PiPackageUpdateFact[] = [];
  const unreadable: string[] = [];
  for (const entry of entries) {
    const update = piPackageUpdateFrom(entry);
    if (update === undefined) unreadable.push(optionalString(recordAt(entry)["displayName"]) ?? UNNAMED_PACKAGE);
    else packages.push(update);
  }
  return {
    listing,
    ...(checkedAt === undefined ? {} : { checkedAt }),
    checking: record["checking"],
    ...(listingError === undefined ? {} : { listingError }),
    packages,
    ...(unreadable.length === 0 ? {} : { unreadable }),
  };
}

function piPackageUpdateFrom(value: unknown): PiPackageUpdateFact | undefined {
  const record = recordAt(value);
  const state = UPDATE_STATES.find((candidate) => candidate === record["state"]);
  const kind = SOURCE_KINDS.find((candidate) => candidate === record["kind"]);
  const source = optionalString(record["source"]);
  const displayName = optionalString(record["displayName"]);
  if (state === undefined || kind === undefined || source === undefined || displayName === undefined) return undefined;
  const installed = optionalString(record["installed"]);
  const available = optionalString(record["available"]);
  const error = optionalString(record["error"]);
  const revision = optionalString(record["revision"]);
  return {
    source,
    displayName,
    kind,
    ...(installed === undefined ? {} : { installed }),
    ...(available === undefined ? {} : { available }),
    state,
    ...(error === undefined ? {} : { error }),
    serverPluginProcesses: SERVER_PROCESSES.filter((name) => Array.isArray(record["serverPluginProcesses"]) && record["serverPluginProcesses"].includes(name)),
    ...(record["background"] === true ? { background: true } : {}),
    ...(revision === undefined ? {} : { revision }),
    ...(record["localChanges"] === true ? { localChanges: true as const } : {}),
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function recordAt(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function stringsAt(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}
