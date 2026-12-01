import type { PiWebUpdateMode, PiWebUpdateModes, PiWebUpdateState } from "@gang-of-beads/pi-web/plugin-api";

/**
 * Whether this machine should be offered a PI WEB update, and who remembers
 * the answer.
 *
 * pi-web runs the pi agent it depends on, not the pi on the machine's PATH, so
 * updating PI WEB is what changes the agent a session runs: the offer is about
 * PI WEB. The answer belongs to the machine, so one popup settles a version
 * for every browser that opens it. "Skip these versions" answers it; "Not
 * now" and closing the popup record a one-day reminder instead
 * (`OFFER_ANSWER_RECORDS` in `updatesOffer.ts`, owner 2026-12-01) - a
 * dismissal that recorded nothing is what made the old pi offer return in
 * every session.
 */

export type PiWebUpdateVerdict =
  | { kind: "none"; reason: "not-available" | "answered" | "unknown" | "quiet" }
  | { kind: "offer"; running: string | undefined; latest: string; by: PiWebOfferBy };

/** How the offered version gets installed: the machine's Update, or the reader running its command on the machine. */
export type PiWebOfferBy = { readonly kind: "update" } | { readonly kind: "hand"; readonly command: string | undefined };

/**
 * The pop-up asks where the machine's update state says a reader may act: `available`, or `manual`
 * on a machine that cannot update itself, whose line names the command to run there (owner,
 * 2026-12-01). Every other state is already under way, waiting for a restart or in the background;
 * asking then is what let the pop-up contradict the strip. Quiet never asks.
 */
export function piWebUpdateOffer(input: {
  state: PiWebUpdateState | undefined;
  /** The version the machine runs now, when it says. */
  running?: string | undefined;
  answeredVersions: readonly string[];
  /** PI WEB's mode on the machine; a machine older than the modes asks. */
  mode?: PiWebUpdateMode | undefined;
  /** The machine's update command, said on a line that is installed by hand. */
  command?: string | undefined;
}): PiWebUpdateVerdict {
  const state = input.state;
  if (input.mode === "quiet") return { kind: "none", reason: "quiet" };
  if (state === undefined) return { kind: "none", reason: "unknown" };
  if (state.kind !== "available" && state.kind !== "manual") return { kind: "none", reason: "not-available" };
  if (input.answeredVersions.includes(state.version)) return { kind: "none", reason: "answered" };
  return { kind: "offer", running: input.running, latest: state.version, by: state.kind === "available" ? { kind: "update" } : { kind: "hand", command: input.command } };
}

/** What the offer reads from a machine's `pi-web/status` answer. */
export interface PiWebStatusOfferFacts {
  /** The machine's update state, when the pop-up may ask for it (`available`) or name its command (`manual`). */
  updateState: PiWebUpdateState | undefined;
  /** The version the machine runs, installed else running: the one an update moves from. */
  running: string | undefined;
  /** The machine's modes; absent from a machine older than them. */
  modes?: PiWebUpdateModes;
  /** The machine's update command. */
  command?: string;
}

const MODES: readonly PiWebUpdateMode[] = ["quiet", "ask", "auto"];

function modesAt(value: unknown): PiWebUpdateModes | undefined {
  const record = recordAt(value);
  const piWeb = MODES.find((mode) => mode === record["piWeb"]);
  const extensions = MODES.find((mode) => mode === record["extensions"]);
  return piWeb === undefined || extensions === undefined ? undefined : { piWeb, extensions };
}

/**
 * The offer's facts from a `pi-web/status` answer. `running` is the web component's installed
 * version, else its runtime version: the version the server compares the latest release against
 * when it says `updateAvailable` (`src/server/shared/piWebStatus.ts`), and the one an update
 * moves from. While a restart is pending it is newer than the process that answers. A PI WEB older
 * than the update state has its release check and update command to go by.
 */
export function piWebOfferFacts(status: unknown): PiWebStatusOfferFacts {
  const record = recordAt(status);
  const web = recordAt(recordAt(record["components"])["web"]);
  const running = nonEmptyString(web["installedVersion"]) ?? nonEmptyString(web["runtimeVersion"]);
  const modes = modesAt(record["updateModes"]);
  const command = nonEmptyString(recordAt(record["commands"])["update"]);
  const extra = { ...(modes === undefined ? {} : { modes }), ...(command === undefined ? {} : { command }) };
  if (record["update"] === undefined) return { updateState: legacyUpdateState(record), running, ...extra };
  const update = recordAt(record["update"]);
  const version = nonEmptyString(update["version"]);
  return {
    running,
    updateState: update["kind"] === "available" && version !== undefined ? { kind: "available", version } : update["kind"] === "manual" && version !== undefined ? { kind: "manual", version } : undefined,
    ...extra,
  };
}

/** What a status without the update state offers: a newer release, startable with its update command or by hand. */
function legacyUpdateState(record: Record<string, unknown>): PiWebUpdateState | undefined {
  const release = recordAt(record["release"]);
  const latest = nonEmptyString(release["latestVersion"]);
  if (release["updateAvailable"] !== true || latest === undefined) return undefined;
  return nonEmptyString(recordAt(record["commands"])["update"]) === undefined ? { kind: "manual", version: latest } : { kind: "available", version: latest };
}

function recordAt(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}
