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
