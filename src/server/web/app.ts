import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { LogController, type FastifyError, type FastifyInstance, type FastifyReply, type FastifyRequest, type FastifyServerOptions, type RawRequestDefaultExpression } from "fastify";
import { notFoundAnswer, type NotFoundAnswer } from "./notFoundAnswer.js";
import fastifyCompress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import { DEFAULT_MAX_UPLOAD_BYTES, loadPiWebConfig, piWebDataDir } from "../../config.js";
import { folderPresenceAsync } from "../shared/folderPresence.js";
import { ProjectStore } from "../shared/storage/projectStore.js";
import { ProjectFolderError, ProjectService } from "../shared/projects/projectService.js";
import { routeMissingBody } from "../shared/routeMissing.js";
import { guardUpgradeSockets } from "../shared/upgradeSocketGuard.js";
import type { WorkspaceCatalog } from "../shared/workspaces/workspaceCatalog.js";
import { SessionDaemonWorkspaceCatalog } from "./workspaces/sessionDaemonWorkspaceCatalog.js";
import { resolveWorkspaceContext } from "../shared/workspaces/workspaceContext.js";
import { isWorkspaceIdentityMiss, sendWorkspaceRequestError } from "../shared/workspaces/workspaceRouteErrors.js";
import { loadEffectiveProjectUploadsConfig, loadEffectiveProjectPathAccess } from "./workspaces/projectPiWebConfig.js";
import { listDirectorySuggestions } from "../shared/projects/directorySuggestions.js";
import { ProjectFolderNameError, readProjectFolder } from "./projectFolderListing.js";
import { PROJECT_FOLDER_NAME_REFUSED_CODE, type PiPackageMutationResponse, type PiPackageUpdates, type PiWebStatusResponse } from "../../shared/apiTypes.js";
import { SessionDaemonClient } from "../shared/sessiondClient/sessionDaemonClient.js";
import { loadServerPluginRecoveryConfig } from "../../serverPluginRecovery.js";
import { registerSessionProxyRoutes, type SessionProxyDaemon } from "./sessionProxyRoutes.js";
import { registerProjectTrustRoutes } from "./projectTrustRoutes.js";
import { registerTerminalProxyRoutes } from "./terminalProxyRoutes.js";
import { registerMachineTerminalRoutes } from "./machineTerminalRoutes.js";
import { registerWorkspaceDeletionRoutes } from "./workspaces/workspaceDeletionRoutes.js";
import { registerProjectRenameRoutes } from "./projectRenameRoutes.js";
import { createFilePiWebConfigService, registerConfigRoutes, registerLocalMachineConfigRoutes, registerSharedThemeRoute, type PiWebConfigService } from "./configRoutes.js";
import { contentTypeFor, PiWebPluginService } from "./piWebPluginService.js";
import { askDaemonToReconcilePlugins } from "../shared/plugins/pluginReconcile.js";
import { PiWebPluginCatalog, filterCatalogEntriesByRuns, type LocalPluginRoot } from "../shared/piWebPluginCatalog.js";
import { createServerPluginRuntime, type ServerPluginRuntime } from "../shared/plugins/serverPluginRuntime.js";
import { ServerFactRelay } from "./plugins/serverFactRelay.js";
import type { ServerPluginRuntimeLogger } from "../shared/plugins/serverPluginRuntime.js";
import { requestedServerSettingsUpdates } from "../../shared/pluginConfigPrivacy.js";
import { createWorkspaceProviderRuntimeSnapshot, type WorkspaceProviderRuntimeSnapshot } from "../shared/workspaces/workspaceCatalog.js";
import { mountServerPluginRoutes } from "./plugins/serverPluginRouteMount.js";
import { createStageHost } from "./media/stageHost.js";
import { createActiveProfilePiPackageService, type PiPackageService } from "./piPackageService.js";
import { registerPiPackageRoutes } from "./piPackageRoutes.js";
import { registerWorkspacePackages } from "./workspacePackages.js";
import { isRecord } from "../../shared/unknownValues.js";
import { isWorkspacePluginAddress } from "../../shared/pluginIds.js";
import { registerResourceRoutes } from "./resourceRoutes.js";
import { createPiPackageUpdateCheck, type PiPackageUpdateCheck } from "./piPackageUpdateCheck.js";
import { registerSessionPinRoutes } from "./sessionPinRoutes.js";
import { daemonSessionListing, daemonSessionLocate, registerSessionBoardRoutes, type SessionBoardSources } from "./sessionBoardRoutes.js";
import { nudgeChange } from "../shared/sessiondClient/changeNudge.js";
import { forgottenPin, SessionPinStore, sessionPinStorePath } from "../shared/storage/sessionPinStore.js";
import { createPiWebStatusCache, livePiWebStatus, type PiWebStatusCache } from "./piWebStatusCache.js";
import { getPiWebRuntime, getPiWebStatus, getPiWebVersionStatus, installationRestartCheck, updateNodeRefusalFor } from "../shared/piWebStatus.js";
import { UpdateRefusedError } from "../shared/releaseNodeRequirement.js";
import {
  ActiveAgentProfileAccessError,
  requireActiveAgentProfile,
  SessionDaemonActiveAgentProfileProvider,
  type ActiveAgentProfileProvider,
} from "./activeAgentProfileProvider.js";
import { registerFleetRoutes } from "./updates/fleetRoutes.js";
import { createRestartService, registerRestartRoutes, type RestartService } from "./updates/restartRoutes.js";
import { createSelfUpdateService, registerSelfUpdateRoutes } from "./updates/selfUpdateRoutes.js";
import { createUpdateOffer, registerUpdateOfferRoutes, updateOfferStorage, type UpdateOffer } from "./updates/updateOffer.js";
import { trackPackageChanges } from "./updates/packageChanges.js";
import { AutoUpdateWaits, createAutoUpdater, unmeteredNetwork } from "./updates/autoUpdate.js";
import { createIdleDaemonRestarter } from "./updates/idleDaemonRestart.js";
import { readDaemonActivity } from "../shared/runningSessions.js";
import { clearUpdateRun, readUpdateRun, startUpdateRun } from "../shared/updateRun.js";
import { updateRefusal } from "./updates/updateRefusal.js";
import { createPackagesUpdater, packagesUpdateFile, packagesUpdateMessages, readPackagesUpdate, withBackgroundRows } from "./updates/packagesUpdate.js";
import { checkExtensionsLoad } from "./updates/extensionLoadProbe.js";
import type { PiWebUpdateRun } from "../../shared/piWebUpdateState.js";
import { currentNativeServiceBackendKind } from "./updates/detachedCommand.js";
import { registerMachineProxyRoutes } from "./machines/machineProxyRoutes.js";
import { registerPluginBackendProxyRoutes } from "./plugins/pluginBackendProxyRoutes.js";
import { registerPluginOperationProxyRoutes } from "./plugins/pluginOperationProxyRoutes.js";
import { withFolderPresence } from "./projectFolderPresence.js";
import { proxyMachinePluginAsset, registerMachinePluginProxyRoutes } from "./machines/machinePluginProxyRoutes.js";
import { localMachineFallback, registerFallbackMachineRoutes, type MachineRegistryFace } from "./machines/localMachineRegistry.js";
import { MachineAccessStore } from "./machineAccess/machineAccessStore.js";
import { registerMachineAccess } from "./machineAccess/machineAccessRoutes.js";
import { ACCESS_TOKEN_HEADER, registerAccessGate, type AccessGateOptions } from "./access/accessGate.js";
import { splitAccessTokenPath } from "../../shared/accessTokenPath.js";
import { updateModesOf, type UpdateModes } from "../../shared/updateModes.js";
import type { Project, WorkspaceEffectiveConfig, WorkspaceProviderResolution } from "../shared/types.js";

/** How long after a restart was asked for the status is read live: past the daemon's drain and the page's follow. */
const RESTART_LIVE_STATUS_MS = 180_000;

export interface AppDependencies {
  projects?: ProjectService;
  workspaceCatalog?: WorkspaceCatalog;
  machines?: MachineRegistryFace;
  sessionDaemon?: SessionProxyDaemon;
  agentProfileProvider?: ActiveAgentProfileProvider;
  piWebPlugins?: Pick<PiWebPluginService, "manifest" | "plugins" | "readAsset"> & Partial<Pick<PiWebPluginService, "waitingForDaemon">>;
  piWebPluginCatalog?: PiWebPluginCatalog;
  /**
   * Where local plugin packages are found; the bundled build output, a source checkout's plugins
   * and the data directory's plugins when omitted. A test that reads the catalog passes its own:
   * the bundled output is rewritten while a build runs beside it, and a scan of it raced that build.
   */
  pluginRoots?: LocalPluginRoot[];
  /** Pre-activated web-process plugin runtime; assembled from the catalog when omitted. */
  serverPluginRuntime?: ServerPluginRuntime;
  piPackages?: PiPackageService;
  /** The pi package update check behind the status; one that asks npm and git when omitted. */
  piPackageUpdates?: PiPackageUpdateCheck;
  /** npm's global package directory, behind the installation the status names; asks npm when omitted. */
  npmGlobalRoot?: () => Promise<string | undefined>;
  sessionPins?: SessionPinStore;
  machineAccess?: MachineAccessStore;
  piWebStatusCache?: PiWebStatusCache;
  /** What the machine remembers about its update pop-up; the data directory's by default. */
  updateOffer?: UpdateOffer;
  /** Starts the detached restarts; a test passes one that starts nothing. */
  restartService?: RestartService;
  /** The server entry turns the background update on; an app built for a test has none. */
  autoUpdate?: true;
  config?: PiWebConfigService;
  clientDist?: string | false;
  logger?: FastifyServerOptions["logger"];
  /** Maximum accepted HTTP request body size in bytes. */
  bodyLimit?: number;
  /** The server Fastify listens on; the HTTPS server when `tls` is configured, else Fastify's own HTTP server. */
  serverFactory?: FastifyServerOptions["serverFactory"];
  /** The access gate's tokens; the gate is off without them. */
  access?: AccessGateOptions;
}

interface LocalProjectRouteOptions {
  config?: Pick<PiWebConfigService, "read">;
}

function registerLocalProjectRoutes(app: FastifyInstance, projects: ProjectService, workspaces: WorkspaceCatalog, prefix: string, options: LocalProjectRouteOptions = {}): void {
  app.get(`${prefix}/projects`, async () => withFolderPresence(await projects.list()));

  app.post<{ Body: { name?: string; path: string; create?: boolean } }>(`${prefix}/projects`, async (request, reply) => {
    try {
      return await projects.add(request.body);
    } catch (error) {
      if (error instanceof ProjectFolderError) return reply.code(400).send({ error: error.message, code: error.refusal });
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Body: unknown }>(`${prefix}/projects/order`, async (request, reply) => {
    const order: unknown = typeof request.body === "object" && request.body !== null ? Reflect.get(request.body, "order") : undefined;
    if (!Array.isArray(order) || order.some((id) => typeof id !== "string" || id === "")) return reply.code(400).send({ error: "order must be a list of project ids" });
    return withFolderPresence(await projects.reorder(order.filter((id): id is string => typeof id === "string")));
  });

  app.delete<{ Params: { projectId: string } }>(`${prefix}/projects/:projectId`, async (request, reply) => {
    try {
      await projects.close(request.params.projectId);
      return { closed: true };
    } catch (error) {
      return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get<{ Querystring: { q?: string } }>(`${prefix}/project-directories`, async (request, reply) => {
    // Every keystroke re-issues this search, so a client that already moved on
    // (or closed the dialog) must not keep a directory walk running. The
    // request's 'close' fires both on early disconnect and after a normal
    // response, so the response boundary decides whether it means "gone".
    const disconnected = new AbortController();
    request.raw.once("close", () => {
      if (!reply.raw.writableEnded) disconnected.abort();
    });
    try {
      return await listDirectorySuggestions(request.query.q ?? "", disconnected.signal);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get<{ Querystring: { path?: unknown; child?: unknown } }>(`${prefix}/project-folder`, async (request, reply) => {
    const { path = "", child } = request.query;
    if (typeof path !== "string" || (child !== undefined && typeof child !== "string")) return reply.code(400).send({ error: "path and child must be single values" });
    try {
      return await readProjectFolder({ path, ...(child === undefined ? {} : { child }) });
    } catch (error) {
      if (error instanceof ProjectFolderNameError) return reply.code(400).send({ error: error.message, code: PROJECT_FOLDER_NAME_REFUSED_CODE });
      throw error;
    }
  });

  app.get<{ Params: { projectId: string } }>(`${prefix}/projects/:projectId/workspaces`, async (request, reply) => {
    try {
      const project = await projects.requireProject(request.params.projectId);
      return await resolveWorkspacesWithEffectiveConfig(project, workspaces, options.config);
    } catch (error) {
      return sendWorkspaceRequestError(reply, error, 404);
    }
  });
}

async function resolveWorkspacesWithEffectiveConfig(
  project: Project,
  workspaces: WorkspaceCatalog,
  config?: Pick<PiWebConfigService, "read">,
): Promise<WorkspaceProviderResolution> {
  const [resolution, effectiveConfig] = await Promise.all([
    workspaces.resolveProject(project.id),
    workspaceEffectiveConfig(project.path, config),
  ]);
  return {
    ...resolution,
    workspaces: await Promise.all(resolution.workspaces.map(async (workspace) => ({
      ...workspace,
      effectiveConfig,
      // The same fact the session listing stamps, by the same rule
      // (`folderPresence`): a workspace whose folder is certainly gone can
      // never host a session or a terminal, and the browser must see that
      // before it offers "+ New session".
      ...((await folderPresenceAsync(workspace.path)) === "gone" ? { cwdMissing: true } : {}),
    }))),
  };
}

async function workspaceEffectiveConfig(projectPath: string, config?: Pick<PiWebConfigService, "read">): Promise<WorkspaceEffectiveConfig> {
  const globalConfig = config === undefined ? {} : (await config.read()).effectiveConfig;
  return { uploads: await loadEffectiveProjectUploadsConfig(projectPath, globalConfig) };
}

async function readEffectiveConfig(config: Pick<PiWebConfigService, "read">) {
  return (await config.read()).effectiveConfig;
}

/**
 * What the web process's plugin catalogs read: the public effective config with the stored plugin
 * map, which carries each plugin's private `serverSettings`, so the web process fingerprints
 * plugins like the session daemon (which reads the raw file) and hands web-run plugins their block.
 */
async function readPluginCatalogConfig(config: Pick<PiWebConfigService, "read" | "readRawPlugins">) {
  const effectiveConfig = await readEffectiveConfig(config);
  if (config.readRawPlugins === undefined) return effectiveConfig;
  return { ...effectiveConfig, plugins: await config.readRawPlugins() };
}

async function desiredPluginAgentDir(
  profiles: ActiveAgentProfileProvider,
  config: Pick<PiWebConfigService, "read">,
): Promise<string> {
  try {
    return (await requireActiveAgentProfile(profiles)).dir;
  } catch (error) {
    if (!(error instanceof ActiveAgentProfileAccessError)) throw error;
    const desiredDir = (await config.read()).effectiveConfig.agent?.dir;
    if (desiredDir === undefined || desiredDir === "") throw error;
    return desiredDir;
  }
}

/**
 * A write that changes the `plugins` section, or asks to replace or clear a plugin's private
 * `serverSettings` (which the public answer cannot show), applies live (B19 slice A): the web process
 * reconciles its own plugin runtime, then asks its daemon to reconcile its. The write already
 * happened, so a failure to apply it is only logged: the plugin list compares desired and running
 * state in each process, so a plugin a reconcile did not reach still reads "Restart required".
 * The answer waits for both, so the plugin list read after it shows what is running.
 */
function reconcilePluginsOnWrite(config: PiWebConfigService, apply: () => Promise<void>, log: (error: unknown) => void): PiWebConfigService {
  return {
    read: () => config.read(),
    write: async (nextConfig, serverSettingsUpdates) => {
      const before = JSON.stringify((await config.read()).config.plugins ?? {});
      const response = await config.write(nextConfig, serverSettingsUpdates);
      const privateSettingsUpdateRequested = requestedServerSettingsUpdates(serverSettingsUpdates) !== undefined;
      if (privateSettingsUpdateRequested || JSON.stringify(response.config.plugins ?? {}) !== before) await apply().catch(log);
      return response;
    },
  };
}

function invalidatePiWebStatusOnWrite(config: PiWebConfigService, statusCache: Pick<PiWebStatusCache, "invalidate">): PiWebConfigService {
  return {
    read: () => config.read(),
    write: async (nextConfig, serverSettingsUpdates) => {
      const response = await config.write(nextConfig, serverSettingsUpdates);
      statusCache.invalidate();
      return response;
    },
  };
}

/** The words for a machine whose status offers no update command: an unreadable config is not "none saved". */
function missingUpdateCommandWords(): string {
  try {
    loadPiWebConfig();
  } catch (error) {
    return `this machine's PI WEB config could not be read, so its update command is unknown: ${error instanceof Error ? error.message : String(error)}`;
  }
  return "this machine has no update it can run from here (set updateCommand in Settings)";
}

/** How often the background extension update looks; each version gets three tries a day. */
const PACKAGES_UPDATE_CHECK_MS = 60 * 60 * 1000;
const PACKAGES_FIRST_CHECK_MS = 3 * 60 * 1000;

const FIRST_PACKAGE_CHECK_DELAY_MS = 60_000;

/** The machine's update modes, its config read each time they are asked: one that cannot be read reads as Ask. */

function machineUpdateModes(extensionsPopupOff: boolean): UpdateModes {
  try {
    return updateModesOf(loadPiWebConfig().config, extensionsPopupOff);
  } catch {
    return updateModesOf({}, extensionsPopupOff);
  }
}

/** The background package update's switch: the Updates page sets the mode without a restart. */
function autoUpdatePackagesOn(): boolean {
  return machineUpdateModes(false).extensions === "auto";
}

function readPiPackageUpdates(check: PiPackageUpdateCheck, agentDir: string | undefined, force: boolean): Promise<PiPackageUpdates> {
  if (agentDir === undefined) return Promise.resolve({ listing: "no-profile", checking: false, packages: [] });
  return check.status(agentDir, { force });
}

/**
 * A package install, removal or update changes what the status reports, so the kept package listing
 * and the cached status are dropped once the change settles. A change that rejects may already have
 * touched the profile (npm wrote some packages, then failed), so a rejection invalidates too.
 */
function invalidatePiWebStatusOnPackageChange(service: PiPackageService, changed: () => void): PiPackageService {
  const thenInvalidate = async (change: Promise<PiPackageMutationResponse>): Promise<PiPackageMutationResponse> => {
    try {
      return await change;
    } finally {
      changed();
    }
  };
  return {
    list: () => service.list(),
    install: (source) => thenInvalidate(service.install(source)),
    remove: (source, scope) => thenInvalidate(service.remove(source, scope)),
    update: (source) => thenInvalidate(source === undefined ? service.update() : service.update(source)),
    installAt: (source, version) => thenInvalidate(service.installAt(source, version)),
  };
}

/**
 * A plugin asset asked for with its package revision (`?v=`) is content-addressed: the revision is
 * a hash over the whole plugin package, so any change to a served file gives it a new one. The
 * browser may keep it for good, so a relaunch on a slow link does not download every plugin again
 * before the session opens.
 */
const REVISIONED_PLUGIN_ASSET_CACHE = "private, max-age=31536000, immutable";

/**
 * A download goes out as it is, never compressed: it keeps its `Content-Length`, so the browser
 * shows its size and progress, and a byte range is answered with those very bytes. `@fastify/compress`
 * has no per-answer switch and takes `application/octet-stream` for compressible (mime-db says so),
 * but it passes an answer through unchanged when its request carries `x-no-compression`; this
 * app-level hook runs before the plugin's route-level one.
 */
function keepAttachmentsWhole(request: FastifyRequest, reply: FastifyReply, payload: unknown, done: (error: null, payload: unknown) => void): void {
  const disposition = reply.getHeader("content-disposition");
  if (typeof disposition === "string" && /^attachment\b/iu.test(disposition)) request.headers["x-no-compression"] = "attachment";
  done(null, payload);
}

async function withProfileDependency<T>(reply: FastifyReply, operation: () => Promise<T>): Promise<T | FastifyReply> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ActiveAgentProfileAccessError)) throw error;
    return reply.code(503).send({ error: error.message });
  }
}

/**
 * A token a page on another origin put in front of the path (shared/accessTokenPath.ts) is moved to
 * the header the access gate reads, and the request is routed as the path behind it. It is stripped
 * whether or not the gate is on, so a page that still holds a token reaches a machine that no longer
 * asks for one. The path's token replaces a header of the same name: the URL was built for this
 * machine with its current token, while a proxy in front may add a header of its own.
 */
function routedWithoutAccessTokenPath(request: RawRequestDefaultExpression): string {
  const { url, token } = splitAccessTokenPath(request.url ?? "/");
  if (token !== undefined) request.headers[ACCESS_TOKEN_HEADER] = token;
  return url;
}

export async function buildApp(deps: AppDependencies = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? true,
    logController: new LogController({ disableRequestLogging: true }),
    rewriteUrl: routedWithoutAccessTokenPath,
    forceCloseConnections: true,
    /** Federated plugin assets include the encoded machine, workspace binding and plugin id. */
    routerOptions: { maxParamLength: 512 },
    ...(deps.bodyLimit === undefined ? {} : { bodyLimit: deps.bodyLimit }),
    ...(deps.serverFactory === undefined ? {} : { serverFactory: deps.serverFactory }),
  });
  // Vite proxies development API requests here, while production and machine-scoped
  // API requests already terminate here, so this is the shared browser HTTP edge.
  await app.register(fastifyCompress, {
    globalCompression: true,
    globalDecompression: false,
    threshold: 1024,
  });
  app.addHook("onSend", keepAttachmentsWhole);
  // Fastify refuses an oversized body with a bare "Payload Too Large". The reader needs the
  // ceiling that refused them and something to do about it, so the answer carries both; a
  // composer attachment over the limit is told to go to the workspace instead.
  const acceptedBodyBytes = deps.bodyLimit ?? DEFAULT_MAX_UPLOAD_BYTES;
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error.code !== "FST_ERR_CTP_BODY_TOO_LARGE") {
      void reply.send(error);
      return;
    }
    void reply.code(413).send({
      error: "Payload Too Large",
      message: `This request is larger than this machine accepts (${String(Math.floor(acceptedBodyBytes / (1024 * 1024)))} MiB in one request) - send it in smaller batches, or put the file in the workspace and mention its path.`,
      limitBytes: acceptedBodyBytes,
    });
  });
  guardUpgradeSockets(app.server, app.log);
  await app.register(fastifyWebsocket);
  const registerSignInRoutes = deps.access === undefined ? undefined : registerAccessGate(app, deps.access);
  const runtimeOptions = { accessGate: deps.access !== undefined };
  const installationOptions = deps.npmGlobalRoot === undefined ? {} : { npmGlobalRoot: deps.npmGlobalRoot };
  const machineAccess = deps.machineAccess ?? new MachineAccessStore();
  await machineAccess.load().catch((error: unknown) => {
    app.log.warn({ err: error }, "The machine access file could not be read; no other machine's page is approved until it is fixed");
  });
  registerMachineAccess(app, machineAccess);
  await registerSignInRoutes?.();

  const projects = deps.projects ?? new ProjectService(new ProjectStore());
  const configService = deps.config ?? createFilePiWebConfigService();
  const readConfig = () => readEffectiveConfig(configService);
  const readCatalogConfig = () => readPluginCatalogConfig(configService);
  const sessionDaemon = deps.sessionDaemon ?? new SessionDaemonClient();
  const daemonWorkspaces = new SessionDaemonWorkspaceCatalog(sessionDaemon);
  const workspaces = deps.workspaceCatalog ?? daemonWorkspaces;
  const agentProfileProvider = deps.agentProfileProvider ?? new SessionDaemonActiveAgentProfileProvider(sessionDaemon);
  let webProviderRuntimeSnapshot: (() => WorkspaceProviderRuntimeSnapshot) | undefined;
  const pluginRoots = deps.pluginRoots === undefined ? {} : { roots: deps.pluginRoots };
  const piWebPlugins = deps.piWebPlugins ?? new PiWebPluginService({
    ...pluginRoots,
    configProvider: readCatalogConfig,
    agentDirProvider: () => desiredPluginAgentDir(agentProfileProvider, configService),
    runtimeProvider: daemonWorkspaces,
    webRuntimeProvider: () => Promise.resolve(webProviderRuntimeSnapshot?.()),
    recoveryProvider: () => loadServerPluginRecoveryConfig(),
  });
  // The web runtime reads the same config and agent-dir sources the plugin
  // service does; it stays a separate catalog because the service is often a
  // fixture and the runtime must exist even when the daemon is unreachable.
  const piWebPluginCatalog = deps.piWebPluginCatalog ?? new PiWebPluginCatalog({
    ...pluginRoots,
    configProvider: readCatalogConfig,
    agentDirProvider: () => desiredPluginAgentDir(agentProfileProvider, configService),
  });
  const updateOffer = deps.updateOffer ?? createUpdateOffer(updateOfferStorage(piWebDataDir()));
  /**
   * A status read while a restart this process was asked for is on its way is answered live for a while: one
   * read between the request and the daemon going down was kept for the cache's minute, and the page
   * that follows the restart saw the daemon it had asked to restart, unchanged (review r51, r52).
   */
  let restartAskedMs = Number.NEGATIVE_INFINITY;
  const piPackageUpdates = deps.piPackageUpdates ?? createPiPackageUpdateCheck({ onChecked: () => { piWebStatusCache.invalidate(); } });
  const piWebStatusCache: PiWebStatusCache = deps.piWebStatusCache ?? createPiWebStatusCache(
    async ({ force }) => {
      const activeAgentProfile = await agentProfileProvider.getActiveAgentProfile();
      const profile = activeAgentProfile.status === "available" ? activeAgentProfile.profile : undefined;
      const listed = await readPiPackageUpdates(piPackageUpdates, profile?.dir, force).catch((error: unknown) => {
        app.log.warn({ err: error }, "Could not read this machine's pi packages for the update check");
        return undefined;
      });
      const piPackages = listed === undefined ? undefined : withBackgroundRows(listed, deps.autoUpdate === true && autoUpdatePackagesOn());
      const updateRun = await readUpdateRun();
      const waitingForDaemon = await piWebPlugins.waitingForDaemon?.().catch((error: unknown) => {
        app.log.warn({ err: error }, "Could not read which plugins wait for a session daemon restart");
        return undefined;
      });
      const extensionsPopupOff = (await updateOffer.read().catch(() => undefined))?.packagesEnabled === false;
      const updateModes = machineUpdateModes(extensionsPopupOff);
      return getPiWebStatus(sessionDaemon, {
        ...installationOptions,
        forceReleaseCheck: force,
        ...(profile === undefined ? {} : { activeAgentProfile: profile }),
        ...(piPackages === undefined ? {} : { piPackages }),
        ...(updateRun === undefined ? {} : { updateRun }),
        ...(waitingForDaemon === undefined ? {} : { waitingForDaemon }),
        updateModes,
        unmetered: unmeteredNetwork(currentNativeServiceBackendKind()),
      }).then(async (status) => {
        /** A run that installed its version has nothing left to say; one that ended without it stays, as the failure it is, until a retry. */
        if (updateRun !== undefined && status.update?.kind !== "failed" && status.update?.kind !== "updating") await clearUpdateRun(updateRun.startedAt);
        const packagesMessages = packagesUpdateMessages(await readPackagesUpdate(packagesUpdateFile(piWebDataDir())), piPackages?.packages, Date.now());
        return packagesMessages.length === 0 ? status : { ...status, messages: [...status.messages, ...packagesMessages] };
      });
    },
    {
      onError: (error) => { app.log.warn({ err: error }, "failed to refresh PI WEB status cache"); },
      cacheable: (status) => !livePiWebStatus(status) && Date.now() - restartAskedMs >= RESTART_LIVE_STATUS_MS,
    },
  );
  const packageChanges = trackPackageChanges(invalidatePiWebStatusOnPackageChange(deps.piPackages ?? createActiveProfilePiPackageService(agentProfileProvider), () => {
    piPackageUpdates.forgetListings();
    piWebStatusCache.invalidate();
  }));
  const piPackages = packageChanges.service;
  const firstPackageCheck = setTimeout(() => {
    piWebStatusCache.get().catch((error: unknown) => { app.log.warn({ err: error }, "The first pi package update check could not start"); });
  }, FIRST_PACKAGE_CHECK_DELAY_MS);
  firstPackageCheck.unref();
  app.addHook("onClose", (_instance, done) => { clearTimeout(firstPackageCheck); done(); });

  /** Extension updates in the background (owner, 2026-11-30): its own switch and record; see `packagesUpdate.ts`. */
  let backgroundPackagesBusy = (): boolean => false;
  /** A package change under way (any), or the background update between its changes (its load check). */
  const resourcesChanged = async (cwd: string | undefined, source: string | undefined, adopt: boolean) => {
    if (adopt) {
      const applied = await sessionDaemon.request("POST", "/session-resources", { action: "changed", cwd, source });
      if (applied.statusCode >= 300) throw new Error("Packages changed but the daemon could not schedule resource reloads. Review active sessions.");
    }
    if (cwd === undefined) await webServerPluginRuntime?.reconcile();
    await askDaemonToReconcilePlugins(sessionDaemon);
  };
  registerResourceRoutes(app, sessionDaemon, projects, workspaces);
  const workspacePackagesBusy = registerWorkspacePackages(app, { projects, workspaces, profile: agentProfileProvider, changed: resourcesChanged });
  const packagesUpdating = (): boolean => packageChanges.busy() || workspacePackagesBusy() || backgroundPackagesBusy();
  if (deps.autoUpdate === true) {
    const packagesUpdater = createPackagesUpdater({
      enabled: autoUpdatePackagesOn,
      /** A PI WEB update under way restarts this process, which would cut an install off in the middle. */
      blocked: async () => (await piWebStatusCache.get()).update?.kind === "updating",
      unmetered: () => unmeteredNetwork(currentNativeServiceBackendKind()),
      /** Read fresh: a checkout the reader changed a moment ago must read as changed before anything resets it. */
      packages: async () => {
        const listed = (await piWebStatusCache.refresh()).piPackages;
        return listed?.listing === "listed" ? listed.packages : undefined;
      },
      update: async (source) => { await piPackages.update(source); },
      installAt: async (source, version) => { await piPackages.installAt(source, version); },
      loads: async (source) => {
        const active = await agentProfileProvider.getActiveAgentProfile();
        if (active.status !== "available") return { kind: "unknown", reason: "no active agent profile" };
        return checkExtensionsLoad({ agentDir: active.profile.dir, source });
      },
      adopted: async (source) => { await resourcesChanged(undefined, source, true); },
      file: packagesUpdateFile(piWebDataDir()),
      changed: () => { piWebStatusCache.invalidate(); },
      log: app.log,
    });
    backgroundPackagesBusy = () => packagesUpdater.busy();
    /** A restart looks soon, once the machine has settled and PI WEB's own first check has run, rather than at the next hour. */
    const first = setTimeout(() => { void packagesUpdater.check(); }, PACKAGES_FIRST_CHECK_MS);
    const every = setInterval(() => { void packagesUpdater.check(); }, PACKAGES_UPDATE_CHECK_MS);
    first.unref();
    every.unref();
    app.addHook("onClose", (_instance, done) => { clearTimeout(first); clearInterval(every); packagesUpdater.stop(); done(); });
  }

  app.get("/pi-web-plugins/manifest.json", async (_request, reply) => withProfileDependency(reply, () => piWebPlugins.manifest()));

  app.get<{ Params: { pluginId: string; "*": string } }>("/pi-web-plugins/:pluginId/*", async (request, reply) => {
    if (await proxyMachinePluginAsset(machines, request.params.pluginId, request.params["*"], request.url, reply)) return;
    if (isWorkspacePluginAddress(request.params.pluginId)) {
      const path = request.params["*"];
      const result = await sessionDaemon.request("POST", "/workspace-plugins/asset", { id: request.params.pluginId, path });
      if (result.statusCode !== 200) return reply.code(404).send({ error: "Workspace plugin asset not available" });
      const asset: unknown = JSON.parse(result.body);
      if (!isRecord(asset) || typeof asset["content"] !== "string") return reply.code(502).send({ error: "Invalid plugin asset" });
      return reply.header("cache-control", "no-store").type(contentTypeFor(path)).send(Buffer.from(asset["content"], "base64"));
    }

    return withProfileDependency(reply, async () => {
      const path = request.params["*"];
      const graph = /^\.revision-([a-f0-9]{64})\/(.+)$/u.exec(path);
      const revision = graph?.[1] !== undefined ? `sha256:${graph[1]}` : new URL(request.url, "http://pi-web.local").searchParams.get("v") ?? undefined;
      const asset = await piWebPlugins.readAsset(request.params.pluginId, graph?.[2] ?? path, revision);
      if (graph && asset?.revision !== revision) return reply.code(404).send({ error: "Plugin revision not found" });
      if (asset === undefined) return reply.code(404).send({ error: "Plugin asset not found" });
      if (revision !== undefined && revision === asset.revision) reply.header("cache-control", REVISIONED_PLUGIN_ASSET_CACHE);
      return reply.type(asset.contentType).send(asset.content);
    });
  });

  app.get<{ Querystring: { refresh?: string } }>("/api/pi-web/status", async (request) => request.query.refresh === "1"
    ? piWebStatusCache.refresh({ force: true })
    : piWebStatusCache.get());
  app.get("/api/pi-web/version", async () => {
    const activeAgentProfile = await agentProfileProvider.getActiveAgentProfile();
    return getPiWebVersionStatus(sessionDaemon, { ...installationOptions, ...(activeAgentProfile.status === "available" ? { activeAgentProfile: activeAgentProfile.profile } : {}) });
  });
  app.get("/api/pi-web/runtime", async () => getPiWebRuntime(sessionDaemon, runtimeOptions));
  app.get("/api/plugins", async (_request, reply) => withProfileDependency(reply, () => piWebPlugins.plugins()));
  app.get("/api/machines/local/plugins", async (_request, reply) => withProfileDependency(reply, () => piWebPlugins.plugins()));
  registerPiPackageRoutes(app, piPackages, "/api", resourcesChanged);
  registerPiPackageRoutes(app, piPackages, "/api/machines/local", resourcesChanged);
  const pinsChanged = (): void => {
    nudgeChange(sessionDaemon, "pins").catch((error: unknown) => { app.log.warn({ err: error }, "Could not announce a pin change to the session daemon"); });
  };
  const sessionPins = deps.sessionPins ?? new SessionPinStore(sessionPinStorePath(), pinsChanged);
  registerSessionPinRoutes(app, sessionPins);
  registerSessionPinRoutes(app, sessionPins, "/api/machines/local");
  const reconcilingConfigService = reconcilePluginsOnWrite(configService, async () => {
    await webServerPluginRuntime?.reconcile();
    await askDaemonToReconcilePlugins(sessionDaemon);
  }, (error) => { app.log.warn({ err: error }, "A plugin toggle could not be applied live; it takes effect after a restart"); });
  const invalidatingConfigService = invalidatePiWebStatusOnWrite(reconcilingConfigService, piWebStatusCache);
  registerConfigRoutes(app, invalidatingConfigService);
  if (configService.writeTheme !== undefined) registerSharedThemeRoute(app, configService.writeTheme);
  registerLocalMachineConfigRoutes(app, invalidatingConfigService);
  registerLocalProjectRoutes(app, projects, workspaces, "/api", { config: configService });
  registerLocalProjectRoutes(app, projects, workspaces, "/api/machines/local", { config: configService });
  const sessionBoardSources: SessionBoardSources = {
    projects: () => projects.list(),
    workspaces: (project) => resolveWorkspacesWithEffectiveConfig(project, workspaces, configService),
    sessions: daemonSessionListing(sessionDaemon),
    pinned: { ids: () => sessionPins.list(), locate: daemonSessionLocate(sessionDaemon, homedir()) },
  };
  registerSessionBoardRoutes(app, sessionBoardSources);
  registerSessionBoardRoutes(app, sessionBoardSources, "/api/machines/local");

  const unpinDeleted = { sessionsDeleted: async (sessionIds: readonly string[]) => { for (const sessionId of sessionIds) await sessionPins.apply(forgottenPin(sessionId)); } };
  registerSessionProxyRoutes(app, sessionDaemon, "/api", unpinDeleted);
  registerSessionProxyRoutes(app, sessionDaemon, "/api/machines/local", unpinDeleted);
  registerPluginBackendProxyRoutes(app, sessionDaemon);
  registerPluginOperationProxyRoutes(app, sessionDaemon);
  const projectTrustDeps = {
    changed: async () => { await askDaemonToReconcilePlugins(sessionDaemon); },
    agentDir: async () => (await requireActiveAgentProfile(agentProfileProvider)).dir,
  };
  registerProjectTrustRoutes(app, projects, workspaces, projectTrustDeps);
  registerProjectTrustRoutes(app, projects, workspaces, projectTrustDeps, "/api/machines/local");
  registerTerminalProxyRoutes(app, projects, workspaces, sessionDaemon);
  registerTerminalProxyRoutes(app, projects, workspaces, sessionDaemon, "/api/machines/local");
  registerMachineTerminalRoutes(app, sessionDaemon);
  registerMachineTerminalRoutes(app, sessionDaemon, "/api/machines/local");
  registerWorkspaceDeletionRoutes(app, sessionDaemon);
  registerWorkspaceDeletionRoutes(app, sessionDaemon, "/api/machines/local");
  registerProjectRenameRoutes(app, sessionDaemon);
  registerProjectRenameRoutes(app, sessionDaemon, "/api/machines/local");

  // The web process hosts the plugins addressed to it (`runs: "web" |
  // "both"`); everything else stays daemon-owned as before, so an old
  // package activates exactly where it always did. The ports give plugins
  // the two host services the file routes need without importing core
  // internals: tuple resolution and the per-project path-access config.
  // A runtime that cannot activate (daemon profile blip at startup) must not
  // take the web process down: contributed routes are absent until restart,
  // which is the honest absence the seam already defines.
  let webServerPluginRuntime = deps.serverPluginRuntime;
  if (webServerPluginRuntime === undefined) {
    const webRuntimeLogger: ServerPluginRuntimeLogger = {
      debug: (details, message) => {
        app.log.debug({ ...details }, message);
      },
      info: (details, message) => {
        app.log.info({ ...details }, message);
      },
      warn: (details, message) => {
        app.log.warn({ ...details }, message);
      },
      error: (details, message) => {
        app.log.error({ ...details }, message);
      },
    };
    const serverFactRelay = new ServerFactRelay(sessionDaemon, webRuntimeLogger);
    serverFactRelay.start();
    app.addHook("onClose", (_instance, done) => { serverFactRelay.close(); done(); });
    try {
      const recovery = loadServerPluginRecoveryConfig();
      webServerPluginRuntime = await createServerPluginRuntime({
        catalog: {
          snapshot: async (scope) => {
            const snapshot = await piWebPluginCatalog.snapshot(scope);
            return { ...snapshot, plugins: filterCatalogEntriesByRuns(snapshot.plugins, ["web", "both"]) };
          },
        },
        ...(recovery.safeStart === undefined ? {} : { safeStart: recovery.safeStart }),
        logger: webRuntimeLogger,
        hostPorts: {
          workspaceCatalog: {
            resolveWorkspace: async (projectId, workspaceId) => {
              const context = await resolveWorkspaceContext(projects, workspaces, projectId, workspaceId).catch((error: unknown) => {
                if (isWorkspaceIdentityMiss(error)) return undefined;
                throw error;
              });
              if (context === undefined) return undefined;
              return { projectPath: context.project.path, workspacePath: context.root };
            },
          },
          piWebConfig: {
            readPathAccess: async (projectPath) => {
              return loadEffectiveProjectPathAccess(projectPath, await readConfig());
            },
          },
          machinesStorePath: () => piWebDataDir(),
          localRuntime: () => getPiWebRuntime(sessionDaemon, runtimeOptions),
        },
        facts: serverFactRelay,
      });
    } catch (error) {
      serverFactRelay.close();
      app.log.warn({ err: error }, "web-process plugin runtime failed to activate; contributed routes are absent");
    }
  }
  if (webServerPluginRuntime !== undefined) {
    const runtime = webServerPluginRuntime;
    const bootHealth = await runtime.inspectHealth();
    webProviderRuntimeSnapshot = () => createWorkspaceProviderRuntimeSnapshot(
      runtime.healthRecords(),
      bootHealth,
      runtime.safeStartLevel(),
      runtime.catalogDiagnostics(),
    );
    app.addHook("onClose", () => runtime.stop());
    const stages = createStageHost(piWebDataDir());
    mountServerPluginRoutes(app, runtime, "/api", stages);
    mountServerPluginRoutes(app, runtime, "/api/machines/local", stages);
  }

  const pluginMachineRegistry = webServerPluginRuntime?.machineRegistry()?.registry;
  const machines = deps.machines
    ?? pluginMachineRegistry
    ?? localMachineFallback(() => getPiWebRuntime(sessionDaemon, runtimeOptions));
  if (pluginMachineRegistry === undefined) registerFallbackMachineRoutes(app, machines);

  registerMachinePluginProxyRoutes(app, machines);
  // One service instance per concern, shared by the single-machine routes and
  // the fleet fan-out, so "update this machine" and "update every machine"
  // cannot drift into two different local behaviours.
  const installation = () => installationRestartCheck(sessionDaemon);
  const restartService = deps.restartService ?? createRestartService(app.log, installation);
  const selfUpdateService = createSelfUpdateService(app.log, () => restartService.restart("all"));
  /** Updates being started, until their run is on record: the idle daemon restart waits for them. */
  let updatesStarting = 0;
  /**
   * Every update of this PI WEB, the reader's and the background's, is one tracked run
   * (`updateRun.ts`, one at a time, whoever starts it), so the machine's update state can say it is
   * under way and how it ended; the status is read again at once.
   *
   * An update to a release this Node cannot run is refused before anything starts, the Windows
   * services' stop included (`updateNodeRefusal`): the run is recorded as not started with the
   * reason, and the refusal is answered to the caller, so a reader's press and the fleet say it was
   * refused, not started. The check reads the status before the run lock: the status loader takes
   * that lock to clear a run.
   */
  const startTrackedUpdate = async (version: string, by: PiWebUpdateRun["by"], command: string, status?: PiWebStatusResponse): Promise<void> => {
    updatesStarting += 1;
    try {
      const known = status ?? await piWebStatusCache.get().catch(() => undefined);
      const refusal = known === undefined ? undefined : updateNodeRefusalFor(known, version, command);
      await startUpdateRun({
        version,
        by,
        command,
        start: async (recorded) => {
          if (refusal !== undefined) throw new UpdateRefusedError(refusal);
          await selfUpdateService.start(recorded);
        },
      });
    } finally {
      updatesStarting -= 1;
      piWebStatusCache.invalidate();
    }
  };
  const applyUpdate = async (): Promise<void> => {
    const status = await piWebStatusCache.refresh();
    const command = status.commands.update;
    if (command === undefined || command === "") throw new Error(missingUpdateCommandWords());
    /** A page read before the version was installed another way must not start a reinstall nobody asked for. */
    const refusal = updateRefusal(status);
    if (refusal !== undefined) throw new Error(refusal);
    /** The update restarts this process, which would cut a background package install off in the middle. */
    if (packagesUpdating()) throw new Error("a pi package update is under way; try again in a minute");
    await startTrackedUpdate(status.release.latestVersion ?? status.components.web.installedVersion ?? "the newest release", "reader", command, status);
  };
  registerSelfUpdateRoutes(app, { apply: applyUpdate });
  registerSelfUpdateRoutes(app, { apply: applyUpdate }, "/api/machines/local");
  registerUpdateOfferRoutes(app, updateOffer);
  registerUpdateOfferRoutes(app, updateOffer, "/api/machines/local");
  if (deps.autoUpdate === true) {
    const autoUpdater = createAutoUpdater({
      enabled: () => {
        try {
          return machineUpdateModes(false).piWeb === "auto";
        } catch {
          return false;
        }
      },
      status: () => piWebStatusCache.refresh(),
      start: async (version, command) => {
        /** The update restarts this process: a pi package update under way would be cut off in the middle. */
        if (packagesUpdating()) throw new AutoUpdateWaits("a pi package update is under way; the PI WEB update waits for it");
        await startTrackedUpdate(version, "background", command);
      },
      log: app.log,
    });
    app.addHook("onClose", (_instance, done) => { autoUpdater.stop(); done(); });
  }
  /** What the status said before a restart (a stale daemon, plugins waiting for it) is not what it says after. */
  const restartAndForgetStatus: RestartService = {
    restartSupported: () => restartService.restartSupported(),
    restart: async (target) => {
      restartAskedMs = Date.now();
      piWebStatusCache.invalidate();
      await restartService.restart(target);
    },
  };
  registerRestartRoutes(app, { restart: restartAndForgetStatus });
  registerRestartRoutes(app, { restart: restartAndForgetStatus }, "/api/machines/local");
  if (deps.autoUpdate === true) {
    const idleRestarter = createIdleDaemonRestarter({
      enabled: () => {
        const modes = machineUpdateModes(false);
        return modes.piWeb === "auto" || modes.extensions === "auto";
      },
      status: () => piWebStatusCache.get(),
      freshStatus: () => piWebStatusCache.refresh(),
      activity: () => readDaemonActivity(sessionDaemon),
      busy: () => packagesUpdating() || updatesStarting > 0,
      restartSupported: () => restartService.restartSupported(),
      restart: () => restartAndForgetStatus.restart("sessiond"),
      log: app.log,
    });
    app.addHook("onClose", (_instance, done) => { idleRestarter.stop(); done(); });
  }
  registerFleetRoutes(app, machines, { restart: restartAndForgetStatus, selfUpdate: { apply: applyUpdate } });

  registerMachineProxyRoutes(app, machines);

  const packagedClientDist = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "client");
  const clientDist = deps.clientDist ?? (existsSync(packagedClientDist) ? packagedClientDist : join(process.cwd(), "dist", "client"));
  if (clientDist !== false && existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      setHeaders: (response, filePath) => {
        // The document is the one file whose name never changes, so a cached
        // copy points at asset names from whatever build produced it. Hashed
        // assets can be cached forever precisely because their names change;
        // index.html must be re-read every time or an upgrade only reaches
        // people who clear their cache.
        if (filePath.endsWith("index.html")) response.header("cache-control", "no-store");
        else if (filePath.includes(`${sep}assets${sep}`)) response.header("cache-control", "public, max-age=31536000, immutable");
      },
    });
    const notFoundReplies: Record<NotFoundAnswer, (request: FastifyRequest, reply: FastifyReply) => FastifyReply> = {
      document: (_request, reply) => reply.sendFile("index.html"),
      "missing-asset": (_request, reply) => reply.code(404).type("text/plain").send("Not found"),
      "missing-api": (request, reply) => reply.code(404).send(routeMissingBody(request.method, request.url)),
    };
    app.setNotFoundHandler((request, reply) => notFoundReplies[notFoundAnswer(request.url)](request, reply));
  } else {
    app.setNotFoundHandler((request, reply) => reply.code(404).send(routeMissingBody(request.method, request.url)));
  }

  return app;
}
