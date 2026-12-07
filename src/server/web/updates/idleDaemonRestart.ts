import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import { activityNames, type DaemonActivity } from "../../shared/runningSessions.js";

/**
 * Auto finishes its own updates (owner, 2026-12-02: "空闲时自动把 daemon 也重启").
 *
 * A background update restarts the web process only, so running sessions go on, and the session
 * daemon keeps the version it started with; an extension update can leave a plugin's server half
 * waiting for the daemon too. Where the mode that installs it is Auto, the web process restarts the
 * daemon itself once nothing would be cut off: no session running (a turn, a background run, one
 * still opening) and no terminal open, since the restart closes the terminals (owner, 2026-12-02:
 * "开着终端就算忙"); until then the Updates page and the strip ask for the restart as they always
 * did. A daemon that does not say what runs, or whether a terminal is open, is not idle.
 */

export type IdleRestartDecision = "off" | "nothing-due" | "busy" | "restart";

/** What the daemon lags behind, as a key: a restart that failed is not tried again for the same key. */
function restartDueKey(status: PiWebStatusResponse): string | undefined {
  const modes = status.updateModes;
  /** The PI WEB half only where Auto installs PI WEB here: elsewhere the page says Auto is not possible. */
  const piWeb = modes?.piWeb === "auto" && status.commands.autoUpdate !== undefined && status.update?.kind === "restart-daemon" ? status.update.installed : undefined;
  const waiting = modes?.extensions === "auto" ? status.waitingForDaemonRestart ?? [] : [];
  if (piWeb === undefined && waiting.length === 0) return undefined;
  return `${piWeb ?? ""}|${waiting.join(",")}`;
}

export function idleDaemonRestartDecision(status: PiWebStatusResponse): IdleRestartDecision {
  const modes = status.updateModes;
  if (modes?.piWeb !== "auto" && modes?.extensions !== "auto") return "off";
  if (status.components.web.platform === "win32" || restartDueKey(status) === undefined || (status.commands.restartSessiond ?? "") === "") return "nothing-due";
  /** An update under way replaces the package the daemon would start from. */
  if (status.update?.kind === "updating") return "busy";
  return idle(status) ? "restart" : "busy";
}

function idle(activity: DaemonActivity): boolean {
  return activityNames(activity)?.length === 0;
}

export interface IdleDaemonRestarterDeps {
  /** The machine's modes from its config, read before anything else: with neither on Auto a check costs nothing. */
  readonly enabled: () => boolean;
  readonly status: () => Promise<PiWebStatusResponse>;
  /** Read again right before the restart, so a session started since the cached read is seen. */
  readonly freshStatus: () => Promise<PiWebStatusResponse>;
  /** The daemon's own answer, the last read before the restart starts. */
  readonly activity: () => Promise<DaemonActivity>;
  /** Work of the web process's own a restart must not cut into: an update starting, a package update under way. */
  readonly busy: () => boolean;
  /** Whether this deployment can restart its daemon at all (not in a container, not under `pi-web run`). */
  readonly restartSupported: () => boolean;
  readonly restart: () => Promise<void>;
  readonly log: { info: (obj: unknown, msg: string) => void; warn: (obj: unknown, msg: string) => void };
  readonly everyMs?: number;
}

export interface IdleDaemonRestarter {
  check(): Promise<IdleRestartDecision>;
  stop(): void;
}

const FIRST_CHECK_MS = 3 * 60 * 1000;
const CHECK_EVERY_MS = 5 * 60 * 1000;

export function createIdleDaemonRestarter(deps: IdleDaemonRestarterDeps): IdleDaemonRestarter {
  let checking: Promise<IdleRestartDecision> | undefined;
  /**
   * The due key a restart was last started for, refused or not. One restart per due state: a daemon
   * that comes back still due (its service starts another build, a plugin that still waits) was
   * otherwise restarted again at every check, every five minutes, for as long as nothing ran
   * (owner, 2026-12-07: no endless restarts). The page's own Restart stays. Forgotten once the
   * daemon answers with nothing due, so the same plugin waiting again later is a new reason.
   */
  let triedFor: string | undefined;
  const decide = async (): Promise<IdleRestartDecision> => {
    if (!deps.enabled()) return "off";
    if (!deps.restartSupported()) return "nothing-due";
    const cached = await deps.status();
    const due = restartDueKey(cached);
    if (due === undefined && cached.components.sessiond.available) triedFor = undefined;
    if (due === triedFor && triedFor !== undefined) return "nothing-due";
    const first = idleDaemonRestartDecision(cached);
    if (first !== "restart") return first;
    const fresh = await deps.freshStatus();
    const decision = idleDaemonRestartDecision(fresh);
    if (decision !== "restart") return decision;
    if (!idle(await deps.activity()) || deps.busy()) return "busy";
    if (!deps.enabled()) return "off";
    const key = restartDueKey(fresh);
    triedFor = key;
    await deps.restart();
    deps.log.info({ due: key }, "session daemon restart started while nothing runs, to finish an automatic update");
    return decision;
  };
  const check = (): Promise<IdleRestartDecision> => {
    checking ??= decide().finally(() => { checking = undefined; });
    return checking;
  };
  const tick = (): void => { check().catch((error: unknown) => { deps.log.warn({ err: error, triedFor }, "idle session daemon restart check failed"); }); };
  const first = setTimeout(tick, FIRST_CHECK_MS);
  const every = setInterval(tick, deps.everyMs ?? CHECK_EVERY_MS);
  first.unref();
  every.unref();
  return { check, stop: () => { clearTimeout(first); clearInterval(every); } };
}
