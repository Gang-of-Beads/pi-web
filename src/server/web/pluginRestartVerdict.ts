import type { PiWebPluginServerInfo, PiWebPluginServerState } from "../../shared/apiTypes.js";
import { pluginRunsOnWeb, type PiWebPluginRuns } from "../shared/piWebPluginCatalog.js";

/**
 * Which restart brings an enabled plugin's page back, from what each process runs of its server
 * half (owner, 2026-12-01: when the session daemon holds a plugin back, the strip asks for the
 * restart and names the plugin).
 *
 * - `daemon`: the session daemon runs an older copy, or none; restarting it loads the one on disk.
 * - `web`, `both`: the web process does, or both do, so a daemon restart alone would not help.
 * - `fault`: the current copy failed or refused its API; the Plugins page reports it, and no restart
 *   is promised to mend it.
 * - `unknown`: a process that should run it did not answer.
 * - `none`: what runs is what the catalog holds, or there is no page to bring back (a plugin turned
 *   off, without a browser half, without a server half, or whose id two packages claim).
 */
export type PluginRestartVerdict = "none" | "daemon" | "web" | "both" | "fault" | "unknown";

type SideVerdict = "current" | "needs-restart" | "fault" | "unknown";

/** The states a restart turns into the server half the catalog holds: none loaded yet, or one turned off since. */
const STATES_A_RESTART_LOADS: ReadonlySet<PiWebPluginServerState> = new Set(["missing", "disabled"]);

/** A newer copy on disk comes first: a restart loads it whatever the old one did. */
function sideVerdict(info: PiWebPluginServerInfo): SideVerdict {
  if (info.state === "unknown") return "unknown";
  if (info.staleRevision || STATES_A_RESTART_LOADS.has(info.state)) return "needs-restart";
  if (info.state !== "active" || info.health?.status === "unhealthy") return "fault";
  return "current";
}

const ONE_PROCESS: Readonly<Record<SideVerdict, (process: "daemon" | "web") => PluginRestartVerdict>> = {
  current: () => "none",
  "needs-restart": (process) => process,
  fault: () => "fault",
  unknown: () => "unknown",
};

/** A plugin both processes run: a silent process, then a fault on either side, decide before which side needs the restart. */
function bothProcesses(daemon: SideVerdict, web: SideVerdict): PluginRestartVerdict {
  if (daemon === "unknown" || web === "unknown") return "unknown";
  if (daemon === "fault" || web === "fault") return "fault";
  if (daemon === "needs-restart") return web === "needs-restart" ? "both" : "daemon";
  return web === "needs-restart" ? "web" : "none";
}

export interface PluginRestartFacts {
  /** Enabled under the desired safe start, with a browser half and a server half, and its id not claimed twice. */
  readonly hasPage: boolean;
  readonly runs: PiWebPluginRuns | undefined;
  readonly daemon: () => PiWebPluginServerInfo;
  readonly web: () => PiWebPluginServerInfo;
}

export function pluginRestartVerdict(facts: PluginRestartFacts): PluginRestartVerdict {
  if (!facts.hasPage) return "none";
  if (facts.runs === "both") return bothProcesses(sideVerdict(facts.daemon()), sideVerdict(facts.web()));
  return pluginRunsOnWeb(facts.runs) ? ONE_PROCESS[sideVerdict(facts.web())]("web") : ONE_PROCESS[sideVerdict(facts.daemon())]("daemon");
}

/** "background-runs" as "Background runs": the name a plugin goes by before its server half has said its own. */
export function readablePluginId(pluginId: string): string {
  const words = pluginId.replace(/[-_.]+/gu, " ").trim();
  return words === "" ? pluginId : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}
