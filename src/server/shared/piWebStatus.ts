import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultPackageManager, SettingsManager, VERSION as PI_CODING_AGENT_VERSION } from "@earendil-works/pi-coding-agent";
import type { ActiveAgentProfileDescriptor, PiWebCapability, PiWebComponentStatus, PiWebDeprecatedAgentInput, PiPackageUpdates, PiWebInstallationInfo, PiWebReleaseStatus, PiWebRuntimeComponent, PiWebRuntimeResponse, PiWebServiceComponent, PiWebOwnService, PiWebServiceRestartState, PiWebStatusMessage, PiWebStatusResponse, PiWebVersionResponse } from "../../shared/apiTypes.js";
import { effectivePiWebCapabilities, PI_WEB_CAPABILITIES, WEB_RUNTIME_CAPABILITIES } from "../../shared/capabilities.js";
import { piWebDockerCommand } from "../../docker/piWebDockerCommandPlan.js";
import { parsePiWebRuntimeComponent } from "../../shared/piWebStatusParsing.js";
import { SessionDaemonClient, type SessionDaemonRequestOptions } from "./sessiondClient/sessionDaemonClient.js";
import { REQUEST_TIMEOUT_MS } from "../../shared/requestTiming.js";
import { isHostAbsoluteAgentDir, loadPiWebConfig, PI_CODING_AGENT_DIR_ENV, type LoadedPiWebConfig } from "../../config.js";
import { createPiWebReleaseLookupCache, type PiWebReleaseLookup } from "./piWebReleaseLookupCache.js";
import { isRecord } from "../../shared/unknownValues.js";
import { declaredUpdateCommand, type DeclaredUpdateCommand } from "./deploymentUpdateCommand.js";
import { supervisedByPiWebRun } from "../../environment.js";
import { nativeServiceBackendKind } from "../../nativeServices/serviceBackendKind.js";
import type { NativeServiceBackendKind } from "../../nativeServices/servicePlan.js";
import { termuxRunScriptPath, termuxServiceActionArgs, termuxServiceDirectory } from "../../nativeServices/termuxServices.js";
import { windowsServicesInstalled } from "../../nativeServices/windowsTaskScheduler.js";
import { openTerminalsOf, runningSessionsOf, type DaemonActivity } from "./runningSessions.js";
import { checkNpmAllowScripts, piWebGlobalInstallCommand, PI_WEB_PACKAGE_NAME, type NpmAllowScriptsVerdict } from "./npmAllowScripts.js";
import { rememberReleaseNodeRange, updateNodeRefusal } from "./releaseNodeRequirement.js";
import { ownService } from "./ownService.js";
import { SESSIOND_REQUIRED_VERSION } from "./sessiondRequired.js";
import { piWebUpdateState, type PiWebUpdateRun } from "../../shared/piWebUpdateState.js";
import { updateModesOf, type UpdateModes } from "../../shared/updateModes.js";
import { declaredUpdateOffered, serviceRestartState } from "./serviceRestartState.js";
import { installationRestartRefusal, installationRestartState, pluginsWait, serviceRestartOffered, type InstallationRestartState } from "../../shared/serviceRestart.js";

const PI_WEB_NPM_SOURCE = `npm:${PI_WEB_PACKAGE_NAME}`;
const DEFAULT_VERSION = "0.0.0-dev";
const VERSION_CHECK_TIMEOUT_MS = 5000;

type ServiceId = "sessiond" | "web" | "uiDev";
interface NativeServiceRef {
  id: ServiceId;
  systemdName: string;
  launchdLabel: string;
  launchdPlistName: string;
  termuxServiceName: string;
}

interface NativeServiceCommands {
  restart?: string;
  restartWeb?: string;
  restartSessiond?: string;
  status?: string;
}

const execFileAsync = promisify(execFile);

const serviceRefs: Record<ServiceId, NativeServiceRef> = {
  sessiond: {
    id: "sessiond",
    systemdName: "pi-web-sessiond.service",
    launchdLabel: "com.pi-web.sessiond",
    launchdPlistName: "com.pi-web.sessiond.plist",
    termuxServiceName: "pi-web-sessiond",
  },
  web: {
    id: "web",
    systemdName: "pi-web.service",
    launchdLabel: "com.pi-web.web",
    launchdPlistName: "com.pi-web.web.plist",
    termuxServiceName: "pi-web",
  },
  uiDev: {
    id: "uiDev",
    systemdName: "pi-web-ui-dev.service",
    launchdLabel: "com.pi-web.ui-dev",
    launchdPlistName: "com.pi-web.ui-dev.plist",
    termuxServiceName: "pi-web-ui-dev",
  },
};

const startServiceOrder: ServiceId[] = ["sessiond", "web", "uiDev"];
// Restart web/UI before sessiond: when the restart command runs in a pi-web
// terminal (owned by sessiond), restarting sessiond kills the command, so any
// services listed after it would never be restarted.
const restartServiceOrder: ServiceId[] = ["web", "uiDev", "sessiond"];

interface PackageInfo {
  name: string;
  version: string;
  path: string;
}

interface PiWebStatusDaemon {
  request(method: string, path: string, body?: unknown, options?: SessionDaemonRequestOptions): Promise<{ statusCode: number; headers: Record<string, string>; body: string }>;
}

export interface PiWebStatusOptions {
  forceReleaseCheck?: boolean;
  activeAgentProfile?: ActiveAgentProfileDescriptor;
  hasCommand?: (command: string) => Promise<boolean>;
  /** The machine's config, for the update command saved in Settings. */
  loadConfig?: () => LoadedPiWebConfig;
  /** This user's nix profile, for an install placed there by `nix profile install`. */
  nixProfile?: () => Promise<NixProfileElements | undefined>;
  /** npm's global package directory, for an install placed there by `npm install -g`. */
  npmGlobalRoot?: () => Promise<string | undefined>;
  /** The web process's pi package update check, already read: this module asks no registry for packages. */
  piPackages?: PiPackageUpdates;
  /** The update this machine started and follows, already read by the web process. */
  updateRun?: PiWebUpdateRun;
  /** False on a phone that is not on Wi-Fi; the web process reads its interfaces. */
  unmetered?: boolean;
  /** The plugins, by name, whose new server half waits for a restart of the session daemon. */
  waitingForDaemon?: readonly string[];
  /** The machine's update modes, already resolved by the web process; read from its config otherwise. */
  updateModes?: UpdateModes;
  /** The service this web/API process runs as; the session daemon reports its own. */
  webOwnService?: () => Promise<PiWebOwnService>;
}

/** `nix profile list --json`'s elements: name to the store paths it installed. */
export type NixProfileElements = ReadonlyMap<string, readonly string[]>;

const lookupLatestRelease = createPiWebReleaseLookupCache(fetchLatestNpmVersion);
/** When this process started, taken once: a clock read per status minus the uptime drifts with sleep and clock steps. */
const PROCESS_STARTED_MS = Date.now();
const runtimePackageInfo = readPackageInfoSync();

export function getPiWebRuntimeComponent(component: PiWebServiceComponent, capabilities: readonly PiWebCapability[] = [], deprecatedAgentInputs: readonly PiWebDeprecatedAgentInput[] = []): PiWebRuntimeComponent {
  return {
    component,
    label: component === "web" ? "Web/UI" : "Session daemon",
    runtimeVersion: runtimePackageInfo?.version ?? DEFAULT_VERSION,
    piVersion: PI_CODING_AGENT_VERSION,
    startedAt: PROCESS_STARTED_MS,
    platform: platformOf(),
    available: true,
    capabilities: [...capabilities],
    ...(deprecatedAgentInputs.length === 0 ? {} : { deprecatedAgentInputs }),
  };
}

export interface PiWebRuntimeOptions {
  /**
   * Config loader behind the web component's deprecated-input detection. The
   * loader reads this process's environment and the config file, so a config
   * edit clears the web-reported warning on the next runtime check.
   */
  loadConfig?: () => LoadedPiWebConfig;
  /** The web/API's access gate is on; the web component then advertises `access-token`. */
  accessGate?: boolean;
}

/**
 * The web component's runtime report with deprecated-input detection contained
 * at the component boundary: a malformed config file must not blank the whole
 * runtime report (the endpoint has no error handler, and federation peers
 * would mark the machine failed). Version and capabilities stay intact and
 * only the undetectable web-sourced deprecated inputs are omitted; the failure
 * travels through the component error channel, the same channel
 * `unavailableSessiondRuntime` uses for the daemon.
 */
function webRuntimeComponent(loadConfig: () => LoadedPiWebConfig, accessGate: boolean): PiWebRuntimeComponent {
  const capabilities = accessGate ? [...WEB_RUNTIME_CAPABILITIES, PI_WEB_CAPABILITIES.accessToken] : WEB_RUNTIME_CAPABILITIES;
  try {
    return getPiWebRuntimeComponent("web", capabilities, loadConfig().deprecatedAgentInputs);
  } catch (error) {
    return {
      ...getPiWebRuntimeComponent("web", capabilities),
      error: `Could not check for deprecated agent configuration inputs: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export async function getPiWebRuntime(daemon: PiWebStatusDaemon = new SessionDaemonClient(), options: PiWebRuntimeOptions = {}): Promise<PiWebRuntimeResponse> {
  const web = webRuntimeComponent(options.loadConfig ?? loadPiWebConfig, options.accessGate ?? false);
  const sessiond = await getSessiondRuntimeComponent(daemon);
  return {
    packageName: PI_WEB_PACKAGE_NAME,
    generatedAt: new Date().toISOString(),
    components: { web, sessiond },
    capabilities: effectivePiWebCapabilities({ web, sessiond }),
  };
}

export async function getPiWebComponentStatus(component: PiWebServiceComponent, options: PiWebStatusOptions = {}): Promise<PiWebComponentStatus> {
  const [installed, installation] = await Promise.all([
    readInstalledPackageInfo(),
    detectPiWebInstallation(options.activeAgentProfile?.dir, options.npmGlobalRoot ?? readNpmGlobalRoot),
  ]);
  const runtimeVersion = runtimePackageInfo?.version ?? DEFAULT_VERSION;
  const installedVersion = installed?.version;
  return {
    component,
    label: component === "web" ? "Web/UI" : "Session daemon",
    runtimeVersion,
    ...(installedVersion === undefined ? {} : { installedVersion }),
    piVersion: PI_CODING_AGENT_VERSION,
    ...(component === "web" ? { startedAt: PROCESS_STARTED_MS } : {}),
    platform: platformOf(),
    stale: isInstalledVersionNewer(installedVersion, runtimeVersion),
    available: true,
    installation,
  };
}

export async function getPiWebVersionStatus(daemon: PiWebStatusDaemon = new SessionDaemonClient(), options: PiWebStatusOptions = {}): Promise<PiWebVersionResponse> {
  return (await readPiWebVersionStatus(daemon, options)).version;
}

async function readPiWebVersionStatus(daemon: PiWebStatusDaemon, options: PiWebStatusOptions): Promise<{ version: PiWebVersionResponse; sessiondOwnService: PiWebOwnService | undefined; activity: DaemonActivity }> {
  const [web, sessiond] = await Promise.all([
    getPiWebComponentStatus("web", options),
    getSessiondComponentStatus(daemon, options),
  ]);
  return {
    version: {
      packageName: PI_WEB_PACKAGE_NAME,
      generatedAt: new Date().toISOString(),
      components: { web, sessiond: sessiond.status },
    },
    sessiondOwnService: sessiond.ownService,
    activity: sessiond.activity ?? {},
  };
}

export async function getPiWebStatus(daemon: PiWebStatusDaemon = new SessionDaemonClient(), options: PiWebStatusOptions = {}): Promise<PiWebStatusResponse> {
  const { version: versionStatus, sessiondOwnService, activity } = await readPiWebVersionStatus(daemon, options);
  const { runningSessions, openTerminals } = activity;
  const { web, sessiond } = versionStatus.components;
  const release = await getLatestReleaseStatus(web.installedVersion ?? web.runtimeVersion ?? DEFAULT_VERSION, options.forceReleaseCheck === true);
  const ownServices = { web: await (options.webOwnService ?? ownService)(), sessiond: sessiondOwnService };
  const { commands, restartStates } = await commandsFor({ web, sessiond }, ownServices, {
    activeAgentProfile: options.activeAgentProfile,
    hasCommand: options.hasCommand ?? hasCommand,
    declaredUpdate: declaredUpdateCommand(savedUpdateCommand(options.loadConfig ?? loadPiWebConfig)),
    nixProfile: options.nixProfile ?? readNixProfile,
    ...(release.updateAvailable && release.latestVersion !== undefined && parsePackageVersion(release.latestVersion) !== undefined ? { targetVersion: release.latestVersion } : {}),
  });
  const components = restartStates === undefined ? { web, sessiond } : {
    web: { ...web, serviceRestart: restartStates.web },
    sessiond: { ...sessiond, serviceRestart: restartStates.sessiond },
  };
  const modes = options.updateModes ?? configuredUpdateModes(options.loadConfig ?? loadPiWebConfig);
  const backgroundEnabled = modes.piWeb === "auto";
  const advice = release.updateAvailable && release.latestVersion !== undefined ? await updateAdvice[updateAdviceKind(commands.update)](checkNpmAllowScripts) : "";
  const waiting = sessiond.available ? options.waitingForDaemon ?? [] : [];
  const messages = [...buildMessages(components, release, commands, advice, waiting), ...piPackageMessages(options.piPackages)];
  return {
    ...versionStatus,
    components,
    release,
    commands,
    autoUpdate: { enabled: backgroundEnabled },
    updateModes: modes,
    ...(options.unmetered === false ? { onMobileData: true as const } : {}),
    update: piWebUpdateState({
      installed: web.installedVersion ?? web.runtimeVersion,
      webRunning: web.runtimeVersion,
      daemonRunning: sessiond.available ? sessiond.runtimeVersion : undefined,
      latest: release.latestVersion,
      release: release.skipped === true ? "skipped" : release.error !== undefined ? "failed" : release.updateAvailable ? "newer" : "current",
      canUpdate: commands.update !== undefined && commands.update !== "" && updateStartsHere(components),
      canUpdateInBackground: commands.autoUpdate !== undefined,
      backgroundEnabled,
      unmetered: options.unmetered !== false,
      busy: onWindows() && !(runningSessions?.length === 0 && openTerminals === 0),
      daemonRequired: SESSIOND_REQUIRED_VERSION,
      run: options.updateRun,
      webStartedMs: PROCESS_STARTED_MS,
      versionFollowsInstall: web.installation?.kind !== "local",
      nowMs: Date.now(),
      newer: isNewerPackageVersion,
    }),
    ...(waiting.length === 0 ? {} : { waitingForDaemonRestart: [...waiting] }),
    ...(runningSessions === undefined ? {} : { runningSessions }),
    ...(openTerminals === undefined ? {} : { openTerminals }),
    messages,
    ...(options.piPackages === undefined ? {} : { piPackages: options.piPackages }),
  };
}

export function comparePackageVersions(leftVersion: string, rightVersion: string): number | undefined {
  const left = parsePackageVersion(leftVersion);
  const right = parsePackageVersion(rightVersion);
  if (left === undefined || right === undefined) return undefined;
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;
  if (left.prerelease === right.prerelease) return 0;
  if (left.prerelease === undefined) return 1;
  if (right.prerelease === undefined) return -1;
  return left.prerelease.localeCompare(right.prerelease);
}

function readPackageInfoSync(): PackageInfo | undefined {
  const path = packageJsonPath();
  try {
    return parsePackageInfo(JSON.parse(readFileSync(path, "utf8")), path);
  } catch {
    return undefined;
  }
}

async function readInstalledPackageInfo(): Promise<PackageInfo | undefined> {
  const path = packageJsonPath();
  try {
    await stat(path);
    return parsePackageInfo(JSON.parse(await readFile(path, "utf8")), path);
  } catch {
    return undefined;
  }
}

function packageJsonPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "package.json");
}

function parsePackageInfo(value: unknown, path: string): PackageInfo | undefined {
  if (!isRecord(value)) return undefined;
  const name = value["name"];
  const version = value["version"];
  if (typeof name !== "string" || name === "" || typeof version !== "string" || version === "") return undefined;
  return { name, version, path };
}

async function detectPiWebInstallation(agentDir: string | undefined, npmGlobalRoot: () => Promise<string | undefined>): Promise<PiWebInstallationInfo> {
  const docker = detectDockerInstallation();
  if (docker !== undefined) return docker;
  const root = packageRootPath();
  const realRoot = await realPathOrSelf(root);
  if (agentDir !== undefined) {
    const piPackage = await detectPiPackageInstallation(realRoot, root, agentDir);
    if (piPackage !== undefined) return piPackage;
  }
  const npmGlobal = await detectNpmGlobalInstallation(realRoot, root, npmGlobalRoot);
  if (npmGlobal !== undefined) return npmGlobal;
  return detectNixInstallation(realRoot) ?? { kind: "local", path: root };
}

const NIX_STORE_PREFIX = "/nix/store/";

/**
 * A package under the nix store was placed there by a nix configuration
 * (a flake input, home-manager, nix-darwin, NixOS), and only that
 * configuration can replace it: PI WEB has no update of its own to offer, so
 * the kind stays "unknown" and the manager is named. Reporting it as a local
 * checkout of a store path, as it was, offered a git update for a directory
 * that is read-only and has no .git.
 */
function detectNixInstallation(realRoot: string): PiWebInstallationInfo | undefined {
  return realRoot.startsWith(NIX_STORE_PREFIX) ? { kind: "unknown", manager: "nix", path: realRoot } : undefined;
}

function detectDockerInstallation(): PiWebInstallationInfo | undefined {
  if (!isTruthyEnv("PI_WEB_DOCKER_RUNTIME")) return undefined;
  const dockerMode = dockerModeFromEnv(process.env["PI_WEB_DOCKER_MODE"]) ?? inferredDockerModeFromRoots();
  const path = dockerRootPathFromEnv(dockerMode);
  return {
    kind: "docker",
    ...(path === undefined ? {} : { path }),
    ...(dockerMode === undefined ? {} : { dockerMode }),
  };
}

function dockerModeFromEnv(value: string | undefined): PiWebInstallationInfo["dockerMode"] | undefined {
  return value === "runtime" || value === "dev" ? value : undefined;
}

function inferredDockerModeFromRoots(): PiWebInstallationInfo["dockerMode"] | undefined {
  if (firstNonEmptyEnv("PI_WEB_DOCKER_DEV_REPO_ROOT") !== undefined) return "dev";
  if (firstNonEmptyEnv("PI_WEB_DOCKER_INSTALL_DIR") !== undefined) return "runtime";
  return undefined;
}

function dockerRootPathFromEnv(mode: PiWebInstallationInfo["dockerMode"] | undefined): string | undefined {
  if (mode === "dev") return firstNonEmptyEnv("PI_WEB_DOCKER_DEV_REPO_ROOT", "PI_WEB_DOCKER_INSTALL_DIR");
  if (mode === "runtime") return firstNonEmptyEnv("PI_WEB_DOCKER_INSTALL_DIR", "PI_WEB_DOCKER_DEV_REPO_ROOT");
  return firstNonEmptyEnv("PI_WEB_DOCKER_INSTALL_DIR", "PI_WEB_DOCKER_DEV_REPO_ROOT");
}

export function firstNonEmptyEnv(...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key];
    if (value !== undefined && value !== "") return value;
  }
  return undefined;
}

export function isTruthyEnv(key: string): boolean {
  const value = process.env[key];
  return value !== undefined && value !== "" && value !== "0" && value.toLowerCase() !== "false";
}

async function detectPiPackageInstallation(realRoot: string, displayPath: string, agentDir: string): Promise<PiWebInstallationInfo | undefined> {
  try {
    const packageManager = new DefaultPackageManager({
      cwd: process.cwd(),
      agentDir,
      settingsManager: SettingsManager.create(process.cwd(), agentDir, { projectTrusted: false }),
    });
    for (const configuredPackage of packageManager.listConfiguredPackages()) {
      const installedPath = configuredPackage.installedPath ?? packageManager.getInstalledPath(configuredPackage.source, configuredPackage.scope);
      if (installedPath === undefined) continue;
      const realInstalledPath = await realPathOrSelf(installedPath);
      if (isSameOrWithin(realInstalledPath, realRoot) || isSameOrWithin(realRoot, realInstalledPath)) {
        return { kind: "pi-package", path: displayPath, source: configuredPackage.source, scope: configuredPackage.scope };
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function detectNpmGlobalInstallation(realRoot: string, displayPath: string, npmGlobalRoot: () => Promise<string | undefined>): Promise<PiWebInstallationInfo | undefined> {
  const npmRoot = await npmGlobalRoot();
  if (npmRoot === undefined) return undefined;
  const realNpmRoot = await realPathOrSelf(npmRoot);
  if (!isSameOrWithin(realNpmRoot, realRoot)) return undefined;
  return { kind: "npm-global", path: displayPath, npmRoot };
}

/** npm is a `.cmd` script on Windows, which only a shell can start. */
async function readNpmGlobalRoot(): Promise<string | undefined> {
  const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", "npm root -g"]] : ["npm", ["root", "-g"]];
  try {
    const { stdout } = await execFileAsync(command, args, { encoding: "utf8" });
    const root = stdout.trim();
    return root === "" ? undefined : root;
  } catch {
    return undefined;
  }
}

function packageRootPath(): string {
  return dirname(packageJsonPath());
}

async function realPathOrSelf(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

function isSameOrWithin(parent: string, candidate: string): boolean {
  const rel = relative(parent, candidate);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep));
}

/** The daemon's own runtime report, or why it could not be read. */
type SessiondRuntimeRead = { kind: "read"; runtime: PiWebRuntimeComponent; activity: DaemonActivity } | { kind: "failed"; error: string };

async function readSessiondRuntime(daemon: PiWebStatusDaemon): Promise<SessiondRuntimeRead> {
  try {
    const upstream = await daemon.request("GET", "/runtime", undefined, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (upstream.statusCode < 200 || upstream.statusCode >= 300) return { kind: "failed", error: `runtime check returned HTTP ${String(upstream.statusCode)}` };
    const parsed: unknown = upstream.body === "" ? undefined : JSON.parse(upstream.body);
    const runtime = parsePiWebRuntimeComponent(parsed);
    const runningSessions = runningSessionsOf(parsed);
    const openTerminals = openTerminalsOf(parsed);
    const activity: DaemonActivity = { ...(runningSessions === undefined ? {} : { runningSessions }), ...(openTerminals === undefined ? {} : { openTerminals }) };
    return runtime === undefined ? { kind: "failed", error: "runtime response did not include valid runtime information" } : { kind: "read", runtime, activity };
  } catch (error) {
    return { kind: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}

async function getSessiondRuntimeComponent(daemon: PiWebStatusDaemon): Promise<PiWebRuntimeComponent> {
  const read = await readSessiondRuntime(daemon);
  return read.kind === "read" ? read.runtime : unavailableSessiondRuntime(read.error);
}

/** The daemon's status, and the service it reported for its own process, absent from a daemon that predates the report. */
async function getSessiondComponentStatus(daemon: PiWebStatusDaemon, options: PiWebStatusOptions = {}): Promise<{ status: PiWebComponentStatus; ownService?: PiWebOwnService; activity?: DaemonActivity }> {
  const read = await readSessiondRuntime(daemon);
  if (read.kind === "failed") return { status: unavailableSessiond(read.error) };
  const runtime = read.runtime;
  if (!runtime.available) return { status: unavailableSessiond(runtime.error ?? "runtime response did not include valid runtime information") };
  const status = await getPiWebComponentStatus("sessiond", options);
  const runtimeVersion = runtime.runtimeVersion ?? status.runtimeVersion;
  return { status: {
    ...status,
    ...(runtimeVersion === undefined ? {} : { runtimeVersion }),
    // The daemon reports the Pi version it has loaded in its own process;
    // the spread of `status` already carries this process's Pi version as
    // the fallback for daemons that predate Pi version reporting, mirroring
    // the runtimeVersion fallback.
    ...(runtime.piVersion === undefined ? {} : { piVersion: runtime.piVersion }),
    ...(runtime.startedAt === undefined ? {} : { startedAt: runtime.startedAt }),
    stale: isInstalledVersionNewer(status.installedVersion, runtimeVersion),
    available: true,
  }, ...(runtime.ownService === undefined ? {} : { ownService: runtime.ownService }), activity: read.activity };
}

function unavailableSessiondRuntime(error: string): PiWebRuntimeComponent {
  return {
    component: "sessiond",
    label: "Session daemon",
    available: false,
    capabilities: [],
    error,
  };
}

function unavailableSessiond(error: string): PiWebComponentStatus {
  return {
    component: "sessiond",
    label: "Session daemon",
    stale: false,
    available: false,
    error,
  };
}

function platformOf(): "linux" | "darwin" | "win32" | "termux" {
  if (nativeServiceBackendKind(process.platform, process.env) === "termux") return "termux";
  return process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux";
}

async function getLatestReleaseStatus(currentVersion: string, force: boolean): Promise<PiWebReleaseStatus> {
  const checkedAtMs = Date.now();
  if (skipVersionCheck()) {
    return { packageName: PI_WEB_PACKAGE_NAME, updateAvailable: false, checkedAt: new Date(checkedAtMs).toISOString(), skipped: true };
  }

  return releaseStatusFromCache(await lookupLatestRelease(currentVersion, { force }), currentVersion);
}

function releaseStatusFromCache(cache: PiWebReleaseLookup, currentVersion: string): PiWebReleaseStatus {
  return {
    packageName: PI_WEB_PACKAGE_NAME,
    ...(cache.latestVersion === undefined ? {} : { latestVersion: cache.latestVersion }),
    updateAvailable: cache.latestVersion === undefined ? false : isNewerPackageVersion(cache.latestVersion, currentVersion),
    checkedAt: new Date(cache.checkedAtMs).toISOString(),
    ...(cache.error === undefined ? {} : { error: cache.error }),
  };
}

async function fetchLatestNpmVersion(currentVersion: string): Promise<string> {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(PI_WEB_PACKAGE_NAME)}/latest`, {
    headers: {
      accept: "application/json",
      "user-agent": `${PI_WEB_PACKAGE_NAME}/${currentVersion}`,
    },
    signal: AbortSignal.timeout(VERSION_CHECK_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`npm registry returned HTTP ${String(response.status)}`);
  const data: unknown = await response.json();
  const version = isRecord(data) ? data["version"] : undefined;
  if (typeof version !== "string" || version === "") throw new Error("npm registry response did not include a version");
  const engines = isRecord(data) ? data["engines"] : undefined;
  rememberReleaseNodeRange(version, isRecord(engines) ? engines["node"] : undefined);
  return version;
}

/**
 * The Updates page's commands. Under `pi-web run` only a declared update command is offered: the
 * image or package it runs from is updated outside PI WEB, and no service manager owns its processes.
 * "Restart web" has no `pi-web restart` fallback: that command
 * restarts the session daemon too, which interrupts running sessions, and the web restart promises
 * not to (on Windows, where the Updates page drives no service manager, it is never offered).
 * "Restart session daemon" may fall back to it, because that restart stops sessions anyway.
 * A restart through the services installed for this user is offered only for a component whose
 * own process runs under them (`serviceRestartScope`), and the update that ends in it with it; an
 * update command from the environment only where the whole installation is this PI WEB's.
 */
async function commandsFor(components: PiWebStatusResponse["components"], ownServices: OwnServices, options: {
  activeAgentProfile: ActiveAgentProfileDescriptor | undefined;
  hasCommand: (command: string) => Promise<boolean>;
  declaredUpdate: DeclaredUpdateCommand | undefined;
  nixProfile: () => Promise<NixProfileElements | undefined>;
  targetVersion?: string;
}): Promise<{ commands: PiWebStatusResponse["commands"]; restartStates?: ServiceRestartStates }> {
  const installation = preferredInstallation(components);
  if (installation?.kind === "docker") return { commands: dockerCommands(installation, options.declaredUpdate?.command) };
  /** Neither is restarted from here: the restart route refuses both, so no restart is named for the page to offer (review r47, r50-r52). */
  if (supervisedByPiWebRun(process.env) || insideContainer()) return { commands: options.declaredUpdate === undefined ? {} : { update: options.declaredUpdate.command } };

  const scope = serviceRestartScope(ownServices);
  const declaredUpdate = ownDeclaredUpdate(options.declaredUpdate, installationRestartStateOf(scope));
  const [serviceCommands, cliCommands] = await Promise.all([
    nativeServiceCommands(scope),
    piWebCliCommands(installation, scope),
  ]);
  const restart = restartCommandFor(installation, serviceCommands, cliCommands);
  const restartWeb = serviceCommands.restartWeb;
  const restartSessiond = serviceCommands.restartSessiond ?? cliCommands.restart;
  const status = serviceCommands.status ?? cliCommands.status;
  const update = onWindows() ? await windowsUpdateCommand(installation, restart, options) : declaredUpdate ?? await updateCommandFor(installation, restart, options);
  const autoUpdate = onWindows() ? update : await autoUpdateCommandFor(installation, declaredUpdate, restartWeb, options);

  return {
    commands: {
      ...(update === undefined ? {} : { update }),
      ...(restart === undefined ? {} : { restart }),
      ...(restartWeb === undefined ? {} : { restartWeb }),
      ...(restartSessiond === undefined ? {} : { restartSessiond }),
      ...(status === undefined ? {} : { status }),
      ...(autoUpdate === undefined ? {} : { autoUpdate }),
    },
    ...(scope === undefined ? {} : { restartStates: scope.states }),
  };
}

/** Set for an update command the automatic update runs, so a deployment's own command can tell and keep the session daemon running. */
export const PI_WEB_AUTO_UPDATE_ENV = "PI_WEB_AUTO_UPDATE";

/**
 * What an automatic update runs (owner, 2026-11-28). An npm install updates fully by itself: the new
 * package, then a restart of the web process only, so the sessions on the daemon go on and the
 * reader restarts the daemon when it suits. A deployment that declared its own update command (a
 * nix flake) runs that command, told through the environment that nobody is watching; what it
 * restarts is its own to decide. Every other installation has no unattended update.
 */
async function autoUpdateCommandFor(
  installation: PiWebInstallationInfo | undefined,
  declaredUpdate: string | undefined,
  restartWeb: string | undefined,
  options: Parameters<typeof updateCommandFor>[2],
): Promise<string | undefined> {
  /** Without a web service of this PI WEB's own nothing here may update unattended: a second PI WEB sharing the config (a dev stack) would run the first one's command, every day, and never get newer. */
  if (restartWeb === undefined) return undefined;
  if (declaredUpdate !== undefined) return `export ${PI_WEB_AUTO_UPDATE_ENV}=1; ${declaredUpdate}`;
  if (installation?.kind !== "npm-global") return undefined;
  return updateCommandFor(installation, restartWeb, options);
}

type OwnServices = Readonly<Record<PiWebServiceComponent, PiWebOwnService | undefined>>;
type ServiceRestartStates = Readonly<Record<PiWebServiceComponent, PiWebServiceRestartState>>;

interface ServiceRestartScope {
  backend: ManagerCommandBackendKind;
  installed: ReadonlySet<ServiceId>;
  states: ServiceRestartStates;
  /** The installed services of the components whose own process runs under them. */
  restartable: ReadonlySet<ServiceId>;
  /** Every installed service is restartable, so restarting them all restarts this PI WEB and nothing else. */
  whole: boolean;
}

const serviceComponents: Readonly<Record<ServiceId, PiWebServiceComponent>> = { sessiond: "sessiond", web: "web", uiDev: "web" };

/**
 * Which installed services this PI WEB may restart. The services are found by their files,
 * which a second PI WEB on the same account finds too; the service each component's own process
 * runs as decides. No scope where the Updates page drives no service manager, and on Windows,
 * whose `pi-web restart` stays offered as before (owner, 2026-10-21): a task's process cannot
 * confirm it from inside.
 */
function serviceRestartScope(ownServices: OwnServices): ServiceRestartScope | undefined {
  const backend = managerCommandBackend();
  if (backend === undefined) return undefined;
  const installed = installedServiceIds(backend);
  const web = serviceRestartState(installedServiceNames(backend, installed, "web"), ownServices.web, false);
  const states: ServiceRestartStates = {
    web,
    sessiond: serviceRestartState(installedServiceNames(backend, installed, "sessiond"), ownServices.sessiond, web === "runs-under-service"),
  };
  const restartable = new Set([...installed].filter((id) => serviceRestartOffered[states[serviceComponents[id]]]));
  return { backend, installed, states, restartable, whole: installed.size > 0 && restartable.size === installed.size };
}

function installationRestartStateOf(scope: ServiceRestartScope | undefined): InstallationRestartState {
  return installationRestartState(scope === undefined ? undefined : [scope.states.web, scope.states.sessiond]);
}

function ownDeclaredUpdate(declared: DeclaredUpdateCommand | undefined, installation: InstallationRestartState): string | undefined {
  return declared !== undefined && declaredUpdateOffered(declared, installation) ? declared.command : undefined;
}

/**
 * Whether this PI WEB may restart every installed service, or update with a command from its
 * environment, decided as the Updates page decides its buttons: from the web/API process's own
 * service and the session daemon's report. `refusal` is the sentence a refused caller shows.
 */
export async function installationRestartCheck(
  daemon: PiWebStatusDaemon = new SessionDaemonClient(),
  webOwnService: () => Promise<PiWebOwnService> = ownService,
): Promise<{ state: InstallationRestartState; refusal: string | undefined }> {
  const [web, sessiond] = await Promise.all([webOwnService(), readSessiondOwnService(daemon)]);
  const state = installationRestartStateOf(serviceRestartScope({ web, sessiond }));
  return { state, refusal: installationRestartRefusal[state] };
}

/** The service the daemon reports for its own process; undefined when it does not answer or predates the report. */
async function readSessiondOwnService(daemon: PiWebStatusDaemon): Promise<PiWebOwnService | undefined> {
  const read = await readSessiondRuntime(daemon);
  return read.kind === "read" ? read.runtime.ownService : undefined;
}

const managerServiceNames: Readonly<Record<ManagerCommandBackendKind, (ref: NativeServiceRef) => string>> = {
  systemd: (ref) => ref.systemdName,
  launchd: (ref) => ref.launchdLabel,
  termux: (ref) => ref.termuxServiceName,
};

function installedServiceNames(backend: ManagerCommandBackendKind, installed: ReadonlySet<ServiceId>, component: PiWebServiceComponent): Set<string> {
  return new Set([...installed].filter((id) => serviceComponents[id] === component).map((id) => managerServiceNames[backend](serviceRefs[id])));
}

/**
 * Why this machine must not start `command`, the update to `version` (`updateNodeRefusal`). Only an
 * update PI WEB worked out itself is checked: the npm or `pi update` command it offers, and on
 * Windows any update, which its restart task installs with npm whatever command is offered.
 */
export function updateNodeRefusalFor(status: Pick<PiWebStatusResponse, "components">, version: string, command: string): string | undefined {
  const worksOutItself = onWindows() || command.startsWith(`npm install -g ${PI_WEB_PACKAGE_NAME}`) || command.includes(" pi update ");
  return updateNodeRefusal({ version, installation: preferredInstallation(status.components), declaredUpdate: !worksOutItself });
}

function preferredInstallation(components: PiWebStatusResponse["components"]): PiWebInstallationInfo | undefined {
  const web = components.web.installation;
  const sessiond = components.sessiond.installation;
  if (web?.kind === "docker" || sessiond?.kind === "docker") return web?.kind === "docker" ? web : sessiond;
  if (web?.kind === "local" || sessiond?.kind === "local") return web?.kind === "local" ? web : sessiond;
  return web ?? sessiond;
}

/**
 * Whether this PI WEB can start its update command itself, detached under its own service manager
 * (`selfUpdateRoutes.ts`), or on Windows through its restart task; otherwise the command is the
 * reader's to run (Docker, `pi-web run`, a host without a service manager), and the state says so
 * instead of offering a key that is refused.
 */
function updateStartsHere(components: PiWebStatusResponse["components"]): boolean {
  if (preferredInstallation(components)?.kind === "docker" || supervisedByPiWebRun(process.env)) return false;
  return nativeServiceBackendKind(process.platform, process.env) !== undefined;
}

function dockerCommands(installation: PiWebInstallationInfo, declaredUpdate: string | undefined): PiWebStatusResponse["commands"] {
  return {
    update: declaredUpdate ?? piWebDockerCommand(installation.dockerMode, "update"),
    restart: piWebDockerCommand(installation.dockerMode, "restart"),
    restartWeb: piWebDockerCommand(installation.dockerMode, "restart-web"),
    restartSessiond: piWebDockerCommand(installation.dockerMode, "restart-sessiond"),
    status: piWebDockerCommand(installation.dockerMode, "status"),
  };
}

/**
 * `pi-web restart` and `pi-web status` drive a service manager, so a host without one gets neither.
 * `pi-web restart` restarts every installed service, so it needs all of them to run this PI WEB.
 */
async function piWebCliCommands(installation: PiWebInstallationInfo | undefined, scope: ServiceRestartScope | undefined): Promise<NativeServiceCommands> {
  if (nativeServiceBackendKind(process.platform, process.env) === undefined) return {};
  if (installation?.kind !== "npm-global" || !(await hasCommand("pi-web"))) return {};
  return scope === undefined || scope.whole ? { restart: "pi-web restart", status: "pi-web status" } : { status: "pi-web status" };
}

function restartCommandFor(installation: PiWebInstallationInfo | undefined, serviceCommands: NativeServiceCommands, cliCommands: NativeServiceCommands): string | undefined {
  if (installation?.kind === "local" || installation?.kind === "pi-package") return serviceCommands.restart ?? cliCommands.restart;
  return cliCommands.restart ?? serviceCommands.restart;
}

/**
 * Windows runs none of the commands below, saved or computed: they are POSIX shell, which Windows
 * PowerShell 5.1 cannot parse, and Windows keeps a loaded native module (node-pty) locked while the
 * services run, so an install under them fails part-way and can leave the global package broken.
 */
function onWindows(): boolean {
  return nativeServiceBackendKind(process.platform, process.env) === "windows";
}

/**
 * What an update does on Windows, as PowerShell a reader could run outside PI WEB: the restart task
 * stops the services, installs and starts them (`windowsSelfUpdate.ts`). Offered for an npm install
 * whose scheduled tasks are installed and restarted by `pi-web restart`, which the update's hand-off is.
 */
async function windowsUpdateCommand(installation: PiWebInstallationInfo | undefined, restartCommand: string | undefined, options: Parameters<typeof updateCommandFor>[2]): Promise<string | undefined> {
  if (installation?.kind !== "npm-global" || restartCommand === undefined || !windowsServicesInstalled(process.env, homedir()) || !(await options.hasCommand("npm"))) return undefined;
  return `pi-web stop; ${piWebGlobalInstallCommand(await (options.npmAllowScripts ?? checkNpmAllowScripts)())}; pi-web start`;
}

/**
 * The command that updates this installation and restarts it. An npm update names the release it
 * installs, the one the update is recorded for. A release this Node cannot run is refused before the
 * command starts (`updateNodeRefusal`, #171), not by npm's `--engine-strict`: that also holds every
 * dependency's `engines`, and one dependency capping its range would refuse every update on a newer
 * Node for good.
 */
export async function updateCommandFor(installation: PiWebInstallationInfo | undefined, restartCommand: string | undefined, options: {
  activeAgentProfile: ActiveAgentProfileDescriptor | undefined;
  hasCommand: (command: string) => Promise<boolean>;
  nixProfile?: () => Promise<NixProfileElements | undefined>;
  npmAllowScripts?: () => Promise<NpmAllowScriptsVerdict>;
  targetVersion?: string;
}): Promise<string | undefined> {
  if (restartCommand === undefined) return undefined;
  if (installation?.manager !== undefined) {
    const element = await nixProfileElementFor(installation.path, options.nixProfile);
    return element === undefined ? undefined : `nix profile upgrade ${shellQuote(element)} && ${restartCommand}`;
  }
  if (installation?.kind === "pi-package") {
    const profile = options.activeAgentProfile;
    if (profile === undefined || !isHostAbsoluteAgentDir(profile.dir)) return undefined;
    if (!(await options.hasCommand("pi"))) return undefined;
    return `${PI_CODING_AGENT_DIR_ENV}=${shellQuote(profile.dir)} pi update ${shellQuote(installation.source ?? PI_WEB_NPM_SOURCE)} && ${restartCommand}`;
  }
  if (installation?.kind === "local" && installation.path !== undefined) {
    if (!(await hasCommand("pnpm")) || !(await isGitCheckoutWithUpstream(installation.path))) return undefined;
    return `cd ${shellQuote(installation.path)} && git pull --ff-only && pnpm install --frozen-lockfile && pnpm run build && ${restartCommand}`;
  }
  if (installation?.kind !== "npm-global" || !(await options.hasCommand("npm"))) return undefined;
  return `${piWebGlobalInstallCommand(await (options.npmAllowScripts ?? checkNpmAllowScripts)(), options.targetVersion)} && ${restartCommand}`;
}

async function nativeServiceCommands(scope: ServiceRestartScope | undefined): Promise<NativeServiceCommands> {
  if (scope === undefined || scope.installed.size === 0 || !(await hasCommand(nativeServiceManagerCommands[scope.backend]))) return {};
  const { backend, installed } = scope;
  const web = installedServiceRefs(scope.restartable, ["web", "uiDev"]);
  const sessiond = installedServiceRefs(scope.restartable, ["sessiond"]);
  const restartable = web.length === 0 || !scope.whole ? [] : installedServiceRefs(installed, restartServiceOrder, restartServiceOrder);
  const status = installedServiceRefs(installed);
  return {
    ...(restartable.length === 0 ? {} : { restart: restartNativeServicesCommand(backend, restartable, "pi-web-restart") }),
    ...(web.length === 0 ? {} : { restartWeb: restartNativeServicesCommand(backend, web, "pi-web-restart-web") }),
    ...(sessiond.length === 0 ? {} : { restartSessiond: restartNativeServicesCommand(backend, sessiond, "pi-web-restart-sessiond") }),
    ...(status.length === 0 ? {} : { status: statusNativeServicesCommand(backend, status) }),
  };
}

/**
 * Backends whose service manager the Updates page commands drive directly. Windows has none: its
 * terminals are Windows PowerShell, and `pi-web restart` (offered for npm installs) hands the restart
 * off to a scheduled task.
 */
type ManagerCommandBackendKind = Exclude<NativeServiceBackendKind, "windows">;

const nativeServiceManagerCommands: Readonly<Record<ManagerCommandBackendKind, string>> = {
  systemd: "systemctl",
  launchd: "launchctl",
  termux: "sv",
};

/**
 * Whether these processes run in a container. A Docker deployment has no user service manager, and
 * the container image does not always set CONTAINER. The restart route refuses there; the status
 * names the host's `pi-web-docker` commands for the Docker deployment and no restart otherwise
 * (`commandsFor`).
 */
export function insideContainer(): boolean {
  if (isTruthyEnv("PI_WEB_DOCKER_RUNTIME")) return true;
  return process.env["CONTAINER"] !== undefined && process.env["CONTAINER"] !== "";
}

/**
 * The installed services the web process runs as: `pi-web`, or the development install's
 * `pi-web-ui-dev`, which runs the web server and has no `pi-web` beside it. The restart route
 * restarts these, the same ones the status names in `restartWeb`: it restarted `pi-web` alone,
 * which a development install does not have, and reported the restart as started (review r48).
 * None where none is installed: the route refuses a restart of the web server there.
 */
export function webServiceIds(): readonly ("web" | "uiDev")[] {
  const backend = managerCommandBackend();
  const installed = backend === undefined ? undefined : installedServiceIds(backend);
  return (["web", "uiDev"] as const).filter((id) => installed?.has(id) === true);
}

/** The backend the Updates page's commands drive: none on Windows, whose `pi-web restart` stays as before, or on a host without a service manager. */
function managerCommandBackend(): ManagerCommandBackendKind | undefined {
  const backend = nativeServiceBackendKind(process.platform, process.env);
  return backend === undefined || backend === "windows" ? undefined : backend;
}

function installedServiceIds(backend: ManagerCommandBackendKind): Set<ServiceId> {
  return new Set(startServiceOrder.filter((id) => existsSync(serviceFilePath(backend, serviceRefs[id]))));
}

function installedServiceRefs(installed: ReadonlySet<ServiceId>, candidates: ServiceId[] = startServiceOrder, order: ServiceId[] = startServiceOrder): NativeServiceRef[] {
  return order.filter((id) => candidates.includes(id) && installed.has(id)).map((id) => serviceRefs[id]);
}

const serviceFilePaths: Readonly<Record<ManagerCommandBackendKind, (ref: NativeServiceRef) => string>> = {
  systemd: (ref) => join(systemdServiceDir(), ref.systemdName),
  launchd: (ref) => join(launchdServiceDir(), ref.launchdPlistName),
  termux: termuxRunScriptPath,
};

function serviceFilePath(backend: ManagerCommandBackendKind, ref: NativeServiceRef): string {
  return serviceFilePaths[backend](ref);
}

function systemdServiceDir(): string {
  return join(homedir(), ".config", "systemd", "user");
}

function launchdServiceDir(): string {
  return join(homedir(), "Library", "LaunchAgents");
}

function restartNativeServicesCommand(backend: ManagerCommandBackendKind, refs: NativeServiceRef[], systemdUnit: string): string {
  // On systemd, run the restart inside a transient, detached `.service` unit
  // (the default `systemd-run` mode, not `--scope`). A scope would stay a child
  // of the calling shell and die with the terminal; a transient service is
  // reparented to the user service manager, so the restart finishes even when
  // restarting the session daemon kills the pi-web terminal that launched it.
  // `--collect` cleans the unit up afterwards, and the fixed `--unit` name makes
  // logs easy to find with `journalctl --user -u <unit>`.
  if (backend === "systemd") {
    const names = refs.map((ref) => ref.systemdName).join(" ");
    return `systemd-run --user --collect --unit=${systemdUnit} -- systemctl --user restart ${names}`;
  }
  if (backend === "termux") return `sv ${termuxServiceActionArgs("restart", refs.map(termuxServiceDirectory)).join(" ")}`;
  return refs.map((ref) => `launchctl kickstart -k gui/$(id -u)/${ref.launchdLabel}`).join(" && ");
}

function statusNativeServicesCommand(backend: ManagerCommandBackendKind, refs: NativeServiceRef[]): string {
  if (backend === "systemd") return `systemctl --user status ${refs.map((ref) => ref.systemdName).join(" ")}`;
  if (backend === "termux") return `sv status ${refs.map(termuxServiceDirectory).join(" ")}`;
  return refs.map((ref) => `launchctl print gui/$(id -u)/${ref.launchdLabel}`).join(" && ");
}

async function isGitCheckoutWithUpstream(path: string): Promise<boolean> {
  return await hasCommand("git")
    && await commandSucceeds("git", ["-C", path, "rev-parse", "--is-inside-work-tree"])
    && await commandSucceeds("git", ["-C", path, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
}

/** The modes the config says, without the pop-up's memory: a config that cannot be read reads as Ask, so nothing installs unasked. */
function configuredUpdateModes(loadConfig: () => LoadedPiWebConfig): UpdateModes {
  try {
    return updateModesOf(loadConfig().config, false);
  } catch {
    return updateModesOf({}, false);
  }
}

/** The saved update command; a config that cannot be read saves none, and the status still answers. */
function savedUpdateCommand(loadConfig: () => LoadedPiWebConfig): string | undefined {
  try {
    return loadConfig().config.updateCommand;
  } catch {
    return undefined;
  }
}

/**
 * The profile element that installed this package, when `nix profile install` did: its store
 * paths hold the running package, so `nix profile upgrade` moves it to the newest build of the
 * flake it came from. A home-manager, nix-darwin or NixOS install is one element of that whole
 * configuration and holds no such path, so it gets no command here: its nix configuration
 * updates it (approved design, pi-web-updates-plugin.md "Nix", step 2).
 */
async function nixProfileElementFor(packagePath: string | undefined, nixProfile: (() => Promise<NixProfileElements | undefined>) | undefined): Promise<string | undefined> {
  if (packagePath === undefined || nixProfile === undefined) return undefined;
  const elements = await nixProfile();
  if (elements === undefined) return undefined;
  for (const [name, storePaths] of elements) {
    if (storePaths.some((storePath) => packagePath === storePath || packagePath.startsWith(`${storePath}/`))) return name;
  }
  return undefined;
}

async function readNixProfile(): Promise<NixProfileElements | undefined> {
  if (!(await hasCommand("nix"))) return undefined;
  try {
    const { stdout } = await execFileAsync("nix", ["profile", "list", "--json"], { encoding: "utf8", timeout: 10_000 });
    return parseNixProfile(JSON.parse(stdout));
  } catch {
    return undefined;
  }
}

/** Nix 2.20 and later list elements by name; earlier versions list them in an array, upgraded by index. */
function parseNixProfile(value: unknown): NixProfileElements | undefined {
  const listed = isRecord(value) ? value["elements"] : undefined;
  const elements = Array.isArray(listed) ? Object.fromEntries(listed.map((element: unknown, index) => [String(index), element])) : listed;
  if (!isRecord(elements)) return undefined;
  return new Map(Object.entries(elements).flatMap(([name, element]): [string, readonly string[]][] => {
    const storePaths = isRecord(element) ? element["storePaths"] : undefined;
    return Array.isArray(storePaths) ? [[name, storePaths.filter((path): path is string => typeof path === "string")]] : [];
  }));
}

function hasCommand(command: string): Promise<boolean> {
  if (process.platform === "win32") return commandSucceeds("where.exe", ["/q", command]);
  /** `sh` from PATH: Termux has no `/usr/bin/env` unless termux-exec rewrites the path, and a service's process is not promised that. */
  return commandSucceeds("sh", ["-c", `command -v ${shellQuote(command)}`]);
}

async function commandSucceeds(command: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(command, args, { encoding: "utf8" });
    return true;
  } catch {
    return false;
  }
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function buildMessages(components: PiWebStatusResponse["components"], release: PiWebReleaseStatus, commands: PiWebStatusResponse["commands"], updateAdviceText: string, waiting: readonly string[] = []): PiWebStatusMessage[] {
  const messages: PiWebStatusMessage[] = [];
  const installedVersion = components.web.installedVersion ?? components.web.runtimeVersion;

  if (release.updateAvailable && release.latestVersion !== undefined) {
    messages.push({
      id: "update-available",
      severity: "info",
      title: "PI WEB update available",
      body: `PI WEB ${release.latestVersion} is available${installedVersion === undefined ? "" : `; installed version is ${installedVersion}`}. ${updateAdviceText}`,
      ...optionalMessageCommand(commands.update),
    });
  }

  if (components.web.stale) {
    const command = commands.restartWeb;
    messages.push({
      id: "web-stale",
      severity: "warning",
      title: "Web/UI service restart needed",
      body: command === undefined
        ? `The Web/UI service is running ${formatVersion(components.web.runtimeVersion)}, but ${formatVersion(components.web.installedVersion)} is installed. Restart the Web/UI service or process to use the installed version.`
        : `The Web/UI service is running ${formatVersion(components.web.runtimeVersion)}, but ${formatVersion(components.web.installedVersion)} is installed. Restart the service to use the installed version.`,
      ...optionalMessageCommand(command),
    });
  }

  if (!components.sessiond.available) {
    messages.push({
      id: "sessiond-unavailable",
      severity: "warning",
      title: "Session daemon version unavailable",
      body: commands.status === undefined
        ? `PI WEB could not check the session daemon version${components.sessiond.error === undefined ? "." : `: ${components.sessiond.error}`}. Check the session daemon service or process that runs this installation.`
        : `PI WEB could not check the session daemon version${components.sessiond.error === undefined ? "." : `: ${components.sessiond.error}`}`,
      ...optionalMessageCommand(commands.status),
    });
  } else if (components.sessiond.stale) {
    const command = commands.restartSessiond ?? commands.restart;
    messages.push({
      id: "sessiond-stale",
      severity: "warning",
      title: "Session daemon restart needed",
      body: command === undefined
        ? `The session daemon is running ${formatVersion(components.sessiond.runtimeVersion)}, but ${formatVersion(components.sessiond.installedVersion)} is installed. Restart the session daemon service or process to use the installed version.`
        : `The session daemon is running ${formatVersion(components.sessiond.runtimeVersion)}, but ${formatVersion(components.sessiond.installedVersion)} is installed. Restart the daemon to use the installed version.`,
      ...optionalMessageCommand(command),
    });
  }

  /** A message of its own, whatever the versions say: the Updates page draws the daemon's version row in place of `sessiond-stale`. */
  if (waiting.length > 0) {
    const command = commands.restartSessiond ?? commands.restart;
    messages.push({
      id: "plugins-waiting",
      severity: "warning",
      title: "Plugins wait for the session daemon",
      body: `${pluginsWait(waiting)} for the session daemon to restart; until then ${waiting.length === 1 ? "its page is" : "their pages are"} not shown. Restarting the daemon ends running sessions.`,
      ...optionalMessageCommand(command),
    });
  }

  return messages;
}

/**
 * How this machine is updated, said in the update-available message. A Windows installation the
 * restart task cannot update is told the steps to run outside PI WEB (`onWindows`). Under
 * `pi-web run` no service manager restarts PI WEB, so even a declared update command is followed by a
 * restart of the container or the `pi-web run` process.
 */
type UpdateAdviceKind = "update-command" | "pi-web-run-update-command" | "pi-web-run" | "windows" | "manual";

function updateAdviceKind(updateCommand: string | undefined): UpdateAdviceKind {
  if (supervisedByPiWebRun(process.env)) return updateCommand === undefined ? "pi-web-run" : "pi-web-run-update-command";
  if (updateCommand !== undefined) return "update-command";
  return onWindows() ? "windows" : "manual";
}

/** Only the Windows advice names the npm command, so only it asks npm whether it knows `allow-scripts`. */
const updateAdvice: Readonly<Record<UpdateAdviceKind, (npmAllowScripts: () => Promise<NpmAllowScriptsVerdict>) => string | Promise<string>>> = {
  "update-command": () => "Run the update command to update PI WEB and restart its services.",
  "pi-web-run-update-command": () => "This PI WEB runs under pi-web run. Run the update command, then restart the container or the pi-web run process.",
  "pi-web-run": () => "This PI WEB runs under pi-web run. Update the image or package it runs from, then restart the container or the pi-web run process.",
  windows: async (npmAllowScripts) => `To update on Windows, close PI WEB, then in PowerShell outside PI WEB run pi-web stop, ${piWebGlobalInstallCommand(await npmAllowScripts())} and pi-web start (see the Windows section of the install guide).`,
  manual: () => "Update PI WEB, then restart the services or processes for this installation.",
};

/** One message while any pi package has a newer version, so the Updates badge counts it. */
function piPackageMessages(piPackages: PiPackageUpdates | undefined): PiWebStatusMessage[] {
  const newer = piPackages?.packages.filter((entry) => entry.state === "newer") ?? [];
  if (newer.length === 0) return [];
  return [{
    id: "pi-package-updates",
    severity: "info",
    title: newer.length === 1 ? "Pi package update available" : "Pi package updates available",
    body: newer.map((entry) => `${entry.displayName} ${entry.installed ?? "unknown"} → ${entry.available ?? "unknown"}`).join(", "),
  }];
}

function optionalMessageCommand(command: string | undefined): Pick<PiWebStatusMessage, "command"> | object {
  return command === undefined ? {} : { command };
}

export function skipVersionCheck(): boolean {
  return ["PI_WEB_SKIP_VERSION_CHECK", "PI_WEB_OFFLINE", "PI_SKIP_VERSION_CHECK", "PI_OFFLINE"].some((key) => {
    const value = process.env[key];
    return value !== undefined && value !== "";
  });
}

function isInstalledVersionNewer(installedVersion: string | undefined, runtimeVersion: string | undefined): boolean {
  if (installedVersion === undefined || runtimeVersion === undefined) return false;
  return isNewerPackageVersion(installedVersion, runtimeVersion);
}

export function isNewerPackageVersion(candidateVersion: string, currentVersion: string): boolean {
  const comparison = comparePackageVersions(candidateVersion, currentVersion);
  if (comparison !== undefined) return comparison > 0;
  return candidateVersion.trim() !== currentVersion.trim();
}

function parsePackageVersion(version: string): { major: number; minor: number; patch: number; prerelease?: string } | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/u.exec(version.trim());
  if (match === null) return undefined;
  const [, major, minor, patch, prerelease] = match;
  if (major === undefined || minor === undefined || patch === undefined) return undefined;
  return {
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10),
    ...(prerelease === undefined ? {} : { prerelease }),
  };
}

function formatVersion(version: string | undefined): string {
  return version ?? "unknown";
}
