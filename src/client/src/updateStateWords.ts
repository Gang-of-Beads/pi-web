import type { PiWebUpdateState } from "../../shared/pluginApiTypes";

/**
 * What each machine update state says where a reader meets it (owner, 2026-11-29;
 * `docs/design/updates.md`). One table keyed by the state, so a state added later fails to compile
 * here instead of drawing as another.
 */

export const UPDATE_STATE_WORDS: Readonly<Record<PiWebUpdateState["kind"], { readonly short: string; readonly long: string }>> = {
  updating: { short: "updating", long: "Updating PI WEB" },
  failed: { short: "failed", long: "The update did not install" },
  "restart-web": { short: "restart web", long: "PI WEB is installed; the web process still runs the old one" },
  "restart-daemon": { short: "restart daemon", long: "PI WEB is installed; the session daemon still runs the old one" },
  background: { short: "will update", long: "A new release is installed in the background" },
  available: { short: "update", long: "A new release is available" },
  manual: { short: "update by hand", long: "A new release is available; this machine updates by hand" },
  current: { short: "up to date", long: "Up to date" },
  unknown: { short: "unknown", long: "The release check says nothing" },
};

/** The notice a dismissal hides: the same state for the same versions, so a later change shows again. */
export function updateStateKey(state: PiWebUpdateState): string {
  const versions = "version" in state ? state.version : "installed" in state ? state.installed : "";
  return `${state.kind}:${versions}`;
}

/** States a restart of the web process finishes. */
export function webRestartNeeded(state: PiWebUpdateState): boolean {
  return state.kind === "restart-web" || (state.kind === "restart-daemon");
}

/**
 * The states the strip speaks about, with what the machine needs. A state that is only news (an
 * available release, the background update) is the pop-up's and the Updates page's, never the strip.
 */
export type UpdateStrip = "none" | "updating" | "failed" | "restart-web" | "restart-daemon" | "reload";

export function updateStrip(state: PiWebUpdateState | undefined): UpdateStrip {
  if (state === undefined) return "none";
  switch (state.kind) {
    case "updating":
    case "failed":
    case "restart-web":
      return state.kind;
    case "restart-daemon":
      return "restart-daemon";
    /** An older daemon the web build cannot work with is a strip of its own; one it can wait for is not. */
    case "background":
    case "available":
    case "manual":
    case "current":
    case "unknown":
      return "none";
  }
}
