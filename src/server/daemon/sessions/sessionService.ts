import type {
  ExtensionDialogAnswer,
  ExtensionDialogCloseResponse,
  ModelChoiceScope,
  SavedPromptAttachment,
  SessionBulkArchiveResponse,
  SessionBulkDeleteArchivedResponse,
  SessionBulkMutationRef,
  SessionNotificationCatalogSnapshot,
  SessionNotificationDismissAllRequest,
  SessionNotificationDismissRequest,
  SessionNotificationDismissResponse,
  SessionNotificationInboxSnapshot,
  SessionUnreadAcknowledgeRequest,
  SessionStatusCatalogSnapshot,
  SessionUnreadAcknowledgeResponse,
  SessionUnreadCatalogSnapshot,
} from "../../../shared/apiTypes.js";
import type {
  ClientArchiveSessionsResponse,
  ClientCommand,
  ClientCommandResult,
  ClientMessagePage,
  ClientSession,
  ClientSessionCleanupExecuteResponse,
  ClientSessionCleanupPreviewResponse,
  ClientSessionModel,
  ClientSessionModelCatalogEntry,
  ClientSessionRef,
  ClientSessionStatus,
  ClientSessionTreeForkRequest,
  ClientSessionTreeForkResult,
  ClientSessionTreeNavigateRequest,
  ClientSessionTreeNavigateResult,
  ClientThinkingLevel,
  SessionStreamSnapshot,
  SessionTranscriptTail,
  SessionStreamSync,
} from "../../shared/types.js";
import type { ExtensionCompletionApplied, ExtensionCompletionItem, ExtensionCompletionSuggestions, ExtensionTerminalKey, CommandResultState, OperationBatch, OperationBatchAnswer, QueuedSessionMessage } from "../../../shared/apiTypes.js";
import type { NormalizedSessionCleanupRequest } from "./sessionCleanup.js";
import type { BusRequestAnswer, ExtensionBusSnapshot } from "../../../shared/extensionBusFrames.js";
import type { DeferredImageRef } from "../../../shared/apiTypes.js";
import type { DelegationRequest, SpawnSessionResult, SpawnSubsessionResult, SubsessionCheckResult, SubsessionReadQuery, SubsessionReadResult, SubsessionSummary } from "./delegation.js";
import type { SessionLaunch } from "./sessionLaunch.js";

export type SessionRouteRef = ClientSessionRef;

/**
 * Where an accepted prompt came from. A `message` is the sender's own words. A `command` is a
 * runtime command (an extension command, a skill, a prompt template) the command path forwards
 * after admitting it as one submission under its own operation identity.
 */
export type PromptOrigin = "message" | "command";

/**
 * Route-facing session contract for PI WEB's HTTP/WebSocket API.
 *
 * Keep transport concerns separate from the bundled Pi SDK implementation so
 * routes remain testable. Pi-specific lifecycle hooks such as auth-change
 * handling and daemon shutdown stay on the concrete service.
 */
export interface SessionRouteService {
  /** Outcomes for identities a reconnecting client could not settle; absent means no row. */
  operationOutcomes(sessionId: string, operationIds: readonly string[]): Record<string, string>;
  list(cwd: string): Promise<ClientSession[]>;
  /**
   * Create a session. `startupToken` is the caller's identity for this creation
   * within the directory: it is echoed on the construction's startup progress
   * reports, and a repeat under it joins or answers the same creation instead
   * of allocating another session, or makes it again when that session is gone. `joinOnly` never allocates: it answers that creation, or
   * rejects with `CreationUnknownError` when the daemon holds none. `launch` says what the new
   * session loads and may use (sessionLaunch.ts); a repeat under a token does not read it.
   */
  start(cwd: string, options?: { startupToken?: string; joinOnly?: boolean; launch?: SessionLaunch }): Promise<ClientSession>;
  messages(ref: SessionRouteRef, page?: { before?: number; limit?: number }): Promise<ClientMessagePage>;
  status(ref: SessionRouteRef): Promise<ClientSessionStatus>;
  /** Where a session is and whether it is archived, machine-wide; the typed error when no store holds it. */
  locate(ref: SessionRouteRef): Promise<ClientSession>;
  /** A deferred image's bytes (a tool result's, or one the reader sent); undefined when the session has no such block. */
  deferredImage(ref: SessionRouteRef, image: DeferredImageRef): Promise<{ mimeType: string; data: string } | undefined>;
  streamSnapshot(ref: SessionRouteRef): Promise<SessionStreamSnapshot>;
  /** The last transcript page and the stream position it is current through, without waiting for the runtime. */
  transcriptTail(ref: SessionRouteRef, page?: { limit?: number }): Promise<SessionTranscriptTail>;
  /** Gap repair: replay the frames after the client's last seen seq, or resync. */
  streamSync(ref: SessionRouteRef, sinceSeq: number, epoch?: string): Promise<SessionStreamSync>;
  notificationCatalog(): SessionNotificationCatalogSnapshot | Promise<SessionNotificationCatalogSnapshot>;
  unreadCatalog(): Promise<SessionUnreadCatalogSnapshot>;
  /** Status of every currently loaded session, for browser hydration. */
  sessionStatusCatalog(): SessionStatusCatalogSnapshot | Promise<SessionStatusCatalogSnapshot>;
  acknowledgeUnread(sessionId: string, request: SessionUnreadAcknowledgeRequest): Promise<SessionUnreadAcknowledgeResponse>;
  notificationInbox(ref: SessionRouteRef): SessionNotificationInboxSnapshot | Promise<SessionNotificationInboxSnapshot>;
  dismissNotification(ref: SessionRouteRef, request: Omit<SessionNotificationDismissRequest, "cwd">): SessionNotificationDismissResponse | Promise<SessionNotificationDismissResponse>;
  dismissAllNotifications(ref: SessionRouteRef, request: Omit<SessionNotificationDismissAllRequest, "cwd">): SessionNotificationDismissResponse | Promise<SessionNotificationDismissResponse>;
  clearQueue(ref: SessionRouteRef): Promise<ClientSessionStatus>;
  /** Deliver a keypress to an open extension screen; false when none is open. */
  sendCustomScreenKey(ref: SessionRouteRef, dialogId: string, key: string): Promise<boolean>;
  /** Move an open drawn screen's cursor to a tapped line, matched by its text, and select it. */
  selectCustomScreenLine(ref: SessionRouteRef, dialogId: string, line: number, text: string): Promise<boolean>;
  /** Draw an open drawn screen at the columns a card measured. */
  resizeCustomScreen(ref: SessionRouteRef, dialogId: string, width: number): Promise<boolean>;

  answerDialog(ref: SessionRouteRef, dialogId: string, value: ExtensionDialogAnswer): Promise<ExtensionDialogCloseResponse>;
  extensionBusSnapshot(ref: SessionRouteRef): ExtensionBusSnapshot | undefined;
  extensionBusRequest(ref: SessionRouteRef, channel: string, input: unknown, pluginId: string): Promise<BusRequestAnswer>;
  /** Which file a `resource` channel names: `{ result: { path } }`, or why not. */
  extensionBusResolveResource(ref: SessionRouteRef, channel: string, input: unknown, pluginId: string): Promise<BusRequestAnswer>;
  cancelDialog(ref: SessionRouteRef, dialogId: string): Promise<ExtensionDialogCloseResponse>;
  dismissWarning(ref: SessionRouteRef, dismissId: string): Promise<ClientSessionStatus>;
  availableModels(ref: SessionRouteRef): Promise<ClientSessionModel[]>;
  /** The session machine's full available-model catalog with per-model enabled state, enabled models first. */
  modelCatalog(ref: SessionRouteRef): Promise<ClientSessionModelCatalogEntry[]>;
  setModel(ref: SessionRouteRef, provider: string, modelId: string, scope: ModelChoiceScope): Promise<ClientSessionStatus>;
  /** Add/remove one model to/from pi's enabled-models scope; returns the updated full catalog. */
  setModelEnabled(ref: SessionRouteRef, provider: string, modelId: string, enabled: boolean): Promise<ClientSessionModelCatalogEntry[]>;
  cycleModel(ref: SessionRouteRef, direction: "forward" | "backward"): Promise<ClientSessionStatus>;
  availableThinkingLevels(ref: SessionRouteRef): Promise<ClientThinkingLevel[]>;
  setThinkingLevel(ref: SessionRouteRef, level: string, scope: ModelChoiceScope): Promise<ClientSessionStatus>;
  cycleThinkingLevel(ref: SessionRouteRef): Promise<ClientSessionStatus>;
  commands(ref: SessionRouteRef): Promise<ClientCommand[]>;
  prompt(ref: SessionRouteRef, text: unknown, streamingBehavior?: unknown, attachments?: unknown, options?: { origin?: PromptOrigin; clientMessageId?: unknown; sentAt?: unknown; sequence?: unknown }): Promise<void>;
  saveAttachments(ref: SessionRouteRef, attachments: unknown, folder?: string): Promise<SavedPromptAttachment[]>;
  cleanupPreview(request: NormalizedSessionCleanupRequest): Promise<ClientSessionCleanupPreviewResponse>;
  cleanup(request: NormalizedSessionCleanupRequest): Promise<ClientSessionCleanupExecuteResponse>;
  archiveMany(refs: readonly SessionBulkMutationRef[]): Promise<SessionBulkArchiveResponse>;
  deleteArchivedMany(refs: readonly SessionBulkMutationRef[]): Promise<SessionBulkDeleteArchivedResponse>;
  runCommand(ref: SessionRouteRef, text: string): Promise<ClientCommandResult>;
  /** Apply a device's batch of operations in order, stopping at the first that is not applied. */
  applyOperations(ref: SessionRouteRef, batch: OperationBatch): Promise<OperationBatchAnswer>;
  /** A device's command's result, read by its identity, waiting up to `waitMs` for it. */
  commandResult(sessionId: string, clientMessageId: string, waitMs: number): Promise<CommandResultState>;
  /**
   * Child sessions the agent spawned while working in this session.
   *
   * The web UI shows them so a parent conversation does not end the moment its
   * own turn does: the children keep running and now have somewhere visible to
   * live. Returned with the fields the client needs to label and reopen them.
   */
  subsessions(ref: SessionRouteRef): Promise<SubsessionSummary[]>;
  /**
   * Delegation as an interface, not as agent tools: PI WEB registers no tool for
   * these (docs/design/no-builtin-agent-tools.md), and a plugin or extension that
   * wants one builds it on these routes.
   */
  spawnFromSession(ref: SessionRouteRef, request: DelegationRequest & { cwd?: string }): Promise<SpawnSessionResult>;
  spawnSubsessionFromSession(ref: SessionRouteRef, request: DelegationRequest): Promise<SpawnSubsessionResult>;
  subsessionCheck(ref: SessionRouteRef, childSessionId: string): Promise<SubsessionCheckResult>;
  subsessionTranscript(ref: SessionRouteRef, childSessionId: string, query: SubsessionReadQuery): Promise<SubsessionReadResult>;
  respondToCommand(ref: SessionRouteRef, requestId: string, value: string): Promise<ClientCommandResult>;
  navigateTree(ref: SessionRouteRef, request: ClientSessionTreeNavigateRequest): Promise<ClientSessionTreeNavigateResult>;
  forkFromTree(ref: SessionRouteRef, request: ClientSessionTreeForkRequest): Promise<ClientSessionTreeForkResult>;
  /** A new session carrying this one's whole history; the source is left as it is. */
  continueInNewSession(ref: SessionRouteRef): Promise<ClientSessionTreeForkResult>;
  /** A copy of a session whose folder is gone, started in a folder that exists; the original file stays. */
  continueInFolder(ref: SessionRouteRef, targetCwd: string): Promise<ClientSession>;
  /** Stops current work and returns whatever was queued, so it is not lost. */
  /** `seen` is where the asking page stood in the session's stream; a Stop for work that has since ended answers `stale` and stops nothing. */
  abort(ref: SessionRouteRef, seen?: { seq: number; epoch: string }): Promise<{ discarded: QueuedSessionMessage[]; stale?: true }>;
  /** Start one of the session's extension shortcuts; `unknown-shortcut` when it has none on that key. */
  runExtensionShortcut(ref: SessionRouteRef, key: string): Promise<"started" | "unknown-shortcut">;
  /** A key through the session's terminal input listeners; a session without a running runtime has none, and consumes nothing. */
  deliverTerminalInput(ref: SessionRouteRef, key: ExtensionTerminalKey): { consumed: boolean };
  /** Only a running runtime has providers: asking never starts one, and a session without one suggests nothing. */
  extensionCompletions(ref: SessionRouteRef, text: string, cursor: number, force: boolean): Promise<ExtensionCompletionSuggestions>;
  /** The providers' applyCompletion; without a running runtime's providers, pi's plain-token replacement. */
  applyExtensionCompletion(ref: SessionRouteRef, text: string, cursor: number, prefix: string, item: ExtensionCompletionItem): ExtensionCompletionApplied;
  stop(ref: SessionRouteRef): void | Promise<void>;
  archive(ref: SessionRouteRef): Promise<void>;
  archiveTree(ref: SessionRouteRef): Promise<ClientArchiveSessionsResponse>;
  restore(ref: SessionRouteRef): Promise<void>;
  reload(ref: SessionRouteRef): Promise<void>;
  detachParent(ref: SessionRouteRef): Promise<void>;
}
