import type { PiWebInstallationInfo } from "../../shared/pluginApiTypes.js";

/**
 * Whether the Node that runs PI WEB can run the release an update would install (#171).
 *
 * An update PI WEB works out itself (npm, `pi update`, the Windows restart task) installs a release
 * that runs on this very Node: the services restart on it. A release whose `engines.node` it does not
 * meet installed with warnings and then failed to start, leaving neither version running; with
 * `--engine-strict`, npm instead quietly installed the newest release this Node meets, the one already
 * installed, and restarted PI WEB for nothing. So such an update is not started at all: the run is
 * recorded as not started with the reason, the caller is told, and the background update waits as it
 * does after any failure. An update command the deployment declared (a nix flake, a script) brings
 * its own runtime and is not checked, except on Windows, which runs its own npm update whatever is
 * declared.
 */

/** An update refused before it started (`updateNodeRefusal`); its run is on record as not started. */
export class UpdateRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "UpdateRefusedError";
  }
}

/** The newest release the lookup read and its `engines.node`: the release an update installs. */
let latestRelease: { readonly version: string; readonly range: string | undefined } | undefined;

/** Remembers the `engines.node` the registry gave for the newest release, as the release lookup reads it. */
export function rememberReleaseNodeRange(version: string, range: unknown): void {
  latestRelease = { version, range: typeof range === "string" && range.trim() !== "" ? range.trim() : undefined };
}

/**
 * Whether `nodeVersion` meets `range`; undefined when the range is not one this reads.
 * shortcut: reads only `>=X[.Y[.Z]]`, the form PI WEB's own `engines.node` uses; a release with
 * another form is not checked. Upgrade to a semver range parser if releases ever use another.
 */
export function nodeMeetsRange(range: string, nodeVersion: string): boolean | undefined {
  const minimum = /^>=\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/u.exec(range.trim());
  const running = /^v?(\d+)\.(\d+)\.(\d+)/u.exec(nodeVersion.trim());
  if (minimum === null || running === null) return undefined;
  const wanted = [minimum[1], minimum[2], minimum[3]].map((part) => Number.parseInt(part ?? "0", 10));
  const have = [running[1], running[2], running[3]].map((part) => Number.parseInt(part ?? "0", 10));
  for (let index = 0; index < 3; index += 1) {
    const difference = (have[index] ?? 0) - (wanted[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

const INSTALLS_ON_THIS_NODE: ReadonlySet<PiWebInstallationInfo["kind"]> = new Set(["npm-global", "pi-package"]);

/** A pi package from git or a path installs that source, and one pinned to a version is left as it is by `pi update`: neither installs the npm release the lookup read. */
function installsTheNpmRelease(installation: PiWebInstallationInfo): boolean {
  return installation.kind !== "pi-package" || installation.source === undefined || /^npm:(?:@[^/@]+\/)?[^/@]+$/u.test(installation.source);
}

/** Why the update to `version` must not start on this Node, or undefined when it may or nothing is known. */
export function updateNodeRefusal(facts: {
  readonly version: string;
  readonly installation: PiWebInstallationInfo | undefined;
  readonly declaredUpdate: boolean;
}): string | undefined {
  const { installation } = facts;
  if (facts.declaredUpdate || installation === undefined || installation.manager !== undefined || !INSTALLS_ON_THIS_NODE.has(installation.kind) || !installsTheNpmRelease(installation)) return undefined;
  const range = latestRelease?.version === facts.version ? latestRelease.range : undefined;
  const nodeVersion = process.versions.node;
  if (range === undefined || nodeMeetsRange(range, nodeVersion) !== false) return undefined;
  return `PI WEB ${facts.version} needs Node.js ${range}, and PI WEB runs on Node.js ${nodeVersion} here. Install a newer Node.js where PI WEB's services find it, restart PI WEB, then update.`;
}
