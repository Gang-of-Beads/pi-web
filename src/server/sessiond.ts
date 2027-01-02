#!/usr/bin/env node
import { rmSync, statSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import Fastify, { LogController } from "fastify";
import fastifyWebsocket from "@fastify/websocket";
import { WorkspaceActivityService } from "./daemon/activity/workspaceActivityService.js";
import { MachineStatusService } from "./daemon/status/machineStatusService.js";
import { registerMachineStatusRoutes } from "./daemon/status/machineStatusRoutes.js";
import { CachedWorkspaceAttribution } from "./daemon/status/workspaceAttribution.js";
import { SessionEventHub } from "./daemon/realtime/sessionEventHub.js";
import { drainActiveWork, resolveDrainTimeoutMs } from "./daemon/sessions/shutdownDrain.js";
import { defaultInFlightRunFilePath, defaultInterruptedRunFilePath, recordInterruptedRuns, takeInterruptedRuns, type InterruptedRun } from "./daemon/sessions/interruptedRunStore.js";
import { AuthService } from "./daemon/sessions/authService.js";
import { debugExtensionPaths } from "./daemon/sessions/hostContributions.js";
import { piBuiltInExtensions } from "./daemon/sessions/piBuiltInExtensions.js";
import { bootstrapAndFreezeGlobalExtensionProviders } from "./daemon/sessions/globalProviderPolicy.js";
import { endSummariesAtResponseLimit } from "./daemon/sessions/summaryResponseLimit.js";
import { registerAuthRoutes } from "./daemon/sessions/authRoutes.js";
import { ModelCatalogRefresher } from "./daemon/sessions/modelCatalogRefresher.js";
import { PiSessionService } from "./daemon/sessions/piSessionService.js";
import { installPlainGlobalTheme } from "./daemon/sessions/piGlobalTheme.js";
import { quietPiVersionChecks } from "./daemon/piVersionChecks.js";
import { startProcessLogging } from "./shared/logging/processLogging.js";
import { createPiSessionManagerGateway, SessionDirResolver } from "./daemon/sessions/piSessionManagerGateway.js";
import { FolderHolds } from "./daemon/folderHolds.js";
import { ProjectRenameService } from "./daemon/projectRename/projectRenameService.js";
import { registerProjectRenameRoutes } from "./daemon/projectRename/projectRenameRoutes.js";
import { renameJournalPath } from "./daemon/projectRename/renameJournal.js";
import { registerSessionRoutes } from "./daemon/sessions/sessionRoutes.js";
import { registerChangeNudgeRoutes } from "./daemon/realtime/changeNudgeRoutes.js";
import { SessionNotificationStore } from "./daemon/sessions/sessionNotificationStore.js";
import { SessionArchiveStore, defaultSessionArchiveFilePath } from "./daemon/sessions/sessionArchiveStore.js";
import { FileSessionUnreadPersistence, SessionUnreadStore, defaultSessionUnreadFilePath } from "./daemon/sessions/sessionUnreadStore.js";
import { ProjectScopedSpawnTargetResolver } from "./daemon/sessions/spawnTargetResolver.js";
import { ProjectService } from "./shared/projects/projectService.js";
import { ProjectStore, projectStorePath } from "./shared/storage/projectStore.js";
import { isWorkspacePluginAddress } from "../shared/pluginIds.js";
import { WorkspacePlugins } from "./daemon/plugins/workspacePlugins.js";
import { registerWorkspacePluginRoutes } from "./daemon/plugins/workspacePluginRoutes.js";
import { recordDeclaredAgentFacts } from "./daemon/sessions/declaredAgentFacts.js";
import {
  eligibleWorkspaceProviderContributions,
  WorkspaceProviderRegistry,
} from "./daemon/workspaces/workspaceProviderRegistry.js";
import { isWindowsNamedPipePath, sessiondSocketPath } from "./shared/sessiondClient/config.js";
import { TerminalService } from "./daemon/terminals/terminalService.js";
import { registerTerminalRoutes } from "./daemon/terminals/terminalRoutes.js";
import { getPiWebRuntimeComponent } from "./shared/piWebStatus.js";
import { ownServiceReader, processOwnServiceProbe } from "./shared/ownService.js";
import { SESSIOND_RUNTIME_CAPABILITIES } from "../shared/capabilities.js";
import { piWebConfigPath, piWebDataDir, agentSessionDirEnvOverride, effectivePiWebConfig, maxUploadBytes, offlineModeEnabled, PI_CODING_AGENT_DIR_ENV, PI_CODING_AGENT_SESSION_DIR_ENV } from "../config.js";
import { createActiveAgentProfileDescriptor } from "./daemon/activeAgentProfile.js";
import { loadServerPluginRecoveryConfig } from "../serverPluginRecovery.js";
import { filterCatalogEntriesByRuns, PiWebPluginCatalog } from "./shared/piWebPluginCatalog.js";
import { applyAgentHttpIdleTimeout } from "./daemon/agentHttpDispatcher.js";
import { scrubNonAgentVisibleEnvKeys } from "./daemon/agentProcessEnvironment.js";
import { claimSessiondStateOwnership, type SessiondStateOwnershipLostError } from "./daemon/sessiondStateOwnership.js";
import { dockerEnvironmentPromptSections } from "./daemon/sessions/dockerEnvironmentFacts.js";
import { PI_WEB_SESSION_ENV, sessionEnvironmentPromptSections } from "./daemon/sessions/sessionEnvironmentFacts.js";
import { createServerPluginExecFile } from "./shared/plugins/serverPluginExec.js";
import { RevisionDirectories } from "./shared/plugins/revisionDirectories.js";
import { createServerPluginRuntime } from "./shared/plugins/serverPluginRuntime.js";
import { createSessionTranscriptPort, type TranscriptReader } from "./daemon/plugins/sessionTranscriptPort.js";
import { PluginModelPorts, type PluginModelRuntime } from "./daemon/plugins/pluginModelPort.js";
import { DaemonServerFactFeed } from "./daemon/plugins/daemonServerFactFeed.js";
import { registerServerFactRoute } from "./daemon/plugins/serverFactRoute.js";
import { runSessionDaemonShutdown } from "./daemon/sessionDaemonShutdown.js";
import { sessionServiceDependencies } from "./daemon/sessionServiceDependencies.js";
import { registerWorkspaceCatalogRoutes } from "./daemon/workspaces/workspaceCatalogRoutes.js";
import { registerPluginBackendRoutes } from "./daemon/workspaces/pluginBackendRoutes.js";
import { registerPluginOperationRoutes } from "./daemon/plugins/pluginOperationRoutes.js";
import { registerResourceRoutes } from "./daemon/sessions/resourceRoutes.js";
import { registerPluginReconcileRoute } from "./daemon/plugins/pluginReconcileRoute.js";
import { registerWorkspaceRemovalRoutes } from "./daemon/workspaces/workspaceRemovalRoutes.js";
import { createWorkspaceProviderRuntimeSnapshot } from "./shared/workspaces/workspaceCatalog.js";
import { WorkspaceRemovalService } from "./daemon/workspaces/workspaceRemovalService.js";
import { routeMissingBody } from "./shared/routeMissing.js";
import { isRecord } from "../shared/unknownValues.js";
import { guardUpgradeSockets } from "./shared/upgradeSocketGuard.js";
import { adoptTermuxExec } from "../nativeServices/termuxServices.js";

adoptTermuxExec(process.env);
const daemonEnvironment: NodeJS.ProcessEnv = Object.freeze({ ...process.env });
const serverPluginRecovery = loadServerPluginRecoveryConfig({ env: daemonEnvironment });
const { config, deprecatedAgentInputs } = effectivePiWebConfig({ env: daemonEnvironment });
const activeAgentProfile = createActiveAgentProfileDescriptor(config.agent);
// Normalize the resolved agent state locations into the canonical pi SDK env
// vars before anything agent-visible can spawn: the embedded SDK's own
// resolution (getAgentDir(), its session-dir override), terminals, the bash
// tool, and subsessions then all observe the same values by inheritance. The
// exported canonical values are fully resolved, so agent processes that also
// inherit the deprecated PI_WEB_AGENT_* aliases still resolve to the same
// locations.
process.env[PI_CODING_AGENT_DIR_ENV] = activeAgentProfile.dir;
const agentSessionDirOverride = agentSessionDirEnvOverride(daemonEnvironment);
if (agentSessionDirOverride !== undefined) {
  process.env[PI_CODING_AGENT_SESSION_DIR_ENV] = agentSessionDirOverride;
}
// Deliberately agent-visible nesting marker: every process spawned from a
// session can tell it runs inside this pi-web instance. The session
// environment facts below explain the precautions that follow from it.
process.env[PI_WEB_SESSION_ENV] = "1";
const app = Fastify({ logger: true, routerOptions: { maxParamLength: 512 }, logController: new LogController({ disableRequestLogging: true }), bodyLimit: maxUploadBytes(daemonEnvironment, config) });
startProcessLogging(app, "sessiond.log");
if (deprecatedAgentInputs.length > 0) {
  app.log.warn({ deprecatedAgentInputs }, "deprecated agent configuration inputs detected; support will be removed in a future release");
}
if (serverPluginRecovery.safeStartDiagnostic !== undefined) {
  app.log.error(
    { component: "server-plugins", configPath: serverPluginRecovery.path },
    serverPluginRecovery.safeStartDiagnostic,
  );
}
guardUpgradeSockets(app.server, app.log);
await app.register(fastifyWebsocket);
app.setNotFoundHandler((request, reply) => reply.code(404).send(routeMissingBody(request.method, request.url)));
let serverQuiescing = false;
app.addHook("onRequest", (_request, reply, done) => {
  if (!serverQuiescing) {
    done();
    return;
  }
  void reply.code(503).send({ error: "Session daemon is shutting down" });
});
const daemonProjectStore = new ProjectStore(projectStorePath(daemonEnvironment));
const serverPluginCatalog = new PiWebPluginCatalog({
  cwd: process.cwd(),
  agentDir: activeAgentProfile.dir,
  configProvider: () => effectivePiWebConfig({ env: daemonEnvironment }).config,
  warningSink: (message) => { app.log.warn({ component: "server-plugins" }, message); },
});

let runtimeShutdown: (() => Promise<void>) | undefined;
let pendingShutdownSignal: NodeJS.Signals | undefined;
let shutdownStarted = false;
async function requestShutdown(signal: NodeJS.Signals): Promise<void> {
  if (shutdownStarted) return;
  if (runtimeShutdown === undefined) {
    pendingShutdownSignal = signal;
    return;
  }
  shutdownStarted = true;
  app.log.info({ signal }, "shutting down session daemon");
  await runtimeShutdown();
}
/** A once-listener disappears before later plugin signal handlers run.
 * signal-exit would then re-send the signal in the middle of the drain. */
process.on("SIGINT", (signal) => { void requestShutdown(signal); });
process.on("SIGTERM", (signal) => { void requestShutdown(signal); });

/**
 * The session daemon is the long-lived owner of every active run. A plugin's
 * unhandled rejection - an extension's timer touching a disposed extension
 * runner killed pid 5602 mid-turn on 2026-09-04, taking two in-flight agent
 * runs with it - must never take the process down once it is serving.
 *
 * This intentionally does not handle uncaughtException. Continuing after an
 * arbitrary synchronous exception can leave the session owner corrupted while
 * it still holds the ownership claim; systemd must replace that process.
 * Registered only after startup succeeds so a failed startup still crashes
 * loudly and releases its claim.
 */
function survivePluginFailuresWhileServing(): void {
  process.on("unhandledRejection", (reason) => {
    const detail = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
    app.log.error({ detail }, "unhandled promise rejection survived by the session daemon");
  });
}

/**
 * The socket file this daemon bound, so it never removes one another daemon
 * bound at the same path. Device and inode alone can match a recycled inode on
 * a network volume another host writes, so the change time is part of it.
 */
let boundSocketFile: { readonly path: string; readonly identity: string } | undefined;

function socketFileIdentity(path: string): string {
  const stats = statSync(path, { bigint: true });
  return [stats.dev, stats.ino, stats.ctimeNs].map(String).join(":");
}

/**
 * What sits at the listener's path now: `not-a-file` for a TCP port or a named
 * pipe, `missing` when the socket file is gone, `other` when another file
 * (another daemon's socket) or an unreadable one is there.
 */
type ListenerEndpointState = "not-a-file" | "ours" | "missing" | "other";

function listenerEndpointState(): ListenerEndpointState {
  if (boundSocketFile === undefined) return "not-a-file";
  try {
    return socketFileIdentity(boundSocketFile.path) === boundSocketFile.identity ? "ours" : "other";
  } catch (error) {
    return isRecord(error) && error["code"] === "ENOENT" ? "missing" : "other";
  }
}

/** Closing a listener on a socket file unlinks its path, which must never remove another daemon's socket. */
const listenerMayClose: Record<ListenerEndpointState, boolean> = { "not-a-file": true, ours: true, missing: true, other: false };

let listenerLeftOpen = false;

/**
 * When another daemon has bound the listener's path since, closing would cut
 * that daemon off, so the listener stays open and the process ends explicitly
 * once shutdown is done.
 */
async function closeListenerIfOurs(): Promise<void> {
  if (listenerMayClose[listenerEndpointState()]) {
    await app.close();
    return;
  }
  listenerLeftOpen = true;
  app.log.warn({ socketPath: boundSocketFile?.path }, "the session daemon socket path now holds another file; leaving it in place");
}

/**
 * Another daemon's claim replaced this one's in the ownership marker, so any
 * write from here on can corrupt the state that daemon now owns. Refuse every
 * further request, close the listener (unless a socket file at its path now
 * belongs to the new owner, which closing would unlink), and exit with code 1
 * without the drain. The exit is explicit: a thrown error could be swallowed
 * by an `uncaughtException` listener a pi extension or server plugin installs
 * in this process. `process.exit` still runs the exit handlers: pino's, which
 * writes the buffered log lines synchronously, so the fatal line reaches the
 * log, and the socket check. The service manager restarts the daemon, and the
 * restarted claim then refuses or waits for the new owner.
 */
function stopAfterOwnershipLost(error: SessiondStateOwnershipLostError): void {
  serverQuiescing = true;
  app.log.fatal({ err: error, owner: error.owner, markerPath: error.markerPath }, error.message);
  if (listenerMayClose[listenerEndpointState()]) app.server.close();
  process.exit(1);
}

// Agent-executed processes (bash tool, terminals, subsessions) are spawned from
// this process and inherit its environment. The scrub removes only the keys
// that silently distort the tools agents run; the daemon's PI_WEB_* wiring
// stays visible on purpose, because a nested instance resolving the same state
// now fails loudly through the ownership claim below instead of corrupting it
// silently. The daemon keeps using the captured daemonEnvironment above; its
// runtime stores resolve their paths from it explicitly below.
const scrubbedEnvKeys = scrubNonAgentVisibleEnvKeys(process.env);
app.log.info({ scrubbedEnvKeys }, "daemon-only environment keys hidden from agent processes");

// Claim ownership of the instance's durable state before any runtime store can
// touch it: a second daemon resolving the same data directory finds a live
// owner here and fails with an actionable error. Service and tsx-watch
// restarts briefly overlap the outgoing daemon, so the claim waits out a short
// grace for it to release first. The web/API process of this instance shares
// the data directory but never claims it.
const stateOwnership = await claimSessiondStateOwnership({ env: daemonEnvironment, logger: app.log, onOwnershipLost: stopAfterOwnershipLost });

const runtime = await createSessionDaemonRuntime().catch(async (error: unknown) => {
  await stateOwnership.release();
  throw error;
});
try {
  registerSessionDaemonRoutes(runtime);
  await listenSessionDaemon(runtime);
  survivePluginFailuresWhileServing();
} catch (error) {
  try {
    await runtime.shutdown();
  } catch (disposeError) {
    app.log.error({ err: disposeError }, "session daemon startup failed and runtime disposal was incomplete");
  }
  throw error;
}

type SessionDaemonRuntime = Awaited<ReturnType<typeof createSessionDaemonRuntime>>;

async function createSessionDaemonRuntime() {
  // Apply the active agent profile's httpIdleTimeoutMs before any other
  // startup work so even catalog-refresh fetches run under the configured
  // HTTP idle timeouts (issue #113).
  const appliedHttpIdleTimeout = applyAgentHttpIdleTimeout({ agentDir: activeAgentProfile.dir, cwd: process.cwd() });
  if (appliedHttpIdleTimeout.warning !== undefined) {
    app.log.warn({ httpIdleTimeoutMs: appliedHttpIdleTimeout.timeoutMs }, appliedHttpIdleTimeout.warning);
  } else {
    app.log.info({ httpIdleTimeoutMs: appliedHttpIdleTimeout.timeoutMs }, "applied agent profile HTTP idle timeout to the session daemon HTTP stack");
  }
  let transcriptReader: TranscriptReader | undefined;
  let pluginModelRuntime: PluginModelRuntime | undefined;
  const pluginModels = new PluginModelPorts(() => pluginModelRuntime, app.log);
  let factAttribution: CachedWorkspaceAttribution | undefined;
  const serverFacts = new DaemonServerFactFeed(() => factAttribution, app.log);
  const serverPlugins = await createServerPluginRuntime({
    catalog: {
      snapshot: async (options) => {
        const snapshot = await serverPluginCatalog.snapshot(options);
        return { ...snapshot, plugins: filterCatalogEntriesByRuns(snapshot.plugins, ["daemon", "both"]) };
      },
    },
    ...(serverPluginRecovery.safeStart === undefined ? {} : { safeStart: serverPluginRecovery.safeStart }),
    logger: app.log,
    execFile: createServerPluginExecFile({ env: daemonEnvironment }),
    hostPorts: { sessionTranscripts: createSessionTranscriptPort(() => transcriptReader) },
    modelPort: (pluginId, grant) => pluginModels.portFor(pluginId, grant),
    facts: serverFacts,
  });
  recordDeclaredAgentFacts(serverPlugins.declaredAgentFacts());
  try {
    const eventHub = new SessionEventHub();
    // Keepalives start with the daemon: a browser can only notice a dead
    // connection if it expects traffic (see KEEPALIVE_INTERVAL_MS).
    eventHub.startKeepalive();
    const notificationStore = new SessionNotificationStore();
    const unreadStore = new SessionUnreadStore({
      persistence: new FileSessionUnreadPersistence(defaultSessionUnreadFilePath(daemonEnvironment)),
      onPersistenceError(operation, error) {
        app.log.error({ err: error, operation }, "session unread persistence failed");
      },
    });
    await unreadStore.load();
    // Activity and status are mutually dependent by design: the record notifies
    // the projection, the projection reads the record. The notification runs
    // long after both are constructed.
    const workspaceActivity = new WorkspaceActivityService(() => { machineStatus.notifyChanged(); });
    installPlainGlobalTheme();
    quietPiVersionChecks();
    const auth = await AuthService.create({ agentDir: activeAgentProfile.dir, logger: app.log });
    pluginModelRuntime = auth.runtime;
    endSummariesAtResponseLimit(auth.runtime);
    // Capture providers registered by global extensions while the runtime is
    // still mutable, then freeze every later extension-provider mutation before
    // any real session can load project resources.
    const revisions = new RevisionDirectories(join(piWebDataDir(daemonEnvironment), "package-copies", "sessiond"));
    const extensionPaths = debugExtensionPaths(daemonEnvironment, delimiter);
    await bootstrapAndFreezeGlobalExtensionProviders(auth.runtime, activeAgentProfile.dir, app.log, extensionPaths, revisions);
    void revisions.tidy().catch((error: unknown) => { app.log.warn({ err: error }, "old package copies were not removed"); });
    // The shared model runtime is constructed offline so request paths never
    // wait on provider-catalog fetches; this is the single bounded network
    // refresher, and auth changes (login/logout) ask it for a prompt run. It
    // stays fully inert when the operator asked for offline behavior.
    const catalogRefresher = new ModelCatalogRefresher({
      runtime: auth.runtime,
      logger: app.log,
      offline: offlineModeEnabled(daemonEnvironment),
    });
    catalogRefresher.start();
    auth.subscribe(() => { catalogRefresher.requestRefresh(); });
    const projects = new ProjectService(daemonProjectStore);
    const providerHealth = await serverPlugins.inspectHealth();
    const workspaceProviders = new WorkspaceProviderRegistry({
      contributions: eligibleWorkspaceProviderContributions(serverPlugins.providerContributions(), providerHealth),
      logger: app.log,
    });
    const workspaceProviderRuntime = () => createWorkspaceProviderRuntimeSnapshot(
      serverPlugins.healthRecords(),
      providerHealth,
      serverPlugins.safeStartLevel(),
      serverPlugins.catalogDiagnostics(),
      pluginModels.report(),
    );
    const statusAttribution = new CachedWorkspaceAttribution({
      projects,
      workspaces: workspaceProviders,
      logger: app.log,
    });
    factAttribution = statusAttribution;
    const machineStatus = new MachineStatusService({
      activity: workspaceActivity,
      unread: unreadStore,
      attribution: statusAttribution,
      publisher: { publish: (snapshot) => { eventHub.publishRealtime({ type: "machine.status", status: snapshot }); } },
      logger: app.log,
    });
    // Every global subscriber is handed the current projection on connect, so a
    // browser never has to reconcile a snapshot fetch against live frames.
    eventHub.setGlobalJoinFrame(() => ({ type: "machine.status", status: machineStatus.snapshot() }));
    // Unread state was loaded from disk above, so the projection is computed
    // once at startup instead of waiting for the first change. It is not
    // awaited: resolving it lists workspaces through provider plugins, and
    // daemon startup must not depend on how long that takes.
    machineStatus.notifyChanged();
    const projectWorkspaceDeps = { projects, workspaces: workspaceProviders };
    const spawnTargets = new ProjectScopedSpawnTargetResolver(projectWorkspaceDeps);
    const archiveStore = new SessionArchiveStore(defaultSessionArchiveFilePath(daemonEnvironment));
    const folderHolds = new FolderHolds();
    const terminals = new TerminalService(eventHub, workspaceActivity, folderHolds);
    const workspacePlugins: WorkspacePlugins = new WorkspacePlugins({
      revisions,
      agentDir: activeAgentProfile.dir,
      facts: serverFacts,
      resources: () => sessions.resources,
      changed: () => { eventHub.publishRealtime({ type: "plugins.changed" }); },
      resolve: async ({ projectId, workspaceId }) => {
        const project = await projects.requireProject(projectId);
        const listing = await workspaceProviders.resolve(project);
        return listing.workspaces.find((item) => item.id === workspaceId && item.cwdMissing !== true)?.path;
      },
      runtime: {
        logger: app.log,
        execFile: createServerPluginExecFile({ env: daemonEnvironment }),
        ...(serverPluginRecovery.safeStart === undefined ? {} : { safeStart: serverPluginRecovery.safeStart }),
      },
    });
    const sessions = new PiSessionService(eventHub, sessionServiceDependencies({
      revisions,
      modelRuntime: auth.runtime,
      agentDir: activeAgentProfile.dir,
      archiveStore,
      // Operation rows live beside the archive, in the daemon's own data
      // directory: the daemon owns this state and is the only writer.
      operationLedgerDir: piWebDataDir(daemonEnvironment),
      workspaceActivity,
      logger: app.log,
      spawnTargets,
      pluginBackgroundWork: async (session) => await serverPlugins.backgroundWork(session) + await workspacePlugins.backgroundWork(session),
      serverFacts,
      folderHolds,
      hostContributions: {
        // Sessions always run nested in this daemon, so they always get the
        // session environment facts; Docker deployments add their container
        // facts on top. Resolved once here, from the captured daemon
        // environment, because the deployment cannot change while the daemon
        // runs.
        systemPromptSections: [
          ...sessionEnvironmentPromptSections({
            env: daemonEnvironment,
            enabled: config.environmentFacts,
          }),
          ...dockerEnvironmentPromptSections({
            env: daemonEnvironment,
            enabled: config.environmentFacts,
            logger: app.log,
          }),
        ],
        // Every surface is answered for the human in the browser now: confirm,
        // select, input, and custom - whose TUI component is rendered to lines and
        // shown as a modal. The list stays for a host that gives one up.
        unsupportedSurfaces: [],
        extensionPaths,
        extensionFactories: config.piBuiltInExtensions ? piBuiltInExtensions() : [],
      },
      extensionDialogsTimeoutMs: config.extensionDialogsTimeoutMs,
      notificationStore,
      unreadStore,
      onUnreadChanged: () => { machineStatus.notifyChanged(); },
      catalogRefreshStatus: catalogRefresher,
      sessionManager: createPiSessionManagerGateway({
        agentDir: activeAgentProfile.dir,
        env: daemonEnvironment,
      }),
    }));
    sessions.resources.onRetire((id) => { workspacePlugins.retire(id); });
    const projectRenames = new ProjectRenameService({
      agentDir: activeAgentProfile.dir,
      journalPath: renameJournalPath(piWebDataDir(daemonEnvironment)),
      runFiles: [defaultInFlightRunFilePath(daemonEnvironment), defaultInterruptedRunFilePath(daemonEnvironment)],
      sessionDirs: new SessionDirResolver({ agentDir: activeAgentProfile.dir, env: daemonEnvironment }),
      archive: archiveStore,
      sessions,
      terminals,
      projects: daemonProjectStore,
      providers: workspaceProviders,
      workspaces: workspaceProviders,
      holds: folderHolds,
      protectedFolders: [
        activeAgentProfile.dir,
        piWebDataDir(daemonEnvironment),
        dirname(piWebConfigPath(daemonEnvironment)),
        homedir(),
        process.cwd(),
        ...(process.argv[1] === undefined ? [] : [process.argv[1]]),
      ],
      windows: process.platform === "win32",
      logger: app.log,
      onRenamed: () => { statusAttribution.invalidate(); },
    });
    await projectRenames.recover();
    transcriptReader = { list: (cwd) => sessions.listPassive(cwd), messages: (ref, page) => sessions.messagesPassive(ref, page) };
    eventHub.setTranscriptHeadSource((sessionId) => sessions.transcriptHeadFor(sessionId));
    auth.subscribe((change) => { sessions.applyAuthChange(change); });
    const workspaceRemovals = new WorkspaceRemovalService(workspaceProviders, terminals);
    const ownService = ownServiceReader(processOwnServiceProbe(daemonEnvironment));
    await ownService.prime();
    const runtimeComponent = Object.freeze({
      // The deprecated-input report is fixed at startup: it was detected from
      // the captured pre-scrub daemon environment and the config snapshot this
      // daemon actually honors, so it stays accurate for this daemon lifetime
      // and clears only when the inputs are removed and the daemon restarts.
      ...getPiWebRuntimeComponent("sessiond", SESSIOND_RUNTIME_CAPABILITIES, deprecatedAgentInputs),
      activeAgentProfile,
    });
    let disposed = false;
    const shutdown = async (): Promise<void> => {
      if (disposed) return;
      disposed = true;
      await projectRenames.close();
      await runSessionDaemonShutdown({
        logger: app.log,
        dependencies: {
          quiesceServer: () => { serverQuiescing = true; transcriptReader = undefined; },
          // Give agent turns already in flight a bounded chance to finish, so
          // updating or restarting does not cut work off mid-run. Disable with
          // PI_WEB_SHUTDOWN_DRAIN_MS=0.
          drainActiveWork: async () => {
            const timeoutMs = resolveDrainTimeoutMs(daemonEnvironment);
            const startedAt = Date.now();
            const decision = await drainActiveWork(timeoutMs, {
              activeSessionIds: () => sessions.activeWorkSessionIds(),
              elapsedMs: () => Date.now() - startedAt,
              wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            });
            if (decision.reason === "deadline-reached") {
              // Named, not swallowed: these are the runs the restart cut off.
              app.log.warn(
                { activeSessionIds: decision.activeSessionIds, timeoutMs },
                "shutdown drain deadline reached with work still running",
              );
              // Recorded so the next start can say which conversations were cut
              // off. The drain deadline is deliberately shorter than systemd's
              // TimeoutStopSec, so there is still time to write this before the
              // process is killed outright.
              const interrupted = new Set(decision.activeSessionIds);
              await recordInterruptedRuns(
                sessions
                  .activeWorkSessions()
                  .filter(({ sessionId }) => interrupted.has(sessionId))
                  .map(({ sessionId, cwd }) => ({ sessionId, cwd, interruptedAt: new Date().toISOString() })),
              );
            } else if (decision.reason === "waiting-for-active-work" || decision.reason === "no-active-work") {
              app.log.info({ waitedMs: Date.now() - startedAt }, "shutdown drain finished");
            }
          },
          serverPlugins: { stop: async () => { await workspacePlugins.stop(); await serverPlugins.stop(); } },
          terminals,
          catalogRefresher,
          auth,
          settleCredentialWrites: () => auth.runtime.settleCredentialWrites(),
          sessions,
          serverFacts,
          unreadStore,
          closeServer: closeListenerIfOurs,
        },
        onFailure: () => { process.exitCode = 1; },
      });
      // Release last: the daemon owns the instance state until everything that
      // writes it is down. Best-effort; a leftover marker goes stale and the
      // next start discards it.
      await stateOwnership.release();
      if (listenerLeftOpen) process.exit();
    };
    return { eventHub, machineStatus, statusAttribution, auth, sessions, terminals, unreadStore, activeAgentProfile, runtimeComponent, ownService, catalogRefresher, serverPlugins, workspacePlugins, serverFacts, projects, workspaceProviders, workspaceProviderRuntime, workspaceRemovals, projectRenames, archiveStore, shutdown };
  } catch (error) {
    try {
      await serverPlugins.stop();
    } catch (disposeError) {
      app.log.error({ err: disposeError }, "session daemon construction failed and server plugin disposal was incomplete");
    }
    throw error;
  }
}

function registerSessionDaemonRoutes({ eventHub, machineStatus, statusAttribution, auth, sessions, terminals, runtimeComponent, ownService, projects, serverPlugins, workspacePlugins, serverFacts, workspaceProviders, workspaceProviderRuntime, workspaceRemovals, projectRenames }: SessionDaemonRuntime): void {
  registerMachineStatusRoutes(app, machineStatus);
  registerAuthRoutes(app, auth);
  registerSessionRoutes(app, sessions, eventHub);
  // Debug-only frame-drop arming for the e2e legs that need REAL loss. The
  // route exists only when the operator launched the daemon with
  // PI_WEB_DEBUG_FRAME_DROP=1; production daemons have no such endpoint.
  if (daemonEnvironment["PI_WEB_DEBUG_FRAME_DROP"] === "1") {
    // Reached on the daemon's own socket: the web/API process does not forward /api/debug.
    app.post("/api/debug/frame-drop", async (request, reply) => {
      const body: unknown = request.body;
      const sessionId: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "sessionId") : undefined;
      const count: unknown = typeof body === "object" && body !== null ? Reflect.get(body, "count") : undefined;
      if (typeof sessionId !== "string" || sessionId === "" || typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
        return reply.code(400).send({ error: "sessionId and a non-negative integer count are required" });
      }
      eventHub.debugDropNext(sessionId, count);
      return { armed: count };
    });
  }
  // Debug-only model-surface capture for the host-vs-native e2e leg
  // (match-tui-prompt 4.1). Exists only under PI_WEB_DEBUG_PROMPT_CAPTURE=1;
  // production daemons have no such endpoint. Absence answers
  // { available: false } — unavailable is never an empty claim.
  if (daemonEnvironment["PI_WEB_DEBUG_PROMPT_CAPTURE"] === "1") {
    app.get<{ Querystring: { sessionId?: string } }>("/api/debug/model-surface", async (request, reply) => {
      const sessionId: unknown = request.query.sessionId;
      if (typeof sessionId !== "string" || sessionId === "") {
        return reply.code(400).send({ error: "sessionId is required" });
      }
      const capture = sessions.captureModelSurface(sessionId);
      if (capture === undefined) {
        return reply.code(404).send({ available: false, error: "session not active or its runtime carries no capture" });
      }
      return { available: true, ...capture };
    });
  }
  registerTerminalRoutes(app, terminals);
  registerChangeNudgeRoutes(app, eventHub);
  registerWorkspaceCatalogRoutes(app, {
    projects,
    workspaces: workspaceProviders,
    providerRuntime: workspaceProviderRuntime,
  });
  registerResourceRoutes(app, sessions.resources);
  registerWorkspacePluginRoutes(app, workspacePlugins);
  registerPluginOperationRoutes(app, {
    callOperation: (id, operation, input, signal) => isWorkspacePluginAddress(id)
      ? workspacePlugins.call(id, operation, input, signal)
      : serverPlugins.callOperation(id, operation, input, signal),
  });
  registerServerFactRoute(app, serverFacts);
  registerPluginReconcileRoute(app, async () => {
    await serverPlugins.reconcile();
    await workspacePlugins.reconcile();
    recordDeclaredAgentFacts(serverPlugins.declaredAgentFacts());
    sessions.recountBackgroundRuns();
    eventHub.publishRealtime({ type: "plugins.changed" });
  });
  registerPluginBackendRoutes(app, {
    projects,
    backends: workspaceProviders,
    onWorkspacesMutated: () => { statusAttribution.invalidate(); },
  });
  registerWorkspaceRemovalRoutes(app, {
    projects,
    removals: workspaceRemovals,
    onWorkspacesMutated: () => { statusAttribution.invalidate(); },
  });
  registerProjectRenameRoutes(app, projectRenames);

  app.get("/health", () => ({
    ok: true,
    activeSessions: sessions.activeCount(),
    checkedAt: new Date().toISOString(),
    version: {
      component: runtimeComponent.component,
      label: runtimeComponent.label,
      ...(runtimeComponent.runtimeVersion === undefined ? {} : { runtimeVersion: runtimeComponent.runtimeVersion }),
      ...(runtimeComponent.piVersion === undefined ? {} : { piVersion: runtimeComponent.piVersion }),
      stale: false,
      available: runtimeComponent.available,
    },
  }));

  app.get("/runtime", async () => ({ ...runtimeComponent, ownService: await ownService.read(), runningSessions: sessions.runningSessionNames(), openTerminals: terminals.openCount() }));
}

/**
 * A session archived since its entry was written ran nothing a restart cut off: archiving refuses a
 * running session, and daemons before this one marked every idle archive in flight. Their entries
 * would report those sessions as interrupted once more after an upgrade. An archive that cannot be
 * read drops nothing, so a real interruption is still reported.
 */
async function withoutArchivedSessions(runs: InterruptedRun[], archiveStore: SessionArchiveStore): Promise<InterruptedRun[]> {
  if (runs.length === 0) return runs;
  try {
    const archived = new Set((await archiveStore.list()).map((record) => record.sessionId));
    return runs.filter((run) => !archived.has(run.sessionId));
  } catch (error: unknown) {
    app.log.warn({ err: error }, "the session archive could not be read; every run left in flight is reported");
    return runs;
  }
}

async function listenSessionDaemon({ shutdown, archiveStore, sessions }: SessionDaemonRuntime): Promise<void> {
  runtimeShutdown = shutdown;
  if (pendingShutdownSignal !== undefined) {
    await requestShutdown(pendingShutdownSignal);
    return;
  }

  // Anything still marked in flight belongs to the previous process, which is
  // gone -- so it did not finish. Promoted into the record the API serves, and
  // cleared, so a restart cannot report the same interruption forever.
  const leftOverRuns = await withoutArchivedSessions(await takeInterruptedRuns(), archiveStore);
  if (leftOverRuns.length > 0) {
    app.log.warn(
      { sessionIds: leftOverRuns.map((run) => run.sessionId) },
      "runs were in flight when the previous session daemon exited",
    );
    await recordInterruptedRuns(leftOverRuns);
    const written = await sessions.recordRunsInterruptedByRestart(leftOverRuns);
    if (written.length > 0) app.log.info({ sessionIds: written }, "wrote the interruption into the transcripts of the runs the previous session daemon left");
  }
  // After the rows are written: resuming an inbox opens its session, and a session opened first
  // would append its next message beside the row instead of after it.
  void sessions.resumeWaitingInboxes().catch((error: unknown) => { app.log.warn({ err: error }, "resuming waiting inboxes failed"); });

  const portValue = daemonEnvironment["PI_WEB_SESSIOND_PORT"];
  const port = portValue !== undefined && portValue !== "" ? Number(portValue) : undefined;
  const host = daemonEnvironment["PI_WEB_SESSIOND_HOST"] ?? "127.0.0.1";

  if (port !== undefined) {
    await app.listen({ port, host });
  } else {
    const path = sessiondSocketPath(daemonEnvironment);
    if (isWindowsNamedPipePath(path)) {
      await app.listen({ path });
      return;
    }
    await mkdir(dirname(path), { recursive: true });
    await rm(path, { force: true });
    await app.listen({ path });
    boundSocketFile = { path, identity: socketFileIdentity(path) };
    process.on("exit", () => {
      if (listenerEndpointState() === "ours") rmSync(path, { force: true });
    });
  }
}
