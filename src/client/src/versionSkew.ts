/**
 * A browser tab keeps running the bundle it loaded, however many times the
 * server underneath it is upgraded. Every client-side fix shipped during that
 * time is invisible to the reader, who reports the same defect again - the
 * expensive way to learn the tab is stale. The server states its version; a
 * mismatch is an offer to reload. The page takes the offer by itself only
 * once for each version, when nothing of the reader's is in the way
 * (`reloadWhenIdle`); otherwise reloading is the reader's move.
 */
/** The version a server or a page answers when it cannot read its own package version. */
const UNKNOWN_VERSION = "0.0.0-dev";

export function reloadOffer(clientVersion: string, serverVersion: string | undefined): string | undefined {
  if (clientVersion === "" || serverVersion === undefined || serverVersion === "") return undefined;
  // The server answers a placeholder when it cannot read its own package
  // version; offering a reload to "0.0.0-dev" would nag on every visibility
  // change and reloading would fix nothing. Unknown is not evidence.
  if (serverVersion === UNKNOWN_VERSION || clientVersion === UNKNOWN_VERSION) return undefined;
  return serverVersion === clientVersion ? undefined : serverVersion;
}

/**
 * The server versions a tab already reloaded itself for, as it keeps them across a reload. A page
 * reloads itself once for each: one remembered version let two installations that answer under one
 * name with different versions send the page back and forth every ten seconds (review r39-r41).
 */
export function reloadedVersions(stored: string | undefined): readonly string[] {
  return stored === undefined || stored === "" ? [] : stored.split("\n");
}

/** The versions as the tab keeps them, read back by `reloadedVersions`. */
export function storedReloadedVersions(versions: readonly string[]): string {
  return versions.join("\n");
}

/** The server process that can run a build older than the one installed. */
export type StaleProcess = "web" | "sessiond";

/** A process running a build older than the one installed: which process, and both versions. */
export interface PendingRestart {
  readonly process: StaleProcess;
  readonly installedVersion: string;
  readonly runningVersion: string;
}

/**
 * What the server's version answer says (`api/pi-web/version`): the web process's running version,
 * and, when the web process or the session daemon runs a build older than the one installed, that
 * process and its installed and running versions.
 */
export interface ServerVersionFacts {
  readonly runtimeVersion: string | undefined;
  /** The session daemon's running version, when it answered. */
  readonly daemonVersion?: string;
  readonly pendingRestart?: PendingRestart;
  /** The session daemon did not answer: its build is unknown, which is not the same as current. */
  readonly sessiondUnavailable?: true;
}

/** The strip a page shows about its server's version, if any. */
export type VersionNotice =
  | { readonly kind: "none" }
  | { readonly kind: "reload"; readonly serverVersion: string }
  | ({ readonly kind: "restart" } & PendingRestart);

/**
 * Which strip the page shows. A server whose package was replaced on disk while its processes kept
 * running (an `npm install -g` with no restart) serves the new build's page from its old process:
 * the page then names a version newer than the server's, and reloading loads the same page again.
 * Offered only Reload, a phone stayed on "The server was updated to 2.202610.21; this page is
 * running 2.202610.24" through every reload (2026-10-31). The server knows when its installed build
 * is newer than a running one, so that state asks for a restart; a server that differs from the page
 * otherwise asks for a reload.
 *
 * Only a web process behind its installed build makes a reload useless. A session daemon behind it
 * does not: after a background update the web process is new and the daemon waits for a quiet
 * moment, and a page that took the daemon's pending restart for its answer never learned that it
 * was itself the old build, so it stayed on it until the daemon restarted (seen on 8505,
 * 2026-12-07). The page's own staleness is asked before the daemon's restart.
 */
export function versionNotice(clientVersion: string, facts: ServerVersionFacts | undefined): VersionNotice {
  if (facts === undefined) return { kind: "none" };
  const known = facts.pendingRestart;
  const pending = known !== undefined && known.installedVersion !== UNKNOWN_VERSION && known.runningVersion !== UNKNOWN_VERSION ? known : undefined;
  if (pending?.process === "web") return { kind: "restart", ...pending };
  const serverVersion = reloadOffer(clientVersion, facts.runtimeVersion);
  if (serverVersion !== undefined) return { kind: "reload", serverVersion };
  return pending === undefined ? { kind: "none" } : { kind: "restart", ...pending };
}

/** The notice a dismissal hides: the same strip for the same versions, so a later change shows again. */
export function versionNoticeKey(notice: VersionNotice): string | undefined {
  return notice.kind === "none" ? undefined : JSON.stringify(notice);
}

/**
 * Whether a restart of `process` has landed, read from what the web server says after it. A server
 * that does not answer is on its way down or up; a session daemon that does not answer is too, and
 * its entry then reads as "not stale" although nothing is known about its build.
 */
export function restartHasLanded(facts: ServerVersionFacts | undefined, process: StaleProcess): boolean {
  if (facts === undefined) return false;
  if (process === "sessiond" && facts.sessiondUnavailable === true) return false;
  return facts.pendingRestart?.process !== process;
}

/** The versions of this server a browser last saw, as it keeps them between visits. */
export interface SeenVersions {
  readonly web: string;
  readonly daemon?: string;
  /** The update was said while the daemon did not answer: what became of the daemon is still to be said, once. */
  readonly daemonOwed?: true;
}

export function parseSeenVersions(stored: string | null | undefined): SeenVersions | undefined {
  if (stored === null || stored === undefined || stored === "") return undefined;
  try {
    const value: unknown = JSON.parse(stored);
    const web: unknown = Reflect.get(Object(value), "web");
    const daemon: unknown = Reflect.get(Object(value), "daemon");
    if (typeof web !== "string" || web === "") return undefined;
    return { web, ...(typeof daemon === "string" && daemon !== "" ? { daemon } : {}), ...(Reflect.get(Object(value), "daemonOwed") === true ? { daemonOwed: true } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * What a page says once after its server changed underneath the reader (owner, 2026-12-07: after an
 * update and its restart, the first page opened says so). A background update leaves no trace on a
 * page that reloaded itself, and a restart of the session daemon ended what ran on it; the sentence
 * carries both versions so it can be copied into a report.
 *
 * `seen` is what to keep, or undefined to keep what is kept. Nothing is said, and nothing kept, while
 * the page's own build is not the server's: the page that says it is the one loaded from the new
 * build. A daemon that does not answer is not a change.
 *
 * One update is said once: a daemon whose version changes under the same web server (catching up
 * later, or pointed back at an older build) is kept and not said (owner, 2026-12-08). A web version
 * that went down is said like one that went up: it is rare, and seldom meant.
 *
 * The one exception completes the sentence, it does not repeat it: an update said while the daemon
 * did not answer (an update from the Updates page restarts both, and the page is back before the
 * daemon) named no daemon, so what became of the daemon is said once it answers (owner, same day).
 * Its restart is when running sessions stopped.
 */
export function versionNews(pageVersion: string, seen: SeenVersions | undefined, facts: ServerVersionFacts): { readonly seen: SeenVersions | undefined; readonly news: string | undefined } {
  const web = facts.runtimeVersion;
  if (web === undefined || web === "" || web === UNKNOWN_VERSION || web !== pageVersion) return { seen: undefined, news: undefined };
  const daemon = facts.daemonVersion ?? seen?.daemon;
  const next: SeenVersions = { web, ...(daemon === undefined ? {} : { daemon }) };
  const owed: SeenVersions = { ...next, daemonOwed: true };
  if (seen === undefined) return { seen: next, news: undefined };
  if (seen.web !== web) return { seen: facts.daemonVersion === undefined ? owed : next, news: `PI WEB is now ${web} (was ${seen.web}).${webNewsDaemonClause(seen.daemon, facts.daemonVersion)}` };
  if (seen.daemonOwed !== true) return { seen: next, news: undefined };
  if (facts.daemonVersion === undefined) return { seen: owed, news: undefined };
  return { seen: next, news: lateDaemonNews(seen.daemon, facts.daemonVersion) };
}

/**
 * What became of the daemon, for an update that was said before the daemon answered. One that runs
 * the build it ran may only have been slow to answer, so nothing says it went away (review r56-r58).
 */
function lateDaemonNews(seenDaemon: string | undefined, daemon: string): string {
  if (seenDaemon === undefined) return `The session daemon runs ${daemon}.`;
  return seenDaemon === daemon ? `The session daemon still runs ${daemon}.` : `The session daemon restarted too and now runs ${daemon} (was ${seenDaemon}).`;
}

/**
 * What happened to the daemon beside a web server that changed, said only from what was seen: it
 * restarted when it runs another build than the one last seen, it still runs the one last seen, and
 * where none was seen before only what it runs now is known.
 */
function webNewsDaemonClause(seenDaemon: string | undefined, daemon: string | undefined): string {
  if (daemon === undefined) return "";
  if (seenDaemon === undefined) return ` The web server restarted; the session daemon runs ${daemon}.`;
  return seenDaemon === daemon ? ` The web server restarted; the session daemon still runs ${daemon}.` : ` The web server and the session daemon both restarted; the daemon now runs ${daemon} (was ${seenDaemon}).`;
}
