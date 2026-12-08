import type { FastifyInstance } from "fastify";
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { defaultPiWebDataDir } from "../../../config.js";
import { nativeServiceManagerRefs, type NativeServiceBackendKind } from "../../../nativeServices/servicePlan.js";
import { termuxServiceActionArgs, termuxServiceDirectory } from "../../../nativeServices/termuxServices.js";
import {
  readInstalledWindowsTaskStartMode,
  windowsCliHandOffScript,
  windowsLauncherDirectory,
  windowsPowerShell,
  windowsPowerShellArguments,
  windowsServicesInstalled,
  windowsTaskStartModeInUse,
  windowsUserSidFromWhoami,
} from "../../../nativeServices/windowsTaskScheduler.js";
import { errorMessage } from "../../../shared/unknownValues.js";
import { supervisedByPiWebRun } from "../../../environment.js";
import { insideContainer, installationRestartCheck, webServiceIds } from "../../shared/piWebStatus.js";
import { currentNativeServiceBackendKind, startDetachedCommand, termuxLoginShell, type DetachedCommand } from "./detachedCommand.js";

/**
 * Interactive restart for the host deployment.
 *
 * Restarting the web and sessiond services recycles the very process serving
 * this request, so the restart runs detached and the endpoint replies 202
 * before the recycle lands: through `systemd-run --user --collect` for systemd
 * user units, as detached `launchctl kickstart -k` commands for LaunchAgents,
 * all started before either service stops, and as a detached login shell
 * running `sv restart` for termux-services, whose runsv finishes the restart
 * even after this process is gone. On Windows the restart is handed to the
 * "PI WEB restart (<user>)" scheduled task, the same hand-off `pi-web restart`
 * uses inside PI WEB, because stopping the web task kills its whole process
 * tree: a transient one in log-on mode, the one `pi-web install` registered in
 * at-boot mode. The reply waits until that task is started. A host
 * without a supported service manager refuses instead of claiming a restart
 * started, and so do a Windows host without PI WEB's tasks and a launcher that
 * cannot be started.
 * Deployments without a service manager (containers, Linux without systemd,
 * `pi-web run`) report `enabled: false` and the client hides the affordance.
 */

export interface RestartService {
  /** Whether a detached restart can be started on this host. */
  restartSupported(): boolean;
  /** Start a detached restart; throws a typed error when unsupported. */
  restart(target?: RestartProcess): Promise<void>;
}

const execFileAsync = promisify(execFile);

async function currentWindowsUserSid(): Promise<string> {
  const { stdout } = await execFileAsync("whoami.exe", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true }).catch((error: unknown) => {
    throw new Error(`the restart could not be started: \`whoami /user\` failed: ${errorMessage(error)}`);
  });
  const sid = windowsUserSidFromWhoami(stdout);
  if (sid === undefined) throw new Error("the restart could not be started: `whoami /user` did not report the user's SID");
  return sid;
}

async function windowsRestartHandOff(): Promise<readonly DetachedCommand[]> {
  const userSid = await currentWindowsUserSid();
  const logPath = join(defaultPiWebDataDir(), "logs", "restart.log");
  await mkdir(dirname(logPath), { recursive: true });
  const cliPath = fileURLToPath(new URL("../../../cli.js", import.meta.url));
  const launcherPath = join(windowsLauncherDirectory(process.env, homedir()), nativeServiceManagerRefs.sessiond.windowsLauncherName);
  const startMode = windowsTaskStartModeInUse[readInstalledWindowsTaskStartMode(launcherPath)];
  return [{
    command: windowsPowerShell,
    args: windowsPowerShellArguments(windowsCliHandOffScript({ verb: "restart", cliPath, userName: userInfo().username, userSid, logPath, startMode })),
    launcher: windowsPowerShell,
    start: "handed-off",
  }];
}

/**
 * Which of PI WEB's processes a restart takes. The version strip names the one it found stale; on
 * Windows the scheduled task restarts both whatever is named, and the installation check below
 * covers the whole installation for every target.
 */
export type RestartProcess = "all" | "web" | "sessiond";

const RESTART_PROCESSES: ReadonlySet<string> = new Set<RestartProcess>(["all", "web", "sessiond"]);

function isRestartProcess(value: unknown): value is RestartProcess {
  return typeof value === "string" && RESTART_PROCESSES.has(value);
}

type WebServiceIds = readonly ("web" | "uiDev")[];
/** The services a target names, the session daemon first so a web restart cannot cut its own reply short. */
const restarted = (target: RestartProcess, web: WebServiceIds): readonly ("web" | "sessiond" | "uiDev")[] => [...(target === "web" ? [] : ["sessiond" as const]), ...(target === "sessiond" ? [] : web)];

export const detachedRestartRunners: Readonly<Record<NativeServiceBackendKind, (target: RestartProcess, web?: WebServiceIds) => readonly DetachedCommand[] | Promise<readonly DetachedCommand[]>>> = {
  systemd: (target, web = webServiceIds()) => [{
    command: "systemd-run",
    args: ["--user", "--collect", "--unit=pi-web-restart", "--", "systemctl", "--user", "restart", ...restarted(target, web).map((service) => nativeServiceManagerRefs[service].systemdName)],
    launcher: "systemd-run",
  }],
  launchd: (target, web = webServiceIds()) => restarted(target, web).map((process) => nativeServiceManagerRefs[process]).map((ref) => ({
    command: "launchctl",
    args: ["kickstart", "-k", `gui/${String(userInfo().uid)}/${ref.launchdLabel}`],
    launcher: "launchctl",
  })),
  termux: (target, web = webServiceIds()) => [{
    command: termuxLoginShell,
    args: ["-lc", `sv ${termuxServiceActionArgs("restart", restarted(target, web).map((process) => termuxServiceDirectory(nativeServiceManagerRefs[process]))).join(" ")}`],
    launcher: termuxLoginShell,
  }],
  windows: windowsRestartHandOff,
};

/** Why this host's service manager cannot restart PI WEB now, or undefined when it can. */
const restartUnavailableReasons: Readonly<Record<NativeServiceBackendKind, () => string | undefined>> = {
  systemd: () => undefined,
  launchd: () => undefined,
  termux: () => undefined,
  windows: () => windowsServicesInstalled(process.env, homedir()) ? undefined : "PI WEB's scheduled tasks are not installed",
};

type RestartAvailability =
  | { kind: "available"; backend: NativeServiceBackendKind }
  | { kind: "unavailable"; reason: string };

function restartAvailability(): RestartAvailability {
  const backend = currentNativeServiceBackendKind();
  if (backend === undefined) return { kind: "unavailable", reason: `${process.platform} has no supported service manager` };
  const reason = restartUnavailableReasons[backend]();
  return reason === undefined ? { kind: "available", backend } : { kind: "unavailable", reason };
}

/**
 * Why this deployment's processes are not the host's PI WEB services, or undefined when they are.
 * Under `pi-web run` a service manager may exist, but it does not own these processes, so
 * restarting its services would restart something else.
 */
function deploymentRestartRefusal(): string | undefined {
  if (supervisedByPiWebRun(process.env)) return "Detached restart is unavailable under `pi-web run`; restart the container or the `pi-web run` process";
  if (insideContainer()) return "Detached restart is unavailable inside a container";
  return undefined;
}

/**
 * `installation` refuses a restart whose services do not run this PI WEB, as the Updates page withholds
 * its buttons (piWebStatus `installationRestartCheck`): a second PI WEB on the same account would
 * restart the first and stop its sessions. Windows and hosts without a service manager it reads pass.
 */
export function createRestartService(
  logger: { warn: (obj: unknown, msg: string) => void } | undefined,
  installation: () => Promise<{ refusal: string | undefined }> = () => installationRestartCheck(),
): RestartService {
  return {
    restartSupported(): boolean {
      return deploymentRestartRefusal() === undefined && restartAvailability().kind === "available";
    },
    async restart(target: RestartProcess = "all"): Promise<void> {
      const refusal = deploymentRestartRefusal();
      if (refusal !== undefined) throw new Error(refusal);
      const availability = restartAvailability();
      if (availability.kind === "unavailable") throw new Error(`Detached restart is unavailable on this host (${availability.reason})`);
      const { refusal: installationRefusal } = await installation();
      if (installationRefusal !== undefined) throw new Error(installationRefusal);
      /** The web server run by hand beside an installed daemon: a restart of no service was reported as started (bob, 2026-12-08). */
      const web = availability.backend === "windows" ? undefined : webServiceIds();
      if (target !== "sessiond" && web?.length === 0) throw new Error("PI WEB's web server does not run under a service here; restart it the way it was started");
      const runners = await detachedRestartRunners[availability.backend](target, web);
      await Promise.all(runners.map((runner) => startDetachedCommand(runner, (error) => {
        logger?.warn({ err: error }, `${runner.launcher} failed to start restart`);
        return new Error(`the restart could not be started: ${error.message}`);
      })));
    },
  };
}

export interface RestartRouteDeps {
  restart?: RestartService;
}

/** Registered at `/api` and at `/api/machines/local`, as `registerSelfUpdateRoutes` is. */
export function registerRestartRoutes(app: FastifyInstance, deps: RestartRouteDeps = {}, prefix = "/api"): void {
  const service = deps.restart ?? createRestartService(app.log);

  app.post<{ Body: { process?: unknown } | undefined }>(`${prefix}/pi-web/restart`, async (request, reply) => {
    const target = request.body?.process ?? "all";
    if (!isRestartProcess(target)) return reply.code(400).send({ started: false, error: 'process must be "all", "web" or "sessiond"' });
    try {
      await service.restart(target);
      return await reply.code(202).send({ started: true });
    } catch (error) {
      return reply.code(400).send({ started: false, error: error instanceof Error ? error.message : String(error) });
    }
  });
}