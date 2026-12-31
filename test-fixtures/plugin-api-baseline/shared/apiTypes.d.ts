import type { DeclaredSessionState } from "./declaredSessionStates.js";
import type { CardSubmission, InteractiveCard } from "./interactiveCard.js";
import type { MachineStatusUiEvent } from "./machineStatus.js";
import type { DeleteWorkspaceFileResponse, FileContentMediaType, FileContentResponse, FileTreeEntry, FileTreeResponse, JsonObject, JsonPrimitive, JsonValue, MachineConnection, MachineConnectionInput, MachineKind, MoveWorkspaceFileOptions, MoveWorkspaceFileResponse, PiPackageListing, PiPackageServerProcess, PiPackageSourceKind, PiPackageUpdate, PiPackageUpdates, PiPackageUpdateState, PiWebComponentStatus, PiWebDockerMode, PiWebInstallationInfo, PiWebInstallationKind, PiWebReleaseStatus, PiWebServiceComponent, PiWebServiceRestartState, PiWebStatusMessage, PiWebStatusResponse, PiWebStatusSeverity, PiWebUpdateModes, PiWebVersionResponse, TerminalCommandRun, TerminalCommandRunHandle, TerminalCommandRunStatus, WorkspaceProviderCapabilities, WorkspaceProviderMetadata, WorkspaceFileRefusal, WorkspaceRemovalPresentation, WriteWorkspaceFileOptions, WriteWorkspaceFileResponse } from "./pluginApiTypes.js";
export type { DeleteWorkspaceFileResponse, FileContentMediaType, FileContentResponse, FileTreeEntry, FileTreeResponse, JsonObject, JsonPrimitive, JsonValue, MachineConnection, MachineConnectionInput, MachineKind, MoveWorkspaceFileOptions, MoveWorkspaceFileResponse, PiPackageListing, PiPackageServerProcess, PiPackageSourceKind, PiPackageUpdate, PiPackageUpdates, PiPackageUpdateState, PiWebComponentStatus, PiWebDockerMode, PiWebInstallationInfo, PiWebInstallationKind, PiWebReleaseStatus, PiWebServiceComponent, PiWebServiceRestartState, PiWebStatusMessage, PiWebStatusResponse, PiWebStatusSeverity, PiWebVersionResponse, TerminalCommandRun, TerminalCommandRunHandle, TerminalCommandRunStatus, WorkspaceProviderCapabilities, WorkspaceProviderMetadata, WorkspaceRemovalPresentation, WriteWorkspaceFileOptions, WriteWorkspaceFileResponse, };
/** Internal query shape for PI WEB's terminal-command-runs host protocol. */
export interface TerminalCommandRunFilter {
    projectId?: string;
    workspaceId?: string;
    terminalId?: string;
    statuses?: TerminalCommandRunStatus[];
    metadata?: Record<string, string>;
}
export type MachineStatus = "unknown" | "online" | "offline" | "error";
/**
 * Registry of feature-gating capabilities. Add an entry here (plus the
 * runtime/requirements entries in `capabilities.ts`) when a feature needs
 * rolling-version gating.
 */
export declare const PI_WEB_CAPABILITIES: {
    readonly pluginLifecycle: "plugins.lifecycle";
    /** A plugin toggle applies live and the machine announces it with `plugins.changed` (B19 slice C). */
    readonly livePluginToggle: "plugins.live-toggle";
    /** The session daemon answers a repeated create for the same directory and startup token with that one creation (r44). */
    readonly sessionCreateJoins: "sessions.create-joins";
    /**
     * The session daemon answers a join-only create (`joinOnly: true`) with the creation it holds for that directory and
     * startup token, or `CREATION_UNKNOWN_CODE`, and never makes a session. Its own name, because a daemon that already
     * advertised `sessions.create-joins` ignores `joinOnly` and creates (r44 round 3).
     */
    readonly sessionCreateJoinOnly: "sessions.create-join-only";
    /** The session daemon makes a repeated create again when the session its startup token made is gone, instead of answering not found. */
    readonly sessionCreateRemakes: "sessions.create-remakes";
    /**
     * The session daemon reads a create's `launch` (what the session loads and may use). Its own name, because a daemon
     * from before it ignores the field and starts the session with everything (review r37, r38).
     */
    readonly sessionLaunch: "sessions.launch";
    /** The session daemon types a new terminal's `startCommand` into it once the shell has settled (owner report, 2026-10-21). */
    readonly terminalStartCommand: "terminals.start-command";
    /** The web/API's access gate is on: this browser holds a sign-in cookie it can sign out of (docs/install.md). */
    readonly accessToken: "access-token";
    /** The machine renames a project by renaming its folder, and moves the sessions and records that name it (owner, 2026-11-04). */
    readonly projectRename: "projects.rename";
};
export type PiWebCapability = typeof PI_WEB_CAPABILITIES[keyof typeof PI_WEB_CAPABILITIES];
export interface Machine {
    id: string;
    name: string;
    kind: MachineKind;
    baseUrl?: string;
    /** Absent means through the server: entries from before browser-direct, and the local machine. */
    connectFrom?: MachineConnection;
    /**
     * With `connectFrom: "browser"`, the machine is saved as Auto: this PI WEB forwards for a page the
     * machine does not answer (docs/design/browser-direct-machines.md, "Auto"). A field of its own rather
     * than a third connection, because a PI WEB or a tab from before Auto refuses a connection it does not
     * know and loses the whole list with it; without this field it keeps the machine as This browser.
     */
    serverFallback?: boolean;
    /**
     * The token this machine's access gate wants, present only for a machine this page reaches itself:
     * a request across origins carries no cookie, so the page puts the token in the path of every URL
     * it builds for the machine (shared/accessTokenPath.ts). A machine reached through the server
     * keeps its token on the server.
     */
    accessToken?: string;
    createdAt: string;
    updatedAt: string;
    status?: MachineStatus;
    statusMessage?: string;
}
export interface MachineHealth {
    machineId: string;
    ok: boolean;
    checkedAt: string;
    status?: MachineStatus;
    web?: PiWebComponentStatus;
    sessiond?: PiWebComponentStatus;
    error?: string;
}
export interface MachineRuntime {
    machineId: string;
    ok: boolean;
    checkedAt: string;
    status?: MachineStatus;
    packageName?: string;
    generatedAt?: string;
    components?: PiWebRuntimeResponse["components"];
    capabilities?: PiWebCapability[];
    /** Deprecated agent-configuration inputs detected on this machine (union of the web and session daemon reports, deduplicated); omitted when none. */
    deprecatedAgentInputs?: readonly PiWebDeprecatedAgentInput[];
    error?: string;
}
export type PiWebShortcutConfig = Record<string, string | null>;
export type PiWebPluginSettings = Record<string, unknown>;
export type PiWebPluginConfigMap = Record<string, PiWebPluginConfig>;
export interface PiWebPluginConfig {
    enabled?: boolean;
    settings?: PiWebPluginSettings;
    /** Raw file/server configuration only; public responses omit this block. */
    serverSettings?: PiWebPluginSettings;
    /** The `provider/model-id` names the plugin's server half may call (`ports.models`). */
    models?: string[];
    [key: string]: unknown;
}
/** Explicit private-settings operations by plugin id; a plugin the map omits keeps its stored block. */
export type PiWebServerSettingsUpdates = Record<string, {
    operation: "replace";
    value: PiWebPluginSettings;
} | {
    operation: "clear";
}>;
export interface PiWebPathAccessConfig {
    allowedPaths?: string[];
}
export interface PiWebUploadsConfig {
    defaultFolder?: string;
}
export interface PiWebAgentConfig {
    /** Deprecated and ignored: the multi-implementation CLI abstraction was removed; sessions always run on the bundled pi SDK. Detected for the deprecation warning. */
    command?: string;
    /** Deprecated alias for the PI_CODING_AGENT_DIR env var: pi agent state directory containing auth.json, models.json, settings.json, and sessions/. */
    dir?: string;
}
/**
 * A deprecated agent-configuration input detected on one machine, as reported
 * over the runtime/status pipeline. Values from the legacy PI_WEB_AGENT_* env
 * vars and the agent.* config keys are still honored (or, for the removed
 * command concept, ignored) during the deprecation window; every detected
 * input is surfaced as a non-dismissable UI warning until the input is removed.
 */
export interface PiWebDeprecatedAgentInput {
    /** Where the input was found: the process environment or the config file. */
    readonly source: "environment" | "config";
    /** The deprecated input as the user set it: an env var name or a config key path. */
    readonly name: string;
    /** The replacement input; absent when the concept was removed and the input should simply be deleted. */
    readonly replacement?: string;
}
/** Tiles per row in a Navigate list. */
export type ListTilesPerRow = 1 | 2;
/**
 * Tiles per row in the Navigate page's lists (Sessions, Machines, Projects), one choice per PI WEB
 * layout; an absent layout keeps the width rule (docs/design/list-layout.md).
 */
export interface PiWebListTilesConfig {
    phone?: ListTilesPerRow;
    desktop?: ListTilesPerRow;
}
/** One theme choice, as a browser keeps it locally: a qualified theme id and whether it follows the system. */
export interface PiWebSharedThemeConfig {
    themeId: `${string}:${string}`;
    auto: boolean;
}
export interface PiWebConfigValues {
    host?: string;
    port?: number;
    allowedHosts?: string[] | true;
    shortcuts?: PiWebShortcutConfig;
    plugins?: PiWebPluginConfigMap;
    /** External filesystem roots PI WEB may expose outside a workspace. */
    pathAccess?: PiWebPathAccessConfig;
    /** Workspace-relative defaults for manual file uploads. */
    uploads?: PiWebUploadsConfig;
    /** Maximum accepted HTTP request body size in bytes (uploads/attachments). */
    maxUploadBytes?: number;
    /** What the web and session daemon logs record, and how much of them stays on disk. */
    logging?: PiWebLoggingConfig;
    /**
     * The command that updates this machine's PI WEB and restarts it, run by the
     * Updates page's Update button. Wins over the services' PI_WEB_UPDATE_COMMAND
     * and over the command PI WEB derives from the install method; empty is none.
     */
    updateCommand?: string;
    /**
     * Update this machine's PI WEB in the background when a release appears, without asking. Off
     * unless set. The session daemon is not restarted by it: running sessions go on, on the old
     * daemon, until the reader restarts it.
     */
    autoUpdate?: boolean;
    /**
     * Update this machine's pi packages (extensions) in the background too, when a newer version is
     * known. Off unless set, and separate from `autoUpdate`: an extension can break a session, so the
     * two are switched on apart.
     */
    autoUpdatePackages?: boolean;
    /**
     * How new versions reach this machine: Quiet, Ask or Auto for PI WEB and for its extensions
     * (`src/shared/updateModes.ts`). A subject set here wins over `autoUpdate` and `autoUpdatePackages`.
     */
    updates?: Partial<PiWebUpdateModes>;
    /** Tiles per row in the Navigate lists, per layout; see PiWebListTilesConfig. */
    listTiles?: PiWebListTilesConfig;
    /**
     * The theme every browser of this PI WEB shares (owner, 2026-10-16); absent, each browser keeps
     * its own. Written only through `PUT /api/config/theme`, so a general config save keeps it.
     */
    theme?: PiWebSharedThemeConfig;
    /**
     * When true, PI WEB appends environment facts to session system prompts:
     * the pi-web session nesting every session runs in, plus container facts in
     * Docker deployments. On by default.
     */
    environmentFacts?: boolean;
    /**
     * When true, every session loads pi's built-in extensions (codemode, tool search, MCP) as the
     * pi CLI does; their tools stay off until pi's `defaultTools` setting turns them on. On by default.
     */
    piBuiltInExtensions?: boolean;
    /**
     * How long an extension dialog may wait for an answer before the daemon
     * auto-cancels it, in milliseconds. Applies only when the extension set no
     * `timeout` of its own (the sooner of the two wins); `0` waits forever.
     * Tuning knob only — extension dialogs are always enabled.
     */
    extensionDialogsTimeoutMs?: number;
    /** Deprecated agent-configuration keys, still honored as aliases during the deprecation window and detected for the deprecation warning (see PiWebAgentConfig). */
    agent?: PiWebAgentConfig;
}
/**
 * `level`: `errors` records failed (5xx) and slow requests, `requests` every request, `debug`
 * every request and debug messages. `maxFileMb` and `keepFiles`: a log file larger than
 * `maxFileMb` is moved to `<name>.1` and started again; `keepFiles` older copies are kept.
 */
export interface PiWebLoggingConfig {
    level?: "errors" | "requests" | "debug";
    maxFileMb?: number;
    keepFiles?: number;
}
export type PiWebPluginScope = "bundled" | "local" | "user" | "project";
export declare const PI_WEB_PLUGIN_LIFECYCLE_VERSION = 1;
export type PiWebPluginServerState = "active" | "failed" | "incompatible" | "disabled" | "missing" | "unknown";
export type PiWebPluginLifecyclePhase = "import" | "activate" | "validate" | "start" | "health" | "stop";
export type PiWebPluginHealthStatus = "healthy" | "degraded" | "unhealthy";
export type PiWebPluginRuntimeStatus = "available" | "unavailable" | "incompatible";
export type PiWebPluginSafeStart = "bundled-only" | "none";
export interface PiWebPluginServerInfo {
    state: PiWebPluginServerState;
    desiredRevision?: string;
    activeRevision?: string;
    phase?: PiWebPluginLifecyclePhase;
    message?: string;
    health?: {
        status: PiWebPluginHealthStatus;
        message?: string;
    };
    staleRevision: boolean;
    restartRequired: boolean;
    /** Exact offline command; plugin ids are restricted to shell-safe bare ids. */
    disableCommand: string;
}
/** One model granted to a plugin and what the plugin spent on it since the session daemon started. */
export interface PiWebPluginModelUse {
    /** `provider/model-id`, as granted. */
    model: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    /** The sum of the costs providers reported; a call whose provider reported none is counted in `unpricedCalls` instead. */
    reportedCostUsd: number;
    unpricedCalls: number;
}
export interface PiWebPluginInfo {
    id: string;
    /** Browser module URL for the currently discovered package, if any. */
    module?: string;
    source: string;
    scope: PiWebPluginScope;
    machineSpecific: boolean;
    /** The extension commands the package declares it runs in the session on screen; absent when it declares none. */
    sessionCommands?: string[];
    /** Desired config state; the active server snapshot may intentionally differ. */
    enabled: boolean;
    /** False when only the still-active sessiond snapshot knows this plugin. */
    discovered: boolean;
    /** A duplicate id was diagnosed in either the desired or active catalog. */
    conflict: boolean;
    server?: PiWebPluginServerInfo;
    /** The plugin's granted models and their use, as the session daemon counts it; absent when it has no grant or the daemon predates grants. */
    models?: PiWebPluginModelUse[];
}
export interface PiWebPluginDiagnostic {
    kind: "conflict" | "discovery";
    snapshot: "desired" | "active";
    source: string;
    message: string;
    pluginId?: string;
}
export interface PiWebPluginRecoveryCommands {
    showSafeStart: string;
    bundledOnly: string;
    noServerPlugins: string;
    clearSafeStart: string;
}
export interface PiWebPluginRuntimeInfo {
    status: PiWebPluginRuntimeStatus;
    /** Safe-start level active in either process; absence means no process is in recovery. */
    safeStart?: PiWebPluginSafeStart;
    /** Current offline recovery config, including explicit `off` when known. */
    desiredSafeStart?: PiWebPluginSafeStart | "off";
    restartRequired: boolean;
    message?: string;
    recovery: PiWebPluginRecoveryCommands;
}
export interface PiWebPluginsResponse {
    lifecycleVersion: typeof PI_WEB_PLUGIN_LIFECYCLE_VERSION;
    plugins: PiWebPluginInfo[];
    diagnostics: PiWebPluginDiagnostic[];
    serverRuntime: PiWebPluginRuntimeInfo;
}
export type PiPackageScope = "user" | "project";
export interface PiPackageInfo {
    source: string;
    scope: PiPackageScope;
    filtered: boolean;
    installedPath?: string;
}
export interface PiPackagesResponse {
    packages: PiPackageInfo[];
}
export interface PiPackageInstallRequest {
    source: string;
}
export interface PiPackageRemoveRequest {
    source: string;
    /** Optional known scope from a listed package; not an install-location picker. */
    scope?: PiPackageScope;
}
export interface PiPackageUpdateRequest {
    /** Omit to update all configured Pi packages. */
    source?: string;
}
export type PiPackageMutationAction = "install" | "remove" | "update";
export interface PiPackageMutationResponse extends PiPackagesResponse {
    action: PiPackageMutationAction;
    source?: string;
    scope?: PiPackageScope;
    removed?: boolean;
}
export interface PiWebConfigEnvOverrides {
    host: boolean;
    port: boolean;
    allowedHosts: boolean;
}
export interface PiWebConfigResponse {
    path: string;
    exists: boolean;
    config: PiWebConfigValues;
    effectiveConfig: PiWebConfigValues;
    envOverrides: PiWebConfigEnvOverrides;
    /** Advertised only by the target that implements private settings preservation and explicit updates. */
    serverSettingsProtocol?: 1;
    /** Which plugins hold a `serverSettings` block (an empty block counts); presence only, never validity or a value. */
    serverSettingsConfigured?: Record<string, boolean>;
}
export interface Project {
    id: string;
    name: string;
    path: string;
    createdAt: string;
    /** The project's folder is certainly gone, as the project list read it (`projectFolderPresence.ts`). */
    folderMissing?: true;
}
export interface WorkspaceEffectiveConfig {
    readonly uploads?: Readonly<PiWebUploadsConfig>;
}
/** Host-only removal state carried by PI WEB's browser/sessiond protocol. */
export interface WorkspaceRemovalHostState extends WorkspaceRemovalPresentation {
    /** Opaque token binding a removal confirmation to this exact owner snapshot. */
    readonly precondition: string;
}
/** The agent's `defaultProjectTrust` setting: the trust a folder without a saved decision gets. */
export type ProjectTrustDefault = "always" | "ask" | "never";
export declare const PROJECT_TRUST_DEFAULTS: readonly ProjectTrustDefault[];
/**
 * Per-project Pi trust state for a workspace path, as stored in the agent
 * directory's `trust.json` (shared with the Pi CLI).
 */
export interface WorkspaceTrustResponse {
    /** The workspace path the decision is keyed on. */
    path: string;
    /** Raw stored decision: `true`/`false` for an explicit entry, `null` when unset. */
    decision: boolean | null;
    /** Effective trust the toggle reflects: the stored decision, else `defaultProjectTrust === "always"`. */
    trusted: boolean;
    /** The machine's `defaultProjectTrust`; absent from a machine that does not report it. */
    defaultTrust?: ProjectTrustDefault;
}
export interface WorkspaceRemovalRequest {
    precondition: string;
}
export type WorkspaceProviderResolutionStatus = "provider" | "folder" | "degraded";
export type WorkspaceProviderTier = "primary" | "fallback";
export type WorkspaceProviderDiagnosticCode = "probe-failed" | "claim-conflict" | "list-failed";
export interface WorkspaceProviderDiagnostic {
    readonly code: WorkspaceProviderDiagnosticCode;
    readonly message: string;
    readonly tier: WorkspaceProviderTier;
    readonly pluginId?: string;
    readonly pluginIds?: readonly string[];
}
/** Provider-neutral result of resolving one project's current workspace owner. */
export interface WorkspaceProviderResolution {
    readonly status: WorkspaceProviderResolutionStatus;
    readonly projectId: string;
    readonly ownerPluginId?: string;
    readonly workspaces: readonly Workspace[];
    readonly diagnostics: readonly WorkspaceProviderDiagnostic[];
}
/** Host-resolved workspace snapshot. */
export interface Workspace {
    readonly id: string;
    readonly projectId: string;
    readonly path: string;
    readonly label: string;
    readonly isMain: boolean;
    /** True when the workspace's folder is gone: the listing stamped it, and
     * sessions or terminals can never start inside it. */
    readonly cwdMissing?: boolean;
    readonly provider?: WorkspaceProviderMetadata;
    readonly removal?: WorkspaceRemovalHostState;
    /** Workspace-effective project/global settings needed by workspace UI features. Always present on current server workspace responses. */
    readonly effectiveConfig: WorkspaceEffectiveConfig;
}
/** Workspace as listed by the workspace authority, before the browser route layer attaches the wire-required effectiveConfig. */
export type WorkspaceListing = Omit<Workspace, "effectiveConfig">;
/** Provider resolution as served by the sessiond workspace authority; the browser route layer attaches effectiveConfig to every workspace before responding. */
export type WorkspaceProviderAuthorityResolution = Omit<WorkspaceProviderResolution, "workspaces"> & {
    workspaces: readonly WorkspaceListing[];
};
export interface SessionRef {
    id: string;
    cwd: string;
}
export declare const SESSION_UNREAD_LIMIT = 1000;
export declare const SESSION_UNREAD_SESSION_ID_MAX_LENGTH = 512;
export declare const SESSION_UNREAD_CWD_MAX_LENGTH: number;
export declare const SESSION_UNREAD_CATALOG_ID_MAX_LENGTH = 512;
export declare const SESSION_UNREAD_COMPLETED_AT_MAX_LENGTH = 64;
/** The code a daemon answers with for a session it does not have (object model §1.6). */
export declare const SESSION_NOT_FOUND_CODE = "session-not-found";
/**
 * The code a daemon answers a join-only create with when it holds no creation for that directory and startup token:
 * none running and none remembered (a restart dropped it, or it ended more than a day ago). Nothing was allocated.
 */
export declare const CREATION_UNKNOWN_CODE = "creation-unknown";
/** The code the web and the daemon answer with for a route they do not have: the machine is older than the page (B16). */
export declare const ROUTE_MISSING_CODE = "route-missing";
/**
 * The code the access gate refuses with. Reaching a page, it always means the page's own origin wants a
 * sign-in: a gateway never passes a remote's refusal through (`MACHINE_ACCESS_TOKEN_REFUSED_CODE`).
 */
export declare const ACCESS_REQUIRED_CODE = "access-required";
/**
 * The code an access gate up to 2.202611.10 answers with while it refuses token guesses from an
 * address. This PI WEB no longer limits attempts; a gateway still reads the code from an older remote.
 */
export declare const ACCESS_THROTTLED_CODE = "access-throttled";
/**
 * A gateway's code for a remote machine whose access gate refused the token this server holds for it:
 * a 401 `access-required`, or a 429 `access-throttled` after too many wrong tokens from this server.
 */
export declare const MACHINE_ACCESS_TOKEN_REFUSED_CODE = "machine-access-token-refused";
/** The code the project-folder listing answers with for a new folder name the machine cannot use. */
export declare const PROJECT_FOLDER_NAME_REFUSED_CODE = "folder-name-refused";
/**
 * What a failed answer says about the link (B16), in the `transport` field of its error body: the
 * web process found nothing listening where its session daemon should be (the daemon is restarting,
 * or gone), or the gateway could not reach a remote machine. Either heals by itself and the page
 * words it as such. The field is set from the errno or the gateway's own failure, never from words;
 * a failure it does not name keeps its own words and its reader's lifetime.
 */
export declare const TRANSPORT_FAILURES: readonly ["daemon-not-listening", "machine-unreachable"];
export type TransportFailure = (typeof TRANSPORT_FAILURES)[number];
export type { WorkspaceFileRefusal } from "./pluginApiTypes.js";
export declare const WORKSPACE_FILE_REFUSALS: readonly WorkspaceFileRefusal[];
/** The refusal a rejected workspace file call carries, or undefined for any other failure. */
export declare function workspaceFileRefusalOf(error: unknown): WorkspaceFileRefusal | undefined;
/**
 * Why a folder cannot become a project, as the code of the 400 the add route answers (B16): the
 * page words it from the code, where it used to search the error text for ENOENT and EACCES.
 */
export type ProjectFolderRefusal = "folder-missing" | "not-a-folder" | "folder-unreadable" | "folder-not-created";
export declare const PROJECT_FOLDER_REFUSALS: readonly ProjectFolderRefusal[];
export interface SessionUnreadSummary {
    sessionId: string;
    cwd: string;
    /** Monotonic within a catalog and never greater than its containing revision. */
    completionOrder: number;
    completedAt: string;
}
export interface SessionUnreadCatalogSnapshot {
    /** Stable for one persisted catalog epoch; changes when unread state is reset. */
    catalogId: string;
    /** Monotonic catalog mutation revision; at least every contained completion order. */
    catalogRevision: number;
    /** Bounded by `SESSION_UNREAD_LIMIT` and ordered newest completion first. */
    sessions: SessionUnreadSummary[];
}
/**
 * The answer to a listing refresh that echoed back a stored revision:
 * either the payload with its current revision, or a cheap verdict that
 * nothing changed and the reader's rows already are the truth.
 */
export type SessionsRevisionResponse = {
    revision: string;
    unchanged: true;
} | {
    revision: string;
    unchanged?: false;
    sessions: SessionInfo[];
};
/**
 * What the daemon did with an acknowledgement.
 *
 * The snapshot alone cannot say: a refused acknowledgement and an accepted one
 * both answer with the current catalog, so a browser that removed the row
 * optimistically could not tell that the row was coming back. Saying which it
 * was lets the reader be told, instead of being left tapping.
 */
export type SessionUnreadAcknowledgeOutcomeValue = "acknowledged" | "superseded" | "stale-epoch";
export interface SessionUnreadAcknowledgeResponse extends SessionUnreadCatalogSnapshot {
    /** Absent from hosts predating this field, which is read as "acknowledged". */
    outcome?: SessionUnreadAcknowledgeOutcomeValue;
}
/**
 * Status of every session the daemon currently holds open, used to hydrate a
 * freshly loaded or freshly reconnected browser.
 *
 * Live status is otherwise delivered only as `status.update` broadcasts, so a
 * browser that arrives mid-stream shows no work indicator for an already-busy
 * session until its next publish. A session missing from `statuses` is not
 * loaded by this daemon, which means its work state is *unknown* rather than
 * idle — a session running under another host reports to nobody here.
 */
export interface SessionStatusCatalogSnapshot {
    statuses: SessionStatus[];
    generatedAt: string;
    /**
     * Identity of the daemon process that produced this catalog, the same id the
     * notifications catalog publishes as `daemonInstanceId`: one id per daemon
     * process, so a changed id means the daemon itself was replaced. Session ids
     * are that process's runtime handles, so a browser reconciling its status
     * indicators against the catalog must know which instance is speaking -
     * entries left behind by an earlier instance describe sessions the current
     * one may not hold. Absent from a daemon that predates the field.
     */
    daemonInstanceId?: string;
}
export interface SessionUnreadAcknowledgeRequest {
    cwd: string;
    /** The catalog epoch in which `throughCompletionOrder` was observed. */
    catalogId: string;
    throughCompletionOrder: number;
}
/** Authoritative delta for one session in the daemon-owned unread catalog. */
export interface SessionUnreadEvent {
    type: "sessions.unread";
    catalogId: string;
    /** At least `unread.completionOrder` when carrying an unread summary. */
    catalogRevision: number;
    sessionId: string;
    cwd: string;
    unread: SessionUnreadSummary | null;
}
export declare const SESSION_NOTIFICATION_LIMIT = 100;
export declare const SESSION_NOTIFICATION_MESSAGE_BYTES: number;
export type SessionNotificationSeverity = "info" | "warning" | "error";
export interface SessionNotification {
    id: string;
    message: string;
    truncated: boolean;
    severity: SessionNotificationSeverity;
    receivedAt: string;
    order: number;
    /**
     * Present on a notification filed from a warning that has a server-side
     * off-switch (today: the Anthropic billing notice). Opaque passthrough: the
     * browser hands it back through warnings/dismiss so dismissing the record
     * also silences the warning, instead of it re-filing on the next restart.
     */
    warningDismiss?: {
        id: string;
    };
}
export interface SessionNotificationSummary {
    sessionId: string;
    cwd: string;
    inboxRevision: number;
    retainedCount: number;
    discardedCount: number;
    highestSeverity?: SessionNotificationSeverity;
}
export interface SessionNotificationDismissThrough {
    order: number;
    overflowWatermark: number;
}
export interface SessionNotificationInboxSnapshot {
    daemonInstanceId: string;
    catalogRevision: number;
    summary: SessionNotificationSummary;
    notifications: SessionNotification[];
    dismissThrough: SessionNotificationDismissThrough;
}
/**
 * What the daemon did with a dismissal.
 *
 * The snapshot alone cannot say, for the same reason an acknowledgement could
 * not: a refused dismissal and an accepted one both answer with the current
 * inbox, so a browser that removed the row optimistically could not tell the
 * row was coming back. "stale-instance" means the daemon restarted since the
 * range was read, not that the request was wrong.
 */
export type SessionNotificationDismissOutcomeValue = "dismissed" | "stale-instance";
export interface SessionNotificationDismissResponse extends SessionNotificationInboxSnapshot {
    /** Absent from hosts predating this field, which is read as "dismissed". */
    outcome?: SessionNotificationDismissOutcomeValue;
}
export interface SessionNotificationCatalogSnapshot {
    daemonInstanceId: string;
    catalogRevision: number;
    sessions: SessionNotificationSummary[];
}
export interface SessionNotificationDismissRequest {
    cwd: string;
    daemonInstanceId: string;
    notificationId: string;
}
export interface SessionNotificationDismissAllRequest {
    cwd: string;
    daemonInstanceId: string;
    throughOrder: number;
    throughOverflowWatermark: number;
}
export type SessionNotificationClearReason = "runtime-close" | "archive" | "delete" | "restore" | "archive-reconcile" | "replacement" | "initialization-failed" | "service-dispose";
export type SessionNotificationInboxDelta = {
    kind: "added";
    notification: SessionNotification;
    evictedNotificationId?: string;
} | {
    kind: "dismissed";
    notificationIds: string[];
} | {
    kind: "cleared";
    reason: SessionNotificationClearReason;
} | {
    kind: "resync";
};
export interface SessionNotificationInboxEvent {
    type: "notifications.inbox";
    daemonInstanceId: string;
    catalogRevision: number;
    summary: SessionNotificationSummary;
    dismissThrough: SessionNotificationDismissThrough;
    delta: SessionNotificationInboxDelta;
}
export interface SessionNotificationSummaryEvent {
    type: "notifications.summary";
    daemonInstanceId: string;
    catalogRevision: number;
    summary: SessionNotificationSummary;
}
export interface SessionInfo extends SessionRef {
    path: string;
    /** True when the server has verified a backing session file exists; false when known transient. */
    persisted?: boolean;
    name?: string;
    created: string;
    modified: string;
    messageCount: number;
    firstMessage: string;
    parentSessionPath?: string;
    archived?: boolean;
    archivedAt?: string;
    /** The stored working directory is gone: the row renders as unopenable. */
    cwdMissing?: boolean;
    /**
     * This browser lists no project whose folder holds this session: it shows in Archived with
     * "Project removed" (owner, 2026-11-23) and opens like any other, since its folder exists. The
     * daemon does not know the page's projects, so only the page stamps this.
     */
    projectMissing?: boolean;
}
export interface ArchiveSessionsResponse {
    archived: true;
    sessionIds?: string[];
    archivedCount?: number;
    skippedAlreadyArchivedCount?: number;
}
export interface SessionBulkMutationRef {
    id: string;
    cwd: string;
}
export interface SessionBulkMutationRequest {
    sessions: SessionBulkMutationRef[];
}
export interface SessionBulkFailure {
    sessionId: string;
    error: string;
}
export interface SessionBulkArchiveResponse {
    archived: true;
    archivedSessionIds: string[];
    failures: SessionBulkFailure[];
    generatedAt: string;
}
export interface SessionBulkDeleteArchivedResponse {
    deleted: true;
    deletedSessionIds: string[];
    failures: SessionBulkFailure[];
    generatedAt: string;
}
export interface SessionCleanupRequest {
    /** Archive non-archived sessions whose modified time is older than this many days. Omit/null to disable. */
    archiveIdleDays?: number | null;
    /** Also archive every non-archived session whose folder no longer exists. */
    archiveMissingFolder?: boolean;
    /** Permanently delete archived sessions whose archivedAt time is older than this many days. Omit/null to disable. */
    deleteArchivedDays?: number | null;
    /** Stored cwd paths selected from a preview. Omit/null to include all discovered project/workspace paths. */
    projectCwds?: string[] | null;
}
export interface SessionCleanupThresholds {
    archiveIdleDays?: number;
    deleteArchivedDays?: number;
    /** Archive every non-archived session whose folder no longer exists. */
    archiveMissingFolder?: boolean;
}
export interface SessionCleanupProjectSummary {
    cwd: string;
    archiveCount: number;
    deleteCount: number;
}
export interface SessionCleanupTotals {
    archiveCount: number;
    deleteCount: number;
}
export interface SessionCleanupPreviewResponse {
    generatedAt: string;
    thresholds: SessionCleanupThresholds;
    projects: SessionCleanupProjectSummary[];
    totals: SessionCleanupTotals;
    skippedBusySessionIds?: string[];
}
export interface SessionCleanupExecuteResponse extends SessionCleanupPreviewResponse {
    archivedSessionIds: string[];
    deletedSessionIds: string[];
}
/** A tool executing now, with what it was called with. */
export interface RunningTool {
    id: string;
    name: string;
    target?: string;
}
/**
 * What the session's agent is doing right now (B25, state-diagram D3 "The status
 * line narrates"), from one reducer over pi's event pairs. A step ends when its
 * pair closes; nothing keeps one alive.
 */
export type SessionStep = {
    kind: "idle";
} | {
    kind: "waiting";
} | {
    kind: "thinking";
} | {
    kind: "writing";
} | {
    kind: "preparing";
    tool?: string;
} | {
    kind: "running";
    tools: RunningTool[];
} | {
    kind: "retrying";
    attempt: number;
    maxAttempts: number;
    reason: string;
} | {
    kind: "compacting";
} | {
    kind: "bash";
    command: string;
};
export interface SessionActivity {
    sessionId: string;
    phase: "active" | "idle" | "error";
    label: string;
    detail?: string;
    at: string;
    /** The step the agent is in, from a daemon that publishes it; `label` and `detail` are words derived for older readers. */
    step?: SessionStep;
    /** When the step began. */
    stepSince?: string;
    /**
     * Set only on the startup window's own reports. A startup phase is genuinely
     * in progress, so it is published as `active` and rendered like any other
     * activity, but *starting* a session is not *working* in it: there is nothing
     * to stop, nothing that blocks reloading from disk, and no workspace-level
     * work to report. `isSessionActive()` reads this to keep the two apart.
     */
    startup?: boolean;
}
export interface QueuedSessionMessage {
    kind: "steer" | "followUp";
    text: string;
    /**
     * Id minted by the browser that sent the prompt. It correlates a queued entry
     * with the transcript bubble the sender already sees, so the sender can show
     * a delivery mark on that bubble instead of listing the same text a second
     * time under "Queued messages". Absent for prompts sent before this field
     * existed, by another client, or by a non-browser caller.
     */
    clientMessageId?: string;
    /**
     * How many images the message carries. A device handed the message back (Stop, Clear queue,
     * Take back) without its own copy of them can say so instead of returning the words as if
     * that were all. Absent when the daemon does not know: one from before this field existed, or
     * an entry an extension put in pi's queue directly.
     */
    imageCount?: number;
    /**
     * A queued command a device sent (a skill, an extension command): the id of that
     * device's command row. The device shows the command as that row, not again as a queued message.
     */
    commandClientMessageId?: string;
}
/** Length bound for extension-dialog ids. */
export declare const EXTENSION_DIALOG_ID_MAX_LENGTH = 128;
/**
 * Payload bound for an input dialog's placeholder. A dialog is never refused for its content
 * (owner, 2026-10-04: show everything, as pi's terminal does); past a bound the daemon cuts the
 * text and says how much is missing.
 */
export declare const EXTENSION_DIALOG_TEXT_MAX_LENGTH = 1000;
/**
 * Payload bound for the prose a dialog presents: its title and message. The card splits the first
 * line into the heading and scrolls the rest, so long prose is shown; the bound only keeps one
 * dialog from swelling every status read while it is open, and matches a declared screen's
 * detail. Options have no bound: cutting one would change the answer the extension receives.
 */
export declare const EXTENSION_DIALOG_PROSE_MAX_LENGTH = 32000;
/**
 * Longest detail a question on a declared extension screen may carry. An extension's
 * draft can put its whole proposal in one detail; at the
 * 8000-character prose bound a large draft was refused and drew the terminal frame
 * the declaration exists to replace. The detail rides the status payload only while
 * the dialog is open.
 */
export declare const EXTENSION_SCREEN_DETAIL_MAX_LENGTH = 32000;
/**
 * @deprecated No longer enforced: a select dialog shows every option it is given (owner, 2026-10-04).
 * @public Kept for plugins that import it.
 */
export declare const EXTENSION_DIALOG_OPTION_LIMIT = 24;
/** Length bound for the text a user types into an `input` dialog. */
export declare const EXTENSION_DIALOG_INPUT_MAX_LENGTH = 4000;
/**
 * Length bound for an `editor` dialog's text, both the text it opens with and the text sent back.
 * The opening text rides every status read while the dialog is open, as a dialog's prose does, so
 * it shares the prose bound; past it the daemon keeps the start and the card says how much it cut,
 * outside the text, so the cut never becomes part of the answer.
 */
export declare const EXTENSION_DIALOG_EDITOR_MAX_LENGTH = 32000;
/** How an extension's `setEditorText` / `pasteToEditor` writes a session's composer. */
export type ExtensionEditorTextMode = "set" | "paste";
/** Where an extension widget sits: pi's `WidgetPlacement`, or pi's header and footer (`setHeader`, `setFooter`). */
export type ExtensionWidgetPlacement = "aboveEditor" | "belowEditor" | "header" | "footer";
/**
 * One `setWidget` block (extension-keys-in-go-to.md). `lines` is empty once the extension
 * cleared it: the extension's key stays until the session's extensions reload.
 */
export interface ExtensionWidgetStanding {
    key: string;
    placement: ExtensionWidgetPlacement;
    lines: string[];
    /**
     * The extension that set it, read off the call: `id` is stable for its package, `title` is the
     * name its package gives itself (`piWeb.title`, else its name), and `surface` is the declared
     * surface it backs, when a plugin's page fronts it. Absent when the call could not be matched.
     */
    extension?: {
        id: string;
        title: string;
        surface?: string;
    };
}
/** An extension's `registerShortcut`, as a session offers it (pi-insertion-points.md slice 4). */
export interface ExtensionShortcutInfo {
    /** pi's key id, such as `ctrl+shift+p`. */
    key: string;
    description?: string;
    /** The extension that registered it, by its package or file name. */
    extension: string;
}
/** One suggestion of a session's extension autocomplete providers: pi's `AutocompleteItem` (pi-insertion-points.md slice 6). */
export interface ExtensionCompletionItem {
    value: string;
    label: string;
    description?: string;
}
/**
 * What a session's extension autocomplete providers suggest at the cursor. No items covers every case
 * the composer treats alike, by showing its own completions: nothing suggested, a newer ask, an answer
 * later than 2 s, a provider that failed, and a session without a running runtime.
 */
export interface ExtensionCompletionSuggestions {
    /** The text before the cursor the items would replace, as the provider counts it. */
    prefix: string;
    items: ExtensionCompletionItem[];
}
/** A completion applied by the session's providers: the composer's whole text and its cursor offset. */
export interface ExtensionCompletionApplied {
    text: string;
    cursor: number;
}
/**
 * What a session's extensions left standing through `ctx.ui` (extension-ui-counterpart.md):
 * footer statuses, widgets, the working row's words, mark and visibility, the hidden-thinking label and the
 * tab title. Absent when nothing stands, and from a daemon that
 * predates the field. Every field is the extension's; PI WEB's own default applies when absent.
 */
export interface ExtensionUiStanding {
    /** `setStatus` values, sorted by key as pi's footer sorts them; never empty when present. */
    statuses?: {
        key: string;
        text: string;
    }[];
    /** `setWidget` blocks, each with the extension that set it; drawn as that extension's page in Go to. */
    widgets?: ExtensionWidgetStanding[];
    workingMessage?: string;
    workingHidden?: true;
    /** `[]`: no mark; otherwise the first frame stands as the mark. */
    workingFrames?: string[];
    hiddenThinkingLabel?: string;
    title?: string;
    /** Present while the session's extensions stack an autocomplete provider; the characters it also triggers on. */
    completion?: {
        triggerCharacters: string[];
    };
    /** The session's extensions expanded tool output (pi's `setToolsExpanded`): its tool cards open their output. */
    toolsExpanded?: true;
    /** The session's extensions listen for terminal input (pi's `onTerminalInput`): the page passes them Esc. */
    terminalInput?: true;
}
/** The level of an extension's `ctx.ui.notify`, as pi's terminal draws it. */
export type ExtensionNoticeLevel = "info" | "warning" | "error";
/** The keys a page passes to the session's terminal input listeners (owner, 2026-10-10: Esc only). */
export type ExtensionTerminalKey = "escape";
/** Which extension UI dialog primitive a pending dialog belongs to. */
export type ExtensionDialogKind = "confirm" | "select" | "input" | "editor" | "custom";
/**
 * How many lines of a `custom` screen are kept.
 *
 * A TUI component renders to lines and the browser shows them in a modal; the
 * whole screen rides the status payload inside `pendingDialogs`, so it is bounded
 * the way every other status string is.
 */
export declare const EXTENSION_DIALOG_SCREEN_MAX_LINES = 200;
/** How many styled runs one line of a `custom` screen keeps; the rest of the line is cut. */
export declare const EXTENSION_DIALOG_SCREEN_MAX_SPANS = 64;
/** The columns a drawn screen is drawn at until a card asks for its own width. */
export declare const EXTENSION_DIALOG_SCREEN_DEFAULT_WIDTH = 56;
/** The fewest columns a card may ask a drawn screen to be drawn at. */
export declare const EXTENSION_DIALOG_SCREEN_MIN_WIDTH = 20;
/** The most columns a card may ask a drawn screen to be drawn at. */
export declare const EXTENSION_DIALOG_SCREEN_MAX_WIDTH = 160;
/** A forwarded keypress is a name ("escape", "ctrl+c") or one character. */
export declare const EXTENSION_DIALOG_KEY_MAX_LENGTH = 32;
/**
 * The value a user gave in an extension dialog: a boolean for `confirm`, the
 * chosen option for `select`, the typed text for `input` and `editor`, the values of a
 * `custom` screen declared as an interactive card. Absent when the dialog closed without
 * an answer.
 */
export type ExtensionDialogAnswer = boolean | string | CardSubmission;
/**
 * Why a dialog stopped being open. `"answered"` carries an
 * {@link ExtensionDialogAnswer}; every other reason is a close without one.
 */
export type ExtensionDialogCloseReason = "answered" | "cancelled" | "timeout" | "aborted" | "session-ended";
/**
 * One open extension dialog of a session, opened by `ctx.ui.confirm()`,
 * `ctx.ui.select()`, or `ctx.ui.input()`. Daemon-owned and reported in
 * {@link SessionStatus.pendingDialogs}, so a reconnecting or reloading browser
 * rehydrates it without depending on having seen the `dialog.opened` event.
 *
 * Unlike asks, several dialogs may be open per session at once: each dialog is
 * an independent blocking wait inside extension code, so opening never
 * supersedes an existing one.
 */
export type ExtensionDialogScreen = InteractiveCard;
/**
 * A run of a drawn screen's text with the look the extension gave it: the pi theme roles it
 * drew the text with (`theme.fg("accent", ...)`, `theme.bg("selectedBg", ...)`) and the
 * emphasis it asked for. The roles are pi's names; the browser picks its own colors for them.
 */
export interface ScreenSpan {
    text: string;
    fg?: string;
    bg?: string;
    bold?: true;
    dim?: true;
    italic?: true;
    underline?: true;
    inverse?: true;
    strike?: true;
}
/** One drawn line as runs, without the box drawing at its edges; `frame` when the line was nothing but box drawing. */
export interface ScreenLine {
    spans: ScreenSpan[];
    frame?: true;
}
export interface PendingExtensionDialog {
    dialogId: string;
    kind: ExtensionDialogKind;
    title: string;
    /** Supporting line of a `confirm` dialog. */
    message?: string;
    /** Offered choices of a `select` dialog. */
    options?: string[];
    /** Placeholder text of an `input` dialog. */
    placeholder?: string;
    /** The text an `editor` dialog opens with (pi's `ctx.ui.editor(title, prefill)`). */
    prefill?: string;
    /**
     * How many characters at the end of an `editor` dialog's opening text the daemon cut to keep
     * it within {@link EXTENSION_DIALOG_EDITOR_MAX_LENGTH}. Absent when nothing was cut.
     */
    prefillCut?: number;
    /**
     * The rendered screen of a `custom` dialog: what the extension's TUI component
     * drew, at the width the daemon asked it to draw for. Plain text: the daemon strips
     * the escapes of the styled theme it hands the component; {@link styledLines} keeps them as runs.
     */
    lines?: string[];
    /**
     * The same lines of a `custom` screen, one for one, as runs that keep the look the extension
     * drew them with and with the component's box drawing marked. A browser that has them draws
     * these; one that predates them draws {@link lines}.
     */
    styledLines?: ScreenLine[];
    /** Which of {@link lines} the component's own cursor is on, when the screen shows a cursor. */
    selectedLine?: number;
    /**
     * The columns the screen is drawn at: the width the card that last asked for one measured, else
     * the default. A card that measures another width asks again when it opens, resizes or is used.
     */
    screenWidth?: number;
    /**
     * What the extension declared this screen to be, for the browser to draw natively.
     *
     * `ctx.ui.custom(factory, { web: { kind: "card", fields } })` makes the screen an
     * interactive card: the daemon never mounts the terminal component, so the reader sees
     * one native card instead of a terminal dump, and `custom()` resolves with the
     * {@link CardSubmission}. Absent for an extension that only draws.
     */
    screen?: ExtensionDialogScreen;
    askedAt: string;
    /**
     * When the dialog auto-cancels, as ISO: the sooner of the extension's own
     * `timeout` and the daemon's `extensionDialogsTimeoutMs` default. Absent
     * when the dialog waits forever.
     */
    timeoutAt?: string;
    /** Opened while a run was in flight, so `agent_end` settles it as `"aborted"`. */
    runScoped: boolean;
}
/**
 * The complete result of a closed extension dialog. Unlike an ask outcome it
 * stays small — the dialog itself is not embedded, because a settled card is a
 * browser-local record that stays until the user dismisses it; reloads
 * rehydrate open dialogs from {@link SessionStatus.pendingDialogs} alone.
 */
export interface ExtensionDialogOutcome {
    dialogId: string;
    reason: ExtensionDialogCloseReason;
    /** Present only when `reason` is `"answered"`. */
    answer?: ExtensionDialogAnswer;
    askedAt: string;
    closedAt: string;
}
/**
 * Browser request to answer an open extension dialog with the user's value.
 * `cwd` rides along as the standard session-lookup field, as on every other
 * session route; whether the value fits the dialog's kind is the store's call,
 * so an ill-fitting answer is a 400 that leaves the dialog open.
 */
export interface ExtensionDialogAnswerRequest {
    cwd?: string;
    dialogId: string;
    value: ExtensionDialogAnswer;
}
/** Browser request to dismiss an open extension dialog without an answer. */
export interface ExtensionDialogCancelRequest {
    cwd?: string;
    dialogId: string;
}
/**
 * Result of the browser answering or cancelling an extension dialog. `"stale"`
 * is an ordinary lost race — another browser, a timeout, or a teardown closed the dialog first — not an error.
 * The browser drops its card and trusts `sessionStatus`, which is returned in
 * both cases so closing a dialog needs no follow-up status request.
 */
export interface ExtensionDialogCloseResponse {
    result: "closed" | "stale";
    /** Present only when this call is the one that closed the dialog. */
    outcome?: ExtensionDialogOutcome;
    sessionStatus: SessionStatus;
}
/**
 * Progress of the session startup window, where the daemon is still
 * constructing the agent session and no `PiAgentSession` exists yet, so
 * `activity.update` cannot be published for it.
 *
 * `startupToken` is the creation identity a create request supplied, echoed back so a
 * browser row still waiting for a session id recognises its own construction; a
 * repeated create for the same directory under it is answered by that same construction. It never
 * becomes the session id:
 * `activity.sessionId` always carries the real id, which is how an *open* of a
 * session the browser already knows is routed instead.
 *
 * `activity.phase === "idle"` means the startup window ended with nothing left
 * to report, so a browser that substituted its own text should restore it.
 */
export interface SessionStartupProgressEvent {
    type: "session.startup";
    startupToken?: string;
    activity: SessionActivity;
}
/**
 * Where a transcript image the daemon sent by reference lives, in session terms only: a tool
 * result's under its call, one the reader sent under its session entry (r158). The browser
 * completes the address with the machine and session it is reading.
 */
export type DeferredImageRef = {
    toolCallId: string;
    index: number;
} | {
    entryId: string;
    index: number;
};
/**
 * A pi-native image attachment carried with a prompt. The wire format mirrors
 * pi's own `ImageContent` shape (`{ type: "image", data, mimeType }`) so these
 * attachments are compatible with native multimodal delivery after validation.
 */
export interface PromptImageAttachment {
    kind: "image";
    /** Supported image MIME type (image/png, image/jpeg, image/gif, or image/webp). */
    mimeType: string;
    /** Base64-encoded binary payload (no data: URL prefix). */
    data: string;
    /** Optional original filename, used for previews and folder-mode filenames. */
    name?: string;
}
/** A general file attachment that must be saved into the workspace before use. */
export interface PromptFileAttachment {
    kind: "file";
    /** Non-empty IANA MIME type (for example "application/pdf"). */
    mimeType: string;
    /** Base64-encoded binary payload (no data: URL prefix). Empty for zero-byte files. */
    data: string;
    /** Optional original filename, used for previews and folder-mode filenames. */
    name?: string;
}
export type PromptAttachment = PromptImageAttachment | PromptFileAttachment;
/**
 * How prompt attachments should be delivered to the session.
 * - "inline": send the binary to pi as native image content (multimodal input).
 * - "folder": save the file into the workspace and reference it from the prompt
 *   text so the agent reads it with its own tools.
 */
export type PromptAttachmentDelivery = "inline" | "folder";
export interface SavedPromptAttachment {
    /** Workspace-relative path the attachment was written to. */
    path: string;
    mimeType: string;
    size: number;
}
/** A session choice is recorded in its transcript. Only a remembered choice also changes preferences for later sessions. */
export type ModelChoiceScope = "session" | "remember";
export interface SessionModel {
    provider?: string;
    id?: string;
    name?: string;
    contextWindow?: number;
    reasoning?: unknown;
    /** pi's short note shown next to the model and matched by search, such as "preset" or "hf cache" (pi 1.9). */
    label?: string;
}
/**
 * One row of a session machine's full available-model catalog: the model plus
 * its membership in pi's enabled-models scope (`enabledModels` setting). Model
 * scope is selection UX for picking/cycling, never an authorization boundary.
 */
export interface SessionModelCatalogEntry {
    provider: string;
    id: string;
    name?: string;
    contextWindow?: number;
    reasoning?: unknown;
    /** pi's short note shown next to the model and matched by search, such as "preset" or "hf cache" (pi 1.9). */
    label?: string;
    /** pi's place among search matches: lower first, unset is 0 (pi 1.9). */
    rank?: number;
    enabled: boolean;
}
/**
 * The session machine's full available model catalog with per-model enabled
 * state. Enabled models come first — in the same set and order as the
 * session's pickable ("Enabled") model list — followed by the remaining
 * models in catalog order.
 */
export interface SessionModelCatalogResponse {
    models: SessionModelCatalogEntry[];
}
export type { ThinkingLevel } from "./thinkingLevels.js";
export type AuthType = "oauth" | "api_key";
export type AuthStatusSource = "stored" | "runtime" | "environment" | "fallback" | "models_json_key" | "models_json_command";
export interface AuthProviderStatus {
    configured: boolean;
    source?: AuthStatusSource;
    label?: string;
}
export interface AuthProviderOption {
    id: string;
    name: string;
    authType: AuthType;
    status: AuthProviderStatus;
    /** Present when the provider logs in through the generic AuthInteraction flow. */
    loginFlow?: "interactive";
}
export interface AuthProvidersResponse {
    providers: AuthProviderOption[];
}
export interface OAuthFlowState {
    flowId: string;
    providerId: string;
    providerName: string;
    status: "running" | "complete" | "error" | "cancelled";
    auth?: {
        url: string;
        instructions?: string;
        deviceCode?: {
            userCode: string;
            intervalSeconds?: number;
            expiresInSeconds?: number;
        };
    };
    prompt?: {
        requestId: string;
        message: string;
        placeholder?: string;
        allowEmpty?: boolean;
        promptType: "text" | "secret" | "manual_code";
    };
    select?: {
        requestId: string;
        message: string;
        options: CommandOption[];
    };
    progress: string[];
    info?: {
        message: string;
        links?: {
            url: string;
            label?: string;
        }[];
    }[];
    error?: string;
}
export interface ModelSelectionResponse {
    models: SessionModel[];
}
export interface ThinkingLevelsResponse {
    levels: string[];
}
export type SessionWarningSeverity = "info" | "warning" | "error";
/**
 * A live, runtime-scoped warning surfaced to the browser (skill/resource
 * diagnostics, extension load errors, subscription-auth billing notice, etc.).
 *
 * Warnings are recomputed whenever the runtime is (re)built inside sessiond and
 * are not persisted chat messages. `source` is an optional short origin label
 * (e.g. `"skill"`, `"extension"`, `"anthropic"`); `path` carries a related file
 * path when the warning came from a resource diagnostic.
 *
 * `dismiss` is present only when the warning has a durable, first-class
 * off-switch in the underlying `pi` agent (not a UI-only hide). Its `id` is the
 * opaque token the server maps back to that suppression; the client renders a
 * dismiss control for any warning carrying it, without knowing what it means.
 */
export interface SessionWarning {
    severity: SessionWarningSeverity;
    message: string;
    source?: string;
    path?: string;
    dismiss?: {
        id: string;
    };
}
/**
 * What a plugin-backed surface can honestly say about itself.
 *
 * "failed" is kept apart from "absent" on purpose: an extension that threw on
 * load is not one nobody installed, and calling it absent would hide a broken
 * install behind a tidy empty panel.
 */
export type PluginSurfaceState = "present" | "absent" | "failed";
/**
 * Presence per surface, by the name the server plugin that fronts it declared
 * (`agentFacts.surfaces`); the host names none. An omitted surface is unknown,
 * not absent.
 */
export type PluginSurfacePresence = Readonly<Record<string, PluginSurfaceState>>;
export interface SessionStatus {
    sessionId: string;
    /**
     * The session stream's position when a status read was computed: its seq and the epoch of
     * that seq space. A browser drops a read computed before a status frame it already applied.
     * Present on the answer to a status read, not on status frames, which carry their own stamp.
     */
    streamPosition?: {
        seq: number;
        epoch: string;
    };
    /**
     * Which plugin-backed surfaces have something behind them in this session.
     *
     * A panel for an extension nobody installed used to look exactly like an
     * installed one with nothing in it yet: both empty, neither saying why. The
     * runtime knows which extensions registered which tools, so the question is
     * "does anything provide this surface" rather than "is package X installed" -
     * a fork or a local copy provides it just as well.
     *
     * Absent from a daemon that predates the field, and from a runtime that
     * cannot answer. Absent means unknown, not absent: a surface must not be
     * hidden on no evidence.
     */
    pluginSurfaces?: PluginSurfacePresence;
    /** True when the server has verified a backing session file exists; false when known transient. */
    persisted?: boolean;
    /**
     * When the working turn began, read off the transcript (its last input
     * boundary). Present only while the session is working, and only from a
     * daemon that publishes it; a browser that joins mid-turn anchors its
     * elapsed readout here instead of clocking from when it first looked.
     */
    turnStartedAt?: string;
    /**
     * The newest non-cache-warming entry timestamp on the current branch (B28). Carried on status
     * frames so real activity moves a row without waiting for a whole-list read; warming usage is
     * still billed but does not make a conversation recent. Absent when the branch timestamp is
     * unknown or the daemon predates this field.
     */
    lastActivityAt?: string;
    model?: SessionModel;
    thinkingLevel?: string;
    isStreaming: boolean;
    isCompacting: boolean;
    isBashRunning: boolean;
    /**
     * True while a run the reader stopped is still ending. A message accepted meanwhile waits and
     * starts a new turn once the stop completes, so the status line says that instead of when the
     * stopping turn would read it. Absent when not stopping, and from a daemon that predates it.
     */
    isStopping?: boolean;
    pendingMessageCount: number;
    queuedMessages: QueuedSessionMessage[];
    /**
     * The session's latest activity with its step (B25), so a page that opens in
     * the middle of a long step can say it before the next frame. Live activity
     * frames supersede it. Absent before the session published any.
     */
    activity?: SessionActivity;
    messageCount?: number;
    tokens: {
        input: number;
        output: number;
        cacheRead: number;
        cacheWrite: number;
        total: number;
    };
    cost: number;
    contextUsage?: {
        tokens: number | null;
        contextWindow: number;
        percent: number | null;
    };
    /**
     * Live, runtime-scoped warnings for this session (skill/resource diagnostics,
     * extension load errors, Anthropic subscription-auth billing notice, etc.).
     * Recomputed on each status read from the current runtime; absent/empty when
     * there are none. The browser does not parse it: warnings reach the reader as
     * session notifications. See {@link SessionWarning}.
     */
    warnings?: SessionWarning[];
    /**
     * The session's open extension dialogs, oldest first, when any are waiting
     * for the user. Daemon-owned, so they survive browser reload and web/API
     * restarts. Several may be open at once; the UI presents them as a queue.
     */
    pendingDialogs?: PendingExtensionDialog[];
    /**
     * Monotonic mutation revision of the dialog surface, incremented on every
     * dialog open and close. Card frames carry the same counter, so a client
     * that sees a skipped revision knows a frame was lost and repairs from this
     * authoritative read instead of keeping a stale card. Absent from a daemon
     * that predates the field; clients fail open without it.
     */
    pendingDialogsRevision?: number;
    /**
     * Identity of the daemon process that produced this status, the id the
     * notifications catalog publishes as `daemonInstanceId`. A dialog revision
     * only orders frames within one daemon instance, so a client comparing them
     * must know when the instance - and the revision space - was replaced.
     * Absent from a daemon that predates the field.
     */
    daemonInstanceId?: string;
    /**
     * Work this session started that outlives its turn: working subsessions,
     * and the running work the plugins count. Absent when
     * there is none.
     *
     * Published so surfaces that never load a session's activity panel — the
     * session list, the quick switcher — can still tell "finished" apart from
     * "turn over, children still running". See
     * server/sessions/backgroundRunCount.ts for how it is counted.
     */
    backgroundRunCount?: number;
    /**
     * The states declared for this session beyond its own turn (shared/declaredSessionStates.ts): what
     * its extensions published on the bus, and the daemon's own. Absent when there is none, and from a
     * daemon older than declared states, where `backgroundRunCount` is all there is.
     */
    declaredStates?: DeclaredSessionState[];
    /** The session's extension shortcuts; absent when it has none or its runtime is not open. */
    extensionShortcuts?: ExtensionShortcutInfo[];
    extensionUi?: ExtensionUiStanding;
}
export interface SlashCommand {
    name: string;
    description?: string;
    /** What the command takes after its name, in pi's words (`<provider/model>`); built-ins only. */
    argumentHint?: string;
    source: "extension" | "prompt" | "skill" | "builtin";
}
export type { FileSuggestion, ProjectFolderContents, ProjectFolderCrumb, ProjectFolderEntry, ProjectFolderListing, ProjectFolderListingRequest, ProjectFolderUnreadableCause } from "./pluginApiTypes.js";
export interface TerminalInfo {
    id: string;
    cwd: string;
    name: string;
    createdAt: string;
    exited: boolean;
    exitCode?: number;
    commandRunId?: string;
}
export interface RunTerminalCommandInput {
    workspace: Workspace;
    title: string;
    command: string;
    metadata?: Record<string, string>;
    open?: boolean;
}
/** Secret-free identity of the pi agent state directory fixed for one sessiond lifetime. */
export interface ActiveAgentProfileDescriptor {
    readonly schemaVersion: 2;
    readonly dir: string;
}
export interface PiWebRuntimeComponent {
    component: PiWebServiceComponent;
    label: string;
    runtimeVersion?: string;
    /** When this component's process started, in epoch milliseconds: a restart shows as a new value. Absent from a process that predates the report. */
    startedAt?: number;
    /** Version of the Pi coding agent library loaded by this component's process; omitted when the component does not report it. */
    piVersion?: string;
    /** The machine's platform, `termux` for a phone: a download here spends that machine's network, not the reader's. */
    platform?: "linux" | "darwin" | "win32" | "termux";
    available: boolean;
    capabilities: PiWebCapability[];
    /** Present only for a session daemon that supports active-profile reporting. */
    activeAgentProfile?: ActiveAgentProfileDescriptor;
    /** Deprecated agent-configuration inputs detected in this component's process environment and config file; omitted when none. */
    deprecatedAgentInputs?: readonly PiWebDeprecatedAgentInput[];
    /** The service this component's process runs as, read by the process itself; present for a session daemon that reports it. */
    ownService?: PiWebOwnService;
    error?: string;
}
/**
 * The service a PI WEB process is the main process of, as that process read it for itself. A
 * service is what the service manager runs: a systemd user unit, a launchd job or a runit
 * service. Running inside a service is not enough: a PI WEB started from a terminal of another
 * PI WEB sits in that one's service, and restarting the service stops it without starting it
 * again. `none` was started by no service manager; `unknown` could not tell.
 */
export type PiWebOwnService = {
    kind: "service";
    name: string;
} | {
    kind: "none";
} | {
    kind: "unknown";
};
export interface PiWebRuntimeResponse {
    packageName: string;
    generatedAt: string;
    components: {
        web: PiWebRuntimeComponent;
        sessiond: PiWebRuntimeComponent;
    };
    capabilities: PiWebCapability[];
}
export type TerminalUiEvent = {
    type: "terminal.created";
    terminal: TerminalInfo;
} | {
    type: "terminal.exited";
    terminal: TerminalInfo;
} | {
    type: "terminal.closed";
    terminalId: string;
    cwd: string;
};
export interface CommandOption {
    value: string;
    label: string;
    description?: string;
}
export type SessionTreeNodeKind = "user" | "assistant" | "tool-result" | "bash" | "custom-message" | "compaction" | "branch-summary" | "model-change" | "thinking-level-change" | "session-info" | "label" | "custom" | "other";
export interface SessionTreeNode {
    id: string;
    parentId: string | null;
    kind: SessionTreeNodeKind;
    summary: string;
    timestamp?: string;
    label?: string;
}
export interface SessionTreeSnapshot {
    /** Pre-order, parent-linked projection of all retained roots and descendants. */
    nodes: SessionTreeNode[];
    activeLeafId: string | null;
    /** Root-to-leaf IDs for explicit, non-color-only active-path rendering. */
    activePathIds: string[];
    /**
     * The entry /tree selects when it opens: the active leaf, or, when cache-warming records end the
     * branch, the most recent real entry before them (owner, 2026-11-12). Absent from an older
     * machine, which selects the active leaf.
     */
    defaultSelectionId?: string;
}
export declare const SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH = 10000;
export type SessionTreeSummaryChoice = {
    mode: "none";
} | {
    mode: "default";
} | {
    mode: "custom";
    instructions: string;
};
export interface SessionTreeNavigateRequest {
    targetId: string;
    /** Captured leaf; only cache-warming descendants preserve it. Null is valid at an empty/root position. */
    expectedLeafId: string | null;
    summary: SessionTreeSummaryChoice;
}
export type SessionTreeNavigateResult = {
    cancelled: false;
    editorText?: string;
} | {
    cancelled: true;
    aborted?: boolean;
};
export interface SessionTreeForkRequest {
    entryId: string;
    /** Captured leaf; only cache-warming descendants preserve it. Null is valid at an empty/root position. */
    expectedLeafId: string | null;
}
/**
 * Fork-from-entry creates a new session file up to the selected entry and
 * switches the runtime to it, leaving the original session untouched. User
 * entries fork from "before" so their text returns as a `promptDraft` for the
 * forked session; every other entry forks "at".
 */
export type SessionTreeForkResult = {
    cancelled: false;
    session: SessionInfo;
    promptDraft?: string;
} | {
    cancelled: true;
};
export interface MessagePage {
    messages: unknown[];
    start: number;
    total: number;
    /** Where the transcript stood when this page was read (docs/design/sync-convergence.md). */
    head?: TranscriptHead;
    /**
     * Read without the session's runtime (D5): no extension drew it, so custom entries an
     * extension shows are missing and extension rows show the default. Read again once it runs.
     */
    undrawn?: true;
}
/**
 * Where a transcript stands: how many messages it projects to and the entry id of the last.
 * The value a page compares with the daemon's, never a count the page made itself.
 */
export interface TranscriptHead {
    n: number;
    leaf: string | null;
}
/**
 * Join-time snapshot of a session's in-flight assistant stream. `seq` is the
 * `SessionEventHub` watermark captured together with `partial` in a single tick,
 * so a joining client can seed `partial` and then apply only buffered live events
 * with `seq > snapshot.seq` (exactly-once). `partial` is a browser-projected
 * in-flight `AssistantMessage` (thinking signatures stripped), or `null` when the
 * session is not mid assistant-message stream.
 */
export interface SessionStreamSnapshot {
    seq: number;
    /** The seq space `seq` belongs to. A watermark cited with any other epoch is answered with resync. */
    epoch?: string;
    /** Browser-projected in-flight `AssistantMessage`, or `null` when idle. */
    partial: unknown;
}
/**
 * A session's last transcript page with the stream position it is current
 * through, read without waiting for the session's runtime to open (object
 * model §1.7, P2 slice c).
 */
export interface SessionTranscriptTail {
    page: MessagePage;
    stream: SessionStreamSnapshot;
}
/**
 * What a client citing `sinceSeq` gets from the sync route: the frames it
 * missed, replayed oldest-first exactly as live; or a resync verdict when the
 * server's ring cannot serve the request and the client must fall back to a
 * full read. The three kinds are the whole contract - a client that meets an
 * unknown kind ignores it and resyncs.
 */
export type SessionStreamSync = {
    kind: "snapshot";
    seq: number;
    partial: unknown;
} | {
    kind: "replay";
    sinceSeq: number;
    frames: string[];
} | {
    kind: "resync";
    sinceSeq: number;
};
/** What an accepted numbered operation came to, as the stream reports it. */
export type OperationAppliedOutcome = "accepted" | "takenBack" | "tooLate";
/**
 * Where a device stands on a session, reported with every answer to a numbered operation: the
 * highest number the machine applied for this device, and the session stream's head, so a page
 * whose stream is behind it asks for what it missed.
 */
export interface OperationStanding {
    appliedThrough: number;
    head: {
        seq: number;
        epoch: string;
    };
}
/**
 * One operation of a device's batch (docs/design/message-states.md, "Operations"): numbered in
 * the device's order on one session and named by its identity, so a resend is recognised.
 */
export type DeviceOperation = {
    kind: "message";
    seq: number;
    clientMessageId: string;
    text: string;
    streamingBehavior?: "steer" | "followUp";
    attachments?: PromptAttachment[];
    sentAt?: string;
    via?: string;
} | {
    kind: "takeBack";
    seq: number;
    clientMessageId: string;
    target: string;
    text: string;
    lane?: "steer" | "followUp";
} | {
    kind: "command";
    seq: number;
    clientMessageId: string;
    text: string;
    extensionOnly?: true;
} | {
    kind: "shell";
    seq: number;
    clientMessageId: string;
    text: string;
};
export interface OperationBatch {
    deviceId: string;
    /** The highest number this device has seen the machine confirm on this session. */
    ackedThrough: number;
    operations: DeviceOperation[];
}
/**
 * What became of one operation of a batch. The batch stops at the first operation that is not
 * applied: `stopped` (its number is out of step - numbered again from `appliedThrough` and sent at
 * once) or `refused` (for good: cancelled, as a single request was); everything after it is
 * `notAttempted`.
 */
export type OperationResult = {
    seq: number;
    clientMessageId: string;
    status: "applied";
    outcome: OperationAppliedOutcome;
} | {
    seq: number;
    clientMessageId: string;
    status: "stopped";
    code: "sequence-gap" | "sequence-stale";
    appliedThrough: number;
} | {
    seq: number;
    clientMessageId: string;
    status: "refused";
    httpStatus: number;
    error: string;
    code?: string;
} | {
    seq: number;
    clientMessageId: string;
    status: "notAttempted";
};
export interface OperationBatchAnswer {
    results: OperationResult[];
    standing: OperationStanding;
}
/** A command's result, read by its identity once the command was accepted. */
export type CommandResultState = {
    state: "done";
    result: CommandResult;
} | {
    state: "running";
} | {
    state: "failed";
    error: string;
};
export type CommandMessageFormat = "markdown";
/**
 * A markdown result drawn as folded sections, each heading shown and its markdown opening under
 * it, then a closing line (`/changelog`: one section per version, owner 2026-10-20, because the
 * flat answer is long on a phone). The daemon sends the structure so the browser does not parse
 * markdown to find the sections.
 */
export interface FoldedMarkdown {
    sections: FoldedMarkdownSection[];
    footer?: string;
}
export interface FoldedMarkdownSection {
    title: string;
    markdown: string;
}
/**
 * `deferred` marks a command the daemon accepted but has not run: a runtime
 * command forwarded behind the reply in flight, or a reload parked until the
 * session is idle. The browser must show it as queued, never as done; the
 * daemon says so explicitly because the browser cannot tell from the prose.
 * `settlesLater` marks an extension command forwarded to the session: pi runs its handler at once,
 * even while a reply streams, and the session announces when it returned (`command.settled`).
 * `format`: the message is markdown (`/changelog`); without it the message is plain text.
 * `folded`: the same markdown as folded sections; `message` keeps the whole text for a browser
 * that predates folding and draws it flat.
 */
export type CommandResult = {
    type: "done";
    message?: string;
    format?: CommandMessageFormat;
    folded?: FoldedMarkdown;
    session?: SessionInfo;
    promptDraft?: string;
    deferred?: true;
    settlesLater?: true;
} | {
    type: "select";
    requestId: string;
    title: string;
    options: CommandOption[];
} | {
    type: "tree";
    tree: SessionTreeSnapshot;
} | {
    type: "unsupported";
    message: string;
};
/**
 * Transport-level per-session sequence stamp. `SessionEventHub.publish` assigns a
 * monotonic `seq` to every per-session event as it is serialized to the socket.
 * Clients use it as a watermark against the join-time stream snapshot so buffered
 * live events are applied exactly once. Existing consumers may ignore it.
 */
/** Where a frame of the extension bus belongs (docs/design/extension-bus.md, "The page side"; parsers in extensionBusFrames.ts). */
export interface BusFrameAddress {
    readonly channel: string;
    /** The plugins that may read the channel; absent when any plugin may. */
    readonly plugins?: readonly string[];
}
/** `value` absent: the channel has no value any more. `epoch` names the bus the revision counts in. */
export interface BusStateFrame extends BusFrameAddress {
    readonly kind: "state";
    readonly epoch: string;
    readonly revision: number;
    readonly value?: unknown;
}
/** `dropped`: how many events of the channel were not carried since the last one that was. */
export interface BusEventFrame extends BusFrameAddress {
    readonly kind: "event";
    readonly value: unknown;
    readonly dropped?: number;
}
/** The bus started being carried, or carried again: what a page holds may be behind, so it reads the states again. */
export interface BusResetFrame {
    readonly kind: "reset";
}
export type ExtensionBusFrame = BusStateFrame | BusEventFrame | BusResetFrame;
export type SessionUiEvent = SessionUiEventBody & {
    seq?: number;
    epoch?: string;
};
type SessionUiEventBody = 
/**
 * `echo` marks the server's optimistic copy of a prompt it has accepted but
 * the agent has not committed yet. The agent emits its own copy later, so a
 * client that cannot correlate by id (another device, or this one after a
 * reload) still knows which rendered line the committed message supersedes
 * instead of showing the same text twice.
 */
{
    type: "message.append";
    message: unknown;
    clientMessageId?: string;
    echo?: boolean;
} | {
    type: "assistant.delta";
    text: string;
}
/**
 * `contentIndex`: pi's index of the thinking block the delta belongs to, so a page can tell the
 * next reasoning block from more of the same one (a Responses model sends several in a reply).
 * Absent from a daemon before it; such a page appends every delta to the same block.
 */
 | {
    type: "assistant.thinking.delta";
    text: string;
    contentIndex?: number;
}
/** `drawnCall`/`drawnResult`: the lines pi's resolved tool renderers draw - extensions' `registerToolRenderer` resolvers in load order, then the extension tool's own `renderCall`/`renderResult` (pi-insertion-points.md slice 2). */
 | {
    type: "tool.start";
    toolName: string;
    toolCallId: string;
    summary: string;
    args?: unknown;
    drawnCall?: string[];
} | {
    type: "tool.update";
    toolName: string;
    toolCallId: string;
    text: string;
    content?: unknown;
    details?: unknown;
    drawnResult?: string[];
}
/** `durationMs`: how long the tool ran, as pi records it on the final result (pi 1.1.0); absent before. */
 | {
    type: "tool.end";
    toolName: string;
    toolCallId: string;
    text: string;
    isError: boolean;
    content?: unknown;
    details?: unknown;
    drawnResult?: string[];
    durationMs?: number;
} | {
    type: "shell.start";
    command: string;
    excludeFromContext?: boolean;
} | {
    type: "shell.chunk";
    chunk: string;
} | {
    type: "shell.end";
    output?: string;
    exitCode?: number | null;
    cancelled?: boolean;
    truncated?: boolean;
    fullOutputPath?: string;
    fullOutputError?: string;
    isError?: boolean;
} | {
    type: "agent.start";
} | {
    type: "agent.end";
} | {
    type: "message.end";
    message?: unknown;
} | {
    type: "status.update";
    status: SessionStatus;
} | {
    type: "activity.update";
    activity: SessionActivity;
} | {
    type: "command.output";
    level: "info" | "success" | "error";
    message: string;
}
/**
 * The command the device sent as `clientMessageId` did not run: a `/new` that did not start a
 * session (an extension cancelled it, or creating the session failed), or a queued command the
 * session refused for good before its handler ran. Its row reads failed, with `message`.
 * `returned`: what a `/new` took from the queues when it stopped the session, which that device
 * puts back in the composer as a Stop's answer is; empty otherwise.
 */
 | {
    type: "command.failed";
    clientMessageId: string;
    message: string;
    returned: QueuedSessionMessage[];
}
/**
 * An extension's `ctx.ui` reaching the browser (extension-ui-counterpart.md). `notify` is
 * momentary: drawn by the browsers attached at that moment and never saved, as in pi's terminal.
 */
 | {
    type: "extension.ui";
    kind: "notify";
    level: ExtensionNoticeLevel;
    message: string;
}
/**
 * An extension command's handler returned (`clientMessageId`: the device's id for the command).
 * `notices`: what it showed the reader while it ran, oldest first, also sent as `notify` frames.
 */
 | {
    type: "command.settled";
    clientMessageId: string;
    notices: {
        level: ExtensionNoticeLevel;
        message: string;
    }[];
}
/**
 * An extension's `setEditorText` (`set`: the composer becomes the text) or `pasteToEditor`
 * (`paste`: the text goes in at the caret) for the session's composer in every browser showing
 * it. Momentary, like `notify`: a browser that opens the session later does not get it.
 */
 | {
    type: "extension.ui";
    kind: "editorText";
    mode: ExtensionEditorTextMode;
    text: string;
}
/**
 * A turn was stopped deliberately, and by what. An abort otherwise travels as
 * the provider's own "Request was aborted", which cannot say whether the
 * reader pressed Stop or another device did ("user"), or the runtime closed ("closed").
 */
 | {
    type: "session.stopped";
    cause: "user" | "closed";
} | SessionNotificationInboxEvent | {
    type: "session.error";
    message: string;
} | {
    type: "prompt.accepted";
    clientMessageId: string;
}
/**
 * The row of `clientMessageId` leaves: a message taken back, or returned by Stop, Clear or `/new`;
 * or a queued command's row when one of them returned the command to the composer.
 */
 | {
    type: "prompt.withdrawn";
    clientMessageId: string;
} | {
    type: "prompt.consumed";
    clientMessageId: string;
} | {
    type: "prompt.refused";
    clientMessageId: string;
    message: string;
}
/**
 * A device's numbered operation was accepted (docs/design/message-states.md, "Order"): the
 * stream's half of the acknowledgement, so a device whose HTTP answer is lost still learns it
 * landed. `outcome` is what it came to where the stream can say: a message accepted, a take-back
 * that took the message back or came too late; a command's answer travels only on HTTP.
 */
 | {
    type: "operation.applied";
    deviceId: string;
    seq: number;
    operationSeq?: number;
    appliedThrough: number;
    outcome: OperationAppliedOutcome;
    clientMessageId?: string;
}
/** Sent by an older daemon when a background-work tool started or ended; read and ignored. */
 | {
    type: "activity.changed";
} | {
    type: "dialog.opened";
    dialog: PendingExtensionDialog;
    revision?: number;
    daemonInstanceId?: string;
} | {
    type: "dialog.closed";
    dialogId: string;
    reason: ExtensionDialogCloseReason;
    answer?: ExtensionDialogAnswer;
    revision?: number;
    daemonInstanceId?: string;
} | {
    type: "session.name";
    sessionId: string;
    name?: string;
} | {
    type: "session.created";
    session: SessionInfo;
}
/**
 * `/new` ran on this session (`sessionId`): its runtime moved on to `session`, and every browser
 * showing this session follows it there. `commandClientMessageId`: the row of the device whose
 * `/new` this was, which reads "New session started". `returned`: what was queued when the `/new`
 * stopped the session, or reached it during the switch, withdrawn as on Stop; the device that sent
 * the `/new` puts it back in its composer, as a Stop's answer is, and it follows the draft to the
 * new session. Published on the old session's stream.
 */
 | {
    type: "session.replaced";
    sessionId: string;
    session: SessionInfo;
    returned: QueuedSessionMessage[];
    commandClientMessageId?: string;
}
/**
 * A failed reply pi took back to try again (state-diagram D11). `pending`: the retry is to
 * come, so the page hides the reply's rows. `unreplaced`: no retry replaced it, so the page
 * shows them again with the row saying why after them. `messages` are the replies as history
 * holds them; for `unreplaced`, the row saying why comes last.
 */
 | {
    type: "attempt.retry";
    state: "pending" | "unreplaced";
    messages: unknown[];
}
/** `bus`: a frame of the extension bus, carried under the `eventType` `piweb:bus` (extensionBusFrames.ts). */
 | {
    type: "pi.event";
    eventType: string;
    bus?: ExtensionBusFrame;
};
export type GlobalSessionEvent = Extract<SessionUiEventBody, {
    type: "status.update" | "activity.update" | "session.name" | "session.created";
}> | SessionNotificationSummaryEvent | SessionUnreadEvent | SessionStartupProgressEvent;
/**
 * A watched working directory changed on disk. The daemon names the directory
 * only; the browser decides whether it is the workspace it shows and refreshes
 * its panels through the invalidation they already implement.
 */
export interface WorkspaceChangedUiEvent {
    readonly type: "workspace.changed";
    readonly cwd: string;
}
/**
 * The machine's pins changed: a device pinned or unpinned a session, or handed over its old
 * local pins. The web process that wrote them nudges its daemon, which announces it here; a
 * browser reads that machine's pins once more (state-diagram D5, "Every surface is live").
 */
export interface PinsChangedUiEvent {
    readonly type: "pins.changed";
}
/**
 * The machine's running plugins changed: a toggle was applied in its web process and daemon (B19).
 * A browser reads that machine's plugin manifest again, loading what was turned on and disposing
 * what was turned off, instead of reloading the page.
 */
export interface PluginsChangedUiEvent {
    readonly type: "plugins.changed";
}
export type RealtimeEvent = GlobalSessionEvent | TerminalUiEvent | MachineStatusUiEvent | WorkspaceChangedUiEvent | PinsChangedUiEvent | PluginsChangedUiEvent;
/** A run a restart cut off, as reported once by the daemon and then cleared. */
export interface InterruptedRunInfo {
    readonly sessionId: string;
    readonly cwd: string;
    readonly interruptedAt: string;
}
export interface InterruptedRunSnapshot {
    readonly runs: readonly InterruptedRunInfo[];
}
/** A child session a parent session started through PI WEB's subsession routes. */
export interface SessionSubsessionInfo {
    readonly sessionId: string;
    readonly cwd: string;
    readonly status: "working" | "idle" | "error" | "unknown";
}
export interface SessionSubsessionsSnapshot {
    readonly subsessions: readonly SessionSubsessionInfo[];
}
/** A fleet operation runs on the machines the answering server knows. */
export type PiWebFleetOperation = "restart" | "update";
export interface PiWebFleetMachineIdentity {
    readonly machineId: string;
    readonly name: string;
}
export interface PiWebFleetTargetReport extends PiWebFleetMachineIdentity {
    readonly kind: "local" | "remote";
    readonly online: boolean;
    /** The machine's web/API answered, so its update and restart routes can run; omitted when the health carried no web component. */
    readonly reachable?: boolean;
    /** PI WEB build reported by that machine's web process. */
    readonly version?: string;
    /** Pi coding agent version loaded there; the two drift independently. */
    readonly piVersion?: string;
    readonly error?: string;
}
/**
 * Who would be covered by a fleet operation, as seen from one server. `hub` is
 * the server that answered - the scope of "all" is only meaningful next to it.
 */
export interface PiWebFleetReport {
    readonly hub: PiWebFleetMachineIdentity;
    readonly machines: readonly PiWebFleetTargetReport[];
}
export interface PiWebFleetTargetOutcome extends PiWebFleetMachineIdentity {
    readonly started: boolean;
    readonly error?: string;
}
export interface PiWebFleetRunResponse {
    readonly operation: PiWebFleetOperation;
    readonly hub: PiWebFleetMachineIdentity;
    readonly outcomes: readonly PiWebFleetTargetOutcome[];
}
/**
 * @deprecated No longer produced by PI WEB: the self-update status endpoint was removed.
 * @public Kept only so code that imports the type keeps compiling.
 */
export interface PiWebSelfUpdateStatus {
    readonly enabled: boolean;
    readonly current: string;
    readonly latest: string | undefined;
    readonly available: boolean;
    readonly branch: string | undefined;
    readonly checkedAt: string;
    /** Human reason when updates are not supported here. */
    readonly disabledReason?: string;
}
