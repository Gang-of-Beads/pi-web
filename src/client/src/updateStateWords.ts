import type { PiWebUpdateState } from "../../shared/pluginApiTypes";
import { pluginsWait } from "../../shared/pluginWaitWords";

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
export function stripDismissalKey(strip: UpdateStrip, versionKey: string | undefined, state: PiWebUpdateState | undefined, waiting: readonly string[] = []): string {
  if (strip === "reload") return versionKey ?? "none";
  const stateKey = state === undefined ? "none" : updateStateKey(state);
  /** A plugin that starts waiting later is a new strip, so closing one never hides the next. */
  return strip === "restart-daemon" && waiting.length > 0 ? `${stateKey}|waiting:${waiting.join(",")}` : stateKey;
}

export function stripChoice(pageStale: "reload" | "restart" | "none", state: PiWebUpdateState | undefined, waiting: readonly string[] = []): UpdateStrip {
  return pageStale === "reload" ? "reload" : updateStrip(state, waiting);
}

/**
 * A plugin waiting for the session daemon makes its restart one the reader needs (owner,
 * 2026-12-01): until then the plugin's page is withheld, and the strip is the one place that says
 * why. An update under way, a failed one and a web restart are said first, one strip at a time; the
 * daemon's strip comes back once they are settled, since none of them restarts the daemon.
 */
export function updateStrip(state: PiWebUpdateState | undefined, waiting: readonly string[] = []): UpdateStrip {
  const daemonNeeded: UpdateStrip = waiting.length > 0 ? "restart-daemon" : "none";
  if (state === undefined) return daemonNeeded;
  switch (state.kind) {
    case "updating":
    case "failed":
    case "restart-web":
      return state.kind;
    case "restart-daemon":
      /** A daemon one build behind serves the same page: asking for a restart (it ends sessions) is the web build's call. */
      return state.required ? "restart-daemon" : daemonNeeded;
    /** An older daemon the web build cannot work with is a strip of its own; one it can wait for is not. */
    case "background":
    case "available":
    case "manual":
    case "current":
    case "unknown":
      return daemonNeeded;
  }
}

/**
 * The daemon restart strip's sentence: what is installed when the daemon runs an older build, who
 * waits for it, and that a restart stops running sessions.
 */
export function daemonStripWords(state: PiWebUpdateState | undefined, waiting: readonly string[], daemonStillRuns: string): string {
  const installed = state?.kind === "restart-daemon" ? `PI WEB ${state.installed} is installed, but ${daemonStillRuns} ${state.running}.` : undefined;
  const waits = waiting.length === 0 ? undefined : `${pluginsWait(waiting)} for ${installed === undefined ? "a restart of the session daemon" : "its restart"}.`;
  return [installed, waits, "Restarting it ends running sessions."].filter((part) => part !== undefined).join(" ");
}

/** A closed strip about waiting plugins is spent once nothing waits: the same plugin waiting again later is a new strip. */
export function waitingDismissalSpent(dismissedKey: string | undefined, waiting: readonly string[]): boolean {
  return waiting.length === 0 && dismissedKey?.includes("|waiting:") === true;
}

/**
 * Whether the session daemon restarted for the plugins that waited: it answers again and none of
 * them still waits. The version answer cannot tell, since daemon and web run the same build.
 */
export function daemonRestartLanded(status: { readonly components: { readonly sessiond: { readonly available: boolean } }; readonly waitingForDaemonRestart?: readonly string[] } | undefined, waited: readonly string[]): boolean {
  if (status?.components.sessiond.available !== true) return false;
  const still = status.waitingForDaemonRestart ?? [];
  return !waited.some((name) => still.includes(name));
}
