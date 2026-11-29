import type { PiWebUpdateState } from "@gang-of-beads/pi-web/plugin-api";

/**
 * Whether this machine should be offered a PI WEB update, and who remembers
 * the answer.
 *
 * pi-web runs the pi agent it depends on, not the pi on the machine's PATH, so
 * updating PI WEB is what changes the agent a session runs: the offer is about
 * PI WEB. The answer belongs to the machine, so one popup settles a version
 * for every browser that opens it. "Don't remind me about these versions"
 * answers it; closing the popup records a one-day reminder instead
 * (`OFFER_ANSWER_RECORDS` in `updatesOffer.ts`, owner 2026-10-21) - a
 * dismissal that recorded nothing is what made the old pi offer return in
 * every session.
 */

export interface PiWebRelease {
  latestVersion?: string;
  updateAvailable?: boolean;
}

export type PiWebUpdateVerdict =
  | { kind: "none"; reason: "not-available" | "answered" | "no-command" | "unknown" }
  | { kind: "offer"; running: string; latest: string };

/**
 * The pop-up asks only where the machine's update state says a reader may act: `available`. Every
 * other state is either already under way, waiting for a restart, in the background or not this
 * machine's to update (owner, 2026-11-29) - asking then is what let the pop-up contradict the strip.
 */
export function piWebUpdateOffer(input: {
  state: PiWebUpdateState | undefined;
  answeredVersions: readonly string[];
}): PiWebUpdateVerdict {
  const state = input.state;
  if (state === undefined) return { kind: "none", reason: "unknown" };
  if (state.kind !== "available") return { kind: "none", reason: "not-available" };
  if (input.answeredVersions.includes(state.version)) return { kind: "none", reason: "answered" };
  return { kind: "offer", running: state.version, latest: state.version };
}

/** What the offer reads from a machine's `pi-web/status` answer. */
export interface PiWebStatusOfferFacts {
  /** The machine's update state, when the pop-up may ask for it (`available`) or must only open the page (`manual`). */
  updateState: PiWebUpdateState | undefined;
  /** The machine's PI WEB update command; without one the pop-up's PI WEB line opens the Updates page instead. */
  updateCommand: string | undefined;
}

/**
 * The offer's facts from a `pi-web/status` answer. `running` is the web component's installed
 * version, else its runtime version: the version the server compares the latest release against
 * when it says `updateAvailable` (`src/server/shared/piWebStatus.ts`), and the one an update
 * moves from. While a restart is pending it is newer than the process that answers.
 * The status has no top-level `version`; reading one left `running` unknown on every machine, so
 * the offer stayed silent from the day it shipped (fd56eb53) until this fix.
 */
export function piWebOfferFacts(status: unknown): PiWebStatusOfferFacts {
  const record = recordAt(status);
  const update = recordAt(record["update"]);
  const version = nonEmptyString(update["version"]);
  return {
    updateState: update["kind"] === "available" && version !== undefined ? { kind: "available", version } : update["kind"] === "manual" && version !== undefined ? { kind: "manual", version } : undefined,
    updateCommand: updateCommandOf(record["commands"]),
  };
}

/** The update command in a status's `commands`, the one test the pop-up and the handed-over update share: an empty one is none. */
export function updateCommandOf(commands: unknown): string | undefined {
  return nonEmptyString(recordAt(commands)["update"]);
}

/** The versions this machine has already answered, from its `offer.answered` operation. */
export function answeredVersionsFrom(answer: unknown): string[] {
  const versions = recordAt(answer)["answeredVersions"];
  return Array.isArray(versions) ? versions.filter((entry): entry is string => typeof entry === "string") : [];
}

function recordAt(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** The answered set after this machine settles one version, newest last. */
export function withAnsweredVersion(answered: readonly string[], version: string): string[] {
  return [...answered.filter((entry) => entry !== version), version].slice(-16);
}
