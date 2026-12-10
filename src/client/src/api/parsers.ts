import { drawnLines } from "../drawnLines";
import { CARD_FIELD_LIMIT, CARD_OPTION_LIMIT, CARD_TYPED_TEXT_MAX_LENGTH, type CardValue } from "../../../shared/interactiveCard";
import { readInteractiveCard } from "../../../shared/interactiveCardReader";
import { isRecord } from "../../../shared/unknownValues";
import { parseDeclaredStates, type DeclaredSessionState } from "../../../shared/declaredSessionStates";
import { parseBusFrame } from "../../../shared/extensionBusFrames";
import { parseServerSettingsStatus, publicPluginConfig } from "../../../shared/pluginConfigPrivacy";
import { recordedDurationMs } from "../../../shared/toolDuration";
import { parseSessionStep } from "./sessionStepParser";
import type { PendingRestart, ServerVersionFacts, StaleProcess } from "../versionSkew";
import type { PiWebUpdateModes, PiWebUpdateState } from "../../../shared/pluginApiTypes";
import { isUpdateMode } from "../../../shared/updateModes";
import { parseScreenLines, parseScreenWidth, parseSelectedLine } from "./screenLinesParser";
import { PI_WEB_PLUGIN_LIFECYCLE_VERSION, PROJECT_TRUST_DEFAULTS, EXTENSION_DIALOG_EDITOR_MAX_LENGTH, EXTENSION_DIALOG_ID_MAX_LENGTH, EXTENSION_DIALOG_INPUT_MAX_LENGTH,
  EXTENSION_DIALOG_SCREEN_MAX_LINES, EXTENSION_DIALOG_PROSE_MAX_LENGTH, EXTENSION_DIALOG_TEXT_MAX_LENGTH, SESSION_NOTIFICATION_LIMIT, SESSION_NOTIFICATION_MESSAGE_BYTES, SESSION_UNREAD_CATALOG_ID_MAX_LENGTH, SESSION_UNREAD_COMPLETED_AT_MAX_LENGTH, SESSION_UNREAD_CWD_MAX_LENGTH, SESSION_UNREAD_LIMIT, SESSION_UNREAD_SESSION_ID_MAX_LENGTH, type ArchiveSessionsResponse, type PendingExtensionDialog, type AuthProviderOption, type AuthProviderStatus, type AuthProvidersResponse, type AuthStatusSource, type AuthType, type CommandOption, type CommandResult, type DeleteWorkspaceFileResponse, type FoldedMarkdown, type FoldedMarkdownSection, type ExtensionDialogAnswer, type ExtensionDialogCloseReason, type ExtensionDialogCloseResponse, type ExtensionDialogKind, type ExtensionDialogOutcome, type ExtensionDialogScreen, type FileContentResponse, type FileSuggestion, type FileTreeEntry, type FileTreeResponse, type GlobalSessionEvent, type Machine, type MachineHealth, type MachineKind, type MachineRuntime, type MachineStatus, type MessagePage, type ModelSelectionResponse, type MoveWorkspaceFileResponse, type OAuthFlowState, type PiWebCapability, type PiWebComponentStatus, type PiWebConfigEnvOverrides, type PiWebConfigResponse, type PiWebConfigValues, type PiWebDeprecatedAgentInput, type PiWebInstallationInfo, type PiWebPluginConfigMap, type PiWebPluginInfo, type PiWebPluginsResponse, type PiWebPluginScope, type PiPackageListing, type PiPackageServerProcess, type PiPackageSourceKind, type PiPackageUpdate, type PiPackageUpdates, type PiPackageUpdateState, type PiWebReleaseStatus, type PiWebRuntimeComponent, type PiWebRuntimeResponse, type PiWebServiceComponent, type PiWebServiceRestartState, type PiWebShortcutConfig, type PiWebStatusMessage, type PiWebStatusResponse, type PiWebStatusSeverity, type Project, type QueuedSessionMessage, type SavedPromptAttachment, type SessionBulkArchiveResponse, type SessionBulkDeleteArchivedResponse, type SessionBulkFailure, type SessionCleanupExecuteResponse, type SessionCleanupPreviewResponse, type SessionCleanupProjectSummary, type SessionCleanupThresholds, type SessionCleanupTotals, type SessionInfo, type SessionModel, type WorkspaceTrustResponse, type SessionModelCatalogResponse, type SessionModelCatalogEntry, type SessionNotification, type SessionNotificationClearReason, type SessionNotificationDismissThrough, type SessionNotificationInboxDelta, type SessionNotificationInboxEvent, type SessionNotificationDismissResponse, type SessionNotificationInboxSnapshot, type SessionNotificationSeverity, type SessionNotificationSummary, type PluginSurfacePresence, type SessionStatus, type SessionStatusCatalogSnapshot, type InterruptedRunInfo, type InterruptedRunSnapshot, type SessionStreamSnapshot, type SessionStreamSync, type SessionTranscriptTail, type SessionUiEvent, type SessionUnreadAcknowledgeResponse, type SessionUnreadCatalogSnapshot, type SessionUnreadEvent, type SessionUnreadSummary, type SlashCommand, type TerminalCommandRun, type TerminalCommandRunStatus, type TerminalInfo, type TerminalUiEvent, type WorkspaceChangedUiEvent, type PinsChangedUiEvent, type PluginsChangedUiEvent, type ThinkingLevelsResponse, type WriteWorkspaceFileResponse, type Workspace, type WorkspaceEffectiveConfig } from "../../../shared/apiTypes";
import { parseMachineStatusSnapshot, type MachineStatusSnapshot, type MachineStatusUiEvent } from "../../../shared/machineStatus";
import type { ExtensionNoticeLevel, FileContentMediaType, JsonValue, MachineConnection, PiPackageInfo, PiPackageMutationAction, PiPackageMutationResponse, PiPackageScope, PiPackagesResponse, SessionActivity, SessionStartupProgressEvent, SessionsRevisionResponse, SessionTreeForkResult, SessionTreeNavigateResult, SessionTreeNode, SessionTreeNodeKind, SessionTreeSnapshot, WorkspaceProviderDiagnostic, WorkspaceProviderDiagnosticCode, WorkspaceProviderResolution, WorkspaceProviderResolutionStatus, WorkspaceProviderTier } from "../../../shared/apiTypes";
import type { CommandResultState, OperationAppliedOutcome, OperationBatchAnswer, OperationResult, OperationStanding } from "../../../shared/apiTypes";
import type { ExtensionCompletionApplied, ExtensionCompletionSuggestions, ExtensionWidgetPlacement, PiWebFleetMachineIdentity, PiWebFleetReport, PiWebFleetRunResponse, PiWebFleetTargetOutcome, PiWebFleetTargetReport } from "../../../shared/apiTypes";
import { parseKnownPiWebCapabilities } from "../../../shared/capabilities";
import { parseDeprecatedAgentInputs } from "../../../shared/piWebStatusParsing";
import { PI_WEB_PLUGIN_RECOVERY_COMMANDS, pluginDisableRecoveryCommand } from "../../../shared/pluginRecoveryCommands";
import { isSessionCommandList } from "../../../shared/pluginSessionCommandNames";

export function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Expected object response");
  return value;
}

export function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`Expected string field: ${key}`);
  return value;
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`Expected optional string field: ${key}`);
  return value;
}

export function requireNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number") throw new Error(`Expected number field: ${key}`);
  return value;
}

function requireBoolean(record: Record<string, unknown>, key: string): boolean {
  const value = record[key];
  if (typeof value !== "boolean") throw new Error(`Expected boolean field: ${key}`);
  return value;
}

export function arrayOf<T>(parse: (value: unknown) => T): (value: unknown) => T[] {
  return (value) => {
    if (!Array.isArray(value)) throw new Error("Expected array response");
    return value.map(parse);
  };
}

function parseUnknownArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected array response");
  return value;
}

function arrayOfString(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new Error(`Expected string array field: ${key}`);
  return value;
}

export function parseMessagePage(value: unknown): MessagePage {
  const record = requireRecord(value);
  return { messages: parseUnknownArray(record["messages"]), start: requireNumber(record, "start"), total: requireNumber(record, "total"), ...(record["undrawn"] === true ? { undrawn: true as const } : {}) };
}

export function parseMachinesResponse(value: unknown): Machine[] {
  const record = requireRecord(value);
  return arrayOf(parseMachine)(record["machines"]);
}

export function parseMachine(value: unknown): Machine {
  const record = requireRecord(value);
  const kind = requireMachineKind(record, "kind");
  const baseUrl = optionalString(record, "baseUrl");
  const connectFrom = optionalMachineConnection(record, "connectFrom");
  const accessToken = optionalString(record, "accessToken");
  const status = optionalMachineStatus(record, "status");
  const statusMessage = optionalString(record, "statusMessage");
  return {
    id: requireString(record, "id"),
    name: requireString(record, "name"),
    kind,
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(connectFrom === undefined ? {} : { connectFrom }),
    ...(accessToken === undefined ? {} : { accessToken }),
    createdAt: requireString(record, "createdAt"),
    updatedAt: requireString(record, "updatedAt"),
    ...(status === undefined ? {} : { status }),
    ...(statusMessage === undefined ? {} : { statusMessage }),
  };
}

export function parseMachineHealth(value: unknown): MachineHealth {
  const record = requireRecord(value);
  const status = optionalMachineStatus(record, "status");
  const error = optionalString(record, "error");
  return {
    machineId: requireString(record, "machineId"),
    ok: requireBoolean(record, "ok"),
    checkedAt: requireString(record, "checkedAt"),
    ...(status === undefined ? {} : { status }),
    ...(record["web"] === undefined ? {} : { web: parsePiWebComponentStatus(record["web"]) }),
    ...(record["sessiond"] === undefined ? {} : { sessiond: parsePiWebComponentStatus(record["sessiond"]) }),
    ...(error === undefined ? {} : { error }),
  };
}

export function parseMachineRuntime(value: unknown): MachineRuntime {
  const record = requireRecord(value);
  const error = optionalString(record, "error");
  return {
    machineId: requireString(record, "machineId"),
    ok: requireBoolean(record, "ok"),
    checkedAt: requireString(record, "checkedAt"),
    ...optionalField("status", optionalMachineStatus(record, "status")),
    ...optionalField("packageName", optionalString(record, "packageName")),
    ...optionalField("generatedAt", optionalString(record, "generatedAt")),
    ...(record["components"] === undefined ? {} : { components: parsePiWebRuntimeComponents(record["components"]) }),
    ...(record["capabilities"] === undefined ? {} : { capabilities: parsePiWebCapabilities(record["capabilities"]) }),
    ...(record["deprecatedAgentInputs"] === undefined ? {} : { deprecatedAgentInputs: parseMachineDeprecatedAgentInputs(record["deprecatedAgentInputs"]) }),
    ...(error === undefined ? {} : { error }),
  };
}

function parseMachineDeprecatedAgentInputs(value: unknown): PiWebDeprecatedAgentInput[] {
  const inputs = parseDeprecatedAgentInputs(value);
  if (inputs === undefined) throw new Error("Invalid PI WEB deprecated agent inputs");
  return inputs;
}

function requireMachineKind(record: Record<string, unknown>, key: string): MachineKind {
  const value = requireString(record, key);
  if (value !== "local" && value !== "remote") throw new Error(`Expected machine kind field: ${key}`);
  return value;
}

const MACHINE_CONNECTIONS: Readonly<Record<MachineConnection, true>> = { browser: true, server: true };

function optionalMachineConnection(record: Record<string, unknown>, key: string): MachineConnection | undefined {
  const value = optionalString(record, key);
  if (value === undefined) return undefined;
  if (!isMachineConnection(value)) throw new Error(`Expected machine connection field: ${key}`);
  return value;
}

function isMachineConnection(value: string): value is MachineConnection {
  return Object.hasOwn(MACHINE_CONNECTIONS, value);
}

function optionalMachineStatus(record: Record<string, unknown>, key: string): MachineStatus | undefined {
  const value = optionalString(record, key);
  if (value === undefined) return undefined;
  if (value !== "unknown" && value !== "online" && value !== "offline" && value !== "error") throw new Error(`Expected machine status field: ${key}`);
  return value;
}

export function parseProject(value: unknown): Project {
  const record = requireRecord(value);
  return { id: requireString(record, "id"), name: requireString(record, "name"), path: requireString(record, "path"), createdAt: requireString(record, "createdAt"), ...(record["folderMissing"] === true ? { folderMissing: true } : {}) };
}

export function parseWorkspace(value: unknown): Workspace {
  const record = requireRecord(value);
  const cwdMissing = record["cwdMissing"] === true ? true : undefined;
  return Object.freeze({
    id: requireString(record, "id"),
    projectId: requireString(record, "projectId"),
    path: requireString(record, "path"),
    label: requireString(record, "label"),
    isMain: requireBoolean(record, "isMain"),
    ...optionalField("provider", optionalWorkspaceProviderMetadata(record["provider"])),
    ...optionalField("removal", optionalWorkspaceRemovalPresentation(record["removal"])),
    ...(cwdMissing === undefined ? {} : { cwdMissing }),
    effectiveConfig: requireWorkspaceEffectiveConfig(record["effectiveConfig"]),
  });
}

export function parseWorkspaceProviderResolution(value: unknown): WorkspaceProviderResolution {
  const record = requireRecord(value);
  const status = parseWorkspaceProviderResolutionStatus(record["status"]);
  const projectId = requireString(record, "projectId");
  const ownerPluginId = optionalString(record, "ownerPluginId");
  if (status === "provider" && ownerPluginId === undefined) throw new Error("Provider workspace resolution is missing ownerPluginId");
  if (status === "folder" && ownerPluginId !== undefined) throw new Error("Folder workspace resolution must not include ownerPluginId");

  const workspaces = arrayOf(parseWorkspace)(record["workspaces"]);
  if (workspaces.length === 0 || workspaces.some((workspace) => workspace.projectId !== projectId)) {
    throw new Error("Workspace resolution contains invalid project workspaces");
  }
  const diagnostics = arrayOf(parseWorkspaceProviderDiagnostic)(record["diagnostics"]);
  return Object.freeze({
    status,
    projectId,
    ...(ownerPluginId === undefined ? {} : { ownerPluginId }),
    workspaces: Object.freeze(workspaces),
    diagnostics: Object.freeze(diagnostics),
  });
}

function parseWorkspaceProviderResolutionStatus(value: unknown): WorkspaceProviderResolutionStatus {
  if (value === "provider" || value === "folder" || value === "degraded") return value;
  throw new Error("Invalid workspace provider resolution status");
}

function parseWorkspaceProviderDiagnostic(value: unknown): WorkspaceProviderDiagnostic {
  const record = requireRecord(value);
  const pluginId = optionalString(record, "pluginId");
  const pluginIds = record["pluginIds"] === undefined
    ? undefined
    : arrayOfString(record["pluginIds"], "pluginIds");
  return Object.freeze({
    code: parseWorkspaceProviderDiagnosticCode(record["code"]),
    message: requireString(record, "message"),
    tier: parseWorkspaceProviderTier(record["tier"]),
    ...(pluginId === undefined ? {} : { pluginId }),
    ...(pluginIds === undefined ? {} : { pluginIds: Object.freeze(pluginIds) }),
  });
}

function parseWorkspaceProviderDiagnosticCode(value: unknown): WorkspaceProviderDiagnosticCode {
  if (value === "probe-failed" || value === "claim-conflict" || value === "list-failed") return value;
  throw new Error("Invalid workspace provider diagnostic code");
}

function parseWorkspaceProviderTier(value: unknown): WorkspaceProviderTier {
  if (value === "primary" || value === "fallback") return value;
  throw new Error("Invalid workspace provider diagnostic tier");
}

function optionalWorkspaceProviderMetadata(value: unknown): Workspace["provider"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid workspace provider field");
  const capabilities = value["capabilities"];
  if (!isRecord(capabilities)) throw new Error("Invalid workspace provider capabilities field");
  const metadata = value["metadata"];
  return Object.freeze({
    pluginId: requireString(value, "pluginId"),
    capabilities: Object.freeze({
      request: requireBoolean(capabilities, "request"),
      remove: requireBoolean(capabilities, "remove"),
    }),
    ...optionalField("metadata", metadata === undefined ? undefined : parseJsonObject(metadata, "workspace provider metadata")),
  });
}

function optionalWorkspaceRemovalPresentation(value: unknown): Workspace["removal"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid workspace removal field");
  return Object.freeze({
    actionLabel: requireNonEmptyString(value, "actionLabel"),
    confirmation: requireNonEmptyString(value, "confirmation"),
    precondition: requireNonEmptyString(value, "precondition"),
  });
}

function parseJsonObject(value: unknown, field: string): NonNullable<NonNullable<Workspace["provider"]>["metadata"]> {
  if (!isRecord(value)) throw new Error(`Invalid ${field} field`);
  return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, parseJsonValue(item, field)]),
  ));
}

function parseJsonValue(value: unknown, field: string): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map((item) => parseJsonValue(item, field)));
  if (isRecord(value)) return parseJsonObject(value, field);
  throw new Error(`Invalid ${field} field`);
}

function requireWorkspaceEffectiveConfig(value: unknown): WorkspaceEffectiveConfig {
  if (!isRecord(value)) throw new Error("Expected workspace effectiveConfig field");
  const uploads = optionalUploads(value["uploads"]);
  return Object.freeze({
    ...optionalField("uploads", uploads === undefined ? undefined : Object.freeze({ ...uploads })),
  });
}

/** A machine's board, one entry per source (P4 slice a); a source that did not answer is unknown. */
export interface SessionBoardAnswer {
  readonly projects: readonly ({ readonly projectId: string; readonly workspaces: readonly Workspace[] } | { readonly projectId: string; readonly unknown: true })[];
  readonly listings: readonly ({ readonly cwd: string; readonly sessions: readonly SessionInfo[] } | { readonly cwd: string; readonly unknown: true })[];
  /** Pinned sessions no listing holds (B49); absent when the machine said nothing about its pins. */
  readonly pinned?: readonly ({ readonly sessionId: string; readonly session: SessionInfo } | { readonly sessionId: string; readonly gone: true } | { readonly sessionId: string; readonly unknown: true })[];
}

/** The answer is not a board: the machine's web process does not know the route (P4 slice a). */
export class UnexpectedBoardAnswer extends Error {
  constructor() {
    super("The machine did not answer with a session board");
    this.name = "UnexpectedBoardAnswer";
  }
}

/**
 * Parse the board answer with the parsers the per-source reads use. An entry
 * that does not parse, or names another project, is a source that did not
 * answer - never an empty one. An answer of the wrong shape is refused.
 */
export function parseSessionBoardAnswer(value: unknown): SessionBoardAnswer {
  if (!isRecord(value) || !Array.isArray(value["projects"]) || !Array.isArray(value["listings"])) throw new UnexpectedBoardAnswer();
  const pinned = value["pinned"];
  return {
    projects: value["projects"].map(parseBoardProject),
    listings: value["listings"].map(parseBoardListing),
    ...(Array.isArray(pinned) ? { pinned: pinned.flatMap(parseBoardPin) } : {}),
  };
}

/** One pinned entry; an entry that names no session is dropped, since a pin with no id cannot be shown, kept or asked about again. */
function parseBoardPin(value: unknown): NonNullable<SessionBoardAnswer["pinned"]>[number][] {
  const sessionId = isRecord(value) ? value["sessionId"] : undefined;
  if (!isRecord(value) || typeof sessionId !== "string" || sessionId === "") return [];
  if (value["gone"] === true) return [{ sessionId, gone: true }];
  if (value["session"] === undefined) return [{ sessionId, unknown: true }];
  try {
    const session = parseSessionInfo(value["session"]);
    return [session.id === sessionId ? { sessionId, session } : { sessionId, unknown: true }];
  } catch {
    return [{ sessionId, unknown: true }];
  }
}

function parseBoardProject(value: unknown): SessionBoardAnswer["projects"][number] {
  const projectId = isRecord(value) ? value["projectId"] : undefined;
  if (!isRecord(value) || typeof projectId !== "string") throw new UnexpectedBoardAnswer();
  if (value["unknown"] === true) return { projectId, unknown: true };
  try {
    const resolution = parseWorkspaceProviderResolution(value["resolution"]);
    return resolution.projectId === projectId ? { projectId, workspaces: resolution.workspaces } : { projectId, unknown: true };
  } catch {
    return { projectId, unknown: true };
  }
}

function parseBoardListing(value: unknown): SessionBoardAnswer["listings"][number] {
  const cwd = isRecord(value) ? value["cwd"] : undefined;
  if (!isRecord(value) || typeof cwd !== "string") throw new UnexpectedBoardAnswer();
  if (value["unknown"] === true) return { cwd, unknown: true };
  try {
    return { cwd, sessions: arrayOf(parseSessionInfo)(value["sessions"]) };
  } catch {
    return { cwd, unknown: true };
  }
}

export function parseSessionsRevisionResponse(value: unknown): SessionsRevisionResponse {
  const record = requireRecord(value);
  const revision = requireString(record, "revision");
  if (record["unchanged"] === true) return { revision, unchanged: true };
  return { revision, sessions: arrayOf(parseSessionInfo)(record["sessions"]) };
}

export function parseSessionInfo(value: unknown): SessionInfo {
  const record = requireRecord(value);
  const name = optionalString(record, "name");
  const persisted = parseOptionalBoolean(record["persisted"], "persisted");
  const parentSessionPath = optionalString(record, "parentSessionPath");
  const archivedAt = optionalString(record, "archivedAt");
  return {
    id: requireString(record, "id"),
    path: requireString(record, "path"),
    cwd: requireString(record, "cwd"),
    ...(persisted === undefined ? {} : { persisted }),
    ...(name === undefined ? {} : { name }),
    created: requireString(record, "created"),
    modified: requireString(record, "modified"),
    messageCount: requireNumber(record, "messageCount"),
    firstMessage: requireString(record, "firstMessage"),
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
    ...(record["archived"] === true ? { archived: true } : {}),
    ...(archivedAt === undefined ? {} : { archivedAt }),
    ...(record["cwdMissing"] === true ? { cwdMissing: true } : {}),
  };
}

/**
 * The interactive-surface stamps on dialog frames: the surface's
 * monotonic revision and the identity of the daemon instance whose counter it
 * is. The lost-frame repair compares revisions and voids its ordering when
 * the instance changes, so a validator that rebuilds the event must carry
 * both over - dropping them silently disarms the repair. A malformed stamp
 * parses as absent: the frame still applies, fail-open.
 */
function surfaceRevision(record: Record<string, unknown>): { revision?: number; daemonInstanceId?: string } {
  const revision = record["revision"];
  const daemonInstanceId = record["daemonInstanceId"];
  return {
    ...(typeof revision === "number" && Number.isFinite(revision) ? { revision } : {}),
    ...(typeof daemonInstanceId === "string" && daemonInstanceId !== "" ? { daemonInstanceId } : {}),
  };
}

export function parseExtensionDialogCloseResponse(value: unknown): ExtensionDialogCloseResponse {
  const record = requireRecord(value);
  const result = record["result"];
  if (result !== "closed" && result !== "stale") throw new Error("Invalid dialog close result");
  const outcome = record["outcome"] === undefined ? undefined : parseExtensionDialogOutcome(record["outcome"]);
  // Only the call that actually closed the dialog carries an outcome; a stale
  // close reports none and is trusted for the session status alone.
  if ((result === "closed") !== (outcome !== undefined)) throw new Error("Dialog close response outcome mismatch");
  return {
    result,
    ...(outcome === undefined ? {} : { outcome }),
    sessionStatus: parseSessionStatus(record["sessionStatus"]),
  };
}

function assertUniqueStrings(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Duplicate ${label}`);
}

function parseExtensionDialogKind(value: unknown): ExtensionDialogKind {
  if (value === "confirm" || value === "select" || value === "input" || value === "editor" || value === "custom") return value;
  throw new Error("Invalid extension dialog kind");
}

function parseExtensionDialogCloseReason(value: unknown): ExtensionDialogCloseReason {
  if (value !== "answered" && value !== "cancelled" && value !== "timeout" && value !== "aborted" && value !== "session-ended") {
    throw new Error("Invalid extension dialog close reason");
  }
  return value;
}

function parseExtensionDialogAnswer(value: unknown): ExtensionDialogAnswer {
  if (typeof value === "boolean") return value;
  if (typeof value === "string" && value.length <= EXTENSION_DIALOG_INPUT_MAX_LENGTH) return value;
  if (isRecord(value) && isRecord(value["values"])) {
    const entries = Object.entries(value["values"]);
    if (entries.length > CARD_FIELD_LIMIT) throw new Error("Invalid extension dialog answer");
    return { values: Object.fromEntries(entries.map(([id, entry]) => [id, parseCardValue(entry)])) };
  }
  throw new Error("Invalid extension dialog answer");
}

/** One filled field of a card's submission, by the shape its field type gives it. */
function parseCardValue(value: unknown): CardValue {
  const record = requireRecord(value);
  if (typeof record["confirmed"] === "boolean") return { confirmed: record["confirmed"] };
  if (typeof record["text"] === "string") {
    if (record["text"].length > CARD_TYPED_TEXT_MAX_LENGTH) throw new Error("Invalid card text");
    return { text: record["text"] };
  }
  const other = optionalBoundedNonEmptyString(record, "other", CARD_TYPED_TEXT_MAX_LENGTH);
  return {
    selected: boundedArrayOf(record["selected"], parseNonEmptyString, CARD_OPTION_LIMIT, "selected"),
    ...(other === undefined ? {} : { other }),
  };
}

/** A declared interactive card, read by the same reader the daemon uses; anything else is not one this browser draws. */
function parseExtensionDialogScreen(value: unknown): ExtensionDialogScreen {
  const card = readInteractiveCard(value);
  if (card === undefined) throw new Error("Invalid interactive card");
  return card;
}

function parseDialogScreenLine(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid extension dialog screen line");
  return value.slice(0, EXTENSION_DIALOG_INPUT_MAX_LENGTH);
}

/** Options arrive as the extension offered them: any number, repeated or blank, never cut, so the answer is one of its own. */
function parseExtensionDialogOption(value: unknown): string {
  if (typeof value !== "string") throw new Error("Expected string field: option");
  return value;
}

/** A dialog's title may be empty, as in pi's terminal; the card names it then. */
function requireDialogTitle(record: Record<string, unknown>): string {
  const title = record["title"];
  if (typeof title !== "string") throw new Error("Expected string field: title");
  if (title.length > EXTENSION_DIALOG_PROSE_MAX_LENGTH) throw new Error("String field exceeds limit: title");
  return title;
}

/**
 * Validate one open extension dialog. A malformed dialog must be dropped rather
 * than rendered: the card parks an extension's blocking wait on the user's
 * answer, so a choice list or prompt the daemon did not really send must never
 * appear.
 */
function parsePendingExtensionDialog(value: unknown): PendingExtensionDialog {
  const record = requireRecord(value);
  const kind = parseExtensionDialogKind(record["kind"]);
  const options = record["options"] === undefined ? undefined : arrayOf(parseExtensionDialogOption)(record["options"]);
  return {
    dialogId: requireBoundedNonEmptyString(record, "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH),
    kind,
    title: requireDialogTitle(record),
    ...optionalField("message", optionalBoundedNonEmptyString(record, "message", EXTENSION_DIALOG_PROSE_MAX_LENGTH)),
    ...(options === undefined ? {} : { options }),
    ...optionalField("placeholder", optionalBoundedNonEmptyString(record, "placeholder", EXTENSION_DIALOG_TEXT_MAX_LENGTH)),
    ...optionalField("prefill", optionalBoundedNonEmptyString(record, "prefill", EXTENSION_DIALOG_EDITOR_MAX_LENGTH)),
    ...(record["prefillCut"] === undefined ? {} : { prefillCut: requirePositiveSafeInteger(record, "prefillCut") }),
    // A custom screen's lines, bounded like the daemon bounds them: the screen
    // rides the status payload, so an unbounded array would be a payload nobody
    // checked.
    ...(record["lines"] === undefined ? {} : { lines: boundedArrayOf(record["lines"], parseDialogScreenLine, EXTENSION_DIALOG_SCREEN_MAX_LINES, "lines") }),
    ...optionalField("styledLines", parseScreenLines(record["styledLines"])),
    ...optionalField("selectedLine", parseSelectedLine(record["selectedLine"])),
    ...optionalField("screenWidth", parseScreenWidth(record["screenWidth"])),
    ...(record["screen"] === undefined ? {} : { screen: parseExtensionDialogScreen(record["screen"]) }),
    askedAt: requireNonEmptyString(record, "askedAt"),
    ...optionalField("timeoutAt", optionalNonEmptyString(record, "timeoutAt")),
    runScoped: requireBoolean(record, "runScoped"),
  };
}

/**
 * The open dialogs a status carries, each read on its own. One dialog this build cannot read (a
 * newer daemon's shape, an extension's bad value) used to throw the whole status away, and with it
 * every status read of the machine (review 1005 full pass P1/P2); it is now the only thing dropped.
 */
function optionalPendingDialogs(value: unknown): Pick<SessionStatus, "pendingDialogs"> | object {
  if (value === undefined) return {};
  if (!Array.isArray(value)) throw new Error("Expected array field: pendingDialogs");
  const dialogs = value.flatMap((entry: unknown) => readableDialog(entry));
  assertUniqueStrings(dialogs.map((dialog) => dialog.dialogId), "dialog id");
  return { pendingDialogs: dialogs };
}

function readableDialog(entry: unknown): PendingExtensionDialog[] {
  try {
    return [parsePendingExtensionDialog(entry)];
  } catch (error) {
    console.warn("An open extension dialog could not be read and is not shown", error);
    return [];
  }
}

export function parseSessionDialogOpenedEvent(value: unknown): { type: "dialog.opened"; dialog: PendingExtensionDialog; revision?: number; daemonInstanceId?: string } {
  const record = requireRecord(value);
  if (record["type"] !== "dialog.opened") throw new Error("Invalid dialog opened event type");
  return { type: "dialog.opened", dialog: parsePendingExtensionDialog(record["dialog"]), ...surfaceRevision(record) };
}

export function parseSessionDialogClosedEvent(value: unknown): { type: "dialog.closed"; dialogId: string; reason: ExtensionDialogCloseReason; answer?: ExtensionDialogAnswer; revision?: number; daemonInstanceId?: string } {
  const record = requireRecord(value);
  if (record["type"] !== "dialog.closed") throw new Error("Invalid dialog closed event type");
  const reason = parseExtensionDialogCloseReason(record["reason"]);
  const answer = record["answer"] === undefined ? undefined : parseExtensionDialogAnswer(record["answer"]);
  // Only an answered close carries a value; any other combination cannot be
  // rendered honestly as the dialog's result.
  if ((reason === "answered") !== (answer !== undefined)) throw new Error("Dialog closed event answer mismatch");
  return {
    type: "dialog.closed",
    dialogId: requireBoundedNonEmptyString(record, "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH),
    reason,
    ...(answer === undefined ? {} : { answer }),
    ...surfaceRevision(record),
  };
}

export function parseExtensionDialogOutcome(value: unknown): ExtensionDialogOutcome {
  const record = requireRecord(value);
  const reason = parseExtensionDialogCloseReason(record["reason"]);
  const answer = record["answer"] === undefined ? undefined : parseExtensionDialogAnswer(record["answer"]);
  if ((reason === "answered") !== (answer !== undefined)) throw new Error("Dialog outcome answer mismatch");
  return {
    dialogId: requireBoundedNonEmptyString(record, "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH),
    reason,
    ...(answer === undefined ? {} : { answer }),
    askedAt: requireNonEmptyString(record, "askedAt"),
    closedAt: requireNonEmptyString(record, "closedAt"),
  };
}

function optionalNonEmptyString(record: Record<string, unknown>, key: string): string | undefined {
  const value = optionalString(record, key);
  if (value === undefined) return undefined;
  if (value === "") throw new Error(`Expected non-empty string field: ${key}`);
  return value;
}

/**
 * Presence per plugin-backed surface, or undefined when the daemon said
 * nothing.
 *
 * Undefined has to survive intact: it is how a browser learns that nobody has
 * established whether a surface exists, and a panel is kept rather than hidden
 * on that answer. An unrecognised state is dropped for the same reason - a
 * value this build does not understand is not evidence of absence.
 */
function parsePluginSurfaceState(value: unknown): "present" | "absent" | "failed" | undefined {
  return value === "present" || value === "absent" || value === "failed" ? value : undefined;
}

function parsePluginSurfaces(value: unknown): PluginSurfacePresence | undefined {
  if (value === undefined || value === null || typeof value !== "object") return undefined;
  // Each surface is an independent fact; one unrecognized value must not
  // discard the others under version skew.
  const surfaces = Object.entries(value).flatMap(([surface, state]: [string, unknown]) => {
    const parsed = parsePluginSurfaceState(state);
    return parsed === undefined ? [] : [[surface, parsed] as const];
  });
  return surfaces.length === 0 ? undefined : Object.fromEntries(surfaces);
}

export function parseSessionStatus(value: unknown): SessionStatus {
  const record = requireRecord(value);
  return {
    sessionId: requireString(record, "sessionId"),
    ...optionalField("pluginSurfaces", parsePluginSurfaces(record["pluginSurfaces"])),
    ...optionalField("persisted", parseOptionalBoolean(record["persisted"], "persisted")),
    ...optionalField("turnStartedAt", optionalString(record, "turnStartedAt")),
    ...optionalField("lastActivityAt", optionalString(record, "lastActivityAt")),
    isStreaming: requireBoolean(record, "isStreaming"),
    isCompacting: requireBoolean(record, "isCompacting"),
    isBashRunning: requireBoolean(record, "isBashRunning"),
    ...optionalField("isStopping", parseOptionalBoolean(record["isStopping"], "isStopping")),
    pendingMessageCount: requireNumber(record, "pendingMessageCount"),
    // Named explicitly because this parser builds its result field by field: a
    // field it does not name is dropped in silence, and the session row then
    // shows the grey dot that means nothing is happening while the
    // conversation says "idle . 3 background runs".
    ...optionalField("backgroundRunCount", optionalNumber(record, "backgroundRunCount")),
    ...optionalField("declaredStates", parseDeclaredStatesField(record["declaredStates"])),
    queuedMessages: record["queuedMessages"] === undefined ? [] : arrayOf(parseQueuedSessionMessage)(record["queuedMessages"]),
    ...optionalField("activity", record["activity"] === undefined ? undefined : parseSessionActivity(record["activity"])),
    ...optionalField("messageCount", optionalNumber(record, "messageCount")),
    tokens: parseTokens(record["tokens"]),
    cost: requireNumber(record, "cost"),
    ...optionalModel(record["model"]),
    ...optionalContextUsage(record["contextUsage"]),
    ...optionalField("thinkingLevel", optionalString(record, "thinkingLevel")),
    ...optionalPendingDialogs(record["pendingDialogs"]),
    ...optionalField("pendingDialogsRevision", optionalNumber(record, "pendingDialogsRevision")),
    ...optionalField("daemonInstanceId", optionalNonEmptyString(record, "daemonInstanceId")),
    ...optionalStreamPosition(record["streamPosition"]),
    ...optionalExtensionUi(record["extensionUi"]),
    ...optionalExtensionShortcuts(record["extensionShortcuts"]),
  };
}

const WIDGET_PLACEMENTS: Readonly<Record<ExtensionWidgetPlacement, true>> = { aboveEditor: true, belowEditor: true, header: true, footer: true };

/** A widget's placement; one this page does not know reads as pi's default, above the editor. */
function widgetPlacement(value: unknown): ExtensionWidgetPlacement {
  return typeof value === "string" && isWidgetPlacement(value) ? value : "aboveEditor";
}

function isWidgetPlacement(value: string): value is ExtensionWidgetPlacement {
  return Object.hasOwn(WIDGET_PLACEMENTS, value);
}

/** The session's extension shortcuts; an entry that cannot be read is left out, the rest stand. */
function optionalExtensionShortcuts(value: unknown): Pick<SessionStatus, "extensionShortcuts"> | object {
  if (!Array.isArray(value)) return {};
  const shortcuts = value.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const key: unknown = Reflect.get(entry, "key");
    const extension: unknown = Reflect.get(entry, "extension");
    const description: unknown = Reflect.get(entry, "description");
    if (typeof key !== "string" || key === "" || typeof extension !== "string") return [];
    return [{ key, extension, ...(typeof description === "string" && description !== "" ? { description } : {}) }];
  });
  return shortcuts.length === 0 ? {} : { extensionShortcuts: shortcuts };
}

/** What a session's extension autocomplete providers suggest; an item that cannot be read is left out. */
export function parseExtensionCompletions(value: unknown): ExtensionCompletionSuggestions {
  const record = requireRecord(value);
  const prefix = record["prefix"];
  const items = record["items"];
  if (typeof prefix !== "string" || !Array.isArray(items)) throw new Error("Expected extension completions");
  return {
    prefix,
    items: items.flatMap((entry: unknown) => {
      if (typeof entry !== "object" || entry === null) return [];
      const itemValue: unknown = Reflect.get(entry, "value");
      const label: unknown = Reflect.get(entry, "label");
      const description: unknown = Reflect.get(entry, "description");
      if (typeof itemValue !== "string" || typeof label !== "string") return [];
      return [{ value: itemValue, label, ...(typeof description === "string" ? { description } : {}) }];
    }),
  };
}

export function parseTerminalInputDelivered(value: unknown): { consumed: boolean } {
  const consumed = requireRecord(value)["consumed"];
  if (typeof consumed !== "boolean") throw new Error("Expected a delivered terminal key");
  return { consumed };
}

export function parseExtensionCompletionApplied(value: unknown): ExtensionCompletionApplied {
  const record = requireRecord(value);
  const text = record["text"];
  const cursor = record["cursor"];
  if (typeof text !== "string" || typeof cursor !== "number") throw new Error("Expected an applied extension completion");
  return { text, cursor };
}

/** A started extension shortcut: its handler runs on the daemon, and what it shows arrives as it does in pi. */
export function parseShortcutStarted(value: unknown): { started: true } {
  const record = requireRecord(value);
  if (record["started"] !== true) throw new Error("Expected a started extension shortcut");
  return { started: true };
}

/**
 * What the session's extensions left standing. Read field by field and never fatal: a value this
 * build cannot read is left out, so it can never cost the whole status (review 1005).
 */
function optionalExtensionUi(value: unknown): Pick<SessionStatus, "extensionUi"> | object {
  if (typeof value !== "object" || value === null) return {};
  const strings = (items: unknown): string[] | undefined => (Array.isArray(items) && items.every((item) => typeof item === "string") ? items : undefined);
  const text = (key: string): string | undefined => {
    const field: unknown = Reflect.get(value, key);
    return typeof field === "string" && field !== "" ? field : undefined;
  };
  const statusList: unknown = Reflect.get(value, "statuses");
  const statuses = Array.isArray(statusList) ? statusList.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const key: unknown = Reflect.get(entry, "key");
    const statusText: unknown = Reflect.get(entry, "text");
    return typeof key === "string" && typeof statusText === "string" && statusText !== "" ? [{ key, text: statusText }] : [];
  }) : [];
  const widgetList: unknown = Reflect.get(value, "widgets");
  const widgets = Array.isArray(widgetList) ? widgetList.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const key: unknown = Reflect.get(entry, "key");
    const lines = strings(Reflect.get(entry, "lines"));
    if (typeof key !== "string" || lines === undefined) return [];
    const placement = widgetPlacement(Reflect.get(entry, "placement"));
    const extension = widgetExtension(Reflect.get(entry, "extension"));
    return [{ key, placement, lines, ...(extension === undefined ? {} : { extension }) }];
  }) : [];
  const workingMessage = text("workingMessage");
  const workingFrames = strings(Reflect.get(value, "workingFrames"));
  const hiddenThinkingLabel = text("hiddenThinkingLabel");
  const title = text("title");
  const completionValue: unknown = Reflect.get(value, "completion");
  const triggerCharacters = typeof completionValue === "object" && completionValue !== null ? strings(Reflect.get(completionValue, "triggerCharacters")) : undefined;
  const standing: NonNullable<SessionStatus["extensionUi"]> = {
    ...(statuses.length === 0 ? {} : { statuses }),
    ...(widgets.length === 0 ? {} : { widgets }),
    ...(workingMessage === undefined ? {} : { workingMessage }),
    ...(Reflect.get(value, "workingHidden") === true ? { workingHidden: true as const } : {}),
    ...(workingFrames === undefined ? {} : { workingFrames }),
    ...(hiddenThinkingLabel === undefined ? {} : { hiddenThinkingLabel }),
    ...(title === undefined ? {} : { title }),
    ...(triggerCharacters === undefined ? {} : { completion: { triggerCharacters } }),
    ...(Reflect.get(value, "toolsExpanded") === true ? { toolsExpanded: true as const } : {}),
    ...(Reflect.get(value, "terminalInput") === true ? { terminalInput: true as const } : {}),
  };
  return Object.keys(standing).length === 0 ? {} : { extensionUi: standing };
}

/** Who set a widget; dropped whole when its id or title cannot be read, so the widget stands under its key. */
function widgetExtension(value: unknown): { id: string; title: string; surface?: string } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const id: unknown = Reflect.get(value, "id");
  const title: unknown = Reflect.get(value, "title");
  const surface: unknown = Reflect.get(value, "surface");
  if (typeof id !== "string" || id === "" || typeof title !== "string" || title === "") return undefined;
  return { id, title, ...(typeof surface === "string" && surface !== "" ? { surface } : {}) };
}

function optionalStreamPosition(value: unknown): { streamPosition?: { seq: number; epoch: string } } {
  if (typeof value !== "object" || value === null) return {};
  const seq: unknown = Reflect.get(value, "seq");
  const epoch: unknown = Reflect.get(value, "epoch");
  return typeof seq === "number" && Number.isFinite(seq) && typeof epoch === "string" ? { streamPosition: { seq, epoch } } : {};
}

/** The transcript tail read (P2 slice c): the last page and the stream position it is current through. */
export function parseSessionTranscriptTail(value: unknown): SessionTranscriptTail {
  const record = requireRecord(value);
  return { page: parseMessagePage(record["page"]), stream: parseSessionStreamSnapshot(record["stream"]) };
}

export function parseSessionStreamSnapshot(value: unknown): SessionStreamSnapshot {
  const record = requireRecord(value);
  const epoch = record["epoch"];
  return {
    seq: requireNumber(record, "seq"),
    ...(typeof epoch === "string" ? { epoch } : {}),
    partial: record["partial"] ?? null,
  };
}

/**
 * The sync reply's three kinds, exactly as the server documents them. An
 * unknown kind throws: the caller answers it with a full resync, which is
 * what an unreadable verdict means anyway.
 */
export function parseSessionStreamSync(value: unknown): SessionStreamSync {
  const record = requireRecord(value);
  const kind = record["kind"];
  if (kind === "replay") {
    const frames: unknown = record["frames"];
    if (!Array.isArray(frames) || frames.some((frame) => typeof frame !== "string")) throw new Error("Invalid stream sync frames");
    return { kind, sinceSeq: requireNumber(record, "sinceSeq"), frames: frames.map((frame) => String(frame)) };
  }
  if (kind === "resync") return { kind, sinceSeq: requireNumber(record, "sinceSeq") };
  if (kind === "snapshot") return { kind, seq: requireNumber(record, "seq"), partial: record["partial"] ?? null };
  throw new Error("Invalid stream sync kind");
}

export function parseSessionStatusCatalogSnapshot(value: unknown): SessionStatusCatalogSnapshot {
  const record = requireRecord(value);
  const statuses = arrayOf(parseSessionStatus)(record["statuses"]);
  const seen = new Set<string>();
  for (const status of statuses) {
    if (seen.has(status.sessionId)) throw new Error("Duplicate session status in catalog");
    seen.add(status.sessionId);
  }
  const daemonInstanceId = optionalNonEmptyString(record, "daemonInstanceId");
  return {
    statuses,
    generatedAt: requireString(record, "generatedAt"),
    // Optional, unlike the notifications catalog's id: a daemon that predates
    // the field must still serve hydration, which only loses the epoch guard,
    // not the catalog itself.
    ...(daemonInstanceId === undefined ? {} : { daemonInstanceId }),
  };
}

export function parseSessionUnreadCatalogSnapshot(value: unknown): SessionUnreadCatalogSnapshot {
  const record = requireRecord(value);
  const catalogRevision = requireNonNegativeSafeInteger(record, "catalogRevision");
  const sessions = boundedArrayOf(record["sessions"], parseSessionUnreadSummary, SESSION_UNREAD_LIMIT, "sessions");
  assertUniqueUnreadSummaries(sessions);
  assertUnreadNewestFirst(sessions);
  if (sessions.some((summary) => summary.completionOrder > catalogRevision)) {
    throw new Error("Session unread completion order exceeds catalog revision");
  }
  return {
    catalogId: requireBoundedNonEmptyString(record, "catalogId", SESSION_UNREAD_CATALOG_ID_MAX_LENGTH),
    catalogRevision,
    sessions,
  };
}

/**
 * The acknowledge reply: the catalog, plus what the daemon did with the
 * request. A host predating the field says nothing, which is read as accepted -
 * that is the behaviour those hosts already had.
 */
export function parseSessionUnreadAcknowledgeResponse(value: unknown): SessionUnreadAcknowledgeResponse {
  const snapshot = parseSessionUnreadCatalogSnapshot(value);
  const outcome = requireRecord(value)["outcome"];
  if (outcome === undefined) return snapshot;
  if (outcome !== "acknowledged" && outcome !== "superseded" && outcome !== "stale-epoch") {
    throw new Error("Invalid session unread acknowledge outcome");
  }
  return { ...snapshot, outcome };
}

export function parseSessionUnreadEvent(value: unknown): SessionUnreadEvent {
  const record = requireRecord(value);
  if (record["type"] !== "sessions.unread") throw new Error("Invalid session unread event type");
  const sessionId = requireBoundedNonEmptyString(record, "sessionId", SESSION_UNREAD_SESSION_ID_MAX_LENGTH);
  const cwd = requireBoundedNonEmptyString(record, "cwd", SESSION_UNREAD_CWD_MAX_LENGTH);
  const catalogRevision = requirePositiveSafeInteger(record, "catalogRevision");
  const unread = record["unread"] === null ? null : parseSessionUnreadSummary(record["unread"]);
  if (unread !== null && (unread.sessionId !== sessionId || unread.cwd !== cwd)) {
    throw new Error("Session unread event identity mismatch");
  }
  if (unread !== null && unread.completionOrder > catalogRevision) {
    throw new Error("Session unread completion order exceeds catalog revision");
  }
  return {
    type: "sessions.unread",
    catalogId: requireBoundedNonEmptyString(record, "catalogId", SESSION_UNREAD_CATALOG_ID_MAX_LENGTH),
    catalogRevision,
    sessionId,
    cwd,
    unread,
  };
}

/**
 * Validate a startup progress frame. The browser substitutes its own wording
 * from this event, so a malformed frame must be dropped rather than rendered:
 * `startupToken` is the routing key when present, and an activity missing its
 * phase or label could otherwise blank out or freeze the text a user is reading
 * while they wait. An absent token is valid — an open routes by session id — but
 * a present empty one is not, since it could match no row honestly.
 */
export function parseSessionStartupProgressEvent(value: unknown): SessionStartupProgressEvent {
  const record = requireRecord(value);
  if (record["type"] !== "session.startup") throw new Error("Invalid session startup event type");
  const startupToken = optionalString(record, "startupToken");
  if (startupToken === "") throw new Error("Expected non-empty string field: startupToken");
  return {
    type: "session.startup",
    ...optionalField("startupToken", startupToken),
    activity: parseSessionActivity(record["activity"]),
  };
}

function parseSessionActivity(value: unknown): SessionActivity {
  const record = requireRecord(value);
  return {
    sessionId: requireNonEmptyString(record, "sessionId"),
    phase: requireSessionActivityPhase(record, "phase"),
    label: requireNonEmptyString(record, "label"),
    ...optionalField("detail", optionalString(record, "detail")),
    at: requireNonEmptyString(record, "at"),
    ...optionalField("startup", optionalActivityStartupMarker(record)),
    ...optionalField("step", parseSessionStep(record["step"])),
    ...optionalField("stepSince", optionalString(record, "stepSince")),
  };
}

/**
 * The startup marker says the activity is a session opening rather than work in
 * progress, which decides whether "Stop Active Work" is offered and whether a
 * reload is blocked. A malformed marker is rejected rather than guessed at.
 */
function optionalActivityStartupMarker(record: Record<string, unknown>): boolean | undefined {
  const value = record["startup"];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error("Expected optional boolean field: startup");
  return value;
}

function requireSessionActivityPhase(record: Record<string, unknown>, key: string): SessionActivity["phase"] {
  const value = requireString(record, key);
  if (value !== "active" && value !== "idle" && value !== "error") throw new Error(`Expected session activity phase field: ${key}`);
  return value;
}

/**
 * Socket stream frame validation. The session and realtime sockets accept only
 * the frame types validated here: these frames render transcript content,
 * status, and workspace state straight into the UI, so a malformed frame must
 * be dropped at the socket boundary rather than trusted on its type name
 * alone. Each validator rebuilds the event from checked fields only, so stray
 * fields do not pass the boundary either.
 */
export function parseSessionStreamEvent(value: unknown): SessionUiEvent {
  const record = requireRecord(value);
  switch (record["type"]) {
    case "message.append":
      // The message payload is a projected Pi message; only its presence is
      // guaranteed at this boundary.
      return {
        type: "message.append",
        message: requirePresent(record, "message"),
        ...optionalField("clientMessageId", optionalString(record, "clientMessageId")),
        ...(record["echo"] === true ? { echo: true } : {}),
      };
    case "assistant.delta":
      return { type: "assistant.delta", text: requireString(record, "text") };
    case "assistant.thinking.delta":
      return { type: "assistant.thinking.delta", text: requireString(record, "text"), ...optionalField("contentIndex", optionalNumber(record, "contentIndex")) };
    case "tool.start":
      return {
        type: "tool.start",
        toolName: requireString(record, "toolName"),
        toolCallId: requireString(record, "toolCallId"),
        summary: requireString(record, "summary"),
        ...optionalField("args", record["args"]),
        ...optionalField("drawnCall", drawnLines(record["drawnCall"])),
      };
    case "tool.update":
      return {
        type: "tool.update",
        toolName: requireString(record, "toolName"),
        toolCallId: requireString(record, "toolCallId"),
        text: requireString(record, "text"),
        ...optionalField("content", record["content"]),
        ...optionalField("details", record["details"]),
        ...optionalField("drawnResult", drawnLines(record["drawnResult"])),
      };
    case "tool.end":
      return {
        type: "tool.end",
        toolName: requireString(record, "toolName"),
        toolCallId: requireString(record, "toolCallId"),
        text: requireString(record, "text"),
        isError: requireBoolean(record, "isError"),
        ...optionalField("content", record["content"]),
        ...optionalField("details", record["details"]),
        ...optionalField("drawnResult", drawnLines(record["drawnResult"])),
        ...optionalField("durationMs", recordedDurationMs(record)),
      };
    case "shell.start":
      return {
        type: "shell.start",
        command: requireString(record, "command"),
        ...optionalField("excludeFromContext", parseOptionalBoolean(record["excludeFromContext"], "excludeFromContext")),
      };
    case "shell.chunk":
      return { type: "shell.chunk", chunk: requireString(record, "chunk") };
    case "shell.end":
      return {
        type: "shell.end",
        ...optionalField("output", optionalString(record, "output")),
        ...optionalField("exitCode", optionalNumberOrNull(record, "exitCode")),
        ...optionalField("cancelled", parseOptionalBoolean(record["cancelled"], "cancelled")),
        ...optionalField("truncated", parseOptionalBoolean(record["truncated"], "truncated")),
        ...optionalField("fullOutputPath", optionalString(record, "fullOutputPath")),
        ...optionalField("fullOutputError", optionalString(record, "fullOutputError")),
        ...optionalField("isError", parseOptionalBoolean(record["isError"], "isError")),
      };
    case "agent.start":
      return { type: "agent.start" };
    case "agent.end":
      return { type: "agent.end" };
    case "message.end":
      return { type: "message.end", ...optionalField("message", record["message"]) };
    case "status.update":
      return { type: "status.update", status: parseSessionStatus(record["status"]) };
    case "activity.update":
      return { type: "activity.update", activity: parseSessionActivity(record["activity"]) };
    case "session.stopped":
      return parseSessionStoppedEvent(record);
    case "command.output":
      return parseCommandOutputEvent(record);
    case "extension.ui":
      return parseExtensionUiEvent(record);
    case "session.error":
      return { type: "session.error", message: requireString(record, "message") };
    case "session.name":
      return parseSessionNameEvent(record);
    case "session.created":
      return { type: "session.created", session: parseSessionInfo(record["session"]) };
    case "command.failed":
      return { type: "command.failed", clientMessageId: requireString(record, "clientMessageId"), message: requireString(record, "message"), returned: arrayOf(parseQueuedSessionMessage)(record["returned"]) };
    case "session.replaced":
      return { type: "session.replaced", sessionId: requireString(record, "sessionId"), session: parseSessionInfo(record["session"]), returned: arrayOf(parseQueuedSessionMessage)(record["returned"]), ...optionalField("commandClientMessageId", optionalString(record, "commandClientMessageId")) };
    case "pi.event":
      return { type: "pi.event", eventType: requireString(record, "eventType"), ...optionalField("bus", parseBusFrame(record["bus"])) };
    case "attempt.retry":
      return parseAttemptRetryEvent(record);
    case "prompt.accepted":
      return { type: "prompt.accepted", clientMessageId: requireString(record, "clientMessageId") };
    case "prompt.withdrawn":
      return { type: "prompt.withdrawn", clientMessageId: requireString(record, "clientMessageId") };
    case "prompt.consumed":
      return { type: "prompt.consumed", clientMessageId: requireString(record, "clientMessageId") };
    case "operation.applied": {
      const clientMessageId = optionalString(record, "clientMessageId");
      return { type: "operation.applied", deviceId: requireString(record, "deviceId"), seq: requireNumber(record, "seq"), ...(record["operationSeq"] === undefined ? {} : { operationSeq: requireNumber(record, "operationSeq") }), appliedThrough: requireNumber(record, "appliedThrough"), outcome: parseAppliedOutcome(record["outcome"]), ...(clientMessageId === undefined ? {} : { clientMessageId }) };
    }
    case "prompt.refused":
      return { type: "prompt.refused", clientMessageId: requireString(record, "clientMessageId"), message: requireString(record, "message") };
    case "command.settled":
      return { type: "command.settled", clientMessageId: requireString(record, "clientMessageId"), notices: arrayOf(parseCommandNotice)(record["notices"]) };
    case "activity.changed":
      return { type: "activity.changed" };
    default:
      throw new Error("Unsupported session stream event type");
  }
}

type RealtimeStreamEvent =
  | Extract<GlobalSessionEvent, { type: "status.update" | "activity.update" | "session.name" | "session.created" }>
  | TerminalUiEvent
  | MachineStatusUiEvent
  | WorkspaceChangedUiEvent
  | PinsChangedUiEvent
  | PluginsChangedUiEvent;

export function parseRealtimeStreamEvent(value: unknown): RealtimeStreamEvent {
  const record = requireRecord(value);
  switch (record["type"]) {
    case "status.update":
      return { type: "status.update", status: parseSessionStatus(record["status"]) };
    case "activity.update":
      return { type: "activity.update", activity: parseSessionActivity(record["activity"]) };
    case "session.name":
      return parseSessionNameEvent(record);
    case "session.created":
      return { type: "session.created", session: parseSessionInfo(record["session"]) };
    case "terminal.created":
      return { type: "terminal.created", terminal: parseTerminalInfo(record["terminal"]) };
    case "terminal.exited":
      return { type: "terminal.exited", terminal: parseTerminalInfo(record["terminal"]) };
    case "terminal.closed":
      return {
        type: "terminal.closed",
        terminalId: requireNonEmptyString(record, "terminalId"),
        cwd: requireNonEmptyString(record, "cwd"),
      };
    case "machine.status":
      return { type: "machine.status", status: requireMachineStatusSnapshot(record["status"]) };
    case "workspace.changed":
      return { type: "workspace.changed", cwd: requireNonEmptyString(record, "cwd") };
    case "pins.changed":
      return { type: "pins.changed" };
    case "plugins.changed":
      return { type: "plugins.changed" };
    default:
      throw new Error("Unsupported realtime stream event type");
  }
}

function requirePresent(record: Record<string, unknown>, key: string): unknown {
  const value = record[key];
  if (value === undefined) throw new Error(`Expected field: ${key}`);
  return value;
}

function optionalNumberOrNull(record: Record<string, unknown>, key: string): number | null | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number") throw new Error(`Expected optional number|null field: ${key}`);
  return value;
}

function parseAttemptRetryEvent(record: Record<string, unknown>): Extract<SessionUiEvent, { type: "attempt.retry" }> {
  const state = record["state"];
  if (state !== "pending" && state !== "unreplaced") throw new Error("Invalid retried attempt state");
  return { type: "attempt.retry", state, messages: parseUnknownArray(record["messages"]) };
}

function parseSessionStoppedEvent(record: Record<string, unknown>): Extract<SessionUiEvent, { type: "session.stopped" }> {
  const cause = record["cause"];
  if (cause !== "user" && cause !== "closed") throw new Error("Invalid stop cause");
  return { type: "session.stopped", cause };
}

function parseCommandOutputEvent(record: Record<string, unknown>): Extract<SessionUiEvent, { type: "command.output" }> {
  const level = requireString(record, "level");
  if (level !== "info" && level !== "success" && level !== "error") throw new Error("Invalid command output level");
  return {
    type: "command.output",
    level,
    message: requireString(record, "message"),
  };
}

function parseCommandNotice(value: unknown): { level: ExtensionNoticeLevel; message: string } {
  const record = requireRecord(value);
  return { level: parseNoticeLevel(record["level"]), message: requireString(record, "message") };
}

function parseNoticeLevel(value: unknown): ExtensionNoticeLevel {
  if (value !== "info" && value !== "warning" && value !== "error") throw new Error("Invalid extension notice level");
  return value;
}

/** A kind this build does not know drops the frame, as an unknown type does. */
function parseExtensionUiEvent(record: Record<string, unknown>): Extract<SessionUiEvent, { type: "extension.ui" }> {
  if (record["kind"] === "editorText") {
    const mode = requireString(record, "mode");
    if (mode !== "set" && mode !== "paste") throw new Error("Invalid extension editor text mode");
    return { type: "extension.ui", kind: "editorText", mode, text: requireString(record, "text") };
  }
  if (record["kind"] !== "notify") throw new Error("Invalid extension UI kind");
  const level = requireString(record, "level");
  if (level !== "info" && level !== "warning" && level !== "error") throw new Error("Invalid extension notice level");
  return { type: "extension.ui", kind: "notify", level, message: requireString(record, "message") };
}

function parseSessionNameEvent(record: Record<string, unknown>): Extract<SessionUiEvent, { type: "session.name" }> {
  return {
    type: "session.name",
    sessionId: requireNonEmptyString(record, "sessionId"),
    ...optionalField("name", optionalString(record, "name")),
  };
}

function parseSessionUnreadSummary(value: unknown): SessionUnreadSummary {
  const record = requireRecord(value);
  const completedAt = requireBoundedNonEmptyString(
    record,
    "completedAt",
    SESSION_UNREAD_COMPLETED_AT_MAX_LENGTH,
  );
  const completedDate = new Date(completedAt);
  if (!Number.isFinite(completedDate.getTime()) || completedDate.toISOString() !== completedAt) {
    throw new Error("Invalid canonical session unread completion time");
  }
  return {
    sessionId: requireBoundedNonEmptyString(record, "sessionId", SESSION_UNREAD_SESSION_ID_MAX_LENGTH),
    cwd: requireBoundedNonEmptyString(record, "cwd", SESSION_UNREAD_CWD_MAX_LENGTH),
    completionOrder: requirePositiveSafeInteger(record, "completionOrder"),
    completedAt,
  };
}

function assertUniqueUnreadSummaries(summaries: readonly SessionUnreadSummary[]): void {
  const identities = summaries.map((summary) => JSON.stringify([summary.sessionId, summary.cwd]));
  if (new Set(identities).size !== identities.length) throw new Error("Duplicate session unread identity");
  const completionOrders = summaries.map((summary) => summary.completionOrder);
  if (new Set(completionOrders).size !== completionOrders.length) throw new Error("Duplicate session unread completion order");
}

function assertUnreadNewestFirst(summaries: readonly SessionUnreadSummary[]): void {
  for (let index = 1; index < summaries.length; index += 1) {
    const previous = summaries[index - 1];
    const current = summaries[index];
    if (previous === undefined || current === undefined || previous.completionOrder <= current.completionOrder) {
      throw new Error("Session unread summaries are not newest-first");
    }
  }
}

function requireBoundedNonEmptyString(record: Record<string, unknown>, key: string, maxLength: number): string {
  const value = requireNonEmptyString(record, key);
  if (value.length > maxLength) throw new Error(`String field exceeds limit: ${key}`);
  return value;
}

function optionalBoundedNonEmptyString(record: Record<string, unknown>, key: string, maxLength: number): string | undefined {
  const value = optionalString(record, key);
  if (value === undefined) return undefined;
  if (value === "") throw new Error(`Expected non-empty string field: ${key}`);
  if (value.length > maxLength) throw new Error(`String field exceeds limit: ${key}`);
  return value;
}

function requirePositiveSafeInteger(record: Record<string, unknown>, key: string): number {
  const value = requireNonNegativeSafeInteger(record, key);
  if (value === 0) throw new Error(`Expected positive safe integer field: ${key}`);
  return value;
}

export function parseSessionNotificationInboxSnapshot(value: unknown): SessionNotificationInboxSnapshot {
  const record = requireRecord(value);
  const summary = parseSessionNotificationSummary(record["summary"]);
  const notifications = boundedArrayOf(record["notifications"], parseSessionNotification, SESSION_NOTIFICATION_LIMIT, "notifications");
  assertUniqueNotifications(notifications);
  assertNewestFirst(notifications);
  if (summary.retainedCount !== notifications.length) throw new Error("Notification snapshot retained count mismatch");
  if (summary.highestSeverity !== highestNotificationSeverity(notifications)) throw new Error("Notification snapshot severity mismatch");
  const dismissThrough = parseSessionNotificationDismissThrough(record["dismissThrough"]);
  const newestOrder = notifications[0]?.order ?? 0;
  if (dismissThrough.order !== newestOrder) throw new Error("Notification snapshot dismiss cutoff mismatch");
  if (dismissThrough.overflowWatermark < summary.discardedCount) throw new Error("Notification snapshot overflow cutoff mismatch");
  return {
    daemonInstanceId: requireNonEmptyString(record, "daemonInstanceId"),
    catalogRevision: requireNonNegativeSafeInteger(record, "catalogRevision"),
    summary,
    notifications,
    dismissThrough,
  };
}

/**
 * The dismiss reply: the inbox, plus what the daemon did with the request. A
 * host predating the field says nothing, which is read as dismissed - that is
 * the behaviour those hosts already had.
 */
export function parseSessionNotificationDismissResponse(value: unknown): SessionNotificationDismissResponse {
  const snapshot = parseSessionNotificationInboxSnapshot(value);
  const outcome = requireRecord(value)["outcome"];
  if (outcome === undefined) return snapshot;
  if (outcome !== "dismissed" && outcome !== "stale-instance") {
    throw new Error("Invalid session notification dismiss outcome");
  }
  return { ...snapshot, outcome };
}

export function parseSessionNotificationInboxEvent(value: unknown): SessionNotificationInboxEvent {
  const record = requireRecord(value);
  if (record["type"] !== "notifications.inbox") throw new Error("Invalid notification inbox event type");
  const summary = parseSessionNotificationSummary(record["summary"]);
  const dismissThrough = parseSessionNotificationDismissThrough(record["dismissThrough"]);
  if (dismissThrough.overflowWatermark < summary.discardedCount) throw new Error("Notification event overflow cutoff mismatch");
  const delta = parseSessionNotificationInboxDelta(record["delta"]);
  if (delta.kind === "cleared" && !notificationSummaryIsEmpty(summary)) throw new Error("Notification clear event summary mismatch");
  if (delta.kind === "added" && summary.retainedCount === 0) throw new Error("Notification add event summary mismatch");
  return {
    type: "notifications.inbox",
    daemonInstanceId: requireNonEmptyString(record, "daemonInstanceId"),
    catalogRevision: requireNonNegativeSafeInteger(record, "catalogRevision"),
    summary,
    dismissThrough,
    delta,
  };
}

function parseSessionNotificationSummary(value: unknown): SessionNotificationSummary {
  const record = requireRecord(value);
  const retainedCount = requireNonNegativeSafeInteger(record, "retainedCount");
  if (retainedCount > SESSION_NOTIFICATION_LIMIT) throw new Error("Notification retained count exceeds limit");
  const discardedCount = requireNonNegativeSafeInteger(record, "discardedCount");
  const highestSeverity = optionalSessionNotificationSeverity(record["highestSeverity"]);
  if ((retainedCount === 0) !== (highestSeverity === undefined)) throw new Error("Notification summary severity mismatch");
  return {
    sessionId: requireNonEmptyString(record, "sessionId"),
    cwd: requireNonEmptyString(record, "cwd"),
    inboxRevision: requireNonNegativeSafeInteger(record, "inboxRevision"),
    retainedCount,
    discardedCount,
    ...(highestSeverity === undefined ? {} : { highestSeverity }),
  };
}

function parseSessionNotification(value: unknown): SessionNotification {
  const record = requireRecord(value);
  const message = requireString(record, "message");
  if (new TextEncoder().encode(message).byteLength > SESSION_NOTIFICATION_MESSAGE_BYTES) throw new Error("Notification message exceeds byte limit");
  const receivedAt = requireString(record, "receivedAt");
  if (!Number.isFinite(Date.parse(receivedAt))) throw new Error("Invalid notification receive time");
  const order = requireNonNegativeSafeInteger(record, "order");
  if (order === 0) throw new Error("Invalid notification order");
  // Opaque passthrough: the browser never interprets the dismiss id, it only
  // hands it back through warnings/dismiss. Malformed shapes parse as absent -
  // the record survives, it just loses its off-switch.
  const dismissRaw = record["warningDismiss"];
  const dismissId = isRecord(dismissRaw) ? dismissRaw["id"] : undefined;
  return {
    id: requireNonEmptyString(record, "id"),
    message,
    truncated: requireBoolean(record, "truncated"),
    severity: parseSessionNotificationSeverity(record["severity"]),
    receivedAt,
    order,
    ...(typeof dismissId === "string" && dismissId !== "" ? { warningDismiss: { id: dismissId } } : {}),
  };
}

function parseSessionNotificationDismissThrough(value: unknown): SessionNotificationDismissThrough {
  const record = requireRecord(value);
  return {
    order: requireNonNegativeSafeInteger(record, "order"),
    overflowWatermark: requireNonNegativeSafeInteger(record, "overflowWatermark"),
  };
}

function parseSessionNotificationInboxDelta(value: unknown): SessionNotificationInboxDelta {
  const record = requireRecord(value);
  switch (record["kind"]) {
    case "added": {
      const evictedNotificationId = optionalString(record, "evictedNotificationId");
      return {
        kind: "added",
        notification: parseSessionNotification(record["notification"]),
        ...(evictedNotificationId === undefined ? {} : { evictedNotificationId }),
      };
    }
    case "dismissed": {
      const notificationIds = boundedArrayOf(record["notificationIds"], parseNonEmptyString, SESSION_NOTIFICATION_LIMIT, "notificationIds");
      if (new Set(notificationIds).size !== notificationIds.length) throw new Error("Duplicate dismissed notification id");
      return { kind: "dismissed", notificationIds };
    }
    case "cleared":
      return { kind: "cleared", reason: parseSessionNotificationClearReason(record["reason"]) };
    case "resync":
      return { kind: "resync" };
    default:
      throw new Error("Invalid notification inbox delta");
  }
}

function parseSessionNotificationSeverity(value: unknown): SessionNotificationSeverity {
  if (value !== "info" && value !== "warning" && value !== "error") throw new Error("Invalid notification severity");
  return value;
}

function optionalSessionNotificationSeverity(value: unknown): SessionNotificationSeverity | undefined {
  return value === undefined ? undefined : parseSessionNotificationSeverity(value);
}

function parseSessionNotificationClearReason(value: unknown): SessionNotificationClearReason {
  switch (value) {
    case "runtime-close":
    case "archive":
    case "delete":
    case "restore":
    case "archive-reconcile":
    case "replacement":
    case "initialization-failed":
    case "service-dispose":
      return value;
    default:
      throw new Error("Invalid notification clear reason");
  }
}

function boundedArrayOf<T>(value: unknown, parse: (item: unknown) => T, limit: number, field: string): T[] {
  if (!Array.isArray(value)) throw new Error(`Expected array field: ${field}`);
  if (value.length > limit) throw new Error(`Array field exceeds limit: ${field}`);
  return value.map((item) => parse(item));
}

function parseNonEmptyString(value: unknown): string {
  if (typeof value !== "string" || value === "") throw new Error("Expected non-empty string");
  return value;
}

function requireNonEmptyString(record: Record<string, unknown>, key: string): string {
  const value = requireString(record, key);
  if (value === "") throw new Error(`Expected non-empty string field: ${key}`);
  return value;
}

function requireNonNegativeSafeInteger(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error(`Expected non-negative safe integer field: ${key}`);
  return value;
}

function assertUniqueNotifications(notifications: readonly SessionNotification[]): void {
  if (new Set(notifications.map((notification) => notification.id)).size !== notifications.length) throw new Error("Duplicate notification id");
  if (new Set(notifications.map((notification) => notification.order)).size !== notifications.length) throw new Error("Duplicate notification order");
}

function assertNewestFirst(notifications: readonly SessionNotification[]): void {
  for (let index = 1; index < notifications.length; index += 1) {
    const previous = notifications[index - 1];
    const current = notifications[index];
    if (previous === undefined || current === undefined || previous.order <= current.order) throw new Error("Notifications are not newest-first");
  }
}

function notificationSummaryIsEmpty(summary: SessionNotificationSummary): boolean {
  return summary.retainedCount === 0 && summary.discardedCount === 0;
}

function highestNotificationSeverity(notifications: readonly SessionNotification[]): SessionNotificationSeverity | undefined {
  let highest: SessionNotificationSeverity | undefined;
  for (const notification of notifications) {
    if (notification.severity === "error") return "error";
    if (notification.severity === "warning") highest = "warning";
    else highest ??= "info";
  }
  return highest;
}

export function parseSessionCleanupPreviewResponse(value: unknown): SessionCleanupPreviewResponse {
  const record = requireRecord(value);
  const skippedBusySessionIds = record["skippedBusySessionIds"] === undefined ? undefined : arrayOfString(record["skippedBusySessionIds"], "skippedBusySessionIds");
  return {
    generatedAt: requireString(record, "generatedAt"),
    thresholds: parseSessionCleanupThresholds(record["thresholds"]),
    projects: arrayOf(parseSessionCleanupProjectSummary)(record["projects"]),
    totals: parseSessionCleanupTotals(record["totals"]),
    ...(skippedBusySessionIds === undefined ? {} : { skippedBusySessionIds }),
  };
}

export function parseSessionCleanupExecuteResponse(value: unknown): SessionCleanupExecuteResponse {
  const record = requireRecord(value);
  return {
    ...parseSessionCleanupPreviewResponse(record),
    archivedSessionIds: arrayOfString(record["archivedSessionIds"], "archivedSessionIds"),
    deletedSessionIds: arrayOfString(record["deletedSessionIds"], "deletedSessionIds"),
  };
}

export function parseSessionBulkArchiveResponse(value: unknown): SessionBulkArchiveResponse {
  const record = requireRecord(value);
  if (record["archived"] !== true) throw new Error("Expected bulk archived response");
  return {
    archived: true,
    archivedSessionIds: arrayOfString(record["archivedSessionIds"], "archivedSessionIds"),
    failures: arrayOf(parseSessionBulkFailure)(record["failures"]),
    generatedAt: requireString(record, "generatedAt"),
  };
}

export function parseSessionBulkDeleteArchivedResponse(value: unknown): SessionBulkDeleteArchivedResponse {
  const record = requireRecord(value);
  if (record["deleted"] !== true) throw new Error("Expected bulk deleted response");
  return {
    deleted: true,
    deletedSessionIds: arrayOfString(record["deletedSessionIds"], "deletedSessionIds"),
    failures: arrayOf(parseSessionBulkFailure)(record["failures"]),
    generatedAt: requireString(record, "generatedAt"),
  };
}

function parseSessionBulkFailure(value: unknown): SessionBulkFailure {
  const record = requireRecord(value);
  return { sessionId: requireString(record, "sessionId"), error: requireString(record, "error") };
}

function parseSessionCleanupThresholds(value: unknown): SessionCleanupThresholds {
  const record = requireRecord(value);
  return {
    ...optionalField("archiveIdleDays", optionalNumber(record, "archiveIdleDays")),
    ...optionalField("deleteArchivedDays", optionalNumber(record, "deleteArchivedDays")),
  };
}

function parseSessionCleanupProjectSummary(value: unknown): SessionCleanupProjectSummary {
  const record = requireRecord(value);
  return {
    cwd: requireString(record, "cwd"),
    archiveCount: requireNumber(record, "archiveCount"),
    deleteCount: requireNumber(record, "deleteCount"),
  };
}

function parseSessionCleanupTotals(value: unknown): SessionCleanupTotals {
  const record = requireRecord(value);
  return {
    archiveCount: requireNumber(record, "archiveCount"),
    deleteCount: requireNumber(record, "deleteCount"),
  };
}

function parseQueuedSessionMessage(value: unknown): QueuedSessionMessage {
  const record = requireRecord(value);
  const kind = requireString(record, "kind");
  if (kind !== "steer" && kind !== "followUp") throw new Error("Invalid queued message kind");
  const imageCount = record["imageCount"];
  return { kind, text: requireString(record, "text"), ...optionalField("clientMessageId", optionalString(record, "clientMessageId")), ...(typeof imageCount === "number" && Number.isSafeInteger(imageCount) && imageCount >= 0 ? { imageCount } : {}), ...optionalField("commandClientMessageId", optionalString(record, "commandClientMessageId")) };
}

function parseTokens(value: unknown): SessionStatus["tokens"] {
  const record = requireRecord(value);
  return {
    input: requireNumber(record, "input"),
    output: requireNumber(record, "output"),
    cacheRead: requireNumber(record, "cacheRead"),
    cacheWrite: requireNumber(record, "cacheWrite"),
    total: requireNumber(record, "total"),
  };
}

function parseSessionModel(value: unknown): SessionModel {
  const record = requireRecord(value);
  return { ...optionalField("provider", optionalString(record, "provider")), ...optionalField("id", optionalString(record, "id")), ...optionalField("name", optionalString(record, "name")), ...optionalField("contextWindow", optionalNumber(record, "contextWindow")), ...optionalField("reasoning", record["reasoning"]), ...optionalField("label", optionalString(record, "label")), ...optionalField("rank", optionalNumber(record, "rank")) };
}

function optionalModel(value: unknown): Pick<SessionStatus, "model"> | object {
  if (value === undefined) return {};
  return { model: parseSessionModel(value) };
}

export function parseModelSelectionResponse(value: unknown): ModelSelectionResponse {
  const record = requireRecord(value);
  return { models: arrayOf(parseSessionModel)(record["models"]) };
}

function parseSessionModelCatalogEntry(value: unknown): SessionModelCatalogEntry {
  const record = requireRecord(value);
  return {
    provider: requireString(record, "provider"),
    id: requireString(record, "id"),
    ...optionalField("name", optionalString(record, "name")),
    ...optionalField("contextWindow", optionalNumber(record, "contextWindow")),
    ...optionalField("reasoning", record["reasoning"]),
    ...optionalField("label", optionalString(record, "label")),
    ...optionalField("rank", optionalNumber(record, "rank")),
    enabled: requireBoolean(record, "enabled"),
  };
}

export function parseSessionModelCatalogResponse(value: unknown): SessionModelCatalogResponse {
  const record = requireRecord(value);
  return { models: arrayOf(parseSessionModelCatalogEntry)(record["models"]) };
}

function parseThinkingLevel(value: unknown): string {
  // pi owns the level set; accept any string so a newer pi runtime reporting an
  // unknown level degrades gracefully instead of failing the whole response.
  if (typeof value !== "string") throw new Error("Invalid thinking level");
  return value;
}

export function parseThinkingLevelsResponse(value: unknown): ThinkingLevelsResponse {
  const record = requireRecord(value);
  return { levels: arrayOf(parseThinkingLevel)(record["levels"]) };
}

function parseAuthType(value: unknown): AuthType {
  if (value !== "oauth" && value !== "api_key") throw new Error("Invalid auth type");
  return value;
}

function parseAuthStatusSource(value: unknown): AuthStatusSource {
  if (value !== "stored" && value !== "runtime" && value !== "environment" && value !== "fallback" && value !== "models_json_key" && value !== "models_json_command") throw new Error("Invalid auth status source");
  return value;
}

function parseAuthProviderStatus(value: unknown): AuthProviderStatus {
  const record = requireRecord(value);
  const source = record["source"] === undefined ? undefined : parseAuthStatusSource(record["source"]);
  return { configured: requireBoolean(record, "configured"), ...optionalField("source", source), ...optionalField("label", optionalString(record, "label")) };
}

function parseAuthProviderOption(value: unknown): AuthProviderOption {
  const record = requireRecord(value);
  const loginFlow = record["loginFlow"];
  if (loginFlow !== undefined && loginFlow !== "interactive") throw new Error("Invalid auth provider login flow");
  return {
    id: requireString(record, "id"),
    name: requireString(record, "name"),
    authType: parseAuthType(record["authType"]),
    status: parseAuthProviderStatus(record["status"]),
    ...(loginFlow === undefined ? {} : { loginFlow }),
  };
}

export function parseAuthProvidersResponse(value: unknown): AuthProvidersResponse {
  const record = requireRecord(value);
  return { providers: arrayOf(parseAuthProviderOption)(record["providers"]) };
}

export function parseOAuthFlowState(value: unknown): OAuthFlowState {
  const record = requireRecord(value);
  const flow = {
    flowId: requireString(record, "flowId"),
    providerId: requireString(record, "providerId"),
    providerName: requireString(record, "providerName"),
    status: parseOAuthFlowStatus(record["status"]),
    progress: arrayOf((item) => {
      if (typeof item !== "string") throw new Error("Expected progress item string");
      return item;
    })(record["progress"]),
    ...optionalField("error", optionalString(record, "error")),
    ...optionalField("auth", optionalOAuthAuth(record["auth"])),
    ...optionalField("prompt", optionalOAuthPrompt(record["prompt"])),
    ...optionalField("select", optionalOAuthSelect(record["select"])),
    ...optionalField("info", optionalOAuthInfo(record["info"])),
  };
  return flow;
}

function parseOAuthFlowStatus(value: unknown): OAuthFlowState["status"] {
  if (value !== "running" && value !== "complete" && value !== "error" && value !== "cancelled") throw new Error("Invalid OAuth flow status");
  return value;
}

function optionalOAuthAuth(value: unknown): OAuthFlowState["auth"] | undefined {
  if (value === undefined) return undefined;
  const record = requireRecord(value);
  return {
    url: requireString(record, "url"),
    ...optionalField("instructions", optionalString(record, "instructions")),
    ...optionalField("deviceCode", optionalOAuthDeviceCode(record["deviceCode"])),
  };
}

function optionalOAuthDeviceCode(value: unknown): NonNullable<OAuthFlowState["auth"]>["deviceCode"] | undefined {
  if (value === undefined) return undefined;
  const record = requireRecord(value);
  return {
    userCode: requireString(record, "userCode"),
    ...optionalField("intervalSeconds", optionalNumber(record, "intervalSeconds")),
    ...optionalField("expiresInSeconds", optionalNumber(record, "expiresInSeconds")),
  };
}

function optionalOAuthPrompt(value: unknown): OAuthFlowState["prompt"] | undefined {
  if (value === undefined) return undefined;
  const record = requireRecord(value);
  return {
    requestId: requireString(record, "requestId"),
    message: requireString(record, "message"),
    promptType: parseOAuthPromptType(record["promptType"]),
    ...optionalField("placeholder", optionalString(record, "placeholder")),
    ...optionalField("allowEmpty", optionalBoolean(record, "allowEmpty")),
  };
}

function parseOAuthPromptType(value: unknown): "text" | "secret" | "manual_code" {
  if (value !== "text" && value !== "secret" && value !== "manual_code") throw new Error("Invalid OAuth prompt type");
  return value;
}

function optionalOAuthSelect(value: unknown): OAuthFlowState["select"] | undefined {
  if (value === undefined) return undefined;
  const record = requireRecord(value);
  return { requestId: requireString(record, "requestId"), message: requireString(record, "message"), options: arrayOf(parseCommandOption)(record["options"]) };
}

function optionalOAuthInfo(value: unknown): OAuthFlowState["info"] | undefined {
  if (value === undefined) return undefined;
  return arrayOf((item) => {
    const record = requireRecord(item);
    return {
      message: requireString(record, "message"),
      ...optionalField("links", record["links"] === undefined ? undefined : arrayOf(parseOAuthInfoLink)(record["links"])),
    };
  })(value);
}

function parseOAuthInfoLink(value: unknown): NonNullable<NonNullable<OAuthFlowState["info"]>[number]["links"]>[number] {
  const record = requireRecord(value);
  return { url: requireString(record, "url"), ...optionalField("label", optionalString(record, "label")) };
}

function optionalContextUsage(value: unknown): Pick<SessionStatus, "contextUsage"> | object {
  if (value === undefined) return {};
  const record = requireRecord(value);
  return { contextUsage: { tokens: numberOrNull(record, "tokens"), contextWindow: requireNumber(record, "contextWindow"), percent: numberOrNull(record, "percent") } };
}

export function parseSlashCommand(value: unknown): SlashCommand {
  const record = requireRecord(value);
  const source = requireString(record, "source");
  if (source !== "extension" && source !== "prompt" && source !== "skill" && source !== "builtin") throw new Error("Invalid command source");
  return { name: requireString(record, "name"), source, ...optionalField("description", optionalString(record, "description")), ...optionalField("argumentHint", optionalString(record, "argumentHint")) };
}

export function parseFileSuggestion(value: unknown): FileSuggestion {
  const record = requireRecord(value);
  const kind = requireString(record, "kind");
  if (kind !== "tracked" && kind !== "untracked" && kind !== "other") throw new Error("Invalid file kind");
  return { path: requireString(record, "path"), kind };
}

export function parseFileTreeResponse(value: unknown): FileTreeResponse {
  const record = requireRecord(value);
  return { path: requireString(record, "path"), entries: arrayOf(parseFileTreeEntry)(record["entries"]), scannedAt: requireString(record, "scannedAt"), truncated: requireBoolean(record, "truncated") };
}

function parseFileTreeEntry(value: unknown): FileTreeEntry {
  const record = requireRecord(value);
  const type = requireString(record, "type");
  if (type !== "file" && type !== "directory" && type !== "symlink") throw new Error("Invalid file tree entry type");
  return { name: requireString(record, "name"), path: requireString(record, "path"), type, ...optionalField("size", optionalNumber(record, "size")), ...optionalField("modifiedAt", optionalString(record, "modifiedAt")) };
}

export function parseFileContentResponse(value: unknown): FileContentResponse {
  const record = requireRecord(value);
  const encoding = requireString(record, "encoding");
  if (encoding !== "utf8") throw new Error("Invalid file encoding");
  return { path: requireString(record, "path"), ...optionalField("language", optionalString(record, "language")), ...optionalField("mediaType", optionalFileMediaType(record["mediaType"])), ...optionalField("mimeType", optionalString(record, "mimeType")), encoding, size: requireNumber(record, "size"), modifiedAt: requireString(record, "modifiedAt"), content: requireString(record, "content"), truncated: requireBoolean(record, "truncated"), binary: requireBoolean(record, "binary") };
}

export function parseWriteWorkspaceFileResponse(value: unknown): WriteWorkspaceFileResponse {
  const record = requireRecord(value);
  return {
    path: requireString(record, "path"),
    size: requireNumber(record, "size"),
    modifiedAt: requireString(record, "modifiedAt"),
    created: requireBoolean(record, "created"),
  };
}

export function parseDeleteWorkspaceFileResponse(value: unknown): DeleteWorkspaceFileResponse {
  const record = requireRecord(value);
  return {
    path: requireString(record, "path"),
    existed: requireBoolean(record, "existed"),
  };
}

export function parseMoveWorkspaceFileResponse(value: unknown): MoveWorkspaceFileResponse {
  const record = requireRecord(value);
  return {
    fromPath: requireString(record, "fromPath"),
    toPath: requireString(record, "toPath"),
    size: requireNumber(record, "size"),
    modifiedAt: requireString(record, "modifiedAt"),
  };
}

/** Every media type the published plugin API declares (FileContentMediaType); a file preview of any other kind is refused. */
const FILE_MEDIA_TYPES: Record<FileContentMediaType, true> = { image: true, html: true, pdf: true, markdown: true, audio: true, video: true };

function isFileMediaType(value: unknown): value is FileContentMediaType {
  return typeof value === "string" && Object.hasOwn(FILE_MEDIA_TYPES, value);
}

function optionalFileMediaType(value: unknown): FileContentResponse["mediaType"] | undefined {
  if (value === undefined) return undefined;
  if (!isFileMediaType(value)) throw new Error("Invalid file media type");
  return value;
}

export function parseWorkspaceTrustResponse(value: unknown): WorkspaceTrustResponse {
  const record = requireRecord(value);
  const decision = record["decision"];
  if (decision !== true && decision !== false && decision !== null) throw new Error("Invalid workspace trust decision");
  const response: WorkspaceTrustResponse = { path: requireString(record, "path"), decision, trusted: requireBoolean(record, "trusted") };
  const defaultTrust = PROJECT_TRUST_DEFAULTS.find((known) => known === record["defaultTrust"]);
  return defaultTrust === undefined ? response : { ...response, defaultTrust };
}

export function parseTerminalInfo(value: unknown): TerminalInfo {
  const record = requireRecord(value);
  return { id: requireString(record, "id"), cwd: requireString(record, "cwd"), name: requireString(record, "name"), createdAt: requireString(record, "createdAt"), exited: requireBoolean(record, "exited"), ...optionalField("exitCode", optionalNumber(record, "exitCode")), ...optionalField("commandRunId", optionalString(record, "commandRunId")) };
}

export function parseTerminalCommandRun(value: unknown): TerminalCommandRun {
  const record = requireRecord(value);
  return {
    id: requireString(record, "id"),
    origin: requireString(record, "origin"),
    projectId: requireString(record, "projectId"),
    workspaceId: requireString(record, "workspaceId"),
    terminalId: requireString(record, "terminalId"),
    title: requireString(record, "title"),
    command: requireString(record, "command"),
    status: parseTerminalCommandRunStatus(record["status"]),
    ...optionalField("exitCode", optionalNumber(record, "exitCode")),
    createdAt: requireString(record, "createdAt"),
    ...optionalField("startedAt", optionalString(record, "startedAt")),
    ...optionalField("completedAt", optionalString(record, "completedAt")),
    metadata: parseStringRecord(record["metadata"], "metadata"),
  };
}

function parseTerminalCommandRunStatus(value: unknown): TerminalCommandRunStatus {
  if (value !== "queued" && value !== "running" && value !== "succeeded" && value !== "failed") throw new Error("Invalid terminal command run status");
  return value;
}

function parseStringRecord(value: unknown, key: string): Record<string, string> {
  const record = requireRecord(value);
  return Object.fromEntries(Object.entries(record).map(([field, fieldValue]) => {
    if (typeof fieldValue !== "string") throw new Error(`Expected string record field: ${key}.${field}`);
    return [field, fieldValue];
  }));
}

/**
 * Adapt the tolerant shared snapshot parser to this module's throwing
 * contract, so a malformed payload fails the request or drops the frame
 * exactly like every other parser here.
 */
export function requireMachineStatusSnapshot(value: unknown): MachineStatusSnapshot {
  const snapshot = parseMachineStatusSnapshot(value);
  if (snapshot === undefined) throw new Error("Expected machine status snapshot");
  return snapshot;
}

/**
 * A fleet answer names the server that produced it, because "every machine"
 * means the machines *that* server knows. Machines that fail to parse are
 * dropped rather than rendered as blanks.
 */

export function parsePiWebFleetReport(value: unknown): PiWebFleetReport {
  const record = requireRecord(value);
  return {
    hub: parseFleetIdentity(record["hub"]),
    machines: arrayOf(parseFleetTargetReport)(record["machines"]),
  };
}

export function parsePiWebFleetRunResponse(value: unknown): PiWebFleetRunResponse {
  const record = requireRecord(value);
  const operation = requireString(record, "operation");
  if (operation !== "restart" && operation !== "update") throw new Error("Invalid fleet operation");
  return { operation, hub: parseFleetIdentity(record["hub"]), outcomes: arrayOf(parseFleetOutcome)(record["outcomes"]) };
}

function parseFleetIdentity(value: unknown): PiWebFleetMachineIdentity {
  const record = requireRecord(value);
  return { machineId: requireString(record, "machineId"), name: requireString(record, "name") };
}

function parseFleetTargetReport(value: unknown): PiWebFleetTargetReport {
  const record = requireRecord(value);
  const kind = requireString(record, "kind");
  if (kind !== "local" && kind !== "remote") throw new Error("Invalid machine kind");
  return {
    ...parseFleetIdentity(value),
    kind,
    online: record["online"] === true,
    ...optionalField("reachable", optionalBoolean(record, "reachable")),
    ...optionalField("version", optionalString(record, "version")),
    ...optionalField("piVersion", optionalString(record, "piVersion")),
    ...optionalField("error", optionalString(record, "error")),
  };
}

function parseFleetOutcome(value: unknown): PiWebFleetTargetOutcome {
  const record = requireRecord(value);
  return {
    ...parseFleetIdentity(value),
    started: record["started"] === true,
    ...optionalField("error", optionalString(record, "error")),
  };
}

/**
 * How a config answer's plugin blocks are read. A machine that speaks the private-settings protocol
 * never sends `serverSettings`, and the page drops any that appear. A machine from before the
 * protocol sends its whole file, blocks included; the page keeps them, so a save it sends back
 * (a plugin toggle replaces the plugin map) still carries them and that machine's saver keeps
 * them, instead of dropping them silently. That exposes nothing the answer did not already carry.
 */
type PluginConfigReading = "public" | "olderMachineRaw";

export function parsePiWebConfigResponse(value: unknown): PiWebConfigResponse {
  const record = requireRecord(value);
  const serverSettingsStatus = parseServerSettingsStatus(record);
  const reading: PluginConfigReading = serverSettingsStatus.serverSettingsProtocol === undefined ? "olderMachineRaw" : "public";
  return {
    path: requireString(record, "path"),
    exists: requireBoolean(record, "exists"),
    config: parsePiWebConfigValues(record["config"], reading),
    effectiveConfig: parsePiWebConfigValues(record["effectiveConfig"], reading),
    envOverrides: parsePiWebConfigEnvOverrides(record["envOverrides"]),
    ...serverSettingsStatus,
  };
}

function parsePiWebConfigValues(value: unknown, reading: PluginConfigReading): PiWebConfigValues {
  const record = requireRecord(value);
  return {
    ...optionalField("host", optionalString(record, "host")),
    ...optionalField("port", optionalNumber(record, "port")),
    ...optionalField("allowedHosts", optionalAllowedHosts(record["allowedHosts"])),
    ...optionalField("shortcuts", optionalShortcuts(record["shortcuts"])),
    ...optionalField("plugins", optionalPlugins(record["plugins"], reading)),
    ...optionalField("pathAccess", optionalPathAccess(record["pathAccess"])),
    ...optionalField("uploads", optionalUploads(record["uploads"])),
    ...optionalField("maxUploadBytes", optionalNumber(record, "maxUploadBytes")),
    ...optionalField("logging", optionalLogging(record["logging"])),
    ...optionalField("listTiles", optionalListTiles(record["listTiles"])),
    ...optionalField("theme", optionalSharedTheme(record["theme"])),
    ...optionalField("agent", optionalAgent(record["agent"])),
    ...optionalField("environmentFacts", optionalBoolean(record, "environmentFacts")),
    ...optionalField("piBuiltInExtensions", optionalBoolean(record, "piBuiltInExtensions")),
    ...optionalField("extensionDialogsTimeoutMs", optionalNumber(record, "extensionDialogsTimeoutMs")),
    ...optionalField("updateCommand", optionalString(record, "updateCommand")),
    ...optionalField("autoUpdate", optionalBoolean(record, "autoUpdate")),
    ...optionalField("autoUpdatePackages", optionalBoolean(record, "autoUpdatePackages")),
    ...optionalField("updates", savedUpdateModes(record["updates"])),
  };
}

function optionalSharedTheme(value: unknown): PiWebConfigValues["theme"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB theme field");
  const themeId = value["themeId"];
  const auto = value["auto"];
  if (!isQualifiedThemeId(themeId)) throw new Error("Invalid PI WEB theme.themeId");
  if (typeof auto !== "boolean") throw new Error("Invalid PI WEB theme.auto");
  return { themeId, auto };
}

function isQualifiedThemeId(value: unknown): value is `${string}:${string}` {
  return typeof value === "string" && /^[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*$/u.test(value);
}

function optionalListTiles(value: unknown): PiWebConfigValues["listTiles"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB listTiles field");
  const phone = value["phone"];
  const desktop = value["desktop"];
  if (phone !== undefined && phone !== 1 && phone !== 2) throw new Error("Invalid PI WEB listTiles.phone");
  if (desktop !== undefined && desktop !== 1 && desktop !== 2) throw new Error("Invalid PI WEB listTiles.desktop");
  return { ...optionalField("phone", phone), ...optionalField("desktop", desktop) };
}

function optionalLogging(value: unknown): PiWebConfigValues["logging"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB logging field");
  const level = value["level"];
  if (level !== undefined && level !== "errors" && level !== "requests" && level !== "debug") throw new Error("Invalid PI WEB logging level");
  return {
    ...optionalField("level", level),
    ...optionalField("maxFileMb", optionalNumber(value, "maxFileMb")),
    ...optionalField("keepFiles", optionalNumber(value, "keepFiles")),
  };
}

function optionalAgent(value: unknown): PiWebConfigValues["agent"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB agent field");
  return {
    ...optionalField("command", optionalString(value, "command")),
    ...optionalField("dir", optionalString(value, "dir")),
  };
}

function optionalAllowedHosts(value: unknown): PiWebConfigValues["allowedHosts"] | undefined {
  if (value === undefined) return undefined;
  if (value === true) return true;
  if (isStringArray(value)) return value;
  throw new Error("Invalid PI WEB allowedHosts field");
}

function optionalPathAccess(value: unknown): PiWebConfigValues["pathAccess"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB pathAccess field");
  const allowedPaths = value["allowedPaths"];
  return {
    ...optionalField("allowedPaths", optionalStringArray(allowedPaths, "pathAccess.allowedPaths")),
  };
}

function optionalStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (isNonEmptyStringArray(value)) return value;
  throw new Error(`Invalid PI WEB ${field} field`);
}

function optionalUploads(value: unknown): PiWebConfigValues["uploads"] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB uploads field");
  return {
    ...optionalField("defaultFolder", optionalString(value, "defaultFolder")),
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item !== "");
}

function optionalShortcuts(value: unknown): PiWebShortcutConfig | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB shortcuts field");
  return Object.fromEntries(Object.entries(value).map(([actionId, shortcut]) => {
    if (shortcut !== null && (typeof shortcut !== "string" || shortcut === "")) throw new Error("Invalid PI WEB shortcut field");
    return [actionId, shortcut];
  }));
}

const READ_PLUGIN_CONFIG: Readonly<Record<PluginConfigReading, (plugins: PiWebPluginConfigMap) => PiWebPluginConfigMap>> = {
  public: publicPluginConfig,
  olderMachineRaw: (plugins) => plugins,
};

function optionalPlugins(value: unknown, reading: PluginConfigReading): PiWebPluginConfigMap | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("Invalid PI WEB plugins field");
  return READ_PLUGIN_CONFIG[reading](Object.fromEntries(Object.entries(value).map(([pluginId, config]) => {
    if (!isRecord(config)) throw new Error("Invalid PI WEB plugin config field");
    const enabled = config["enabled"];
    if (enabled !== undefined && typeof enabled !== "boolean") throw new Error("Invalid PI WEB plugin enabled field");
    const settings = config["settings"];
    if (settings !== undefined && !isRecord(settings)) throw new Error("Invalid PI WEB plugin settings field");
    return [pluginId, config];
  })));
}

function parsePiWebConfigEnvOverrides(value: unknown): PiWebConfigEnvOverrides {
  const record = requireRecord(value);
  return {
    host: requireBoolean(record, "host"),
    port: requireBoolean(record, "port"),
    allowedHosts: requireBoolean(record, "allowedHosts"),
  };
}

export function parsePiPackagesResponse(value: unknown): PiPackagesResponse {
  const record = requireRecord(value);
  return { packages: arrayOf(parsePiPackageInfo)(record["packages"]) };
}

export function parsePiPackageMutationResponse(value: unknown): PiPackageMutationResponse {
  const record = requireRecord(value);
  const source = optionalString(record, "source");
  const scope = record["scope"] === undefined ? undefined : parsePiPackageScope(record["scope"]);
  const removed = parseOptionalBoolean(record["removed"], "removed");
  return {
    action: parsePiPackageMutationAction(record["action"]),
    ...optionalField("source", source),
    ...optionalField("scope", scope),
    ...optionalField("removed", removed),
    packages: arrayOf(parsePiPackageInfo)(record["packages"]),
  };
}

function parsePiPackageInfo(value: unknown): PiPackageInfo {
  const record = requireRecord(value);
  return {
    source: requireString(record, "source"),
    scope: parsePiPackageScope(record["scope"]),
    filtered: requireBoolean(record, "filtered"),
    ...optionalField("installedPath", optionalString(record, "installedPath")),
  };
}

function parsePiPackageScope(value: unknown): PiPackageScope {
  if (value !== "user" && value !== "project") throw new Error("Invalid Pi package scope");
  return value;
}

function parsePiPackageMutationAction(value: unknown): PiPackageMutationAction {
  if (value !== "install" && value !== "remove" && value !== "update") throw new Error("Invalid Pi package mutation action");
  return value;
}

export function parsePiWebPluginsResponse(value: unknown): PiWebPluginsResponse {
  const record = requireRecord(value);
  const plugins = arrayOf(parsePiWebPluginInfo)(record["plugins"]);
  if (record["lifecycleVersion"] === undefined) {
    return {
      lifecycleVersion: PI_WEB_PLUGIN_LIFECYCLE_VERSION,
      plugins,
      diagnostics: [],
      serverRuntime: {
        status: "incompatible",
        restartRequired: false,
        message: "PI WEB does not support plugin lifecycle diagnostics. Update and restart PI WEB, then try again.",
        recovery: { ...PI_WEB_PLUGIN_RECOVERY_COMMANDS },
      },
    };
  }
  if (record["lifecycleVersion"] !== PI_WEB_PLUGIN_LIFECYCLE_VERSION) throw new Error("Unsupported PI WEB plugin lifecycle version");
  return {
    lifecycleVersion: PI_WEB_PLUGIN_LIFECYCLE_VERSION,
    plugins,
    diagnostics: arrayOf(parsePiWebPluginDiagnostic)(record["diagnostics"]),
    serverRuntime: parsePiWebPluginRuntimeInfo(record["serverRuntime"]),
  };
}

function parsePiWebPluginInfo(value: unknown): PiWebPluginInfo {
  const record = requireRecord(value);
  const id = requireString(record, "id");
  const server = record["server"] === undefined ? undefined : parsePiWebPluginServerInfo(record["server"], id);
  return {
    id,
    ...optionalField("module", optionalString(record, "module")),
    source: requireString(record, "source"),
    scope: parsePiWebPluginScope(record["scope"]),
    machineSpecific: parseOptionalBoolean(record["machineSpecific"], "machineSpecific") ?? false,
    ...(isSessionCommandList(record["sessionCommands"]) ? { sessionCommands: record["sessionCommands"] } : {}),
    enabled: requireBoolean(record, "enabled"),
    discovered: parseOptionalBoolean(record["discovered"], "discovered") ?? true,
    conflict: parseOptionalBoolean(record["conflict"], "conflict") ?? false,
    ...(server === undefined ? {} : { server }),
    ...(record["models"] === undefined ? {} : { models: arrayOf(parsePiWebPluginModelUse)(record["models"]) }),
  };
}

function parsePiWebPluginModelUse(value: unknown): NonNullable<PiWebPluginInfo["models"]>[number] {
  const record = requireRecord(value);
  return {
    model: requireString(record, "model"),
    calls: requireNumber(record, "calls"),
    inputTokens: requireNumber(record, "inputTokens"),
    outputTokens: requireNumber(record, "outputTokens"),
    reportedCostUsd: requireNumber(record, "reportedCostUsd"),
    unpricedCalls: requireNumber(record, "unpricedCalls"),
  };
}

function parsePiWebPluginServerInfo(value: unknown, pluginId: string): NonNullable<PiWebPluginInfo["server"]> {
  const record = requireRecord(value);
  const state = record["state"];
  const phase = record["phase"];
  if (state !== "active" && state !== "failed" && state !== "incompatible" && state !== "disabled" && state !== "missing" && state !== "unknown") {
    throw new Error("Invalid PI WEB server plugin state");
  }
  if (phase !== undefined && phase !== "import" && phase !== "activate" && phase !== "validate" && phase !== "start" && phase !== "health" && phase !== "stop") {
    throw new Error("Invalid PI WEB server plugin phase");
  }
  const health = record["health"] === undefined ? undefined : parsePiWebPluginHealth(record["health"]);
  const disableCommand = requireString(record, "disableCommand");
  if (disableCommand !== pluginDisableRecoveryCommand(pluginId)) throw new Error("Invalid PI WEB server plugin recovery command");
  return {
    state,
    ...optionalField("desiredRevision", optionalString(record, "desiredRevision")),
    ...optionalField("activeRevision", optionalString(record, "activeRevision")),
    ...(phase === undefined ? {} : { phase }),
    ...optionalField("message", optionalString(record, "message")),
    ...(health === undefined ? {} : { health }),
    staleRevision: requireBoolean(record, "staleRevision"),
    restartRequired: requireBoolean(record, "restartRequired"),
    disableCommand,
  };
}

function parsePiWebPluginHealth(value: unknown): NonNullable<NonNullable<PiWebPluginInfo["server"]>["health"]> {
  const record = requireRecord(value);
  const status = record["status"];
  if (status !== "healthy" && status !== "degraded" && status !== "unhealthy") throw new Error("Invalid PI WEB server plugin health status");
  return { status, ...optionalField("message", optionalString(record, "message")) };
}

function parsePiWebPluginDiagnostic(value: unknown): PiWebPluginsResponse["diagnostics"][number] {
  const record = requireRecord(value);
  const kind = record["kind"];
  const snapshot = record["snapshot"];
  if (kind !== "conflict" && kind !== "discovery") throw new Error("Invalid PI WEB plugin diagnostic kind");
  if (snapshot !== "desired" && snapshot !== "active") throw new Error("Invalid PI WEB plugin diagnostic snapshot");
  return {
    kind,
    snapshot,
    source: requireString(record, "source"),
    message: requireString(record, "message"),
    ...optionalField("pluginId", optionalString(record, "pluginId")),
  };
}

function parsePiWebPluginRuntimeInfo(value: unknown): PiWebPluginsResponse["serverRuntime"] {
  const record = requireRecord(value);
  const status = record["status"];
  const safeStart = record["safeStart"];
  const desiredSafeStart = record["desiredSafeStart"];
  if (status !== "available" && status !== "unavailable" && status !== "incompatible") throw new Error("Invalid PI WEB server-plugin runtime status");
  if (safeStart !== undefined && safeStart !== "bundled-only" && safeStart !== "none") throw new Error("Invalid PI WEB server-plugin safe-start state");
  if (desiredSafeStart !== undefined && desiredSafeStart !== "off" && desiredSafeStart !== "bundled-only" && desiredSafeStart !== "none") {
    throw new Error("Invalid desired PI WEB server-plugin safe-start state");
  }
  return {
    status,
    ...(safeStart === undefined ? {} : { safeStart }),
    ...(desiredSafeStart === undefined ? {} : { desiredSafeStart }),
    restartRequired: requireBoolean(record, "restartRequired"),
    ...optionalField("message", optionalString(record, "message")),
    recovery: parsePiWebPluginRecoveryCommands(record["recovery"]),
  };
}

function parsePiWebPluginRecoveryCommands(value: unknown): PiWebPluginsResponse["serverRuntime"]["recovery"] {
  const record = requireRecord(value);
  const commands = {
    showSafeStart: requireString(record, "showSafeStart"),
    bundledOnly: requireString(record, "bundledOnly"),
    noServerPlugins: requireString(record, "noServerPlugins"),
    clearSafeStart: requireString(record, "clearSafeStart"),
  };
  if (commands.showSafeStart !== PI_WEB_PLUGIN_RECOVERY_COMMANDS.showSafeStart
    || commands.bundledOnly !== PI_WEB_PLUGIN_RECOVERY_COMMANDS.bundledOnly
    || commands.noServerPlugins !== PI_WEB_PLUGIN_RECOVERY_COMMANDS.noServerPlugins
    || commands.clearSafeStart !== PI_WEB_PLUGIN_RECOVERY_COMMANDS.clearSafeStart) {
    throw new Error("Invalid PI WEB server plugin recovery commands");
  }
  return commands;
}

function parsePiWebPluginScope(value: unknown): PiWebPluginScope {
  if (value !== "bundled" && value !== "local" && value !== "user" && value !== "project") throw new Error("Invalid PI WEB plugin scope");
  return value;
}

function parseOptionalBoolean(value: unknown, key: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`Expected optional boolean field: ${key}`);
  return value;
}

export function parsePiWebStatusResponse(value: unknown): PiWebStatusResponse {
  const record = requireRecord(value);
  return {
    packageName: requireString(record, "packageName"),
    generatedAt: requireString(record, "generatedAt"),
    components: parsePiWebComponents(record["components"]),
    release: parsePiWebReleaseStatus(record["release"]),
    commands: parsePiWebCommands(record["commands"]),
    ...optionalField("autoUpdate", lenientAutoUpdateStatus(record["autoUpdate"])),
    ...optionalField("update", lenientUpdateState(record["update"])),
    ...optionalField("waitingForDaemonRestart", lenientNames(record["waitingForDaemonRestart"])),
    ...optionalField("runningSessions", runningSessionNames(record["runningSessions"])),
    ...optionalField("openTerminals", typeof record["openTerminals"] === "number" && Number.isInteger(record["openTerminals"]) && record["openTerminals"] >= 0 ? record["openTerminals"] : undefined),
    ...optionalField("updateModes", lenientUpdateModes(record["updateModes"])),
    ...(record["onMobileData"] === true ? { onMobileData: true as const } : {}),
    messages: arrayOf(parsePiWebStatusMessage)(record["messages"]),
    ...optionalField("piPackages", lenientPiPackageUpdates(record["piPackages"])),
  };
}

/**
 * The saved `updates` of a config, a subject at a time: a whole-config save sends back what it read,
 * so a mode left out here would be erased by the next Settings save.
 */
function savedUpdateModes(value: unknown): Partial<PiWebUpdateModes> | undefined {
  if (!isRecord(value)) return undefined;
  const piWeb = value["piWeb"];
  const extensions = value["extensions"];
  return { ...(isUpdateMode(piWeb) ? { piWeb } : {}), ...(isUpdateMode(extensions) ? { extensions } : {}) };
}

/** Both modes or none: a block a newer machine shaped differently reads as not reported, never as Ask. */
function lenientUpdateModes(value: unknown): PiWebUpdateModes | undefined {
  if (!isRecord(value)) return undefined;
  const piWeb = value["piWeb"];
  const extensions = value["extensions"];
  return isUpdateMode(piWeb) && isUpdateMode(extensions) ? { piWeb, extensions } : undefined;
}

/** Unlike `lenientNames`, an empty list is kept: it says nothing runs, where absence says nothing. */
function runningSessionNames(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;
}

function lenientNames(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.filter((entry): entry is string => typeof entry === "string" && entry !== "");
  return names.length === 0 ? undefined : names;
}

/**
 * A malformed block, or a listing this page does not know (a reason a newer machine adds), is
 * dropped rather than failing the status: absent reads as "not reported", never as "no updates".
 */
function lenientPiPackageUpdates(value: unknown): PiPackageUpdates | undefined {
  if (value === undefined) return undefined;
  try {
    const record = requireRecord(value);
    const listing = requireString(record, "listing");
    if (!isPiPackageListing(listing)) return undefined;
    const entries = parseUnknownArray(record["packages"]).map(lenientPiPackageUpdate);
    const unreadable = entries.flatMap((entry) => ("unreadable" in entry ? [entry.unreadable] : []));
    return {
      listing,
      ...optionalField("checkedAt", optionalString(record, "checkedAt")),
      checking: requireBoolean(record, "checking"),
      ...optionalField("listingError", optionalString(record, "listingError")),
      packages: entries.flatMap((entry) => ("update" in entry ? [entry.update] : [])),
      ...(unreadable.length === 0 ? {} : { unreadable }),
    };
  } catch {
    return undefined;
  }
}

const UNNAMED_PI_PACKAGE = "Unnamed package";

/** An entry this page cannot read, such as a state a newer machine adds, is kept by its name, so the package still shows. */
function lenientPiPackageUpdate(value: unknown): { readonly update: PiPackageUpdate } | { readonly unreadable: string } {
  try {
    return { update: parsePiPackageUpdate(value) };
  } catch {
    const displayName: unknown = isRecord(value) ? value["displayName"] : undefined;
    return { unreadable: typeof displayName === "string" && displayName !== "" ? displayName : UNNAMED_PI_PACKAGE };
  }
}

const PI_PACKAGE_LISTINGS: ReadonlySet<string> = new Set<PiPackageListing>(["listed", "skipped", "no-profile", "failed"]);

function isPiPackageListing(value: string): value is PiPackageListing {
  return PI_PACKAGE_LISTINGS.has(value);
}

const PI_PACKAGE_UPDATE_STATES: ReadonlySet<string> = new Set<PiPackageUpdateState>(["newer", "current", "checking", "pinned", "local", "missing", "failed"]);
const PI_PACKAGE_SOURCE_KINDS: ReadonlySet<string> = new Set<PiPackageSourceKind>(["npm", "git", "local"]);
const PI_PACKAGE_SERVER_PROCESSES: ReadonlySet<string> = new Set<PiPackageServerProcess>(["web", "sessiond"]);

function parsePiPackageUpdate(value: unknown): PiPackageUpdate {
  const record = requireRecord(value);
  const state = requireString(record, "state");
  const kind = requireString(record, "kind");
  if (!isPiPackageUpdateState(state) || !isPiPackageSourceKind(kind)) throw new Error("Invalid pi package update");
  return {
    source: requireString(record, "source"),
    displayName: requireString(record, "displayName"),
    kind,
    ...optionalField("installed", optionalString(record, "installed")),
    ...optionalField("available", optionalString(record, "available")),
    state,
    ...optionalField("error", optionalString(record, "error")),
    serverPluginProcesses: Array.isArray(record["serverPluginProcesses"]) ? record["serverPluginProcesses"].filter(isPiPackageServerProcess) : [],
    ...(record["background"] === true ? { background: true } : {}),
    ...(typeof record["revision"] === "string" && record["revision"] !== "" ? { revision: record["revision"] } : {}),
    ...(record["localChanges"] === true ? { localChanges: true as const } : {}),
  };
}

function isPiPackageServerProcess(value: unknown): value is PiPackageServerProcess {
  return typeof value === "string" && PI_PACKAGE_SERVER_PROCESSES.has(value);
}

function isPiPackageUpdateState(value: string): value is PiPackageUpdateState {
  return PI_PACKAGE_UPDATE_STATES.has(value);
}

function isPiPackageSourceKind(value: string): value is PiPackageSourceKind {
  return PI_PACKAGE_SOURCE_KINDS.has(value);
}

export function parsePiWebRuntimeResponse(value: unknown): PiWebRuntimeResponse {
  const record = requireRecord(value);
  return {
    packageName: requireString(record, "packageName"),
    generatedAt: requireString(record, "generatedAt"),
    components: parsePiWebRuntimeComponents(record["components"]),
    capabilities: parsePiWebCapabilities(record["capabilities"]),
  };
}

function parsePiWebComponents(value: unknown): PiWebStatusResponse["components"] {
  const record = requireRecord(value);
  return { web: parsePiWebComponentStatus(record["web"]), sessiond: parsePiWebComponentStatus(record["sessiond"]) };
}

function parsePiWebRuntimeComponents(value: unknown): PiWebRuntimeResponse["components"] {
  const record = requireRecord(value);
  return { web: parsePiWebRuntimeComponent(record["web"]), sessiond: parsePiWebRuntimeComponent(record["sessiond"]) };
}

function optionalPlatform(value: unknown): PiWebRuntimeComponent["platform"] {
  return value === "linux" || value === "darwin" || value === "win32" || value === "termux" ? value : undefined;
}

function parsePiWebRuntimeComponent(value: unknown): PiWebRuntimeComponent {
  const record = requireRecord(value);
  return {
    component: parsePiWebServiceComponent(record["component"]),
    label: requireString(record, "label"),
    ...optionalField("runtimeVersion", optionalString(record, "runtimeVersion")),
    ...optionalField("piVersion", optionalString(record, "piVersion")),
    ...optionalField("startedAt", optionalNumber(record, "startedAt")),
    ...optionalField("platform", optionalPlatform(record["platform"])),
    available: requireBoolean(record, "available"),
    capabilities: parsePiWebCapabilities(record["capabilities"]),
    ...optionalField("error", optionalString(record, "error")),
  };
}

/**
 * What the page's version strip needs: the version the web server runs, and the installed and
 * running versions of a process that runs a build older than the one installed (`stale`), the web
 * process first. The restart facts are read leniently: a field this page cannot read leaves only the
 * reload offer, which needs the running version alone.
 */
export function parseWebServerVersion(value: unknown): ServerVersionFacts {
  const record = requireRecord(value);
  const components = requireRecord(record["components"]);
  const web = requireRecord(components["web"]);
  const pendingRestart = staleBuild(web, "web") ?? staleBuild(components["sessiond"], "sessiond");
  const sessiond = components["sessiond"];
  return {
    runtimeVersion: optionalString(web, "runtimeVersion"),
    ...daemonVersionOf(sessiond),
    ...(pendingRestart === undefined ? {} : { pendingRestart }),
    ...(isRecord(sessiond) && sessiond["available"] === false ? { sessiondUnavailable: true as const } : {}),
  };
}

/** The build the session daemon runs, only from a daemon that answered. */
function daemonVersionOf(sessiond: unknown): { daemonVersion?: string } {
  const version = isRecord(sessiond) && sessiond["available"] === true ? sessiond["runtimeVersion"] : undefined;
  return typeof version === "string" && version !== "" ? { daemonVersion: version } : {};
}

function staleBuild(component: unknown, process: StaleProcess): PendingRestart | undefined {
  if (!isRecord(component) || component["stale"] !== true) return undefined;
  const installedVersion = component["installedVersion"];
  const runningVersion = component["runtimeVersion"];
  return typeof installedVersion === "string" && typeof runningVersion === "string" ? { process, installedVersion, runningVersion } : undefined;
}

function parsePiWebComponentStatus(value: unknown): PiWebComponentStatus {
  const record = requireRecord(value);
  return {
    component: parsePiWebServiceComponent(record["component"]),
    label: requireString(record, "label"),
    ...optionalField("runtimeVersion", optionalString(record, "runtimeVersion")),
    ...optionalField("installedVersion", optionalString(record, "installedVersion")),
    ...optionalField("piVersion", optionalString(record, "piVersion")),
    ...optionalField("startedAt", optionalNumber(record, "startedAt")),
    ...optionalField("platform", optionalPlatform(record["platform"])),
    stale: requireBoolean(record, "stale"),
    available: requireBoolean(record, "available"),
    ...optionalField("installation", optionalPiWebInstallationInfo(record["installation"])),
    ...optionalField("serviceRestart", optionalPiWebServiceRestartState(record["serviceRestart"])),
    ...optionalField("error", optionalString(record, "error")),
  };
}

const PI_WEB_SERVICE_RESTART_STATES: Readonly<Record<PiWebServiceRestartState, true>> = { "runs-under-service": true, "installation-runs-under-service": true, "other-service": true, "not-under-service-manager": true, unknown: true, "no-service-installed": true };

function isPiWebServiceRestartState(value: unknown): value is PiWebServiceRestartState {
  return typeof value === "string" && Object.hasOwn(PI_WEB_SERVICE_RESTART_STATES, value);
}

/** A state this page does not know, from a newer machine, reads as not reported; the machine's commands still decide the buttons. */
function optionalPiWebServiceRestartState(value: unknown): PiWebServiceRestartState | undefined {
  return isPiWebServiceRestartState(value) ? value : undefined;
}

function optionalPiWebInstallationInfo(value: unknown): PiWebInstallationInfo | undefined {
  if (value === undefined) return undefined;
  const record = requireRecord(value);
  const kind = requireString(record, "kind");
  if (kind !== "pi-package" && kind !== "npm-global" && kind !== "local" && kind !== "docker" && kind !== "unknown") throw new Error("Invalid PI WEB installation kind");
  const scope = record["scope"];
  if (scope !== undefined && scope !== "user" && scope !== "project") throw new Error("Invalid PI WEB installation scope");
  const dockerMode = record["dockerMode"];
  if (dockerMode !== undefined && dockerMode !== "runtime" && dockerMode !== "dev") throw new Error("Invalid PI WEB Docker mode");
  const manager = record["manager"];
  return {
    kind,
    ...optionalField("path", optionalString(record, "path")),
    ...optionalField("source", optionalString(record, "source")),
    ...(scope === undefined ? {} : { scope }),
    ...optionalField("npmRoot", optionalString(record, "npmRoot")),
    ...(dockerMode === undefined ? {} : { dockerMode }),
    ...(manager === "nix" ? { manager } : {}),
  };
}

function parsePiWebReleaseStatus(value: unknown): PiWebReleaseStatus {
  const record = requireRecord(value);
  return {
    packageName: requireString(record, "packageName"),
    ...optionalField("latestVersion", optionalString(record, "latestVersion")),
    updateAvailable: requireBoolean(record, "updateAvailable"),
    ...optionalField("checkedAt", optionalString(record, "checkedAt")),
    ...(record["skipped"] === true ? { skipped: true } : {}),
    ...optionalField("error", optionalString(record, "error")),
  };
}

/** Read leniently: a status from another machine's PI WEB may not carry it, or may carry a later shape. */
function lenientAutoUpdateStatus(value: unknown): PiWebStatusResponse["autoUpdate"] {
  if (!isRecord(value) || typeof value["enabled"] !== "boolean") return undefined;
  const attempted = value["attempted"];
  return {
    enabled: value["enabled"],
    ...(isRecord(attempted) && typeof attempted["version"] === "string" && typeof attempted["at"] === "string" ? { attempted: { version: attempted["version"], at: attempted["at"] } } : {}),
  };
}

/** Read leniently: a status from another machine's older PI WEB carries none. */
function lenientUpdateState(value: unknown): PiWebUpdateState | undefined {
  if (!isRecord(value)) return undefined;
  const kind = value["kind"];
  const text = (key: string): string | undefined => (typeof value[key] === "string" ? value[key] : undefined);
  const withTail = (given: string | undefined): { tail?: string } => (given === undefined ? {} : { tail: given });
  const state = (candidate: PiWebUpdateState): PiWebUpdateState => candidate;
  switch (kind) {
    case "updating": {
      const version = text("version"); const startedAt = text("startedAt");
      return version === undefined || startedAt === undefined ? undefined : state({ kind, version, startedAt, by: value["by"] === "background" ? "background" : "reader", ...withTail(text("tail")) });
    }
    case "failed": {
      const version = text("version"); const at = text("at"); const reason = text("reason");
      return version === undefined || at === undefined || reason === undefined ? undefined : state({ kind, version, at, reason, ...withTail(text("tail")) });
    }
    case "restart-web": {
      const installed = text("installed"); const running = text("running");
      return installed === undefined || running === undefined ? undefined : state({ kind, installed, running });
    }
    case "restart-daemon": {
      const installed = text("installed"); const running = text("running");
      return installed === undefined || running === undefined ? undefined : state({ kind, installed, running, required: value["required"] === true, ...(value["overdue"] === true ? { overdue: true as const } : {}) });
    }
    case "background": {
      const version = text("version");
      return version === undefined ? undefined : state({ kind, version, ...(value["waiting"] === "wifi" || value["waiting"] === "idle" ? { waiting: value["waiting"] } : {}) });
    }
    case "available":
    case "manual": {
      const version = text("version");
      return version === undefined ? undefined : state({ kind, version });
    }
    case "current":
      return state({ kind });
    case "unknown": {
      const reason = value["reason"];
      return reason === "not-checked" || reason === "check-failed" || reason === "no-version" || reason === "daemon-silent" ? state({ kind, reason }) : undefined;
    }
    default:
      return undefined;
  }
}

function parsePiWebCommands(value: unknown): PiWebStatusResponse["commands"] {
  const record = requireRecord(value);
  return {
    ...optionalField("update", optionalString(record, "update")),
    ...optionalField("restart", optionalString(record, "restart")),
    ...optionalField("restartWeb", optionalString(record, "restartWeb")),
    ...optionalField("restartSessiond", optionalString(record, "restartSessiond")),
    ...optionalField("status", optionalString(record, "status")),
    ...optionalField("autoUpdate", optionalString(record, "autoUpdate")),
  };
}

function parsePiWebStatusMessage(value: unknown): PiWebStatusMessage {
  const record = requireRecord(value);
  return {
    id: requireString(record, "id"),
    severity: parsePiWebStatusSeverity(record["severity"]),
    title: requireString(record, "title"),
    body: requireString(record, "body"),
    ...optionalField("command", optionalString(record, "command")),
  };
}

function parsePiWebServiceComponent(value: unknown): PiWebServiceComponent {
  if (value !== "web" && value !== "sessiond") throw new Error("Invalid PI WEB service component");
  return value;
}

function parsePiWebCapabilities(value: unknown): PiWebCapability[] {
  const capabilities = parseKnownPiWebCapabilities(value);
  if (capabilities === undefined) throw new Error("Invalid PI WEB capabilities");
  return capabilities;
}

function parsePiWebStatusSeverity(value: unknown): PiWebStatusSeverity {
  if (value !== "info" && value !== "warning" && value !== "error") throw new Error("Invalid PI WEB status severity");
  return value;
}

export function parseCommandResult(value: unknown): CommandResult {
  const record = requireRecord(value);
  const type = requireString(record, "type");
  if (type === "unsupported") return { type, message: requireString(record, "message") };
  if (type === "select") return { type, requestId: requireString(record, "requestId"), title: requireString(record, "title"), options: arrayOf(parseCommandOption)(record["options"]) };
  if (type === "tree") return { type, tree: parseSessionTreeSnapshot(record["tree"]) };
  if (type === "done") return { type, ...optionalField("message", optionalString(record, "message")), ...(record["format"] === "markdown" ? { format: "markdown" as const } : {}), ...optionalField("folded", optionalFoldedMarkdown(record["folded"])), ...optionalSession(record["session"]), ...optionalField("promptDraft", optionalString(record, "promptDraft")), ...(record["deferred"] === true ? { deferred: true as const } : {}), ...(record["settlesLater"] === true ? SETTLES_LATER : {}) };
  throw new Error("Invalid command result type");
}

const SETTLES_LATER: { readonly settlesLater: true } = { settlesLater: true };

/**
 * Folding is another way to draw the answer's `message`, so an unreadable `folded` leaves the row
 * to the flat message instead of failing the whole answer: no folding is not a failure.
 */
function optionalFoldedMarkdown(value: unknown): FoldedMarkdown | undefined {
  if (value === undefined) return undefined;
  try {
    return parseFoldedMarkdown(value);
  } catch {
    return undefined;
  }
}

function parseFoldedMarkdown(value: unknown): FoldedMarkdown {
  const record = requireRecord(value);
  return { sections: arrayOf(parseFoldedMarkdownSection)(record["sections"]), ...optionalField("footer", optionalString(record, "footer")) };
}

function parseFoldedMarkdownSection(value: unknown): FoldedMarkdownSection {
  const record = requireRecord(value);
  return { title: requireString(record, "title"), markdown: requireString(record, "markdown") };
}

export function parseSessionTreeSnapshot(value: unknown): SessionTreeSnapshot {
  const record = requireRecord(value);
  const nodes = arrayOf(parseSessionTreeNode)(record["nodes"]);
  const nodeIds = new Set(nodes.map((node) => node.id));
  if (nodeIds.size !== nodes.length) throw new Error("Duplicate session tree node id");
  const activeLeafId = requireNullableString(record, "activeLeafId");
  if (activeLeafId !== null && !nodeIds.has(activeLeafId)) throw new Error("Invalid session tree activeLeafId");
  const defaultSelectionId = optionalNonEmptyString(record, "defaultSelectionId");
  return {
    nodes,
    activeLeafId,
    activePathIds: arrayOfNonBlankString(record["activePathIds"], "activePathIds"),
    ...(defaultSelectionId === undefined ? {} : { defaultSelectionId }),
  };
}

function parseSessionTreeNode(value: unknown): SessionTreeNode {
  const record = requireRecord(value);
  return {
    id: requireNonBlankString(record, "id"),
    parentId: requireNullableString(record, "parentId"),
    kind: parseSessionTreeNodeKind(record["kind"]),
    summary: requireString(record, "summary"),
    ...optionalField("timestamp", optionalString(record, "timestamp")),
    ...optionalField("label", optionalString(record, "label")),
  };
}

function parseSessionTreeNodeKind(value: unknown): SessionTreeNodeKind {
  switch (value) {
    case "user":
    case "assistant":
    case "tool-result":
    case "bash":
    case "custom-message":
    case "compaction":
    case "branch-summary":
    case "model-change":
    case "thinking-level-change":
    case "session-info":
    case "label":
    case "custom":
    case "other":
      return value;
    default:
      throw new Error("Invalid session tree node kind");
  }
}

export function parseSessionTreeNavigateResult(value: unknown): SessionTreeNavigateResult {
  const record = requireRecord(value);
  const cancelled = requireBoolean(record, "cancelled");
  if (Object.hasOwn(record, "summaryEntry")) throw new Error("Invalid session tree navigation result field: summaryEntry");
  if (cancelled) {
    rejectResponseField(record, "editorText", "session tree cancellation result");
    const aborted = record["aborted"];
    if (aborted !== undefined && typeof aborted !== "boolean") throw new Error("Expected optional boolean field: aborted");
    return { cancelled, ...(aborted === undefined ? {} : { aborted }) };
  }
  rejectResponseField(record, "aborted", "session tree navigation result");
  return { cancelled, ...optionalField("editorText", optionalString(record, "editorText")) };
}

export function parseSessionTreeForkResult(value: unknown): SessionTreeForkResult {
  const record = requireRecord(value);
  const cancelled = requireBoolean(record, "cancelled");
  if (cancelled) {
    rejectResponseField(record, "session", "session tree fork cancellation result");
    rejectResponseField(record, "promptDraft", "session tree fork cancellation result");
    return { cancelled };
  }
  return {
    cancelled,
    session: parseSessionInfo(record["session"]),
    ...optionalField("promptDraft", optionalString(record, "promptDraft")),
  };
}

function rejectResponseField(record: Record<string, unknown>, field: string, label: string): void {
  if (Object.hasOwn(record, field)) throw new Error(`Invalid ${label} field: ${field}`);
}

function requireNullableString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value !== null && typeof value !== "string") throw new Error(`Expected string or null field: ${key}`);
  if (typeof value === "string" && value.trim() === "") throw new Error(`Expected non-blank string or null field: ${key}`);
  return value;
}

function requireNonBlankString(record: Record<string, unknown>, key: string): string {
  const value = requireString(record, key);
  if (value.trim() === "") throw new Error(`Expected non-blank string field: ${key}`);
  return value;
}

function arrayOfNonBlankString(value: unknown, key: string): string[] {
  const strings = arrayOfString(value, key);
  if (strings.some((item) => item.trim() === "")) throw new Error(`Expected non-blank string array field: ${key}`);
  return strings;
}

function parseCommandOption(value: unknown): CommandOption {
  const record = requireRecord(value);
  return { value: requireString(record, "value"), label: requireString(record, "label"), ...optionalField("description", optionalString(record, "description")) };
}

function optionalSession(value: unknown): Pick<Extract<CommandResult, { type: "done" }>, "session"> | object {
  return value === undefined ? {} : { session: parseSessionInfo(value) };
}

export function parseAccepted(value: unknown): { accepted: true } {
  const record = requireRecord(value);
  if (record["accepted"] !== true) throw new Error("Expected accepted response");
  return { accepted: true };
}

export function parseSavedAttachments(value: unknown): SavedPromptAttachment[] {
  const record = requireRecord(value);
  return arrayOf(parseSavedAttachment)(record["attachments"]);
}

function parseSavedAttachment(value: unknown): SavedPromptAttachment {
  const record = requireRecord(value);
  return { path: requireString(record, "path"), mimeType: requireString(record, "mimeType"), size: requireNumber(record, "size") };
}

export function parseClosed(value: unknown): { closed: true } {
  const record = requireRecord(value);
  if (record["closed"] !== true) throw new Error("Expected closed response");
  return { closed: true };
}

/** `aborted: false` is a Stop the machine ignored: the work it was pressed for had already ended. */
export function parseAborted(value: unknown): { aborted: boolean; discarded: QueuedSessionMessage[] } {
  const record = requireRecord(value);
  if (typeof record["aborted"] !== "boolean") throw new Error("Expected aborted response");
  // Older daemons answer without the queue they emptied; an absent list means
  // "nothing to hand back", not a protocol error.
  const discarded = record["discarded"];
  return { aborted: record["aborted"], discarded: Array.isArray(discarded) ? arrayOf(parseQueuedSessionMessage)(discarded) : [] };
}

export function parseStopped(value: unknown): { stopped: true } {
  const record = requireRecord(value);
  if (record["stopped"] !== true) throw new Error("Expected stopped response");
  return { stopped: true };
}

export function parseArchived(value: unknown): ArchiveSessionsResponse {
  const record = requireRecord(value);
  if (record["archived"] !== true) throw new Error("Expected archived response");
  const sessionIds = record["sessionIds"] === undefined ? undefined : arrayOfString(record["sessionIds"], "sessionIds");
  const archivedCount = optionalNumber(record, "archivedCount");
  const skippedAlreadyArchivedCount = optionalNumber(record, "skippedAlreadyArchivedCount");
  return {
    archived: true,
    ...(sessionIds === undefined ? {} : { sessionIds }),
    ...(archivedCount === undefined ? {} : { archivedCount }),
    ...(skippedAlreadyArchivedCount === undefined ? {} : { skippedAlreadyArchivedCount }),
  };
}

export function parseRestored(value: unknown): { restored: true } {
  const record = requireRecord(value);
  if (record["restored"] !== true) throw new Error("Expected restored response");
  return { restored: true };
}

export function parseDetached(value: unknown): { detached: true } {
  const record = requireRecord(value);
  if (record["detached"] !== true) throw new Error("Expected detached response");
  return { detached: true };
}

export function parseReloaded(value: unknown): { reloaded: true } {
  const record = requireRecord(value);
  if (record["reloaded"] !== true) throw new Error("Expected reloaded response");
  return { reloaded: true };
}

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`Invalid PI WEB ${key} field`);
  return value;
}

function optionalNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number") throw new Error(`Expected optional number field: ${key}`);
  return value;
}

function numberOrNull(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "number") throw new Error(`Expected number|null field: ${key}`);
  return value;
}

function optionalField(key: string, value: unknown): object {
  return value === undefined ? {} : { [key]: value };
}

export function parseInterruptedRunSnapshot(value: unknown): InterruptedRunSnapshot {
  if (!isRecord(value)) return { runs: [] };
  const runs = value["runs"];
  if (!Array.isArray(runs)) return { runs: [] };
  const parsed: InterruptedRunInfo[] = [];
  for (const entry of runs) {
    if (!isRecord(entry)) continue;
    const sessionId = entry["sessionId"];
    const cwd = entry["cwd"];
    const interruptedAt = entry["interruptedAt"];
    if (typeof sessionId !== "string" || sessionId === "") continue;
    if (typeof cwd !== "string" || typeof interruptedAt !== "string") continue;
    parsed.push({ sessionId, cwd, interruptedAt });
  }
  return { runs: parsed };
}

const APPLIED_OUTCOMES: ReadonlySet<string> = new Set<OperationAppliedOutcome>(["accepted", "takenBack", "tooLate"]);

function isAppliedOutcome(value: unknown): value is OperationAppliedOutcome {
  return typeof value === "string" && APPLIED_OUTCOMES.has(value);
}

function parseAppliedOutcome(value: unknown): OperationAppliedOutcome {
  if (!isAppliedOutcome(value)) throw new Error("Expected an operation outcome");
  return value;
}

type OperationStoppedCode = Extract<OperationResult, { status: "stopped" }>["code"];

const STOPPED_CODES: ReadonlySet<string> = new Set<OperationStoppedCode>(["sequence-gap", "sequence-stale"]);

function isStoppedCode(value: unknown): value is OperationStoppedCode {
  return typeof value === "string" && STOPPED_CODES.has(value);
}

function parseStoppedCode(value: unknown): OperationStoppedCode {
  if (!isStoppedCode(value)) throw new Error("Expected a stopped operation code");
  return value;
}

function parseOperationStanding(value: unknown): OperationStanding {
  const record = requireRecord(value);
  const head = requireRecord(record["head"]);
  return { appliedThrough: requireNumber(record, "appliedThrough"), head: { seq: requireNumber(head, "seq"), epoch: requireString(head, "epoch") } };
}

const RESULT_PARSERS: Readonly<Record<OperationResult["status"], (record: Record<string, unknown>, head: { seq: number; clientMessageId: string }) => OperationResult>> = {
  applied: (record, head) => ({ ...head, status: "applied", outcome: parseAppliedOutcome(record["outcome"]) }),
  stopped: (record, head) => ({ ...head, status: "stopped", code: parseStoppedCode(record["code"]), appliedThrough: requireNumber(record, "appliedThrough") }),
  refused: (record, head) => {
    const code = optionalString(record, "code");
    return { ...head, status: "refused", httpStatus: requireNumber(record, "httpStatus"), error: requireString(record, "error"), ...(code === undefined ? {} : { code }) };
  },
  notAttempted: (_record, head) => ({ ...head, status: "notAttempted" }),
};

function isResultStatus(value: unknown): value is OperationResult["status"] {
  return typeof value === "string" && Object.hasOwn(RESULT_PARSERS, value);
}

function parseOperationResult(value: unknown): OperationResult {
  const record = requireRecord(value);
  const status = record["status"];
  if (!isResultStatus(status)) throw new Error("Expected an operation result status");
  return RESULT_PARSERS[status](record, { seq: requireNumber(record, "seq"), clientMessageId: requireString(record, "clientMessageId") });
}

/** What the machine made of a batch: each operation's result, and where this device stands. */
export function parseOperationBatchAnswer(value: unknown): OperationBatchAnswer {
  const record = requireRecord(value);
  return { results: arrayOf(parseOperationResult)(record["results"]), standing: parseOperationStanding(record["standing"]) };
}

const COMMAND_RESULT_STATES: Readonly<Record<CommandResultState["state"], (record: Record<string, unknown>) => CommandResultState>> = {
  done: (record) => ({ state: "done", result: parseCommandResult(record["result"]) }),
  failed: (record) => ({ state: "failed", error: requireString(record, "error") }),
  running: () => ({ state: "running" }),
};

function isCommandResultStateName(value: unknown): value is CommandResultState["state"] {
  return typeof value === "string" && Object.hasOwn(COMMAND_RESULT_STATES, value);
}

export function parseCommandResultState(value: unknown): CommandResultState {
  const record = requireRecord(value);
  const state = record["state"];
  if (!isCommandResultStateName(state)) throw new Error("Expected a command result state");
  return COMMAND_RESULT_STATES[state](record);
}

/**
 * Outcomes keyed by the identity the client asked about. Anything the daemon
 * did not answer for is simply missing, and the caller must keep treating it as
 * unverifiable rather than as a failure.
 */
export function parseOperationOutcomes(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null) return {};
  const record: Record<string, unknown> = { ...value };
  const outcomes: unknown = record["outcomes"];
  if (typeof outcomes !== "object" || outcomes === null) return {};
  const answer: Record<string, string> = {};
  for (const [key, outcome] of Object.entries(outcomes)) {
    if (typeof outcome === "string") answer[key] = outcome;
  }
  return answer;
}

/**
 * The states declared for a session, each owner's list checked on its own: one owner publishing
 * something this page cannot read loses its own states, never the frame or another owner's. Absent
 * stays absent, which a reader takes as a daemon that predates declared states.
 */
function parseDeclaredStatesField(value: unknown): DeclaredSessionState[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const byOwner = new Map<string, unknown[]>();
  for (const entry of value) {
    const owner = isRecord(entry) && typeof entry["owner"] === "string" ? entry["owner"] : undefined;
    if (owner === undefined) continue;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), entry]);
  }
  return [...byOwner.entries()].flatMap(([owner, entries]) => parseDeclaredStates(owner, entries) ?? []);
}
