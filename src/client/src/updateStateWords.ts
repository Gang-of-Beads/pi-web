import type { PiWebUpdateState } from "../../shared/pluginApiTypes";

/**
 * What each machine update state says where a reader meets it (owner, 2026-11-29;
 * `docs/design/updates.md`). One table keyed by the state, so a state added later fails to compile
 * here instead of drawing as another. The Updates page's titles are the updates plugin's own.
 */
export const UPDATE_STATE_WORDS: Readonly<Record<PiWebUpdateState["kind"], string>> = {
  updating: "updating",
  failed: "failed",
  "restart-web": "restart web",
  "restart-daemon": "restart daemon",
  background: "will update",
  available: "update",
  manual: "update by hand",
  current: "up to date",
  unknown: "unknown",
};

/** The notice a dismissal hides: the same state for the same versions, so a later change shows again. */
export function updateStateKey(state: PiWebUpdateState): string {
  const versions = "version" in state ? state.version : "installed" in state ? state.installed : "";
  return `${state.kind}:${versions}`;
}

/**
 * The states the strip speaks about, with what the machine needs. A state that is only news (an
 * available release, the background update) is the pop-up's and the Updates page's, never the strip.
 */
export type UpdateStrip = "none" | "updating" | "failed" | "restart-web" | "restart-daemon" | "reload";

/**
 * What the strip shows at all. The server's version answer says only that *some* process runs an
 * older build and carries no versions for the state; its `reload` is the page's own staleness and is
 * taken, everything else comes from the state, which knows whether a daemon restart is needed.
 */
/**
 * The dismissal of the strip that is drawn: a reload by the page's and the server's versions, any
 * other by its state and versions, so closing one strip never hides another (closing a failure kept
 * a pending restart's key, and every later state strip stayed hidden).
 */
export function stripDismissalKey(strip: UpdateStrip, versionKey: string | undefined, state: PiWebUpdateState | undefined): string {
  if (strip === "reload") return versionKey ?? "none";
  return state === undefined ? "none" : updateStateKey(state);
}

export function stripChoice(pageStale: "reload" | "restart" | "none", state: PiWebUpdateState | undefined): UpdateStrip {
  return pageStale === "reload" ? "reload" : updateStrip(state);
}

export function updateStrip(state: PiWebUpdateState | undefined): UpdateStrip {
  if (state === undefined) return "none";
  switch (state.kind) {
    case "updating":
    case "failed":
    case "restart-web":
      return state.kind;
    case "restart-daemon":
      /** A daemon one build behind serves the same page: asking for a restart (it ends sessions) is the web build's call. */
      return state.required ? "restart-daemon" : "none";
    /** An older daemon the web build cannot work with is a strip of its own; one it can wait for is not. */
    case "background":
    case "available":
    case "manual":
    case "current":
    case "unknown":
      return "none";
  }
}
