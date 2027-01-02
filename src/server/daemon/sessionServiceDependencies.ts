import type { PiSessionServiceDependencies } from "./sessions/piSessionService.js";
import type { HostContributions } from "./sessions/hostContributions.js";

/**
 * The collaborators sessiond constructs, in the shape the assembly needs them.
 *
 * Every field is required unless the capability itself is optional, so a
 * collaborator the daemon stops constructing cannot silently vanish from the
 * session service.
 */
export interface SessionServiceDependencyInput {
  agentDir: string;
  /** Where the durable operation ledger keeps its rows. */
  operationLedgerDir?: string;
  /** Daemon-lifetime session archive, constructed against the captured daemon environment. */
  archiveStore: NonNullable<PiSessionServiceDependencies["archiveStore"]>;
  sessionManager: PiSessionServiceDependencies["sessionManager"];
  modelRuntime: PiSessionServiceDependencies["modelRuntime"];
  workspaceActivity: NonNullable<PiSessionServiceDependencies["workspaceActivity"]>;
  logger: NonNullable<PiSessionServiceDependencies["logger"]>;
  notificationStore: NonNullable<PiSessionServiceDependencies["notificationStore"]>;
  unreadStore: NonNullable<PiSessionServiceDependencies["unreadStore"]>;
  /** Notifies the machine status projection that unread state changed. */
  onUnreadChanged: NonNullable<PiSessionServiceDependencies["onUnreadChanged"]>;
  /** Read-only view of the background refresher; see the assembly below. */
  catalogRefreshStatus: NonNullable<PiSessionServiceDependencies["catalogRefreshStatus"]>;
  /** Project-scope resolver behind the spawn and subsession routes; omitted in tests that spawn nothing. */
  spawnTargets?: NonNullable<PiSessionServiceDependencies["spawnTargets"]>;
  /** Everything the host adds to what sessions receive; THE seam, as data. */
  hostContributions: HostContributions;
  /** Auto-cancel delay for extension dialogs whose extension set no timeout; `0` waits forever. */
  extensionDialogsTimeoutMs: number;
  /** The runs the running plugins report for a session (B20); omitted in tests that count none. */
  pluginBackgroundWork?: NonNullable<PiSessionServiceDependencies["pluginBackgroundWork"]>;
  /** Where the facts the session service decides go to the server plugins; omitted in tests that hear none. */
  serverFacts?: NonNullable<PiSessionServiceDependencies["serverFacts"]>;
  /** The folders a project rename is moving, shared with the terminals; omitted in tests that rename nothing. */
  folderHolds?: NonNullable<PiSessionServiceDependencies["folderHolds"]>;
  /** The daemon's copies of installed packages; omitted in tests, whose copies go with the service. */
  revisions?: NonNullable<PiSessionServiceDependencies["revisions"]>;
}

/**
 * Map sessiond's constructed collaborators onto the session service's
 * dependencies.
 *
 * Extracted from `sessiond.ts`, which starts a daemon as an import side effect
 * and so cannot be loaded by a test. This function performs no side effects and
 * constructs nothing, so lifting it changes no startup ordering; it exists only
 * so a test can build a service the way the daemon does and assert what a user
 * is actually told.
 */
export function sessionServiceDependencies(input: SessionServiceDependencyInput): PiSessionServiceDependencies {
  return {
    modelRuntime: input.modelRuntime,
    agentDir: input.agentDir,
    ...(input.operationLedgerDir === undefined ? {} : { operationLedgerDir: input.operationLedgerDir }),
    archiveStore: input.archiveStore,
    workspaceActivity: input.workspaceActivity,
    logger: input.logger,
    ...(input.spawnTargets === undefined ? {} : { spawnTargets: input.spawnTargets }),
    hostContributions: input.hostContributions,
    extensionDialogsTimeoutMs: input.extensionDialogsTimeoutMs,
    notificationStore: input.notificationStore,
    unreadStore: input.unreadStore,
    onUnreadChanged: input.onUnreadChanged,
    // Read-only, so session startup can tell a waiting user that provider
    // model lists are refreshing at the same time.
    catalogRefreshStatus: input.catalogRefreshStatus,
    sessionManager: input.sessionManager,
    ...(input.pluginBackgroundWork === undefined ? {} : { pluginBackgroundWork: input.pluginBackgroundWork }),
    ...(input.serverFacts === undefined ? {} : { serverFacts: input.serverFacts }),
    ...(input.folderHolds === undefined ? {} : { folderHolds: input.folderHolds }),
    ...(input.revisions === undefined ? {} : { revisions: input.revisions }),
  };
}
