import type { PiWebUpdateRun, PiWebUpdateState } from "../../shared/pluginApiTypes";
import { daemonRestartEnding, pluginsWait } from "../../shared/serviceRestart";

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
  /** The reminder after a day is a strip of its own: closing an earlier one for these versions does not hide it. A required restart draws the same strip either way. */
  return `${state.kind}:${versions}${state.kind === "restart-daemon" && !state.required && state.overdue === true ? ":overdue" : ""}`;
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
 * What an update under way draws, by who started it: the reader's is said; one Auto installs by
 * itself draws nothing at all (owner, 2026-12-11), not even the daemon's strip, whose Restart would
 * start the daemon from a package the install is still replacing.
 */
const UPDATING_STRIP: Readonly<Record<PiWebUpdateRun["by"], UpdateStrip>> = { reader: "updating", background: "none" };

/**
 * A plugin waiting for the session daemon makes its restart one the reader needs (owner,
 * 2026-12-01): until then the plugin's page is withheld, and the strip is the one place that says
 * why. An update the reader started, a failed one and a web restart are said first, one strip at a
 * time; the daemon's strip comes back once they are settled, since none of them restarts the daemon.
 * An update Auto installs by itself says nothing while it runs, the daemon's strip included.
 */
export function updateStrip(state: PiWebUpdateState | undefined, waiting: readonly string[] = []): UpdateStrip {
  const daemonNeeded: UpdateStrip = waiting.length > 0 ? "restart-daemon" : "none";
  if (state === undefined) return daemonNeeded;
  switch (state.kind) {
    case "updating":
      return UPDATING_STRIP[state.by];
    case "failed":
    case "restart-web":
      return state.kind;
    case "restart-daemon":
      /**
       * A daemon one build behind serves the same page: asking for a restart (it ends sessions) is the
       * web build's call. An older daemon the web build cannot work with is a strip of its own; one it
       * can wait for is not, until it has waited a day.
       */
      return state.required || state.overdue === true ? "restart-daemon" : daemonNeeded;
    case "background":
    case "available":
    case "manual":
    case "current":
    case "unknown":
      return daemonNeeded;
  }
}

/**
 * The daemon restart strip's sentence (owner, 2026-12-01, Updates v3.1): what the restart finishes
 * (the installed PI WEB, the plugins that wait for it) and what it stops, "PI WEB 2.202612.1 is
 * installed. Restart to finish: nothing is running right now." or "Background runs waits for a
 * restart, which stops 2 running sessions."
 */
export function daemonStripWords(state: PiWebUpdateState | undefined, waiting: readonly string[], running: readonly string[] | undefined): string {
  const ending = daemonRestartEnding(running);
  const due = state?.kind === "restart-daemon" && (state.required || state.overdue === true) ? state : undefined;
  if (due === undefined) return `${pluginsWait(waiting)} for a restart${ending}`;
  if (!due.required) return `PI WEB ${due.installed} was installed at least a day ago and the session daemon still runs ${due.running}${waiting.length === 0 ? "" : `; ${pluginsWait(waiting)} for its restart`}. Restart to finish${ending}`;
  return waiting.length === 0 ? `PI WEB ${due.installed} is installed. Restart to finish${ending}` : `PI WEB ${due.installed} is installed and ${pluginsWait(waiting)} for the restart. Restart to finish${ending}`;
}

/**
 * What runs, for the strip: the machine's live working flag, which a snapshot sends only when set.
 * Nothing working is "nothing is running right now"; something working is said without a count,
 * since the status that names the sessions may be minutes old (the restart's question names them,
 * read then). Without a snapshot the status's list stands.
 */
export function stripRunning(working: boolean | undefined, reported: readonly string[] | undefined): readonly string[] | undefined {
  if (working === undefined) return reported;
  return working ? undefined : [];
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
