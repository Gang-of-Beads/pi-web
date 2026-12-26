import { existsSync, statSync } from "node:fs";
import { sessionActivityLabel } from "./sessionActivityLabel.js";
import { EMPTY_HOST_CONTRIBUTIONS, type HostContributions } from "./hostContributions.js";
import { takeUnfiledWarnings } from "./warningFiling.js";
import { dirname, join } from "node:path";
import { mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { StreamFn } from "@earendil-works/pi-agent-core";
import {
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  createEditToolDefinition,
  defineTool,
  getPackageDir,
  hasTrustRequiringProjectResources,
  ProjectTrustStore,
  readStoredCredential,
  SessionManager,
  SettingsManager,
  type AgentSessionRuntimeDiagnostic,
  type AgentSessionServices,
  type CreateAgentSessionRuntimeFactory,
  type CreateAgentSessionServicesOptions,
  type EditToolDetails,
  type InlineExtension,
  type ExtensionUIDialogOptions,
  type ExtensionUIContext,
  type ModelRuntime,
  type PromptOptions,
  type ProjectTrustContext,
  type ProjectTrustEvent,
  type ProjectTrustEventResult,
  type ResourceDiagnostic,
  CURRENT_SESSION_VERSION,
  migrateSessionEntries,
  parseSessionEntries,
  type FileEntry,
} from "@earendil-works/pi-coding-agent";
import type { ModelChoiceScope, DeferredImageRef, ExtensionCompletionApplied, ExtensionCompletionItem, ExtensionCompletionSuggestions, ExtensionTerminalKey, TranscriptHead } from "../../../shared/apiTypes.js";
import type { BackgroundWorkSession } from "../../../server-plugin-api.js";
import type { ClientArchiveSessionsResponse, ClientCommand, ClientCommandResult, ClientMessagePage, ClientSession, ClientSessionCleanupExecuteResponse, ClientSessionCleanupPreviewResponse, ClientSessionModel, ClientSessionModelCatalogEntry, ClientSessionStatus, ClientSessionTreeForkRequest, ClientSessionTreeForkResult, ClientSessionTreeNavigateRequest, ClientSessionTreeNavigateResult, ClientThinkingLevel, SessionStreamSnapshot, SessionStreamSync, SessionTranscriptTail, SessionUiEvent } from "../../shared/types.js";
import { projectBrowserMessage } from "../browserMessageProjection.js";
import { pageMessagesAtSafeBoundary } from "./messagePaging.js";
import { annotateAssistantThinkingLevel, attemptsAwaitingRetry, branchMessages, branchTranscript, COMPACTION_FAILED_CUSTOM_TYPE, RUN_INTERRUPTED_CUSTOM_TYPE, compactionFailedMessage, type CompactionFailure, customEntryRow, isCutAssistant, isErroredReplyEntry, REFUSED_DIALOG_CUSTOM_TYPE, refusedDialogMessage, RETRY_UNREPLACED_CUSTOM_TYPE, retryUnreplacedMessage, stopEndedReply, stoppedTurnMessage, transcriptHead, TURN_STOP_SETTLED_CUSTOM_TYPE, TURN_STOPPED_CUSTOM_TYPE } from "../../../shared/branchMessages.js";
import { readableMessageCount } from "./readableMessageCount.js";
import { firstUserMessageOf } from "./sessionSummaryScanner.js";
import { RETRY_REASON_SESSION_CLOSED, RetryRecoveries, retryRecoveryEventOf, type RetryRecoveryEffect } from "./retryRecovery.js";
import { compactionFailureReason } from "./compactionFailure.js";
import { CompactionGate, CompactionRefusal } from "./compactionGate.js";
import { BranchStateMemo, branchStateKey } from "./branchStateMemo.js";
import { pluginSurfacePresence } from "./pluginSurfaces.js";
import type { SessionEventHub } from "../realtime/sessionEventHub.js";
import { BUILTIN_MENU_COMMANDS } from "./builtinCommands.js";
import { SessionCommandService } from "./sessionCommandService.js";
import { queuedCommandDispatch, runtimeCommandOf } from "./sessionCommandKind.js";
import { projectSessionTree, type ProjectableSessionTreeNode } from "./sessionTreeProjection.js";
import { clearRunInFlight, markRunInFlight } from "./interruptedRunStore.js";
import { SessionArchiveStore, type ArchivedSessionRecord, type ArchiveSessionInput } from "./sessionArchiveStore.js";
import { findArchiveCandidateByIdOrPrefix, planSessionArchiveTree, type SessionArchiveTreeCandidate } from "./sessionArchiveTree.js";
import { deterministicSessionName, fallbackSessionName, generateShortSessionName } from "./sessionNameGenerator.js";
import { computeEditPreview, type EditPreviewResult } from "./editPreview.js";
import { attachmentsToInlineImages, saveAttachmentsToWorkspace } from "./attachmentService.js";
import { parsePromptAttachments } from "../../../shared/promptAttachments.js";
import { SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH, SESSION_UNREAD_LIMIT } from "../../../shared/apiTypes.js";
import { AGENT_NOTICE_DELIVERY, AgentNotices } from "./agentNotices.js";
import { IDLE_STEP, nextSessionStep, stepPhase, stepWords } from "./sessionStep.js";
import type {
  ExtensionDialogAnswer,
  ExtensionDialogCloseResponse,
  ExtensionDialogKind,
  ExtensionDialogScreen,
  ExtensionDialogOutcome,
  QueuedSessionMessage,
  SavedPromptAttachment,
  SessionBulkArchiveResponse,
  SessionBulkDeleteArchivedResponse,
  SessionBulkFailure,
  SessionBulkMutationRef,
  SessionNotificationCatalogSnapshot,
  SessionActivity,
  SessionNotificationClearReason,
  SessionStep,
  SessionNotificationDismissAllRequest,
  SessionNotificationDismissRequest,
  SessionNotificationDismissResponse,
  SessionNotificationInboxSnapshot,
  SessionUnreadAcknowledgeRequest,
  SessionStatusCatalogSnapshot,
  SessionUnreadAcknowledgeResponse,
  SessionUnreadCatalogSnapshot,
  SessionWarning,
} from "../../../shared/apiTypes.js";
import type { PromptOrigin, SessionRouteRef, SessionRouteService } from "./sessionService.js";

import { type AuthChange } from "./authService.js";
import { missingFolderRefusal } from "../../shared/folderPresence.js";
import { canonicalizeStoredCwd, cwdPathsEqual, insideFolder } from "../workingDirectory.js";
import { readSessionHeaderSummary } from "./sessionFileHeader.js";
import { SessionCreations } from "./sessionCreations.js";
import { LaunchCarry, launchResourceLoaderOptions, launchToolOptions, SESSION_LAUNCH_CUSTOM_TYPE, type SessionLaunch } from "./sessionLaunch.js";
import type { WorkspaceActivityService } from "../activity/workspaceActivityService.js";
import { PendingExtensionDialogStore, PendingExtensionDialogValidationError, type ExtensionDialogCancelReason, type PendingExtensionDialogOpenInput } from "./pendingExtensionDialogStore.js";
import type { CommandResultState, DeviceOperation, ExtensionNoticeLevel, OperationAppliedOutcome, OperationBatch, OperationBatchAnswer, OperationResult, OperationStanding, PendingExtensionDialog } from "../../../shared/apiTypes.js";
import { ExtensionDialogWaiters, effectiveExtensionDialogTimeoutMs, extensionDialogCancelValue } from "./extensionDialogWaiters.js";
import { DEFAULT_EXTENSION_DIALOGS_TIMEOUT_MS } from "../../../config.js";
import type { DelegationRequest, SpawnSessionInvocation, SpawnSessionResult, SpawnSubsessionInvocation, SpawnSubsessionResult, SubsessionCheckResult, SubsessionReadQuery, SubsessionReadResult, SubsessionStatus, SubsessionSummary } from "./delegation.js";
import { countBackgroundRuns } from "./backgroundRunCount.js";
import { stopVerdict, type StreamPosition } from "./stopTurn.js";
import { busDeclarationsOf } from "../extensionBus/busDeclarations.js";
import { SessionExtensionBus } from "../extensionBus/sessionExtensionBus.js";
import { BUS_FRAME_EVENT_TYPE, type BusRequestAnswer, type ExtensionBusSnapshot } from "../../../shared/extensionBusFrames.js";
import { busyStates, type DeclaredSessionState } from "../../../shared/declaredSessionStates.js";
import { BackgroundWorkWatcher } from "./backgroundWorkWatcher.js";
import { WorkspaceWatcher, workspaceWatcherDependencies } from "../workspaces/workspaceWatcher.js";
import type { QueuedPromptKind } from "./promptDelivery.js";
import { createInMemoryAcceptanceLedger } from "./acceptanceLedger.js";
import { createSequenceCursors, type IdentityStanding, type SequenceCursors, type SequencedOperation, type SequenceTurn } from "./sequenceCursors.js";
import { builtinCommandOf, isUnavailableBuiltinName } from "../../../shared/builtinSlashCommands.js";
import { createCommandAnswers, type CommandAnswers } from "./commandAnswers.js";
import { batchGoesOn, resultForError } from "./operationBatch.js";
import type { OperationOutcome } from "./operationDecision.js";
import { HANDOFF_WAKE_EVENTS, handoffEnters, idleBatchSize, isSettling, leadingCommandCount, nextHandoff, refusalKind, runStateOf, type HandoffVerdict, type RunState } from "./promptHandoff.js";
import { REPLACEMENT_POLICIES, type ReplacementKind, type ReplacementPolicy } from "./sessionReplacement.js";
import { newSessionSeamExtension, newSessionSeamRunsLast } from "./newSessionSeam.js";
import { READMITTED, SETTLEABLE, createDurableAcceptanceLedger, type AcceptanceFace } from "./operationLedger.js";
import { CommandHandlerScope, type CommandAnswer } from "./commandHandlerScope.js";
import { SdkPromptQueue, sdkQueuedImages, sdkQueuedText, sdkQueueSnapshot, senderMarks, type SdkPromptOwner, type SdkPromptRead, type SdkQueuedPrompt, type SdkQueueLanding, type SdkQueueTicket } from "./sdkPromptQueue.js";
import { returnToSteeringLane, watchTurnPreparation, type PreparingAgent, type TurnPreparation } from "./turnPreparation.js";
import { messageSentAt } from "./messageSentAt.js";
import { lastSessionActivityAt, sessionTreeLeafMatches } from "./sessionEntryActivity.js";
import { LOCAL_HOLD_ID_PREFIX, OwnedPromptQueue, dataDirInboxLocation, entryKey, listWaitingInboxes, memoryInboxLocation, type OwnedQueueEntry, type QueuedCommand } from "./ownedPromptQueue.js";
import { branchFromFileEntries, isCurrentVersionFile } from "./fileBranch.js";
import { applyProviderSafeToolSchemas } from "./providerSafeToolSchema.js";
import { buildTranscriptView } from "./subsessionTranscript.js";
import { archiveInputFromListEntry, planSessionCleanup, summarizeSessionCleanupExecution, type NormalizedSessionCleanupRequest, type SessionCleanupPlan } from "./sessionCleanup.js";
import type { SpawnTargetDecision, SpawnTargetResolver } from "./spawnTargetResolver.js";
import {
  SessionNotificationStore,
  type SessionNotificationGeneration,
  type SessionNotificationMutation,
} from "./sessionNotificationStore.js";
import { plainTextTheme } from "./plainTextTheme.js";
import { ExtensionComposer } from "./extensionComposer.js";
import { ExtensionStanding } from "./extensionStanding.js";
import { ExtensionOrigins, type LoadedExtensionFile } from "./extensionOrigin.js";
import { declaredAgentFacts } from "./declaredAgentFacts.js";
import { customScreenHarness, extensionNameFromStack, type CustomScreenComponent } from "./customScreen.js";
import { driveScreen, type DrawnScreen } from "./drawnScreen.js";
import { screenTheme, type ScreenView } from "./screenView.js";
import { drawCustomRow, drawToolCall, drawToolResult, showsCustomEntry, transformedMarkdown, type ExtensionRenderers, type MarkdownKind } from "./extensionDrawings.js";
import { ExtensionShortcuts, type ExtensionShortcutRunner } from "./extensionShortcuts.js";
import { extensionFooterData } from "./extensionFooterData.js";
import { ExtensionCompletionStack } from "./extensionCompletions.js";
import { DECLARABLE_SCREENS, refusedDeclarationSummary } from "./declaredScreen.js";
import { readInteractiveCard } from "../../../shared/interactiveCardReader.js";
import { dialogAnswerText } from "../../../shared/dialogAnswerText.js";
import { SessionUnreadStore, type SessionUnreadMutation } from "./sessionUnreadStore.js";
import { applyEnabledModelToggle, catalogWithEnabledFirst, liveScopedModelIds, modelScopeId, persistedEnabledModelPatterns, refreshScopedModelsFromSettings, resolveEnabledModelIds, resolveSessionModelOptions, type EnabledModelCatalogEntry } from "./sessionModelScope.js";
import { deferImages, findDeferredImage, toolCallOwner } from "./deferredImages.js";
import { boundToolResultText } from "./toolResultBounds.js";
import { SessionNotFoundError } from "./sessionErrors.js";
import { sessionHasActiveWork } from "./sessionActiveWork.js";
import { errorMessage, getBoolean, getProperty, getString, isRecord } from "../../../shared/unknownValues.js";
import type { SessionScope } from "../../../server-plugin-api.js";
import type { SessionServerFact } from "../../shared/plugins/serverFactChannel.js";
import type { ServerFactReporter } from "../plugins/daemonServerFactFeed.js";
import { cutRunEnding, runLastReply, settledRunEnding, type RunEnding, type RunLastReply } from "./runOutcome.js";
import { recordedDurationMs } from "../../../shared/toolDuration.js";
import { FolderHolds } from "../folderHolds.js";

interface ActiveSession<TRuntime> {
  runtime: TRuntime;
  unsubscribe: () => void;
}

/**
 * Minimal structured-logging seam, shaped like Fastify's logger so sessiond can
 * pass `app.log` directly. Defaults to a no-op so the service stays usable
 * without booting a server (e.g. in tests).
 */
export interface PiSessionLogger {
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
}

const noopLogger: PiSessionLogger = { info() { /* no-op */ }, warn() { /* no-op */ } };
const DEFAULT_UNREAD_PUBLICATION_RETRY_MS = 1_000;
/**
 * How long closing or shutting down waits for a steer batch in flight before taking back what pi
 * holds. A batch settles within milliseconds unless an extension input handler never returns;
 * the bound keeps that from holding a close or a daemon shutdown open.
 */
const TEARDOWN_TAKE_BACK_MS = 5_000;
/** How long an extension's standing-value writes gather before one status frame carries them. */
const STANDING_PUBLISH_MS = 100;

/** Whether a status is broadcast: always, or only when it differs from the last one broadcast. */
type StatusBroadcast = "always" | "if-changed";

const STATUS_BROADCAST: Readonly<Record<StatusBroadcast, (last: string | undefined, next: string) => boolean>> = {
  always: () => true,
  "if-changed": (last, next) => last !== next,
};

/** Why a session cannot be continued in another folder now: another action holds it, or it is working. */
type ContinueInFolderBlock = "held" | "working";

/** One sentence each: a close, an archive, a reload, a restore or a delete under way was told to stop an activity there was none of (review of the folder-gone copy, round 8, P3; of round 10, P3). */
const CONTINUE_IN_FOLDER_BLOCKED: Readonly<Record<ContinueInFolderBlock, string>> = {
  held: "Another action is closing, archiving, reloading, restoring or replacing this session, so it was not continued in another folder",
  working: "Stop current session activity before continuing it in another folder",
};

/**
 * pi refuses a session whose stored folder is not there in three lines naming its file; the reader
 * gets the one sentence every folder refusal says (`missingFolderRefusal`). Every runtime is made
 * here - a start, an open, a reload, the folder-gone copy's start - and only a start said it, so
 * resuming a session whose folder could not be looked at said pi's "does not exist" (review of the
 * folder-gone copy, round 8, P3).
 */
function folderRefusalOf(error: unknown, cwd: string): unknown {
  if (!(error instanceof Error) || !error.message.includes("Stored session working directory does not exist")) return error;
  return new Error(missingFolderRefusal(cwd) ?? `Workspace folder does not exist: ${cwd}`, { cause: error });
}
/**
 * The longest a closing session holds back its reopen. A close normally finishes within its
 * abort; an abort that never returns (a tool ignoring the signal) must not lock the session id
 * - and the daemon's shutdown, which awaits pending opens - forever.
 */
const CLOSE_LOCK_MAX_MS = 10_000;
/**
 * User-facing names for the two phases of session startup PI WEB can prove it
 * is inside: it awaits exactly one call for each, so the phase is a fact rather
 * than a guess. Deliberately free of internal symbol names and file paths.
 */
const STARTUP_PHASE_RUNTIME = "Starting the Pi session";
const STARTUP_PHASE_EXTENSIONS = "Loading session extensions";
const STARTUP_LABEL_CREATE = "Creating session";
/**
 * Appended to whichever phase is running when a background provider catalog
 * refresh happens to be in flight. It is stated as a concurrent fact, never as
 * the cause: PI WEB can verify that a refresh is running, but not that this
 * particular startup is waiting on it.
 */
const STARTUP_CONCURRENT_CATALOG_REFRESH = "provider model lists are refreshing";
const MAX_UNREAD_PUBLICATION_RETRY_MS = 30_000;
const MAX_PENDING_UNREAD_MUTATIONS = SESSION_UNREAD_LIMIT + 1;

function noop(): void {
  // Intentionally empty default unsubscribe callback.
}

function spawnTargetError(decision: Extract<SpawnTargetDecision, { allowed: false }>): Error {
  if (decision.reason === "not-registered") return new Error("Spawning session is not in a registered project");
  return new Error(`cwd must be a workspace of this project. Allowed: ${decision.allowedCwds.join(", ")}`);
}

/**
 * Tracked subsessions are worktree-scoped, so a requested target other than the
 * parent's own cwd fails closed instead of being silently retargeted. The
 * message names the rule and both supported ways to get work done elsewhere.
 */
function subsessionCwdError(spawningCwd: string, requestedCwd: string): Error {
  return new Error(`A tracked subsession runs in this session's working directory (${spawningCwd}); ${requestedCwd} was requested. Instruct the child to work elsewhere from this workspace, or start an independent session in the other workspace.`);
}

function inheritedModelFields(session: PiAgentSession, modelSpec: string | undefined): Pick<SpawnSessionInvocation, "model" | "modelSpec" | "thinkingLevel"> {
  return {
    ...(session.model === undefined ? {} : { model: session.model }),
    ...(modelSpec === undefined ? {} : { modelSpec }),
    thinkingLevel: session.thinkingLevel,
  };
}

function modelSpecOf(model: { provider: string; id: string }): string {
  return `${model.provider}/${model.id}`;
}

/**
 * Parse a strict `provider/model-id` spec: split on the first `/` (model ids
 * may themselves contain `/`) and require both parts to be non-empty.
 */
function parseModelSpec(spec: string): { provider: string; modelId: string } | undefined {
  const slash = spec.indexOf("/");
  if (slash <= 0 || slash === spec.length - 1) return undefined;
  return { provider: spec.slice(0, slash), modelId: spec.slice(slash + 1) };
}

/**
 * Error for a spawn-tool model spec that matched nothing. States the facts —
 * the bad spec and the required format — with deliberately no model list
 * (a list would invite guesses). The agent loop turns the throw into an
 * error tool result; how to recover is the agent's call.
 */
function unknownSpawnModelError(modelSpec: string): Error {
  return new Error(`Unknown model "${modelSpec}". Pass an exact "provider/model-id".`);
}

function authLossWarningKey(sessionId: string, provider: string, modelId: string): string {
  return `${sessionId}:${provider}/${modelId}`;
}

function refMatchesActiveSession(ref: PiSessionRef, active: ActiveSession<PiSessionRuntime>): boolean {
  return cwdPathsEqual(active.runtime.cwd, ref.cwd);
}

function servesActiveKey(active: ActiveSession<PiSessionRuntime>, sessionId: string): boolean {
  return active.runtime.session.sessionId === sessionId;
}

function refMatchesStartupSession(ref: PiSessionRef, session: PiAgentSession): boolean {
  return cwdPathsEqual(session.sessionManager.getCwd(), ref.cwd);
}

const WAITING_MESSAGES_BLOCK_ARCHIVE = "Messages are waiting for this session. Open it to deliver them before archiving";
const WAITING_MESSAGES_BLOCK_DELETE = "Messages are waiting for this session. Restore and open it to deliver them before deleting";

/** The sender ids pi wrote on user entries of a transcript branch (stamped at `message_start`). */
function committedClientMessageIds(branch: readonly unknown[]): Set<string> {
  const ids = new Set<string>();
  for (const entry of branch) {
    const message = getProperty(entry, "message");
    if (getProperty(message, "role") !== "user") continue;
    const id = getProperty(message, "clientMessageId");
    if (typeof id === "string") ids.add(id);
  }
  return ids;
}

/**
 * Every steer pi holds has a held-steer record, so lane positions correlate one to one; a steer
 * sent without an id gets a local one (`entryKey`). It never leaves the daemon: this drops it.
 */
function publishedId(id: string | undefined): string | undefined {
  return id === undefined || id.startsWith(LOCAL_HOLD_ID_PREFIX) ? undefined : id;
}

interface HeldSteerRecord { clientMessageId: string; entry: OwnedQueueEntry }

/**
 * Where the SDK put a handed prompt, as seen at its preflight: in pi's steer lane, or at the
 * start of a run. The SDK chooses after its own input-handler await, so the daemon's request
 * (steer or direct) is not the answer.
 */
type HandoffLanding = "lane" | "run" | "handled";
type PromptDisposition = Parameters<NonNullable<PromptOptions["preflightResult"]>>[0];

const PREFLIGHT_LANDING: Record<PromptDisposition, HandoffLanding> = { queued: "lane", started: "run", handled: "handled" };

interface LaneEntry { kind: QueuedPromptKind; text: string; message: object; clientMessageId?: string }

function sdkLaneEntry(prompt: SdkQueuedPrompt): LaneEntry {
  return { kind: prompt.kind, text: sdkQueuedText(prompt.message), message: prompt.message, ...(prompt.owner === undefined ? {} : { clientMessageId: prompt.owner.key }) };
}

function isUserMessage(message: unknown): message is object {
  return isRecord(message) && message["role"] === "user";
}

/** What a reply states when the reader's Stop, or their `/new`, cuts it inside its loop's preparation: the words pi's own abort leaves. The daemon's mark names the Stop, not these words. */
function stoppedEnding(): Error {
  return new Error("This operation was aborted");
}

/** What a cut took from pi's loop: the reader's messages as lane entries, and everything else the loop held. */
interface CutBatch {
  readonly entries: LaneEntry[];
  readonly others: unknown[];
}

/** pi's lanes, emptied: what still waited there, and the held-steer records that name it. */
interface TakenFromLanes {
  readonly waiting: readonly LaneEntry[];
  readonly records: readonly HeldSteerRecord[];
}

/** A message pi's lane held, as a queue listing and a Stop's answer state it. */
function returnedMessage(held: LaneEntry, records: readonly HeldSteerRecord[]): QueuedSessionMessage {
  const original = records.find((record) => record.clientMessageId === held.clientMessageId)?.entry;
  const id = publishedId(held.clientMessageId);
  return { kind: held.kind, text: original?.text ?? held.text, ...(id === undefined ? {} : { clientMessageId: id }), ...(original === undefined ? {} : { imageCount: original.images.length }) };
}

/** A message pi's lane held, as the inbox keeps it: the entry it was handed from, or one made from what pi holds, with its identity and images. */
function ownedEntryOf(held: LaneEntry, records: readonly HeldSteerRecord[]): OwnedQueueEntry {
  const original = records.find((record) => record.clientMessageId === held.clientMessageId)?.entry;
  if (original !== undefined) return original;
  const images = sdkQueuedImages(held.message);
  const id = publishedId(held.clientMessageId);
  const acceptedAt = new Date().toISOString();
  return {
    ...(id === undefined ? {} : { clientMessageId: id }),
    lane: held.kind,
    text: held.text,
    images: images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType })),
    acceptedAt,
    sentAt: acceptedAt,
    prepared: true,
    echoUserMessage: false,
  };
}

/** Whether somebody can be told what became of a waiting message: the page that wrote it, or the one whose command it is. */
function hasSender(entry: OwnedQueueEntry): boolean {
  return entry.clientMessageId !== undefined || entry.command?.clientMessageId !== undefined;
}

/** Only a proven pending object may be returned; drained objects still commit during abort, unless their loop is cut (`cutLoopHeld`). */
function partitionLanes(session: PiAgentSession, queue: SdkPromptQueue): { loopHeld: LaneEntry[]; waiting: LaneEntry[] } {
  const snapshot = sdkQueueSnapshot(session.agent);
  if (snapshot.steer === undefined || snapshot.followUp === undefined) throw new Error("Runtime queue state is unavailable");
  const partition = queue.partition(snapshot);
  return { loopHeld: partition["loop-held"].map(sdkLaneEntry), waiting: partition.pending.map(sdkLaneEntry) };
}

/**
 * What a handoff's prompt resolving settles, by where pi put the message: a run has read it; a
 * command or input handler that consumed it wrote no user entry, so it is `consumed` and its row
 * goes (D1); a message in pi's lane has not been read yet.
 */
type ResolvedSettlement = "none" | "read" | "consumed";

const SETTLED_WHEN_RESOLVED: Readonly<Record<HandoffLanding, ResolvedSettlement>> = { lane: "none", run: "read", handled: "consumed" };

type RepeatAnswerFrame = "prompt.accepted" | "prompt.withdrawn" | "prompt.consumed";

/** A device's numbered operation with its turn on its session (docs/design/message-states.md, "Order"). */
interface Numbered {
  readonly operation: SequencedOperation;
  readonly turn: SequenceTurn;
}

/**
 * The session a message is accepted into: its runtime when the daemon holds it, or only its id and
 * folder while it is not open, which the message does not wait for (owner, 2026-10-23, Q6).
 */
interface AcceptanceTarget {
  readonly sessionId: string;
  readonly cwd: string;
  readonly session?: PiAgentSession;
  /** The identities committed on the session's branch. */
  readonly committed: () => ReadonlySet<string>;
}


/**
 * The frame that answers a repeat of an identity the ledger already holds: what became of it, so
 * the sender's row settles. Failed and unknown rows are admitted again, so they never repeat here;
 * their entries only keep the table total.
 */
const REPEAT_ANSWER_FRAME: Readonly<Record<OperationOutcome, RepeatAnswerFrame>> = {
  pending: "prompt.accepted",
  succeeded: "prompt.accepted",
  failed: "prompt.accepted",
  unknown: "prompt.accepted",
  withdrawn: "prompt.withdrawn",
  consumed: "prompt.consumed",
};

const ARCHIVED_READ_ONLY = "Archived sessions are read-only. Restore the session to continue.";

/**
 * What a prompt's origin decides at acceptance.
 *
 * `echoed`: a message is echoed at once. A command is not: the agent expands it (a skill, a
 * template) and streams the canonical message back, so a raw echo would be a line that vanishes on
 * reload.
 *
 * `textIsIdentity`: a message sent without an id has no identity but its text, so an identical one
 * already waiting while the agent is busy reads as the same message sent again. A command never
 * does: one sent with an id is deduplicated by `admitCommand` under that id before it reaches here,
 * and one sent without an id is never deduplicated by its text. Two submissions of the same command
 * are two commands; keying them by text ran the second one never.
 */
const PROMPT_ORIGIN_RULES: Readonly<Record<PromptOrigin, { echoed: boolean; textIsIdentity: boolean }>> = {
  message: { echoed: true, textIsIdentity: true },
  command: { echoed: false, textIsIdentity: false },
};

/**
 * Whether the SDK is inside `_emitAgentSettled`, where it defers any `prompt()` into a list it
 * runs later: the prompt returns at once, is invisible and unrecallable, and a refusal of its
 * later run surfaces on another prompt. The field is private SDK state, pinned by a real-SDK
 * test so an upgrade that renames it fails there instead of silently re-opening the window.
 */
function isEmittingAgentSettled(session: PiAgentSession): boolean {
  return Reflect.get(session, "_isEmittingAgentSettled") === true;
}

/** The two callbacks one direct handoff installs, so only its own are cleared. */
interface HandoffWatchers {
  onCommit: () => void;
  markHanded: () => void;
  queue: SdkPromptQueue;
  owner: SdkPromptOwner;
}

interface DeferredSubsessionNotification {
  parentId: string;
  childId: string;
  text: string;
}

interface TreeExclusiveOperationTarget {
  sessionId: string;
  session?: PiAgentSession;
  runtime?: PiSessionRuntime;
}

type PiTreeNavigationOptions =
  | { summarize: false }
  | { summarize: true; customInstructions?: string };

function sessionTreeNavigationOptions(request: ClientSessionTreeNavigateRequest): PiTreeNavigationOptions {
  switch (request.summary.mode) {
    case "none":
      return { summarize: false };
    case "default":
      return { summarize: true };
    case "custom": {
      const customInstructions = request.summary.instructions.trim();
      if (customInstructions === "") throw new Error("Custom branch-summary instructions are required");
      if (customInstructions.length > SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH) {
        throw new Error(`Custom branch-summary instructions must be at most ${String(SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH)} characters`);
      }
      return { summarize: true, customInstructions };
    }
  }
}

function decrementWeakCount<Key extends object>(counts: WeakMap<Key, number>, key: Key): void {
  const remaining = (counts.get(key) ?? 1) - 1;
  if (remaining <= 0) counts.delete(key);
  else counts.set(key, remaining);
}

function decrementMapCount<Key>(counts: Map<Key, number>, key: Key): void {
  const remaining = (counts.get(key) ?? 1) - 1;
  if (remaining <= 0) counts.delete(key);
  else counts.set(key, remaining);
}

interface TrackedSubsessionLink {
  parentSessionId: string;
  childSessionId: string;
  childSessionFile?: string;
  parentSessionFile?: string;
  cwd?: string;
}

interface PersistedParentSubsessionLink {
  spawnedBySessionId: string;
  spawnedSessionId: string;
  spawnedSessionFile?: string;
  cwd?: string;
}

interface PersistedChildSubsessionLink {
  spawnedBySessionId: string;
  spawnedSessionId: string;
}

type SessionCreationProvenance = "tracked-subsession";

interface StartSessionOptions {
  parentSession?: string;
  /** What the new session loads and may use (sessionLaunch.ts); omit for a session like any other. */
  launch?: SessionLaunch;
  initialModel?: AgentModel;
  /**
   * Thinking level for the brand new session; omit to resolve from settings
   * and pi defaults. Pi clamps it to the initial model's capabilities.
   */
  initialThinkingLevel?: ClientThinkingLevel;
  /**
   * The browser's identity for this creation within its directory, echoed on
   * the construction's startup progress. A repeat under the same token joins
   * this creation instead of allocating another session (SessionCreations).
   */
  startupToken?: string;
  /** Answer only the creation `startupToken` names, running or remembered; never allocate (SessionCreations.join). */
  joinOnly?: boolean;
}

interface InternalStartSessionOptions extends StartSessionOptions {
  creationProvenance?: SessionCreationProvenance;
}

function requirePromptText(value: unknown): string {
  if (typeof value !== "string") throw new Error("Prompt text is required");
  return value;
}

function parsePromptStreamingBehavior(value: unknown): QueuedPromptKind | undefined {
  if (value === undefined) return undefined;
  if (value === "steer" || value === "followUp") return value;
  throw new Error('Prompt streamingBehavior must be "steer" or "followUp"');
}

type SessionArchiveRepository = Pick<SessionArchiveStore, "list" | "get" | "archive" | "restore" | "isArchived"> & {
  archiveMany?: (sessions: readonly ArchiveSessionInput[]) => Promise<ArchivedSessionRecord[]>;
  deleteArchived?: (sessionId: string) => Promise<void>;
  deleteArchivedMany?: (sessionIds: readonly string[]) => Promise<string[]>;
};

export type PiSessionRef = SessionRouteRef;

/** What a session open, or opening, inside a folder is doing; a project rename waits for none to work. */
export type SessionInsideFolderActivity = "working" | "background" | "unchecked" | "opening" | "idle";

export interface SessionInsideFolder {
  readonly sessionId: string;
  readonly label: string;
  readonly activity: SessionInsideFolderActivity;
}

export interface PiSessionListEntry {
  id: string;
  path: string;
  cwd: string;
  created: Date;
  modified: Date;
  /**
   * Number of `message` entries in the transcript. The streaming summary
   * scanner counts message lines by their leading bytes and a trailing `}`
   * without validating the JSON, so a final write read mid-flight can add a
   * transient +1; the count self-heals on the next listing once the line
   * completes.
   */
  messageCount: number;
  firstMessage: string;
  allMessagesText: string;
  name?: string;
  parentSessionPath?: string;
  /** The stored working directory is gone: the session cannot open, only be
   * read about (cleanup, archive). Stamped at listing time so the row can
   * refuse the click instead of navigating into a red banner. */
  cwdMissing?: boolean;
}

/** A session file located by id without parsing its transcript. */
export interface ResolvedSessionFile {
  id: string;
  cwd: string;
  path: string;
}

interface WorkspaceArchiveCandidate extends SessionArchiveTreeCandidate {
  cwd: string;
  listEntry?: PiSessionListEntry;
  activeSession?: PiAgentSession;
}

interface BulkSessionRefContext {
  sessionsByCwd: Map<string, PiSessionListEntry[]>;
}

interface BulkArchivePlanItem {
  input: ArchiveSessionInput;
}

interface BulkDeletePlanItem {
  record: ArchivedSessionRecord;
}

type AgentModel = NonNullable<SpawnSessionInvocation["model"]>;

/** What a status reads off a session's entries; `BranchStateMemo` keeps it per state of them. */
interface BranchFacts {
  readonly messageCount: number;
  readonly tokens: ClientSessionStatus["tokens"];
  readonly cost: number;
  readonly contextUsage: ClientSessionStatus["contextUsage"] | undefined;
  readonly turnStartedAt: string | undefined;
}

export interface PiSessionManager {
  getCwd(): string;
  getSessionId(): string;
  getSessionFile(): string | undefined;
  getBranch(): unknown[];
  getEntries?(): readonly unknown[];
  getEntryCount?(): number;
  getEntry?(id: string): unknown;
  getTree?(): readonly ProjectableSessionTreeNode[];
  getLeafId(): string | null;
  getLeafEntry?(): { readonly timestamp?: unknown } | undefined;
  getHeader?(): { parentSession?: string; timestamp?: string } | null | undefined;
  appendCustomEntry?(customType: string, data?: unknown): string;
}

/** How `create` makes a session: a new one, under a parent or not, or a copy of a whole session file; never both. */
export type SessionManagerCreateOptions =
  | { readonly parentSession?: string; readonly copyFrom?: never }
  | { readonly copyFrom: string; readonly parentSession?: never };

export interface PiSessionManagerGateway {
  list(cwd: string): Promise<PiSessionListEntry[]>;
  /**
   * Locate a session file by id, with an exact header id taking priority over
   * a prefix, without parsing message bodies or building a full workspace
   * transcript listing.
   */
  resolveSessionFile(cwd: string, sessionId: string): Promise<ResolvedSessionFile | undefined>;
  /**
   * Drop any cached listing summary for a session file that was rewritten in
   * place (detach clears the header while keeping the inode): file identity
   * and size checks cannot detect such rewrites, so the scanner memo must be
   * told explicitly.
   */
  invalidateSessionFile(sessionFile: string): void;
  /** A new session in `cwd`'s session directory; with `copyFrom`, a copy of the whole session at that path (pi's `SessionManager.forkFrom`), written at once. */
  create(cwd: string, options?: SessionManagerCreateOptions): PiSessionManager;
  /**
   * Cross-project listing of Pi's session stores (the default store plus any
   * env-configured session dir). Session cleanup scans every project at once;
   * cwd-scoped UI listings use `list`, while direct named lookups use
   * `resolveSessionFile`.
   */
  listAll(): Promise<PiSessionListEntry[]>;
  /**
   * One session by its whole id, wherever this machine keeps it: the asking
   * workspace's own session directory, the env-configured one, then every
   * directory of the default store. Undefined when none holds it.
   */
  findSession(cwd: string, sessionId: string): Promise<PiSessionListEntry | undefined>;
  open(path: string): PiSessionManager;
}

interface PiExtensionError {
  extensionPath: string;
  event: string;
  error: string;
  stack?: string;
}

interface PiExtensionBindings {
  uiContext?: ExtensionUIContext;
  mode?: "rpc";
  onError?: (error: PiExtensionError) => void;
}

export interface PiAgentSession {
  modelRuntime: ModelRuntime;
  /**
   * Narrow read/write of the SDK `SettingsManager`, exposing the warning
   * suppression flags consumed here (e.g. `anthropicExtraUsage`) and pi's
   * `enabledModels` model-scope setting. The warnings gate the Anthropic
   * subscription-auth billing warning the same way the TUI does; the enabled
   * models let the model picker read and edit pi's model scope (shared with
   * the pi TUI) the way `showModelsSelector` does.
   */
  settingsManager: {
    getWarnings(): { anthropicExtraUsage?: boolean };
    setWarnings(warnings: { anthropicExtraUsage?: boolean }): void;
    getEnabledModels(): string[] | undefined;
    setEnabledModels(patterns: string[] | undefined): void;
    /** pi's per-model thinking level (`modelThinkingLevels`), which a new session or a switch to that model starts on. */
    setModelThinkingLevel(provider: string, modelId: string, level: ClientThinkingLevel): void;
    reload(): Promise<void>;
    flush(): Promise<void>;
    drainErrors(): readonly { scope: "global" | "project"; error: Error }[];
    /** pi 1.1.0's `outputPad` setting, 0 or 1. */
    getOutputPad?(): number;
  };
  sessionManager: PiSessionManager;
  scopedModels: readonly { model: AgentModel; thinkingLevel?: ClientThinkingLevel }[];
  /** Update the session's cycling scope, mirroring pi's `AgentSession.setScopedModels`. */
  setScopedModels(models: { model: AgentModel; thinkingLevel?: ClientThinkingLevel }[]): void;
  sessionId: string;
  sessionFile: string | undefined;
  sessionName: string | undefined;
  messages: readonly unknown[];
  /**
   * Narrow read of the SDK `AgentState`. Only the in-flight partial is consumed
   * here: `state.streamingMessage` is the current streamed assistant message
   * (an `AssistantMessage`) while a turn is mid-stream, and `undefined`
   * otherwise (idle, or during post-message tool execution). Used by
   * {@link PiSessionService.streamSnapshot} to seed a joining client.
   */
  readonly state: { readonly streamingMessage?: unknown };
  model: AgentModel | undefined;
  /** Under a virtual selection, the physical model of the latest response; pi measures the context window against it. */
  readonly routedModel?: { readonly model: AgentModel } | undefined;
  thinkingLevel: ClientThinkingLevel;
  isStreaming: boolean;
  isCompacting: boolean;
  isBashRunning: boolean;
  pendingMessageCount: number;
  extensionRunner: ExtensionRenderers & ExtensionShortcutRunner & {
    getRegisteredCommands(): readonly { invocationName: string; description?: string }[];
    /** The loaded extensions, in the order pi calls their handlers; absent on runtimes that do not say. */
    getExtensionPaths?(): string[];
    getUIContext(): ExtensionUIContext;
    setUIContext(uiContext?: ExtensionUIContext, mode?: "rpc"): void;
  };
  promptTemplates: readonly { name: string; description?: string }[];
  resourceLoader: {
    getSkills(): { skills: readonly { name: string; description?: string }[] };
    /**
     * The loaded extensions and the ones that failed. This is what lets a
     * plugin-backed surface tell absent from installed-but-empty instead of
     * inferring it from whatever data the plugin happens to have written.
     */
    getExtensions?(): { extensions: readonly { path: string; resolvedPath?: string; sourceInfo?: { origin?: string; scope?: string; baseDir?: string }; tools?: ReadonlyMap<string, unknown> }[]; errors: readonly { path: string; error: string }[] };
  };
  subscribe(listener: (event: unknown) => void): () => void;
  bindExtensions(bindings: PiExtensionBindings): Promise<void>;
  compact(instructions?: string): Promise<{ summary: string; tokensBefore: number }>;
  getUserMessagesForForking(): readonly { entryId: string; text: string }[];
  /** pi's `/export`: the session as HTML, or its current branch as JSONL; each returns the file it wrote. */
  exportToHtml(outputPath?: string): Promise<string>;
  exportToJsonl(outputPath?: string): string;
  getSessionStats(): { sessionId: string; totalMessages: number; userMessages: number; assistantMessages: number; toolCalls: number; tokens: ClientSessionStatus["tokens"]; cost: number; contextUsage?: ClientSessionStatus["contextUsage"] | undefined };
  reload(options?: { beforeSessionStart?: () => void | Promise<void> }): Promise<void>;
  /**
   * The registered tools and the mutable definitions behind them.
   *
   * `getAllTools` hands back fresh wrappers, so a schema rewritten on one of
   * those is lost; the definition returned by `getToolDefinition` is the object
   * the runtime re-reads when it rebuilds the tool list. Used to make tool
   * schemas safe for the provider boundary.
   */
  getAllTools(): readonly { name: string; parameters?: unknown }[];
  getToolDefinition(name: string): { parameters: unknown } | undefined;
  getContextUsage(): ClientSessionStatus["contextUsage"] | undefined;
  prompt(text: string, options?: PromptOptions): Promise<void>;
  /** Queue a message in pi's steering lane whatever the run state; input handlers and expansion run first. Refuses an extension command. */
  steer(text: string, images?: ImageContent[]): Promise<"handled" | "queued">;
  sendCustomMessage(message: { customType: string; content: string; display: boolean; details?: unknown }, options?: { triggerTurn?: boolean; deliverAs?: "steer" | "followUp" | "nextTurn" }): Promise<void>;
  executeBash(command: string, onChunk?: (chunk: string) => void, options?: { excludeFromContext?: boolean }): Promise<{ output: string; exitCode: number | undefined; cancelled: boolean; truncated: boolean; fullOutputPath?: string; fullOutputError?: string }>;
  navigateTree?(targetId: string, options?: { summarize?: boolean; customInstructions?: string }): Promise<{ editorText?: string; cancelled: boolean; aborted?: boolean; summaryEntry?: unknown }>;
  abortBranchSummary?(): void;
  /** pi's `abortCompaction`: stops a compaction that is running, whoever started it. */
  abortCompaction?(): void;
  abort(): Promise<void>;
  clearQueue(): { steering: string[]; followUp: string[] };
  getSteeringMessages(): readonly string[];
  getFollowUpMessages(): readonly string[];
  setModel(model: AgentModel, options?: { persist?: boolean }): Promise<void>;
  cycleModel(direction?: "forward" | "backward", options?: { persist?: boolean }): Promise<{ model: AgentModel } | undefined>;
  getAvailableThinkingLevels(): ClientThinkingLevel[];
  setThinkingLevel(level: ClientThinkingLevel): void;
  cycleThinkingLevel(): ClientThinkingLevel | undefined;
  setSessionName(name: string): void;
  /**
   * Narrow re-expression of `AgentSession.agent` (an `@earendil-works/pi-agent-core`
   * `Agent`), exposing only `streamFunction` — the resolved-auth/headers/retry "call
   * this model" function pi's own compaction/branch-summarization code uses
   * internally. Lets callers (e.g. session title generation) issue one-off model
   * calls without depending on pi-ai's deprecated `/compat` provider registry or
   * leaking the full `Agent`/`AgentSession` surface.
   */
  agent: { streamFunction: StreamFn; readonly signal?: AbortSignal | undefined; steeringMode?: "all" | "one-at-a-time"; readonly state?: { readonly isStreaming: boolean } } & PreparingAgent;
  /**
   * Debug-only capture of the exact model surface this session was constructed
   * with — the system prompt and the configured tools (name + description).
   * Backs the match-tui-prompt 4.1 capture leg behind an env-gated debug
   * route; present only on SDK-backed sessions, absent on lightweight test
   * fakes, so callers must treat missing capture as "unavailable", not empty.
   */
  captureModelSurface?(): { systemPrompt: string; tools: readonly { name: string; description: string }[] };
  /** The session's `pi.events` as the daemon owns it (extension-bus.md); absent on test fakes and SDK sessions made elsewhere. */
  extensionBus?: SessionExtensionBus;
}

export interface PiSessionRuntime {
  readonly cwd: string;
  readonly session: PiAgentSession;
  /**
   * Live, runtime-scoped diagnostics/services used to compute session warnings.
   *
   * These mirror the SDK runtime and are recomputed whenever the runtime is
   * (re)built. `undefined` on lightweight/test runtimes that do not carry SDK
   * services; callers must treat missing sources as "no warnings".
   */
  readonly diagnostics?: readonly AgentSessionRuntimeDiagnostic[];
  readonly services?: AgentSessionServices;
  setRebindSession(rebindSession?: (session: PiAgentSession) => Promise<void>): void;
  /** Called once a replacement or dispose has torn the current session down, before it is replaced. */
  setBeforeSessionInvalidate(beforeSessionInvalidate?: () => void): void;
  fork(entryId: string, options?: { position?: "before" | "at" }): Promise<{ cancelled: boolean; selectedText?: string }>;
  /** pi's `/new`: a new session in the same session directory replaces the current one in this runtime. */
  newSession(): Promise<{ cancelled: boolean }>;
  dispose(): Promise<void>;
}

/**
 * A replacement in flight on one runtime, for the `/new` seam and the rebind hook. `returned`: what
 * a `/new` took from the queues when it stopped the session, for the device that sent it.
 * `release`: lets the old id reopen once nothing more can land in its inbox; a `/new` takes that
 * hold only once it is certain to switch. `stopFailure`: why stopping the session failed, for which
 * the seam cancelled the switch. `commandClientMessageId`: the row of the device whose `/new` this is.
 */
interface PendingReplacement {
  readonly kind: ReplacementKind;
  readonly returned: QueuedSessionMessage[];
  release: () => void;
  stopFailure?: string;
  readonly commandClientMessageId?: string;
}

/** Where a failed `/new` left the runtime: on the new session (its rebind failed), on the old one intact, or on the old one torn down and closed. */
type NewSessionFailure = "onNewSession" | "onOldSession" | "oldSessionClosed";

/** What a `/new` that started a session says, in the old session and on its row; pi's terminal prints the same. */
const NEW_SESSION_STARTED = "New session started";

interface PendingSessionOpen {
  sessionId: string;
  cwd: string;
  promise: Promise<ActiveSession<PiSessionRuntime>>;
}

interface CreateSessionRuntimeOptions extends Pick<InternalStartSessionOptions, "initialModel" | "initialThinkingLevel" | "creationProvenance" | "startupToken"> {
  notificationGeneration?: SessionNotificationGeneration;
  notifications?: "enabled" | "disabled";
  /**
   * What the user asked for, so startup progress can say "Creating" instead of
   * "Opening". Only `startSession()` creates a brand new session; every other
   * caller opens an existing one, so "open" is the default.
   */
  startupIntent?: "create" | "open";
}

/**
 * Read-only view of the background catalog refresher, so session startup can
 * state what it is concurrent with without being able to influence it.
 */
export interface CatalogRefreshStatus {
  isRefreshInFlight(): boolean;
}

/**
 * Publishes what a session startup is waiting on while it waits. Every call is
 * synchronous and event-only, so reporting never adds an await to session
 * creation and leaves no per-session state to unwind if creation fails.
 */
interface SessionStartupProgressReporter {
  report(phase: string): void;
  end(): void;
}

type NotificationClosePolicy =
  | { kind: "clear"; reason: SessionNotificationClearReason }
  | { kind: "defer" };

const CLEAR_RUNTIME_NOTIFICATIONS: NotificationClosePolicy = { kind: "clear", reason: "runtime-close" };
const DEFER_RUNTIME_NOTIFICATIONS: NotificationClosePolicy = { kind: "defer" };

function resourceDiagnosticToWarning(diagnostic: ResourceDiagnostic, source: string): SessionWarning {
  return {
    severity: diagnostic.type === "error" ? "error" : "warning",
    message: diagnostic.message,
    source,
    ...(diagnostic.path === undefined ? {} : { path: diagnostic.path }),
  };
}

function runtimeDiagnosticToWarning(diagnostic: AgentSessionRuntimeDiagnostic): SessionWarning {
  return { severity: diagnostic.type, message: diagnostic.message, source: "runtime" };
}

/**
 * Minimal structural view of a runtime's warning sources: the runtime setup
 * diagnostics plus the resource loader's per-collection diagnostics and
 * extension load errors. Narrowed to just what {@link collectRuntimeWarnings}
 * reads so the real SDK runtime and lightweight test doubles both satisfy it.
 */
export interface RuntimeWarningSources {
  readonly diagnostics?: readonly AgentSessionRuntimeDiagnostic[];
  readonly services?: {
    resourceLoader: {
      getSkills(): { diagnostics: readonly ResourceDiagnostic[] };
      getPrompts(): { diagnostics: readonly ResourceDiagnostic[] };
      getThemes(): { diagnostics: readonly ResourceDiagnostic[] };
      getExtensions(): { errors: readonly { path: string; error: string }[] };
    };
  };
}

/**
 * Compute the live warnings for a runtime by re-reading its current resource
 * loader diagnostics, extension load errors, and runtime setup diagnostics.
 *
 * This mimics the TUI recomputing warnings on every (re)bind: it reads the
 * runtime's current state rather than a cached snapshot, so a rebuilt runtime
 * yields fresh warnings. Runtimes without SDK services (e.g. test fakes)
 * contribute no warnings.
 */
export function collectRuntimeWarnings(runtime: RuntimeWarningSources): SessionWarning[] {
  const warnings: SessionWarning[] = [];
  for (const diagnostic of runtime.diagnostics ?? []) warnings.push(runtimeDiagnosticToWarning(diagnostic));
  const resourceLoader = runtime.services?.resourceLoader;
  if (resourceLoader !== undefined) {
    for (const diagnostic of resourceLoader.getSkills().diagnostics) warnings.push(resourceDiagnosticToWarning(diagnostic, "skill"));
    for (const diagnostic of resourceLoader.getPrompts().diagnostics) warnings.push(resourceDiagnosticToWarning(diagnostic, "prompt"));
    for (const diagnostic of resourceLoader.getThemes().diagnostics) warnings.push(resourceDiagnosticToWarning(diagnostic, "theme"));
    for (const error of resourceLoader.getExtensions().errors) {
      warnings.push({ severity: "error", message: `${error.path}: ${error.error}`, source: "extension", path: error.path });
    }
  }
  return warnings;
}

/**
 * Verbatim TUI wording for the Anthropic subscription-auth billing notice. Kept
 * character-for-character in sync with `ANTHROPIC_SUBSCRIPTION_AUTH_WARNING` in
 * the SDK's interactive mode so the browser shows the same message the TUI does.
 */
const ANTHROPIC_SUBSCRIPTION_AUTH_WARNING =
  "Anthropic subscription auth is active. Third-party harness usage draws from extra usage and is billed per token, not your Claude plan limits. Manage extra usage at https://claude.ai/settings/usage.";

/** Mirror of the SDK TUI `isAnthropicSubscriptionAuthKey` (subscription API keys start with `sk-ant-oat`). */
function isAnthropicSubscriptionAuthKey(apiKey: string | undefined): boolean {
  return typeof apiKey === "string" && apiKey.startsWith("sk-ant-oat");
}

/**
 * Dismiss id for the Anthropic subscription-auth billing notice. This is `pi`'s
 * own `WarningSettings` key verbatim (`anthropicExtraUsage`): we carry the
 * coupling `pi` already defines rather than inventing a parallel vocabulary, and
 * {@link dismissSessionWarning} maps it back to `setWarnings`.
 */
const ANTHROPIC_EXTRA_USAGE_DISMISS_ID = "anthropicExtraUsage";

/**
 * Port of the TUI `maybeWarnAboutAnthropicSubscriptionAuth` gate/trigger, computed
 * live from the session's current model, stored Anthropic credential, and warning
 * settings. Returns the billing warning when the active provider is `anthropic`
 * and auth is a subscription credential (stored `oauth`, or an `sk-ant-oat` API
 * key), unless suppressed via `getWarnings().anthropicExtraUsage === false`.
 *
 * The stored credential is read synchronously (matching the TUI's `oauth` branch
 * and the documented `sk-ant-oat` key trigger) so warnings stay part of the
 * synchronous live status computation. Only the provider pi itself names `anthropic` is
 * checked, as pi's TUI checks it: a provider an extension registers is the extension's to
 * warn about, and core reads no extension's naming.
 */
export function anthropicSubscriptionWarning(
  session: Pick<PiAgentSession, "model" | "settingsManager">,
  authPath?: string,
): SessionWarning | undefined {
  if (session.settingsManager.getWarnings().anthropicExtraUsage === false) return undefined;
  if (session.model?.provider !== "anthropic") return undefined;
  const credential = readStoredCredential("anthropic", authPath);
  if (credential === undefined) return undefined;
  const isSubscriptionAuth = credential.type === "oauth"
    ? true
    : isAnthropicSubscriptionAuthKey(credential.key);
  if (!isSubscriptionAuth) return undefined;
  return {
    severity: "warning",
    message: ANTHROPIC_SUBSCRIPTION_AUTH_WARNING,
    source: "anthropic",
    dismiss: { id: ANTHROPIC_EXTRA_USAGE_DISMISS_ID },
  };
}

/**
 * Durably suppress a dismissable session warning by mapping its opaque dismiss
 * id back to the concrete `pi` suppression it represents. Only known ids are
 * honored; unknown ids throw so a stale/forged client cannot silently no-op.
 *
 * This is the single place provider-specific suppression lives: the wire type,
 * parser, and UI stay agnostic. Adding a future dismissable warning is a
 * server-only change here plus a `dismiss` id on its producer.
 */
export function dismissSessionWarning(
  session: Pick<PiAgentSession, "settingsManager">,
  dismissId: string,
): void {
  if (dismissId !== ANTHROPIC_EXTRA_USAGE_DISMISS_ID) {
    throw new Error(`Unknown session warning dismiss id: ${dismissId}`);
  }
  session.settingsManager.setWarnings({ ...session.settingsManager.getWarnings(), anthropicExtraUsage: false });
}

interface CreateAgentRuntimeOptions {
  cwd: string;
  agentDir: string;
  sessionManager: PiSessionManager;
  initialModel?: AgentModel;
  initialThinkingLevel?: ClientThinkingLevel;
}

type PiWebRuntimeFactoryOptions = Parameters<CreateAgentSessionRuntimeFactory>[0] & {
  initialModel?: AgentModel;
  initialThinkingLevel?: ClientThinkingLevel;
};

type PiWebCreateAgentSessionRuntimeFactory = (
  options: PiWebRuntimeFactoryOptions
) => ReturnType<CreateAgentSessionRuntimeFactory>;

type CreateAgentRuntime = (createRuntime: PiWebCreateAgentSessionRuntimeFactory, options: CreateAgentRuntimeOptions) => Promise<PiSessionRuntime>;

function defaultCreateAgentRuntime(createRuntime: PiWebCreateAgentSessionRuntimeFactory, options: CreateAgentRuntimeOptions): Promise<PiSessionRuntime> {
  if (!(options.sessionManager instanceof SessionManager)) throw new Error("Default runtime creation requires an SDK SessionManager");
  const runtimeFactory = createRuntimeWithOneShotSessionOptions(createRuntime, options.initialModel, options.initialThinkingLevel);
  return createAgentSessionRuntime(runtimeFactory, {
    cwd: options.cwd,
    agentDir: options.agentDir,
    sessionManager: options.sessionManager,
  });
}

function createRuntimeWithOneShotSessionOptions(
  createRuntime: PiWebCreateAgentSessionRuntimeFactory,
  initialModel: AgentModel | undefined,
  initialThinkingLevel: ClientThinkingLevel | undefined,
): CreateAgentSessionRuntimeFactory {
  // These inputs belong only to the session being opened. A later runtime
  // replacement resolves its own model, and restores the thinking level from
  // the existing session file.
  let pendingInitialModel = initialModel;
  let pendingInitialThinkingLevel = initialThinkingLevel;
  return async (options) => {
    const model = pendingInitialModel;
    const thinkingLevel = pendingInitialThinkingLevel;
    pendingInitialModel = undefined;
    pendingInitialThinkingLevel = undefined;
    return createRuntime({
      ...options,
      ...(model === undefined ? {} : { initialModel: model }),
      ...(thinkingLevel === undefined ? {} : { initialThinkingLevel: thinkingLevel }),
    });
  };
}

/**
 * The tools PI WEB puts on a session: pi's own `edit`, wrapped to compute a diff
 * preview, and nothing it adds. Owner, 2026-09-30: "pi web should not give the AI any
 * extra tools; those should all be defined by the user's own plugins" - delegation is a session
 * route, and PI WEB adds no question tool of its own: one comes from a pi extension the
 * user installs (owner, 2026-10-11; docs/design/no-builtin-agent-tools.md).
 */
export function createPiWebCustomToolDefinitions(cwd: string) {
  return [createPiWebEditToolDefinition(cwd)];
}

/**
 * Error collected from a `project_trust` handler, mirroring the per-extension
 * errors the SDK's `emitProjectTrustEvent` returns (its `extensionPath` and
 * `error` fields are what the reported message needs).
 */
export interface WebProjectTrustExtensionError {
  extensionPath: string;
  error: string;
}

/**
 * The slice of the SDK's `LoadExtensionsResult` the trust event emitter reads:
 * each pre-trust extension's path and its registered `project_trust` handlers.
 * Narrowing keeps this module free of the SDK's full `Extension` internals; a
 * real `LoadExtensionsResult` (as handed to the resource loader's
 * `resolveProjectTrust` callback) is structurally assignable to it.
 */
export interface WebProjectTrustExtensionSet {
  extensions: {
    path: string;
    handlers: Map<string, readonly ((event: ProjectTrustEvent, ctx: ProjectTrustContext) => unknown)[]>;
  }[];
}

/**
 * Inputs for {@link resolveWebProjectTrusted} — the web mirror of the inputs
 * the SDK's `resolveProjectTrusted` takes.
 */
export interface WebProjectTrustResolution {
  cwd: string;
  /**
   * The pre-trust extension set the SDK loaded for this resolution (user/global
   * extensions; project-local ones are not loaded yet because trust is still
   * unresolved). When present, those extensions may decide trust via the
   * `project_trust` event.
   */
  extensionsResult?: WebProjectTrustExtensionSet;
  /** The agent dir's trust store; `remember`-ed decisions are written here. */
  trustStore: ProjectTrustStore;
  /** Settings manager whose `defaultProjectTrust` applies when nothing decided. */
  settingsManager: SettingsManager;
  /**
   * Reports a `project_trust` handler error, mirroring the SDK's
   * `onExtensionError`.
   */
  onExtensionError?: (message: string) => void;
}

/**
 * Run the `project_trust` event over a pre-trust extension set, mirroring
 * `emitProjectTrustEvent` in the SDK's `dist/core/extensions/runner.js`. That
 * helper is not part of the package's public exports (the main index exports
 * only the `ProjectTrust*` types and `ProjectTrustStore`, and the package's
 * `exports` map blocks subpath imports, so `resolveProjectTrusted`/
 * `emitProjectTrustEvent` are not callable from here), so PI WEB reimplements
 * its documented decision loop over the SDK-provided extension objects: per
 * extension, the registered `project_trust` handlers run in order; the first
 * handler returning `yes`/`no` decides and `undecided` falls through to the
 * next handler/extension; a throwing handler is collected as an error and
 * later handlers still get their chance.
 */
export async function emitWebProjectTrustEvent(
  extensionsResult: WebProjectTrustExtensionSet,
  event: ProjectTrustEvent,
  ctx: ProjectTrustContext,
): Promise<{ result?: ProjectTrustEventResult; errors: WebProjectTrustExtensionError[] }> {
  const errors: WebProjectTrustExtensionError[] = [];
  for (const extension of extensionsResult.extensions) {
    // A single extension may register multiple handlers for the same event.
    // The handlers map is keyed exactly as the extension registered it, so a
    // `project_trust` key guarantees `ProjectTrustHandler` entries — the same
    // assumption the SDK's emitProjectTrustEvent makes.
    const handlers = extension.handlers.get("project_trust");
    if (handlers === undefined || handlers.length === 0) continue;
    for (const handler of handlers) {
      try {
        const handlerResult: unknown = await handler(event, ctx);
        // The SDK reads `trusted` straight off the handler result, so a
        // non-object would throw there; PI WEB reports it as a handler error
        // and lets the next handler/extension try.
        if (typeof handlerResult !== "object" || handlerResult === null) {
          errors.push({ extensionPath: extension.path, error: "project_trust handler returned a non-object result" });
          continue;
        }
        const trusted = "trusted" in handlerResult ? handlerResult.trusted : undefined;
        if (trusted === "undecided") {
          continue;
        }
        // Rebuild the decision so only the documented `trusted`/`remember`
        // fields carry over — the SDK's resolver reads exactly those two.
        const remember = "remember" in handlerResult ? handlerResult.remember : undefined;
        return {
          result: {
            trusted: trusted === "yes" ? "yes" : "no",
            ...(remember === true ? { remember: true } : {}),
          },
          errors,
        };
      } catch (error) {
        errors.push({
          extensionPath: extension.path,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return { errors };
}

/**
 * PI WEB's headless project-trust context. `hasUI` is false because there is
 * no browser trust prompt (chartered behavior: `ask` never loads untrusted
 * resources), so the UI methods are inert — the same no-UI shape the SDK
 * passes when pi runs without a trust UI. The host mode is `rpc`, mirroring
 * how PI WEB binds its session extension contexts.
 */
function webProjectTrustContext(cwd: string): ProjectTrustContext {
  return {
    cwd,
    mode: "rpc",
    hasUI: false,
    ui: {
      select: () => Promise.resolve(undefined),
      confirm: () => Promise.resolve(false),
      input: () => Promise.resolve(undefined),
      notify: () => undefined,
    },
  };
}

/**
 * Resolve whether a workspace's project-local `.pi/` resources may load, the
 * way `pi` resolves it — a faithful mirror of the SDK's `resolveProjectTrusted`
 * (`dist/core/project-trust.js`, also not a public export). PI WEB has no
 * browser trust prompt, so the precedence is, in order:
 *
 * 1. Nothing trust-requiring under `cwd` → the saved `trust.json` decision if
 *    there is one, else trusted: since pi 1.5.0 a saved "Do not trust" wins
 *    over this auto-trust (pi #10947).
 * 2. Pre-trust extensions (user/global — project-local ones are not loaded
 *    yet) may decide via the `project_trust` event; `remember: true` persists
 *    the decision to the agent dir's `trust.json`. Handler errors are reported
 *    through {@link WebProjectTrustResolution.onExtensionError} and never
 *    abort resolution.
 * 3. Otherwise the saved `trust.json` decision wins.
 * 4. Otherwise `defaultProjectTrust` decides (`always` trusts; `never`/`ask`
 *    do not — `ask` cannot prompt in the browser, matching `pi` run without a
 *    trust UI).
 */
export async function resolveWebProjectTrusted(resolution: WebProjectTrustResolution): Promise<boolean> {
  const { cwd, trustStore, settingsManager } = resolution;
  if (!hasTrustRequiringProjectResources(cwd)) return trustStore.get(cwd) ?? true;
  if (resolution.extensionsResult) {
    const { result, errors } = await emitWebProjectTrustEvent(
      resolution.extensionsResult,
      { type: "project_trust", cwd },
      webProjectTrustContext(cwd),
    );
    for (const error of errors) {
      resolution.onExtensionError?.(`Extension "${error.extensionPath}" project_trust error: ${error.error}`);
    }
    if (result) {
      const trusted = result.trusted === "yes";
      if (result.remember === true) {
        trustStore.set(cwd, trusted);
      }
      return trusted;
    }
  }
  const saved = trustStore.get(cwd);
  if (saved !== null) return saved;
  return settingsManager.getDefaultProjectTrust() === "always";
}

/**
 * Resource-loader options for PI WEB's additions: its own system-prompt sections, the
 * extension paths its host contributions name, and the extensions they give as code.
 *
 * `appendSystemPromptOverride` composes with what the loader already resolved,
 * so the operator's `SYSTEM.md` / `APPEND_SYSTEM.md` files keep their content
 * and PI WEB's sections land after them. Returns `undefined` when there is
 * nothing to add, leaving the loader exactly as pi configures it.
 */
export function piWebResourceLoaderOptions(
  appendSystemPromptSections: readonly string[],
  extensionPaths: readonly string[] = [],
  extensionFactories: readonly InlineExtension[] = [],
): CreateAgentSessionServicesOptions["resourceLoaderOptions"] | undefined {
  if (appendSystemPromptSections.length === 0 && extensionPaths.length === 0 && extensionFactories.length === 0) return undefined;
  return {
    ...(appendSystemPromptSections.length === 0 ? {} : { appendSystemPromptOverride: (base: string[]) => [...base, ...appendSystemPromptSections] }),
    ...(extensionPaths.length === 0 ? {} : { additionalExtensionPaths: [...extensionPaths] }),
    ...(extensionFactories.length === 0 ? {} : { extensionFactories: [...extensionFactories] }),
  };
}

function createDefaultRuntimeFactory(
  modelRuntime: ModelRuntime,
  appendSystemPromptSections: readonly string[] = [],
  extensionPaths: readonly string[] = [],
  extensionFactories: readonly InlineExtension[] = [],
): PiWebCreateAgentSessionRuntimeFactory {
  const resourceLoaderOptions = piWebResourceLoaderOptions(appendSystemPromptSections, extensionPaths, extensionFactories);
  const launches = new LaunchCarry();
  return async ({ cwd, agentDir, sessionManager, sessionStartEvent, initialModel, initialThinkingLevel }) => {
    // PI WEB always honors pi's project-trust model. When the workspace ships
    // trust-requiring resources, trust is resolved exactly once, mirroring the
    // SDK's flow: the resource loader first loads the pre-trust extension set
    // (user/global; project-local ones stay out) and calls back with it, so
    // those extensions may decide via the `project_trust` event; the resolved
    // value then lands in the SettingsManager before any project-local
    // resource (extensions, packages, settings, prompts) loads. With no
    // browser trust prompt, an untrusted project's resources are skipped
    // (matching `pi` run without a UI). Projects without trust-requiring
    // resources skip resolution: they take the decision saved in `trust.json`,
    // else they are trusted, as `pi` 1.5 does (pi #10947).
    const projectTrustRequiring = hasTrustRequiringProjectResources(cwd);
    const settingsManager = SettingsManager.create(cwd, agentDir, {
      projectTrusted: projectTrustRequiring ? false : new ProjectTrustStore(agentDir).get(cwd) ?? true,
    });
    // Pre-session-creation trust failures (`project_trust` handler errors)
    // land in the runtime diagnostics next to the services diagnostics,
    // exactly as the CLI appends its project-trust diagnostics.
    const projectTrustDiagnostics: AgentSessionRuntimeDiagnostic[] = [];
    const extensionBus = new SessionExtensionBus();
    const launch = launches.launchFor(sessionManager, sessionStartEvent);
    const services: AgentSessionServices = await createAgentSessionServices({
      cwd,
      agentDir,
      modelRuntime,
      settingsManager,
      resourceLoaderOptions: { ...launchResourceLoaderOptions(resourceLoaderOptions, launch), eventBus: extensionBus.bus },
      ...(projectTrustRequiring
        ? {
            resourceLoaderReloadOptions: {
              resolveProjectTrust: async ({ extensionsResult }) =>
                resolveWebProjectTrusted({
                  cwd,
                  trustStore: new ProjectTrustStore(agentDir),
                  settingsManager,
                  extensionsResult,
                  onExtensionError: (message) => projectTrustDiagnostics.push({ type: "warning", message }),
                }),
            },
          }
        : {}),
    });
    const modelOptions = await resolveSessionModelOptions({
      services,
      hasExistingSession: sessionManager.buildSessionContext().messages.length > 0,
      ...(initialModel === undefined ? {} : { initialModel }),
      ...(initialThinkingLevel === undefined ? {} : { initialThinkingLevel }),
    });
    services.diagnostics.push(...modelOptions.diagnostics);
    const customTools = createPiWebCustomToolDefinitions(cwd);
    // Before any extension handler runs: a state published at session start is kept only if its channel is declared by then.
    extensionBus.declare(busDeclarationsOf(services.resourceLoader.getExtensions().extensions.map((extension) => extension.path)).channels);
    const result = await createAgentSessionFromServices({
      services,
      sessionManager,
      customTools,
      ...launchToolOptions(launch),
      ...(sessionStartEvent === undefined ? {} : { sessionStartEvent }),
      ...(modelOptions.model === undefined ? {} : { model: modelOptions.model }),
      ...(modelOptions.thinkingLevel === undefined ? {} : { thinkingLevel: modelOptions.thinkingLevel }),
      ...(modelOptions.scopedModels.length === 0 ? {} : { scopedModels: modelOptions.scopedModels }),
    });
    // Attach the debug-only model-surface capture to the SDK session itself:
    // the narrow PiAgentSession interface declares it optional, real sessions
    // carry it, test fakes legitimately do not.
    const sdkSession = result.session;
    if (process.env["PI_WEB_RAW_TOOL_SCHEMAS"] !== "1") applyProviderSafeToolSchemas(sdkSession);
    const sessionWithCapture: typeof sdkSession & Pick<PiAgentSession, "captureModelSurface" | "extensionBus"> = Object.assign(sdkSession, {
      extensionBus,
      captureModelSurface: (): { systemPrompt: string; tools: readonly { name: string; description: string }[] } => ({
        systemPrompt: sdkSession.systemPrompt,
        tools: sdkSession.getAllTools().map((tool) => ({ name: tool.name, description: tool.description })),
      }),
    });
    return { ...result, session: sessionWithCapture, services, diagnostics: [...projectTrustDiagnostics, ...services.diagnostics] };
  };
}

type PiWebEditToolDetails = EditToolDetails | { preview: EditPreviewResult } | undefined;

function createPiWebEditToolDefinition(cwd: string) {
  const editTool = createEditToolDefinition(cwd);
  return defineTool<typeof editTool.parameters, PiWebEditToolDetails>({
    name: editTool.name,
    label: editTool.label,
    description: editTool.description,
    ...(editTool.promptSnippet === undefined ? {} : { promptSnippet: editTool.promptSnippet }),
    ...(editTool.promptGuidelines === undefined ? {} : { promptGuidelines: editTool.promptGuidelines }),
    parameters: editTool.parameters,
    ...(editTool.renderShell === undefined ? {} : { renderShell: editTool.renderShell }),
    ...(editTool.prepareArguments === undefined ? {} : { prepareArguments: editTool.prepareArguments }),
    ...(editTool.executionMode === undefined ? {} : { executionMode: editTool.executionMode }),
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const preview = await computeEditPreview(params.path, params.edits, cwd);
      if (signal?.aborted !== true) {
        onUpdate?.({ content: [{ type: "text", text: "Edit preview computed." }], details: { preview } });
      }
      return editTool.execute(toolCallId, params, signal, onUpdate, ctx);
    },
  });
}

export interface PiSessionServiceDependencies {
  agentDir: string;
  /** Where operation rows are kept, so a restart can answer a retry. */
  operationLedgerDir?: string;
  sessionManager: PiSessionManagerGateway;
  archiveStore?: SessionArchiveRepository;
  createRuntime?: PiWebCreateAgentSessionRuntimeFactory;
  createAgentRuntime?: CreateAgentRuntime;
  modelRuntime: ModelRuntime;
  heartbeatIntervalMs?: number;
  workspaceActivity?: Pick<WorkspaceActivityService, "applySessionStatus" | "applySessionActivity" | "removeSession" | "reconcileSessionActivity">;
  /**
   * Project-scope resolver behind the spawn and subsession routes. Omitted, every
   * spawn is refused.
   */
  spawnTargets?: SpawnTargetResolver;
  /**
   * The runs the running plugins report for an open session, added together (B20): the plugin
   * runtime's `backgroundWork`. Omitted, plugins add nothing to "N background runs".
   */
  pluginBackgroundWork?: (session: BackgroundWorkSession) => Promise<number>;
  /** Where the facts this service decides go to the server plugins. Omitted, nothing is reported. */
  serverFacts?: ServerFactReporter;
  /** Folders a project rename is moving: no session opens or starts inside one. Omitted, none is held. */
  folderHolds?: FolderHolds;
  /**
   * Everything the host adds to what sessions receive - prompt sections and
   * unsupported-surface handling - as data. THE seam: a contribution added
   * anywhere else cannot reach the model, and the deviation list is derived
   * from this. Empty in ordinary installs.
   */
  hostContributions?: HostContributions;
  /** Daemon-lifetime open-dialog state; defaults to an in-memory store in tests. */
  pendingExtensionDialogStore?: PendingExtensionDialogStore;
  /**
   * How long an extension dialog with no extension-set `timeout` waits for an
   * answer before the daemon auto-cancels it; `0` waits forever. A tuning
   * knob, not a gate: extension dialogs are always on.
   */
  extensionDialogsTimeoutMs?: number;
  /** Structured logger for notable runtime events (e.g. spawns). */
  logger?: PiSessionLogger;
  /** Clock seam for cleanup planning tests. */
  now?: () => Date;
  /** Daemon-lifetime notification state, injected by sessiond in production. */
  notificationStore?: SessionNotificationStore;
  /** Durable daemon-owned unread state; defaults to an in-memory store in tests. */
  unreadStore?: SessionUnreadStore;
  /** Initial retry delay for durable unread publication failures. */
  unreadPublicationRetryDelayMs?: number;
  /**
   * Called when unread state changed, so the machine status projection can
   * recompute. The unread catalog itself stays the authority for unread detail.
   */
  onUnreadChanged?: () => void;
  /**
   * Lets session startup report that provider model lists are refreshing while
   * a session is being constructed. Omit to report the startup phase alone.
   */
  catalogRefreshStatus?: CatalogRefreshStatus;
}

/** The extension's own options, read defensively: it may pass nothing or junk. */
function customScreenOptions(opts: unknown): {
  signal?: AbortSignal | undefined;
  timeout?: number | undefined;
  screen?: ExtensionDialogScreen | undefined;
} {
  if (opts === null || typeof opts !== "object") return {};
  const signal: unknown = Reflect.get(opts, "signal");
  const timeout: unknown = Reflect.get(opts, "timeout");
  const web: unknown = Reflect.get(opts, "web");
  const screen = readInteractiveCard(web);
  if (web !== undefined && screen === undefined) console.error("[extension-screen] declaration refused, drawing the terminal frame:", refusedDeclarationSummary(web));
  return {
    ...(signal instanceof AbortSignal ? { signal } : {}),
    ...(typeof timeout === "number" ? { timeout } : {}),
    ...(screen === undefined ? {} : { screen }),
  };
}

/** Run the extension's factory, which arrives as `unknown` like everything else from it. */
function applyFactory(factory: unknown, args: unknown[]): unknown {
  if (typeof factory !== "function") return undefined;
  return Reflect.apply(factory, undefined, args);
}

/** A drawn screen's heading when nothing names the extension that drew it. */
const DRAWN_SCREEN_TITLE = "Extension screen";

function isCustomScreenComponent(value: unknown): value is CustomScreenComponent {
  return value !== null && typeof value === "object" && typeof Reflect.get(value, "render") === "function";
}

export class PiSessionService implements SessionRouteService {
  private readonly active = new Map<string, ActiveSession<PiSessionRuntime>>();
  /** Transcript heads by session manager, valid while its leaf is the one they were computed at. */
  private readonly transcriptHeads = new WeakMap<object, { leafId: string | null; head: TranscriptHead }>();
  private readonly pendingSessionOpens = new Map<string, PendingSessionOpen>();
  private readonly creations = new SessionCreations();
  /** The phase a running startup last reported, so a joining repeat re-states it rather than a generic label. */
  private readonly lastStartupProgress = new Map<string, { label: string; detail: string | undefined }>();
  /**
   * Sessions whose extension binding is still in flight. A `session_start`
   * dialog parks that window before the session ever becomes active, so this
   * is the only way the dialog answer/cancel and status paths can reach it;
   * {@link getOrOpen} never consults it, keeping every other operation gated
   * on full readiness.
   */
  private readonly startupSessions = new Map<string, PiAgentSession>();
  /** Session ids currently marked in flight on disk, to write only on change. */
  private readonly runInFlight = new Set<string>();
  /** Per-session tail of the queue-rewrite chain; see withQueueLock. */
  private readonly queueLocks = new Map<string, Promise<void>>();
  private readonly activities = new Map<string, { phase: "active" | "idle" | "error"; label: string; detail?: string; at: string; startup?: true }>();
  private readonly branchFacts = new BranchStateMemo<BranchFacts>();
  /** What each session's agent is doing (B25), and since when; every activity it publishes carries it. */
  private readonly steps = new Map<string, { step: SessionStep; since: string }>();
  /** Last counted background runs per open session; see refreshBackgroundRunCounts. */
  private readonly backgroundRunCounts = new Map<string, number>();
  /** When each session's running shell command began, for the clock its status carries; pi keeps no such time. */
  private readonly shellStartedAt = new Map<string, string>();
  private backgroundRunScanInFlight = false;
  private backgroundRunRefreshRequested = true;
  private readonly backgroundWorkWatcher: BackgroundWorkWatcher;
  private readonly workspaceWatcher: WorkspaceWatcher;
  private readonly heartbeat: NodeJS.Timeout;
  private readonly commandService: SessionCommandService<PiAgentSession>;
  /** Runtime-identity gate held while Pi may await abandoned-branch summarization. */
  private readonly treeNavigations = new WeakSet<PiAgentSession>();
  /** Counts async operations that may append an entry before they settle. */
  private readonly sessionEntryMutationCounts = new WeakMap<PiAgentSession, number>();
  /** Runtime/session-identity reservations for operations that must not overlap tree navigation. */
  private readonly treeExclusiveRuntimeOperationCounts = new WeakMap<PiSessionRuntime, number>();
  private readonly treeExclusiveSessionOperationCounts = new Map<string, number>();
  private readonly deferredSubsessionNotifications = new WeakMap<PiAgentSession, DeferredSubsessionNotification[]>();
  private readonly deferredGeneratedSessionNames = new WeakMap<PiAgentSession, string>();
  private readonly arrivalChains = new Map<string, Promise<unknown>>();
  /** Thinking-level saves, one at a time: pi writes `modelThinkingLevels` whole. */
  private thinkingLevelSaves: Promise<void> = Promise.resolve();
  private readonly handoffChains = new Map<string, Promise<unknown>>();
  private readonly handing = new Set<string>();
  private readonly handingCommands = new Set<string>();
  private readonly commandHandlers = new CommandHandlerScope();
  private readonly notices = new AgentNotices(new Set([SUBSESSION_NOTIFICATION_CUSTOM_TYPE]));
  /** Accepted prompt identities, so a lost response answers instead of re-running. */
  /**
   * Durable when the daemon has a data directory, in-memory otherwise (tests
   * and embedded runs). The old ledger said out loud that a restart forgot it,
   * which turned the browser's correct retry into a second run of the prompt.
   */
  private readonly acceptanceLedger: AcceptanceFace;
  private readonly sequences: SequenceCursors;
  private readonly commandAnswers: CommandAnswers = createCommandAnswers();
  private readonly sdkPromptQueues = new WeakMap<PiAgentSession, SdkPromptQueue>();
  /** Each runtime's watch on the gap between its loop taking what waits and writing it (turnPreparation.ts). */
  private readonly turnPreparations = new WeakMap<PiAgentSession, TurnPreparation>();
  private readonly compactionGates = new WeakMap<PiAgentSession, CompactionGate>();
  private readonly compactionStops = new WeakMap<PiAgentSession, Promise<void>>();
  private readonly ownedQueue: OwnedPromptQueue;
  private readonly inboxDataDir: string | undefined;
  /** Original accepted payloads for proven SDK handoffs; identity and consumption belong to sdkPromptQueues. */
  private readonly queuedPromptClientIds = new Map<string, HeldSteerRecord[]>();
  private readonly openRuns = new Map<string, { quietSince: number | undefined; lastReply?: RunLastReply | undefined; cutByReader?: boolean; stopRecorded?: boolean; compactionFailure?: string }>();
  private readonly directCommitWatchers = new Map<string, () => void>();
  private readonly runStartWatchers = new Map<string, () => void>();
  private readonly steerBatches = new Map<string, Promise<void>>();
  private readonly emptying = new Set<string>();
  private readonly closingSessions = new Map<string, Promise<void>>();
  /** Sessions pi tore down for a replacement or a dispose: a runtime still holding one after a failed replacement is dead. */
  private readonly tornDownSessions = new WeakSet<PiAgentSession>();
  private readonly pendingReplacements = new WeakMap<PiSessionRuntime, PendingReplacement>();
  /**
   * Sessions a `/new` stopped and pi is tearing down: the inbox hands them nothing more, since a
   * message handed now would run in, or vanish with, a session that is going away. What reaches
   * their inbox meanwhile is handed back with what the `/new` took (`retireReplacedSession`).
   */
  private readonly sessionsBeingReplaced = new WeakMap<PiAgentSession, PendingReplacement>();
  /**
   * Runtimes opened to read an archived session. The inbox hands nothing to them: messages that
   * wait for an archived session keep waiting until it is restored and opened for work.
   */
  private readonly archivedRuntimes = new WeakSet<PiAgentSession>();
  private readonly authLossWarnings = new Set<string>();
  /** Tracked subsession id -> the parent session id that spawned it. */
  private readonly subsessionParents = new Map<string, string>();
  /** Parent session id -> the set of tracked subsession ids it spawned. */
  private readonly subsessionChildren = new Map<string, Set<string>>();
  /** Tracked subsession id -> persisted recovery details for the child. */
  private readonly subsessionLinks = new Map<string, TrackedSubsessionLink>();
  /** Parent id/file identities whose persisted links have already been loaded. */
  private readonly subsessionHydratedParents = new Set<string>();
  /**
   * Tracked subsession id -> whether a completion notification is armed.
   * Armed when the child starts working; firing on completion disarms it so a
   * child that works again (and stops again) notifies the parent each time.
   */
  private readonly subsessionNotifyArmed = new Map<string, boolean>();
  private readonly archiveStore: SessionArchiveRepository;
  private readonly agentDir: string;
  private readonly sessionManager: PiSessionManagerGateway;
  private readonly createRuntime: PiWebCreateAgentSessionRuntimeFactory;
  private readonly createAgentRuntime: CreateAgentRuntime;
  private readonly modelRuntime: ModelRuntime;
  private readonly workspaceActivity: Pick<WorkspaceActivityService, "applySessionStatus" | "applySessionActivity" | "removeSession" | "reconcileSessionActivity"> | undefined;
  private readonly spawnTargets: SpawnTargetResolver | undefined;
  private readonly logger: PiSessionLogger;
  private readonly now: () => Date;
  private readonly notificationStore: SessionNotificationStore;
  private readonly notificationGenerationBySession = new WeakMap<PiAgentSession, SessionNotificationGeneration>();
  /** Warning identities already filed in the drawer, per live session. */
  private readonly filedWarningsBySession = new WeakMap<PiAgentSession, Set<string>>();
  /**
   * Mutation counter of each session's dialog surface, incremented on every
   * dialog open and close. Frames carry the value they produced, so a client
   * that saw revision N and then N+2 knows a frame was lost and repairs from
   * the authoritative status instead of keeping a stale card.
   */
  private readonly dialogRevisionBySession = new Map<string, number>();
  private readonly unreadStore: SessionUnreadStore;
  private readonly hostContributions: HostContributions;
  private readonly pluginBackgroundWork: (session: BackgroundWorkSession) => Promise<number>;
  private readonly serverFacts: ServerFactReporter | undefined;
  private readonly folderHolds: FolderHolds;
  /** Runtimes being constructed, by session id, with the folder each runs in and its file; a rename waits for none inside its folder, and leaves the file of one outside alone. */
  private readonly constructing = new Map<string, { readonly cwd: string; readonly file: string | undefined }>();
  private readonly pendingExtensionDialogStore: PendingExtensionDialogStore;
  private readonly extensionDialogsTimeoutMs: number;
  /** The parked extension Promise resolvers behind the store's open dialogs. */
  /** The last factory call's stack, read for the extension's own frame. */
  private customScreenStack: string | undefined;
  /** Open drawn screens, by dialog id, so a key, a tapped line or a width can find them (drawnScreen.ts). */
  private readonly customScreens = new Map<string, DrawnScreen>();
  /** Per runtime, so a disposed or rebound runtime takes its values with it; see extensionStanding.ts. */
  private readonly extensionStanding = new WeakMap<PiAgentSession, ExtensionStanding>();
  /** Who wrote a widget, read off the call stack (extension-keys-in-go-to.md). */
  private readonly extensionOrigins = new ExtensionOrigins();
  /** Per runtime, as the standing values are; see extensionComposer.ts for why the text outlives a reload. */
  private readonly extensionComposers = new WeakMap<PiAgentSession, ExtensionComposer>();
  private readonly standingPublishPending = new WeakSet<PiAgentSession>();
  /** The status last broadcast for each runtime, serialized; see publishStatus. */
  private readonly lastBroadcastStatus = new WeakMap<PiAgentSession, string>();
  /** Sessions whose running turn the reader stopped, with the moment recorded; settled once, at the latest when that turn ends. */
  private readonly stoppedByReader = new Map<string, string>();
  /** Per session, the first frame at or after the end of its last unit of work (`stopTurn.ts`). */
  private readonly workEndedAt = new Map<string, StreamPosition>();
  private readonly retryRecoveries = new RetryRecoveries();
  private readonly dialogWaiters = new ExtensionDialogWaiters();
  private readonly catalogRefreshStatus: CatalogRefreshStatus | undefined;
  private readonly unreadPublicationRetryInitialMs: number;
  private readonly onUnreadChanged: (() => void) | undefined;
  private readonly pendingUnreadMutations: SessionUnreadMutation[] = [];
  private unreadPublication: Promise<void> | undefined;
  private unreadPublicationFailure: unknown;
  private unreadPublicationFlushRequested = false;
  private unreadPublicationRetryTimer: NodeJS.Timeout | undefined;
  private unreadPublicationRetryDelayMs: number;
  private unreadPublicationStopped = false;

  /**
   * What the daemon knows about identities a client could not settle.
   *
   * A reconnecting browser holds rows whose answer was lost. Asking is the
   * honest way to close them: an identity the daemon never saw is simply absent
   * from the answer, because "no row" and "it failed" are different facts and
   * only one of them justifies sending again.
   */
  operationOutcomes(sessionId: string, operationIds: readonly string[]): Record<string, string> {
    return this.acceptanceLedger.outcomesFor(sessionId, operationIds);
  }

  constructor(private readonly events: SessionEventHub, deps: PiSessionServiceDependencies) {
    this.acceptanceLedger = deps.operationLedgerDir === undefined
      ? createInMemoryAcceptanceLedger()
      : createDurableAcceptanceLedger(deps.operationLedgerDir);
    this.ownedQueue = new OwnedPromptQueue(deps.operationLedgerDir === undefined ? memoryInboxLocation : dataDirInboxLocation(deps.operationLedgerDir));
    this.inboxDataDir = deps.operationLedgerDir;
    this.sequences = createSequenceCursors(deps.operationLedgerDir);
    this.hostContributions = deps.hostContributions ?? EMPTY_HOST_CONTRIBUTIONS;
    this.pluginBackgroundWork = deps.pluginBackgroundWork ?? (() => Promise.resolve(0));
    this.serverFacts = deps.serverFacts;
    this.folderHolds = deps.folderHolds ?? new FolderHolds();
    this.archiveStore = deps.archiveStore ?? new SessionArchiveStore();
    this.agentDir = deps.agentDir;
    this.sessionManager = deps.sessionManager;
    this.modelRuntime = deps.modelRuntime;
    this.spawnTargets = deps.spawnTargets;
    this.logger = deps.logger ?? noopLogger;
    this.now = deps.now ?? (() => new Date());
    this.notificationStore = deps.notificationStore ?? new SessionNotificationStore();
    this.unreadStore = deps.unreadStore ?? new SessionUnreadStore();
    this.onUnreadChanged = deps.onUnreadChanged;
    this.pendingExtensionDialogStore = deps.pendingExtensionDialogStore ?? new PendingExtensionDialogStore();
    this.extensionDialogsTimeoutMs = deps.extensionDialogsTimeoutMs ?? DEFAULT_EXTENSION_DIALOGS_TIMEOUT_MS;
    this.catalogRefreshStatus = deps.catalogRefreshStatus;
    this.unreadPublicationRetryInitialMs = Math.max(
      0,
      deps.unreadPublicationRetryDelayMs ?? DEFAULT_UNREAD_PUBLICATION_RETRY_MS,
    );
    this.unreadPublicationRetryDelayMs = this.unreadPublicationRetryInitialMs;
    this.createRuntime = deps.createRuntime ?? createDefaultRuntimeFactory(
      this.modelRuntime,
      deps.hostContributions?.systemPromptSections ?? [],
      deps.hostContributions?.extensionPaths ?? [],
      [...(deps.hostContributions?.extensionFactories ?? []), newSessionSeamExtension((sessionId) => this.stopForNewSession(sessionId))],
    );
    this.createAgentRuntime = deps.createAgentRuntime ?? defaultCreateAgentRuntime;
    this.workspaceActivity = deps.workspaceActivity;
    this.backgroundWorkWatcher = new BackgroundWorkWatcher(() => { this.recountBackgroundRuns(); });
    this.workspaceWatcher = new WorkspaceWatcher((event) => { this.events.publishRealtime(event); }, workspaceWatcherDependencies(this.logger));
    this.heartbeat = setInterval(() => { this.publishHeartbeats(); }, deps.heartbeatIntervalMs ?? 2000);
    this.commandService = new SessionCommandService(
      (sessionId) => this.getActive(this.activeSessionRef(sessionId)),
      (sessionId, text, commandClientMessageId, extensionOnly) => this.prompt(this.activeSessionRef(sessionId), text, undefined, undefined, { origin: "command", command: { ...(commandClientMessageId === undefined ? {} : { clientMessageId: commandClientMessageId }), ...(extensionOnly === undefined ? {} : { extensionOnly }) } }),
      events,
      {
        onCompactionStart: (session) => {
          this.beginSessionEntryMutation(session, "compact the session");
          this.publishActivity(session, "compacting", "active");
          this.publishStatus(session);
        },
        onCompactionEnd: (session, result, detail) => {
          this.endSessionEntryMutation(session);
          this.publishActivity(session, result === "success" ? "compaction complete" : "compaction failed", result === "success" ? "idle" : "error", detail);
          this.publishStatus(session);
        },
        reloadSession: (session) => this.reloadSessionRuntime(session),
        getSessionTree: (session) => {
          if (typeof session.sessionManager.getTree !== "function" || typeof session.navigateTree !== "function") return undefined;
          return projectSessionTree(session.sessionManager.getTree(), session.sessionManager.getLeafId());
        },
        hasActiveWork: (session) => this.hasActiveWork(session),
        isTreeNavigationActive: (session) => this.treeNavigations.has(session),
        runSessionReplacement: async (session, kind, operation) => {
          const release = this.markClosing(session.sessionId);
          try {
            return await this.runSessionReplacement(session, { kind, returned: [], release }, operation);
          } finally {
            release();
          }
        },
        startNewSession: (session, clientMessageId) => this.startNewSession(session, clientMessageId),
        // The transcript line a silent command gets is transient; this record
        // survives a reload in the notification drawer.
        onSilentCommand: (sessionId, command) => {
          const session = this.active.get(sessionId)?.runtime.session;
          if (session === undefined) return;
          this.fileSessionNotification(session, `${command} finished without any output.`, "warning");
        },
        askSelect: async (session, title, options) => {
          const answer = await this.openExtensionDialog(session, { kind: "select", title, options: [...options] }, undefined);
          return typeof answer === "string" ? answer : undefined;
        },
        projectTrust: {
          saved: (cwd) => new ProjectTrustStore(this.agentDir).get(cwd),
          save: (cwd, trusted) => { new ProjectTrustStore(this.agentDir).set(cwd, trusted); },
        },
        readPiChangelog: () => readFile(join(getPackageDir(), "CHANGELOG.md"), "utf8"),
      },
      { listSessionNames: (cwd) => this.listSessionNames(cwd) },
    );
  }

  activeCount(): number {
    return this.active.size;
  }

  /**
   * The sessions a restart of this daemon would cut off, by the name a reader knows them by: the
   * Updates page and the strip name them before asking for the restart (owner, 2026-12-01). A session
   * whose turn ended with background runs still going counts: the restart cuts those off too, and
   * Windows updates only while nothing runs; so does one still starting (a `session_start` dialog
   * waiting for its answer).
   */
  runningSessionNames(): string[] {
    const opening = [...this.startupSessions.values()];
    return [...new Set([...[...this.active.values()].map((active) => active.runtime.session), ...opening])]
      .filter((session) => opening.includes(session) || this.hasRunWork(session) || (this.backgroundRunCounts.get(session.sessionId) ?? 0) > 0)
      .map((session) => {
        try {
          return folderSessionLabel(session);
        } catch {
          return session.sessionId;
        }
      });
  }

  notificationCatalog(): SessionNotificationCatalogSnapshot {
    return this.notificationStore.catalogSnapshot();
  }

  async unreadCatalog(): Promise<SessionUnreadCatalogSnapshot> {
    await this.publishUnreadMutations([]);
    return this.unreadStore.durableCatalogSnapshot();
  }

  /**
   * Status of every session this daemon currently holds open.
   *
   * Live status reaches the browser only through `status.update` broadcasts, so
   * a browser that connects while a session is already streaming sees no work
   * indicator until that session happens to publish again — which, for a long
   * quiet tool call, can be minutes. This snapshot is the hydration source for
   * a fresh load and for socket reconnects, closing the same gap the unread
   * catalog closes for unread state.
   *
   * Only loaded sessions can report: a session running under a different host
   * (a terminal pi) is not in this registry and is reported by nobody, so the
   * absence of an entry means "unknown", not "idle".
   */
  sessionStatusCatalog(): SessionStatusCatalogSnapshot {
    const statuses = [...new Set(this.active.values())]
      .map((active) => this.statusFromSession(active.runtime.session));
    return {
      statuses,
      generatedAt: new Date(this.now()).toISOString(),
      // One id per daemon process: the browser reconciles its indicator map
      // against this catalog, and a different id means the process that
      // produced the entries it already holds is gone.
      daemonInstanceId: this.notificationStore.daemonInstanceId,
    };
  }

  async acknowledgeUnread(sessionId: string, request: SessionUnreadAcknowledgeRequest): Promise<SessionUnreadAcknowledgeResponse> {
    const result = this.unreadStore.acknowledge(sessionId, {
      ...request,
      cwd: canonicalizeStoredCwd(request.cwd),
    });
    await this.publishUnreadMutations(result.mutations);
    // The outcome rides with the snapshot because the snapshot cannot carry it:
    // a refusal and an acceptance both answer with the current catalog.
    return { ...(await this.unreadStore.durableCatalogSnapshot()), outcome: result.outcome };
  }

  notificationInbox(ref: PiSessionRef): SessionNotificationInboxSnapshot {
    return this.notificationStore.inboxSnapshot(ref.id, canonicalizeStoredCwd(ref.cwd));
  }

  dismissNotification(
    ref: PiSessionRef,
    request: Omit<SessionNotificationDismissRequest, "cwd">,
  ): SessionNotificationDismissResponse {
    const result = this.notificationStore.dismissNotification(
      ref.id,
      canonicalizeStoredCwd(ref.cwd),
      request.daemonInstanceId,
      request.notificationId,
    );
    this.publishNotificationMutations(result.mutations);
    return { ...result.snapshot, outcome: result.outcome };
  }

  dismissAllNotifications(
    ref: PiSessionRef,
    request: Omit<SessionNotificationDismissAllRequest, "cwd">,
  ): SessionNotificationDismissResponse {
    const result = this.notificationStore.dismissAll(
      ref.id,
      canonicalizeStoredCwd(ref.cwd),
      request.daemonInstanceId,
      request.throughOrder,
      request.throughOverflowWatermark,
    );
    this.publishNotificationMutations(result.mutations);
    return { ...result.snapshot, outcome: result.outcome };
  }

  async cleanupPreview(request: NormalizedSessionCleanupRequest): Promise<ClientSessionCleanupPreviewResponse> {
    return previewResponseFromPlan(await this.cleanupPlan(request));
  }

  async cleanup(request: NormalizedSessionCleanupRequest): Promise<ClientSessionCleanupExecuteResponse> {
    const plan = await this.cleanupPlan(request);
    if (plan.deleteRecords.length > 0 && this.archiveStore.deleteArchived === undefined && this.archiveStore.deleteArchivedMany === undefined) throw new Error("Archive store does not support deletion");

    const archiveInputs: ArchiveSessionInput[] = [];
    const readyArchiveInputs: ArchiveSessionInput[] = [];
    const deleteRecords: ArchivedSessionRecord[] = [];
    const readyDeleteRecords: ArchivedSessionRecord[] = [];
    const skippedBusySessionIds = new Set(plan.skippedBusySessionIds);

    for (const input of plan.archiveInputs) {
      if (this.activeSessionHasWork(input.sessionId) || await this.closedSessionHasWaiting(input.sessionId, input.cwd)) {
        skippedBusySessionIds.add(input.sessionId);
        continue;
      }
      await this.closeActive(input.sessionId, { kind: "clear", reason: "archive" });
      readyArchiveInputs.push(input);
    }
    await this.archiveStoreArchiveMany(readyArchiveInputs);
    archiveInputs.push(...readyArchiveInputs);
    await this.forgetUnreadSessions(readyArchiveInputs);

    for (const record of plan.deleteRecords) {
      if (this.activeSessionHasWork(record.sessionId) || await this.closedSessionHasWaiting(record.sessionId, record.cwd)) {
        skippedBusySessionIds.add(record.sessionId);
        continue;
      }
      await this.closeActive(record.sessionId, { kind: "clear", reason: "delete" });
      readyDeleteRecords.push(record);
    }
    const deletedSessionIds = new Set(await this.archiveStoreDeleteArchivedMany(readyDeleteRecords));
    deleteRecords.push(...readyDeleteRecords.filter((record) => deletedSessionIds.has(record.sessionId)));
    await this.forgetUnreadSessions(deleteRecords);

    return summarizeSessionCleanupExecution({
      archiveInputs,
      deleteRecords,
      thresholds: plan.thresholds,
      generatedAt: plan.generatedAt,
      skippedBusySessionIds: [...skippedBusySessionIds],
    });
  }

  /**
   * Shut every open runtime down for the daemon's exit. It deliberately does not go through
   * `closeActive`: closing ends a session's run there and clears its in-flight record
   * (`forgetRunInFlight`), while a shutdown must leave the record of each run it cuts off for the
   * next start to report.
   */
  async dispose(): Promise<void> {
    this.unreadPublicationStopped = true;
    this.clearUnreadPublicationRetry();
    clearInterval(this.heartbeat);
    this.backgroundWorkWatcher.dispose();
    // Same startup-park hazard as closeActive(): settle `session_start` dialogs
    // of sessions still binding extensions before awaiting their pending opens.
    for (const sessionId of this.startupSessions.keys()) this.endSessionExtensionDialogs(sessionId);
    const pendingOpens = this.pendingSessionOpenPromises();
    if (pendingOpens.length > 0) await Promise.allSettled(pendingOpens);
    this.workspaceWatcher.dispose();
    const activeSessions = Array.from(new Set(this.active.values()));
    for (const active of activeSessions) {
      this.closeRetryRecovery(active.runtime.session);
      this.forgetUnreadActivity(active.runtime.session);
      this.endSessionExtensionDialogs(active.runtime.session.sessionId);
    }
    this.active.clear();
    this.pendingSessionOpens.clear();
    this.startupSessions.clear();
    this.activities.clear();
    this.steps.clear();
    this.authLossWarnings.clear();
    this.subsessionParents.clear();
    this.subsessionChildren.clear();
    this.subsessionLinks.clear();
    this.subsessionHydratedParents.clear();
    this.subsessionNotifyArmed.clear();
    this.notificationStore.clearAll("service-dispose");
    await Promise.all(activeSessions.map(async (active) => {
      await this.keepWhatThePiHolds(active.runtime.session);
      this.cutOpenRun(active.runtime.session);
      active.unsubscribe();
      active.runtime.setRebindSession(undefined);
      this.extensionStanding.get(active.runtime.session)?.clear();
      this.workspaceActivity?.removeSession(active.runtime.session.sessionId, active.runtime.session.sessionManager.getCwd());
      try {
        await this.abortStampingCommits(active.runtime.session);
        await this.notices.commit(active.runtime.session);
      } finally {
        await active.runtime.dispose();
      }
    }));
    await this.publishUnreadMutations([]);
  }

  /**
   * A stored session as the lists get it. One this daemon holds open is not called folder-missing
   * whatever became of its folder: a page will not open a folder-missing row, and a run that could
   * be neither read nor stopped until it ended by itself is worse than a row in the wrong section
   * (review, 2026-11-24).
   */
  private listedSession(entry: PiSessionListEntry): ClientSession {
    return clientSessionFromListEntry(this.active.has(entry.id) && entry.cwdMissing === true ? { ...entry, cwdMissing: false } : entry);
  }

  async list(cwd: string): Promise<ClientSession[]> {
    const [sessions, archivedRecords] = await Promise.all([this.sessionManager.list(cwd), this.archiveStore.list()]);
    const sessionsById = new Map(sessions.map((session) => [session.id, session]));
    const archivedForCwd = archivedRecords.filter((record) => record.cwd === cwd);
    const archivedById = new Map(archivedForCwd.map((record) => [record.sessionId, record]));
    for (const record of archivedForCwd) {
      this.publishNotificationMutations(this.notificationStore.clearSession(record.sessionId, "archive-reconcile"));
    }
    const unarchivedSessions = [
      ...this.unwrittenSessionsIn(cwd, new Set(sessions.map((session) => session.id))),
      ...sessions.filter((session) => !archivedById.has(session.id)).map((session) => this.listedSession(session)),
    ];
    const reconcilableSessionIds = this.reconcilableSessionIds(cwd, unarchivedSessions.map((session) => session.id), archivedById);
    this.workspaceActivity?.reconcileSessionActivity(cwd, reconcilableSessionIds);
    await this.publishUnreadMutations(this.unreadStore.reconcileCwd(canonicalizeStoredCwd(cwd), reconcilableSessionIds));
    const archivedSessions = archivedForCwd
      .sort(compareArchivedRecords)
      .map((record) => clientSessionFromArchivedRecord(record, sessionsById.get(record.sessionId)))
      .filter(isDefined);
    return [...unarchivedSessions, ...archivedSessions];
  }

  async start(cwd: string, options: StartSessionOptions = {}): Promise<ClientSession> {
    const startupToken = options.startupToken;
    if (startupToken === undefined) {
      if (options.joinOnly === true) throw new Error("A join-only create needs its startupToken");
      return this.startSession(cwd, options);
    }
    const scope = { cwd: canonicalizeStoredCwd(cwd), startupToken };
    const answer = {
      joined: (sessionId: string) => {
        const last = this.lastStartupProgress.get(sessionId);
        this.publishStartupProgress(sessionId, startupToken, last?.label ?? STARTUP_LABEL_CREATE, "active", last?.detail);
      },
      created: (sessionId: string) => this.locate({ id: sessionId, cwd }),
    };
    if (options.joinOnly === true) return this.creations.join(scope, answer);
    return this.creations.run(scope, {
      ...answer,
      allocate: () => {
        const sessionManager = this.newSessionManager(cwd, options);
        return { sessionId: sessionManager.getSessionId(), start: () => this.startSession(cwd, options, sessionManager) };
      },
    });
  }

  /**
   * Where a session is, machine-wide, and whether it is archived (P2 slice b).
   *
   * A link names a session and the workspace it was opened in. The workspace
   * listing covers that workspace's tree, and a read by its cwd sees only the
   * session directory of that exact cwd, so neither absence is an answer: a
   * session recorded in a subdirectory, or archived there, would read as
   * deleted. This answers with the session, or with the typed error when no
   * store holds it. A new session not written to disk yet is found among the
   * open ones.
   */
  async locate(ref: PiSessionRef): Promise<ClientSession> {
    const entry = await this.sessionManager.findSession(ref.cwd, ref.id);
    const archived = await this.archiveStore.get(entry?.id ?? ref.id);
    const archivedSession = archived === undefined ? undefined : clientSessionFromArchivedRecord(archived, entry);
    if (archivedSession !== undefined) return archivedSession;
    if (entry !== undefined) return this.listedSession(entry);
    const unwritten = this.unwrittenSession(ref.id);
    if (unwritten !== undefined) return unwritten;
    throw new SessionNotFoundError();
  }

  /**
   * The sessions open in this daemon that pi has not written yet. pi writes a session's file at its
   * first message, so one nobody has spoken to exists only here, and a listing read from files lost
   * it the moment its reader left (owner, 2026-10-13: list it). A daemon restart drops them, as it
   * drops the sessions themselves.
   */
  private unwrittenSessionsIn(cwd: string, listedIds: ReadonlySet<string>): ClientSession[] {
    const wanted = canonicalizeStoredCwd(cwd);
    return [...this.active.values()]
      .map((active) => active.runtime)
      .filter((runtime) => !listedIds.has(runtime.session.sessionId)
        && !sessionFileExists(runtime.session.sessionFile)
        && canonicalizeStoredCwd(runtime.cwd) === wanted)
      .map((runtime) => freshClientSession(runtime.session, runtime.cwd));
  }

  private unwrittenSession(sessionId: string): ClientSession | undefined {
    const runtime = this.active.get(sessionId)?.runtime;
    return runtime === undefined ? undefined : freshClientSession(runtime.session, runtime.cwd);
  }

  private newSessionManager(cwd: string, options: InternalStartSessionOptions): PiSessionManager {
    this.folderHolds.assertFree(cwd);
    const created = this.sessionManager.create(cwd, options.parentSession === undefined ? undefined : { parentSession: options.parentSession });
    if (options.launch !== undefined) {
      if (created.appendCustomEntry === undefined) throw new Error("This session store cannot record how a session is launched");
      created.appendCustomEntry(SESSION_LAUNCH_CUSTOM_TYPE, options.launch);
    }
    return created;
  }

  private async startSession(cwd: string, options: InternalStartSessionOptions, sessionManager?: PiSessionManager): Promise<ClientSession> {
    return this.startSessionCreating(cwd, options, sessionManager ?? this.newSessionManager(cwd, options));
  }

  private async startSessionCreating(cwd: string, options: InternalStartSessionOptions, sessionManager: PiSessionManager): Promise<ClientSession> {
    const active = await this.create(
      sessionManager,
      cwd,
      {
        startupIntent: "create",
        ...(options.startupToken === undefined ? {} : { startupToken: options.startupToken }),
        ...(options.initialModel === undefined ? {} : { initialModel: options.initialModel }),
        ...(options.initialThinkingLevel === undefined ? {} : { initialThinkingLevel: options.initialThinkingLevel }),
        ...(options.creationProvenance === undefined ? {} : { creationProvenance: options.creationProvenance }),
      },
    );
    const created: ClientSession = {
      ...freshClientSession(active.runtime.session, cwd),
      // Include the parent so listeners can nest the new session in the tree
      // immediately, instead of showing it flat until the next reload.
      ...(options.parentSession === undefined ? {} : { parentSessionPath: options.parentSession }),
    };
    // Broadcast so other clients (and the spawning agent's UI) can add the new
    // session to their list without a manual reload.
    this.events.publishGlobal({ type: "session.created", session: created });
    this.reportFact({ kind: "session.created", session: factScope(created.id, cwd), reason: "start" });
    return created;
  }

  /**
   * Start a new session on behalf of a LLM and deliver an initial prompt to it.
   * The target cwd is constrained to a workspace of the same registered project
   * as the spawning session so the new session is visible in the web UI.
   */
  async spawnSession(input: SpawnSessionInvocation): Promise<SpawnSessionResult> {
    if (this.spawnTargets === undefined) throw new Error("Spawning sessions is disabled");
    const decision = await this.spawnTargets.resolveSpawnTarget(input.spawningCwd, input.cwd);
    if (!decision.allowed) throw spawnTargetError(decision);
    // A model spec overrides the inherited model. Only a spec resolves
    // against the spawning session; the default path must not depend on it.
    const model = input.modelSpec === undefined
      ? input.model
      : await this.resolveSpawnModel({ id: input.spawningSessionId, cwd: input.spawningCwd }, input.modelSpec);
    const created = await this.start(decision.cwd, {
      ...(model === undefined ? {} : { initialModel: model }),
      ...(input.thinkingLevel === undefined ? {} : { initialThinkingLevel: input.thinkingLevel }),
    });
    const modelUsed = this.active.get(created.id)?.runtime.session.model;
    await this.prompt(created, input.prompt);
    this.logger.info(
      { spawningCwd: input.spawningCwd, sessionId: created.id, cwd: decision.cwd, promptLength: input.prompt.length },
      "spawn route started a new session",
    );
    return {
      sessionId: created.id,
      cwd: decision.cwd,
      ...(modelUsed === undefined ? {} : { model: modelSpecOf(modelUsed) }),
    };
  }

  /**
   * Start a *tracked* child session on behalf of a LLM. Unlike
   * {@link spawnSession}, a tracked child always runs in the parent's own
   * workspace: parent/child trees are worktree-scoped, so a child elsewhere
   * would be invisible to the parent's listing. The child records its parent
   * (so it shows in the session tree) and is registered so the parent is
   * notified when it stops working and can inspect it later.
   */
  async spawnSubsession(input: SpawnSubsessionInvocation): Promise<SpawnSubsessionResult> {
    if (this.spawnTargets === undefined) throw new Error("Spawning sessions is disabled");
    if (input.cwd !== undefined && input.cwd !== "" && !cwdPathsEqual(input.cwd, input.spawningCwd)) {
      throw subsessionCwdError(input.spawningCwd, input.cwd);
    }
    // Resolved against the parent's own cwd only: this still refuses spawning
    // from an unregistered directory, which keeps the child visible in the UI.
    const decision = await this.spawnTargets.resolveSpawnTarget(input.spawningCwd, undefined);
    if (!decision.allowed) throw spawnTargetError(decision);
    // A model spec overrides the inherited model and is resolved against the
    // parent's model runtime; only a spec resolves against the parent.
    const model = input.modelSpec === undefined
      ? input.model
      : await this.resolveSpawnModel({ id: input.parentSessionId, cwd: input.spawningCwd }, input.modelSpec);
    const created = await this.startSession(decision.cwd, {
      ...(input.parentSessionFile === undefined ? {} : { parentSession: input.parentSessionFile }),
      ...(model === undefined ? {} : { initialModel: model }),
      ...(input.thinkingLevel === undefined ? {} : { initialThinkingLevel: input.thinkingLevel }),
      creationProvenance: "tracked-subsession",
    });
    const modelUsed = this.active.get(created.id)?.runtime.session.model;
    const parentSessionFile = nonEmptyString(input.parentSessionFile);
    const link: TrackedSubsessionLink = {
      parentSessionId: input.parentSessionId,
      childSessionId: created.id,
      ...(created.path === "" ? {} : { childSessionFile: created.path }),
      ...(parentSessionFile === undefined ? {} : { parentSessionFile }),
      cwd: decision.cwd,
    };
    await this.registerVerifiedSubsession(link);
    this.persistSubsessionLink(link);
    this.persistSubsessionChildMarker(input.parentSessionId, created.id);
    await this.prompt(created, input.prompt);
    this.logger.info(
      { parentSessionId: input.parentSessionId, sessionId: created.id, cwd: decision.cwd, promptLength: input.prompt.length },
      "subsession route started a tracked child session",
    );
    return {
      sessionId: created.id,
      cwd: decision.cwd,
      ...(modelUsed === undefined ? {} : { model: modelSpecOf(modelUsed) }),
    };
  }

  /**
   * Re-resolve this session's `enabledModels` patterns against the catalog the
   * caller just refreshed: a provider that publishes new models through
   * `refreshModels` reaches sessions that are already open, and models it
   * dropped stop being offered. The selected model is left alone, even when it
   * drops out of the scope.
   */
  private async refreshSessionScope(session: PiAgentSession): Promise<void> {
    await refreshScopedModelsFromSettings({
      settingsManager: session.settingsManager,
      modelRuntime: session.modelRuntime,
      scopedModels: session.scopedModels,
      setScopedModels: (models) => { session.setScopedModels(models); },
    });
  }

  /**
   * The models a session may pick from: its scoped set when model-scoped,
   * otherwise the runtime's available snapshot. Refreshes the runtime catalog
   * first so callers see newly configured providers and models. The refresh
   * stays local (`allowNetwork: false`); network refreshes belong to the
   * bounded background catalog refresher, not this request path.
   */
  private async sessionModelCandidates(session: PiAgentSession): Promise<readonly AgentModel[]> {
    await session.modelRuntime.refresh({ allowNetwork: false });
    await this.refreshSessionScope(session);
    return session.scopedModels.length > 0
      ? session.scopedModels.map((scoped) => scoped.model)
      : session.modelRuntime.getAvailableSnapshot();
  }

  /**
   * The session machine's full available catalog with per-model enabled state,
   * ordered enabled-first the way the All-models picker lists it. Reads the
   * snapshot after every refresh so the rows and the enabled-id resolution
   * describe the same catalog.
   */
  private async enabledModelCatalog(session: PiAgentSession): Promise<EnabledModelCatalogEntry<AgentModel>[]> {
    await session.modelRuntime.refresh({ allowNetwork: false });
    await this.refreshSessionScope(session);
    const enabledIds = await resolveEnabledModelIds(sessionScopeSource(session));
    return catalogWithEnabledFirst(session.modelRuntime.getAvailableSnapshot(), enabledIds);
  }

  /**
   * Resolve a strict `provider/model-id` spec from a spawn tool against the
   * *spawning* session's model runtime, using the same candidates
   * {@link setModel} offers plus a direct runtime lookup as fallback. Unknown
   * or malformed specs throw; the agent loop turns that into an error tool
   * result the spawning agent can retry from.
   */
  private async resolveSpawnModel(spawningRef: PiSessionRef, modelSpec: string): Promise<AgentModel> {
    const session = await this.getOrOpen(spawningRef);
    const parsed = parseModelSpec(modelSpec);
    const candidates = await this.sessionModelCandidates(session);
    const model = parsed === undefined
      ? undefined
      : candidates.find((candidate) => candidate.provider === parsed.provider && candidate.id === parsed.modelId)
        ?? session.modelRuntime.getModel(parsed.provider, parsed.modelId);
    if (model === undefined) throw unknownSpawnModelError(modelSpec);
    return model;
  }

  /**
   * Record the user's answer to an open extension dialog and resolve the
   * extension's parked Promise with it. Nothing is delivered to the model: the
   * waiter is extension code inside an already in-flight run (or an idle
   * handler), so no custom message and no turn are triggered.
   */
  /** The bus of a session whose runtime is open; a read or a request never opens one. */
  private openExtensionBus(ref: PiSessionRef): SessionExtensionBus | undefined {
    return this.active.get(ref.id)?.runtime.session.extensionBus;
  }

  /** The states a page reads from the session's bus, or undefined while its runtime is not open: unknown, not empty. */
  extensionBusSnapshot(ref: PiSessionRef): ExtensionBusSnapshot | undefined {
    return this.openExtensionBus(ref)?.snapshot();
  }

  /** Asking an extension is not a write to the session: an archived one that is still open is asked like any other. */
  extensionBusRequest(ref: PiSessionRef, channel: string, input: unknown, pluginId: string): Promise<BusRequestAnswer> {
    const bus = this.openExtensionBus(ref);
    if (bus === undefined) return Promise.resolve({ error: { code: "no-runtime", message: "The session is not open on its machine, so its extensions cannot be asked." } });
    return bus.request(channel, input, pluginId);
  }

  /** Which file a `resource` channel names, for the web process to serve; asked like a request. */
  extensionBusResolveResource(ref: PiSessionRef, channel: string, input: unknown, pluginId: string): Promise<BusRequestAnswer> {
    const bus = this.openExtensionBus(ref);
    if (bus === undefined) return Promise.resolve({ error: { code: "no-runtime", message: "The session is not open on its machine, so its extensions cannot be asked." } });
    return bus.resolveResource(channel, input, pluginId);
  }

  async answerDialog(ref: PiSessionRef, dialogId: string, value: ExtensionDialogAnswer): Promise<ExtensionDialogCloseResponse> {
    await this.assertWritable(ref);
    const session = await this.sessionForStatusOrDialogClose(ref);
    // The title must be read before the store closes the dialog: afterwards it
    // is no longer pending anywhere.
    const pending = this.pendingExtensionDialogStore.pendingDialogs(session.sessionId).find((dialog) => dialog.dialogId === dialogId);
    const result = this.pendingExtensionDialogStore.answer(session.sessionId, dialogId, value);
    if (result.status === "stale") return { result: "stale", sessionStatus: this.statusFromSession(session) };
    const { outcome } = result;
    const answer = outcome.answer ?? value;
    this.recordAnsweredDialogNotification(session, pending, answer);
    this.publishDialogClosed(session.sessionId, outcome);
    this.dialogWaiters.settleWithAnswer(dialogId, answer);
    this.publishStatus(session);
    return { result: "closed", outcome, sessionStatus: this.statusFromSession(session) };
  }

  /**
   * Close an open extension dialog without an answer; the extension's wait settles with its kind's cancel value.
   * A drawn screen first gets the Esc pi's terminal would send, so a component that cancels itself on Esc
   * ends as it would in pi; closing it from outside answers undefined, which an extension written for
   * pi's RPC mode takes as "no custom UI" and asks the reader again through its dialogs.
   */
  async cancelDialog(ref: PiSessionRef, dialogId: string): Promise<ExtensionDialogCloseResponse> {
    await this.assertWritable(ref);
    const session = await this.sessionForStatusOrDialogClose(ref);
    this.offerEscape(dialogId);
    const result = this.pendingExtensionDialogStore.cancel(session.sessionId, dialogId, "cancelled");
    if (result.status === "stale") return { result: "stale", sessionStatus: this.statusFromSession(session) };
    const { outcome } = result;
    this.publishDialogClosed(session.sessionId, outcome);
    this.dialogWaiters.settleWithCancelValue(dialogId);
    this.publishStatus(session);
    return { result: "closed", outcome, sessionStatus: this.statusFromSession(session) };
  }

  /**
   * Implement one `ctx.ui.select()`/`confirm()`/`input()`/`editor()` call from extension
   * code: open the store record, tell the browsers, and park a Promise that
   * settles when the browser answers or cancels, the extension's own
   * `signal`/`timeout` dismisses the dialog, the daemon default timeout
   * elapses, or the runtime goes away. `store.open` validates the dialog, so a
   * malformed one rejects the extension's call rather than rendering garbage.
   * `async` so a rejected dialog becomes a rejection rather than a synchronous
   * throw from a promise-returning method.
   */
  private async openExtensionDialog(
    session: PiAgentSession,
    request: { kind: ExtensionDialogKind; title: string; message?: string | undefined; options?: string[] | undefined; placeholder?: string | undefined; prefill?: string | undefined },
    opts: ExtensionUIDialogOptions | undefined,
  ): Promise<ExtensionDialogAnswer | undefined> {
    const signal = opts?.signal;
    // A pre-aborted signal dismisses the dialog before it ever opens.
    if (signal?.aborted === true) return extensionDialogCancelValue(request.kind);
    const timeoutMs = effectiveExtensionDialogTimeoutMs(opts?.timeout, this.extensionDialogsTimeoutMs);
    const dialog = this.openDialogRecord(session, {
      sessionId: session.sessionId,
      kind: request.kind,
      title: request.title,
      ...(request.message === undefined ? {} : { message: request.message }),
      ...(request.options === undefined ? {} : { options: request.options }),
      ...(request.placeholder === undefined ? {} : { placeholder: request.placeholder }),
      ...(request.prefill === undefined ? {} : { prefill: request.prefill }),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      runScoped: this.dialogRunScoped(session),
    });
    const revision = this.nextDialogRevision(session.sessionId);
    this.events.publish(session.sessionId, { type: "dialog.opened", dialog, revision, daemonInstanceId: this.notificationStore.daemonInstanceId });
    this.publishStatus(session);
    return this.dialogWaiters.park(dialog, {
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(signal === undefined ? {} : { signal }),
      onTrigger: (reason) => {
        if (this.closeExtensionDialogFromTrigger(session.sessionId, dialog.dialogId, reason)) this.publishStatusForSessionId(session.sessionId);
      },
    });
  }

  /**
   * Run an extension's TUI component as a browser modal.
   *
   * The component draws lines for a width and takes keys back; the dialog id
   * survives each redraw so the browser sees one screen being updated rather than
   * a new dialog every keystroke. `done(result)` (which the component calls) ends
   * the wait with that result; closing the modal ends it with `undefined`, which
   * is what pi's own cancel path answered before.
   */
  private async openCustomScreen(session: PiAgentSession, factory: unknown, opts: unknown): Promise<unknown> {
    if (typeof factory !== "function") return undefined;
    const options = customScreenOptions(opts);
    // Captured before the factory runs so the frame belongs to the extension.
    this.customScreenStack = new Error().stack;
    if (options.screen !== undefined) {
      const cardId = this.openCustomDialog(session, { screen: options.screen }, options.screen.title ?? this.drawnScreenTitle(session, this.customScreenStack));
      return await this.customDialogClosed(session, cardId, options);
    }
    const harness = customScreenHarness();
    let settle: (result: unknown) => void = () => undefined;
    const finished = new Promise<unknown>((resolve) => { settle = resolve; });
    // An object rather than a boolean: the flag is set from inside `done`, and TS
    // narrows a closed-over boolean to its initial `false` at the check below.
    const lifecycle = { settledBeforeMount: false };
    // Assigned once, after the factory has run - but the factory may call `done`
    // while being built, which reads this, so it cannot be a `const` below.
    // eslint-disable-next-line prefer-const
    let dialogId: string | undefined;
    // The component finishing closes its screen: the reader must not be left with a
    // modal the extension has already moved past.
    const done = (result: unknown): void => {
      if (dialogId === undefined) lifecycle.settledBeforeMount = true;
      else {
        const closed = this.pendingExtensionDialogStore.answer(session.sessionId, dialogId, "done");
        if (closed.status === "closed") {
          this.publishDialogClosed(session.sessionId, closed.outcome);
          this.dialogWaiters.settleWithAnswer(dialogId, "done");
        }
      }
      settle(result);
    };
    let component: CustomScreenComponent;
    try {
      component = await this.buildCustomScreen(factory, harness, done);
    } catch (error) {
      console.error("[extension-screen] factory failed", String(error));
      this.publishActivity(session, `extension screen failed: ${String(error)}`, "idle");
      return undefined;
    }
    // A component that calls done() while being built (a capability probe does
    // exactly that) never mounts: opening a modal for it and closing it in the
    // same tick would flash an empty screen.
    console.error("[extension-screen] mounted", {
      session: session.sessionId,
      settledBeforeMount: lifecycle.settledBeforeMount,
    });
    if (lifecycle.settledBeforeMount) return await finished;
    const screen = driveScreen(component, (view) => {
      if (dialogId === undefined) return;
      this.pendingExtensionDialogStore.update(dialogId, view);
      this.publishStatusForSessionId(session.sessionId);
    });
    const openId = this.openCustomDialog(session, { view: screen.view() }, this.drawnScreenTitle(session, this.customScreenStack));
    dialogId = openId;
    this.customScreens.set(openId, screen);
    try {
      return await Promise.race([finished, this.customDialogClosed(session, dialogId, options)]);
    } finally {
      this.customScreens.delete(dialogId);
      component.dispose?.();
    }
  }

  /**
   * Run the extension's factory and require the shape a component must have.
   *
   * The factory arrives as `unknown` (it comes from the extension), so the check
   * is a type guard rather than a cast: a component that cannot render is a clear
   * error at the boundary instead of a crash inside the host later.
   */
  private async buildCustomScreen(factory: unknown, harness: { tui: object; keybindings: object }, done: (result: unknown) => void): Promise<CustomScreenComponent> {
    const built: unknown = await applyFactory(factory, [harness.tui, screenTheme, harness.keybindings, done]);
    if (!isCustomScreenComponent(built)) throw new Error("the extension's custom factory did not return a component");
    return built;
  }

  /** The wait that ends when the reader closes the screen instead of the component. */
  private async customDialogClosed(session: PiAgentSession, dialogId: string, options: { signal?: AbortSignal | undefined; timeout?: number | undefined }): Promise<unknown> {
    const dialog = this.pendingExtensionDialogStore.pendingDialogs(session.sessionId).find((candidate) => candidate.dialogId === dialogId);
    if (dialog === undefined) return undefined;
    const timeoutMs = effectiveExtensionDialogTimeoutMs(options.timeout, this.extensionDialogsTimeoutMs);
    const value = await this.dialogWaiters.park(dialog, {
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      onTrigger: (reason) => {
        if (this.closeExtensionDialogFromTrigger(session.sessionId, dialog.dialogId, reason)) this.publishStatusForSessionId(session.sessionId);
      },
    });
    return value === undefined || value === "done" ? undefined : value;
  }

  /**
   * Whether a dialog opening now belongs to the run in flight, so the run's end or a Stop
   * settles it. A dialog an extension command opens is the command's even while a run goes
   * on beside it (B54, `CommandHandlerScope`).
   */
  private dialogRunScoped(session: PiAgentSession): boolean {
    return session.isStreaming && !this.commandHandlers.inHandler;
  }

  /**
   * The heading of a drawn screen: the extension's origin title (extensionOrigin.ts: its package's
   * `piWeb.title`, else the package's name, else its folder's or file's name), else the name its
   * file gives the call stack, and "Extension screen" only when neither is known. That generic
   * heading alone said nothing about who was asking (the owner, 2026-10-11, on an extension's
   * picker).
   */
  private drawnScreenTitle(session: PiAgentSession, stack: string | undefined): string {
    return this.extensionOrigins.originOf(stack, loadedExtensionFiles(session), declaredAgentFacts().surfaces)?.title
      ?? extensionNameFromStack(stack)
      ?? DRAWN_SCREEN_TITLE;
  }

  private openCustomDialog(
    session: PiAgentSession,
    content: { view: ScreenView } | { screen: ExtensionDialogScreen },
    title: string,
  ): string {
    const dialog = this.openDialogRecord(session, {
      sessionId: session.sessionId,
      kind: "custom",
      title,
      ...("view" in content
        ? { lines: content.view.lines, styledLines: content.view.styled, selectedLine: content.view.selected, screenWidth: content.view.width }
        : { lines: [], screen: content.screen }),
      runScoped: this.dialogRunScoped(session),
    });
    const revision = this.nextDialogRevision(session.sessionId);
    this.events.publish(session.sessionId, { type: "dialog.opened", dialog, revision, daemonInstanceId: this.notificationStore.daemonInstanceId });
    this.publishStatus(session);
    return dialog.dialogId;
  }

  /**
   * Deliver a keypress to an open extension screen.
   *
   * Returns whether a screen was there to take it: a keystroke that arrives after
   * the component finished is the normal race, not an error.
   */
  async sendCustomScreenKey(ref: PiSessionRef, dialogId: string, key: string): Promise<boolean> {
    await this.assertWritable(ref);
    const session = await this.sessionForStatusOrDialogClose(ref);
    const handler = this.customScreens.get(dialogId);
    if (handler === undefined) return false;
    void session;
    handler.key(key);
    return true;
  }

  /**
   * Give an open drawn screen the Esc pi's terminal would send, ahead of the reader's Cancel. A
   * component that throws on it must not keep the reader in its screen: the failure is logged and
   * the cancel goes on.
   */
  private offerEscape(dialogId: string): void {
    try {
      this.customScreens.get(dialogId)?.key("escape");
    } catch (error) {
      console.error("[extension-screen] escape failed", String(error));
    }
  }

  /** Draw an open drawn screen at the columns the reader's card measured (drawnScreen.ts). */
  async resizeCustomScreen(ref: PiSessionRef, dialogId: string, width: number): Promise<boolean> {
    await this.assertWritable(ref);
    await this.sessionForStatusOrDialogClose(ref);
    const handler = this.customScreens.get(dialogId);
    if (handler === undefined) return false;
    handler.resize(width);
    return true;
  }

  /** Move an open drawn screen's cursor to the line the reader tapped and select it (screenView.ts). */
  async selectCustomScreenLine(ref: PiSessionRef, dialogId: string, line: number, text: string): Promise<boolean> {
    await this.assertWritable(ref);
    await this.sessionForStatusOrDialogClose(ref);
    const handler = this.customScreens.get(dialogId);
    if (handler === undefined) return false;
    handler.select(line, text);
    return true;
  }

  /**
   * Close a dialog whose wait ended without the browser (timeout, signal
   * abort, run end, runtime teardown) and settle its parked Promise. Returns
   * whether this call closed the dialog; a stale close means a browser answer
   * or an earlier trigger already settled everything.
   */
  private closeExtensionDialogFromTrigger(sessionId: string, dialogId: string, reason: ExtensionDialogCancelReason): boolean {
    const result = this.pendingExtensionDialogStore.cancel(sessionId, dialogId, reason);
    if (result.status !== "closed") return false;
    this.publishDialogClosed(sessionId, result.outcome);
    this.dialogWaiters.settleWithCancelValue(dialogId);
    return true;
  }

  /**
   * Settle the session's run-scoped dialogs as `"aborted"`. Runs at
   * abort-request time (a user abort parks the agent loop behind the dialog
   * handler, so `agent_end` would never arrive on its own) and again from
   * the `agent_end` observer as the run-crash backstop — the store makes the
   * second settlement a stale no-op. Idle-opened dialogs (a `session_start`
   * probe, say) and a command's dialogs, even one typed mid-run, are not
   * run-scoped and survive, because their waiter outlives the run.
   */
  private abortRunScopedExtensionDialogs(sessionId: string): void {
    let closedAny = false;
    for (const dialog of this.pendingExtensionDialogStore.pendingDialogs(sessionId)) {
      if (dialog.runScoped) closedAny = this.closeExtensionDialogFromTrigger(sessionId, dialog.dialogId, "aborted") || closedAny;
    }
    if (closedAny) this.publishStatusForSessionId(sessionId);
  }

  /**
   * Settle every dialog of the session as `"session-ended"`: the runtime
   * whose extension code is parked on them is being closed, replaced, or
   * disposed, so those Promises would otherwise never settle.
   */
  private endSessionExtensionDialogs(sessionId: string): void {
    let closedAny = false;
    for (const dialog of this.pendingExtensionDialogStore.pendingDialogs(sessionId)) {
      closedAny = this.closeExtensionDialogFromTrigger(sessionId, dialog.dialogId, "session-ended") || closedAny;
    }
    // Publishes only while the session is still (or already re-)registered as
    // active, so teardown paths stay silent and runtime replacement refreshes.
    if (closedAny) this.publishStatusForSessionId(sessionId);
  }

  private publishDialogClosed(sessionId: string, outcome: ExtensionDialogOutcome): void {
    this.events.publish(sessionId, {
      type: "dialog.closed",
      dialogId: outcome.dialogId,
      reason: outcome.reason,
      ...(outcome.answer === undefined ? {} : { answer: outcome.answer }),
      revision: this.nextDialogRevision(sessionId),
      daemonInstanceId: this.notificationStore.daemonInstanceId,
    });
  }

  /**
   * The dialog surface's next mutation revision: a strict-+1 stream, so a lost
   * frame is caught by whichever frame arrives next and the status resync
   * recovers it.
   */
  private nextDialogRevision(sessionId: string): number {
    const next = (this.dialogRevisionBySession.get(sessionId) ?? 0) + 1;
    this.dialogRevisionBySession.set(sessionId, next);
    return next;
  }

  /** The surface's current revision without mutating it; a status read is not a mutation. */
  private currentDialogRevision(sessionId: string): number {
    return this.dialogRevisionBySession.get(sessionId) ?? 0;
  }

  /**
   * Open a dialog's record, or tell the reader why it could not open. Content is never refused
   * (owner, 2026-10-04: show everything, as pi's terminal does); what remains is a dialog kind this
   * daemon does not know, which a newer pi could introduce. Then the extension's call rejects, and
   * the reader is told in a transcript row that stays in the session's record (a custom entry,
   * read back by `branchMessages`; owner, 2026-10-07) and a filed notification (state-diagram D2, B10).
   */
  private openDialogRecord(session: PiAgentSession, input: PendingExtensionDialogOpenInput): PendingExtensionDialog {
    try {
      return this.pendingExtensionDialogStore.open(input);
    } catch (error) {
      if (error instanceof PendingExtensionDialogValidationError) this.reportRefusedDialog(session, error.message);
      throw error;
    }
  }

  private reportRefusedDialog(session: PiAgentSession, reason: string): void {
    const at = new Date().toISOString();
    try {
      session.sessionManager.appendCustomEntry?.(REFUSED_DIALOG_CUSTOM_TYPE, { reason, at });
    } catch (error) {
      console.error("[dialog] could not record a refused dialog", String(error));
    }
    const message = refusedDialogMessage(reason, at);
    this.events.publish(session.sessionId, { type: "message.end", message });
    this.fileSessionNotification(session, String(message["content"]), "error");
  }

  /** File a notification in the session's current generation, if it has one, and tell the browsers. */
  private fileSessionNotification(session: PiAgentSession, message: string, severity: "info" | "warning" | "error"): void {
    const generation = this.notificationGenerationBySession.get(session);
    if (generation === undefined) return;
    const added = this.notificationStore.addNotification(generation, message, severity);
    this.publishNotificationMutations(added.mutations);
  }

  /**
   * An answered dialog leaves no transcript: the answer went to extension
   * code, not to the model, so nothing in the conversation records what was
   * asked or what was chosen. The notification drawer is where this session's
   * settled facts live, so the answer is filed there too - through the same
   * store, dismissal path, and scope binding as every other notification.
   */
  private recordAnsweredDialogNotification(session: PiAgentSession, pending: PendingExtensionDialog | undefined, value: ExtensionDialogAnswer): void {
    if (pending === undefined) return;
    const title = pending.title.replace(/\s+/gu, " ").trim();
    const answer = dialogAnswerText(pending.screen, value);
    this.fileSessionNotification(session, `Answered "${title}": ${answer === "" ? (typeof value === "string" ? "an empty response" : "no answers") : answer}`, "info");
  }

  /**
   * Publish status for a session known only by id, as the dialog paths are: they
   * run inside the session's own runtime, so the active entry is the session.
   */
  private publishStatusForSessionId(sessionId: string): void {
    const session = this.active.get(sessionId)?.runtime.session;
    if (session !== undefined) this.publishStatus(session);
  }

  /** Summaries of the tracked subsessions spawned by `parentSessionId`. */
  async listSubsessions(parentSessionId: string, parentSessionFile?: string): Promise<SubsessionSummary[]> {
    const parentFile = nonEmptyString(parentSessionFile);
    await this.hydrateSubsessionsForParent(parentSessionId, parentFile);
    const childIds = this.subsessionChildren.get(parentSessionId);
    if (childIds === undefined) return [];
    const authorizedChildIds = [...childIds].filter((childId) => this.subsessionLinkBelongsToParent(parentSessionId, parentFile, childId));
    return Promise.all(authorizedChildIds.map(async (childId) => ({ sessionId: childId, ...(await this.subsessionSummaryFields(childId)) })));
  }

  /** Status and final result of a subsession, scoped to the caller's children. */
  async checkSubsession(parentSessionId: string, sessionId: string, parentSessionFile?: string): Promise<SubsessionCheckResult> {
    const session = await this.openSubsession(parentSessionId, sessionId, parentSessionFile);
    const messages = historyMessages(session);
    return {
      sessionId,
      cwd: session.sessionManager.getCwd(),
      status: this.subsessionStatus(session),
      finalText: finalAssistantText(messages),
      messageCount: messages.length,
    };
  }

  /** Filtered, paginated transcript of a subsession, scoped to the caller's children. */
  async readSubsession(parentSessionId: string, sessionId: string, query: SubsessionReadQuery, parentSessionFile?: string): Promise<SubsessionReadResult> {
    const session = await this.openSubsession(parentSessionId, sessionId, parentSessionFile);
    const view = buildTranscriptView(historyMessages(session), query);
    return {
      sessionId,
      cwd: session.sessionManager.getCwd(),
      status: this.subsessionStatus(session),
      ...view,
    };
  }

  /** Open a session after verifying it is one of the caller's tracked children. */
  private async openSubsession(parentSessionId: string, sessionId: string, parentSessionFile?: string): Promise<PiAgentSession> {
    const parentFile = nonEmptyString(parentSessionFile);
    await this.hydrateSubsessionsForParent(parentSessionId, parentFile);
    if (this.subsessionParents.get(sessionId) !== parentSessionId || !this.subsessionLinkBelongsToParent(parentSessionId, parentFile, sessionId)) {
      throw new Error(`Session ${sessionId} is not one of your subsessions`);
    }
    return this.getOrOpenTrackedSubsession(sessionId);
  }

  private subsessionLinkBelongsToParent(parentSessionId: string, parentSessionFile: string | undefined, childSessionId: string): boolean {
    const link = this.subsessionLinks.get(childSessionId);
    if (link?.parentSessionId !== parentSessionId) return false;
    return parentSessionFile === undefined || trackedLinkParentFileMatches(link, parentSessionFile);
  }

  private activeChildForSubsessionLink(link: TrackedSubsessionLink): ActiveSession<PiSessionRuntime> | undefined {
    const active = this.active.get(link.childSessionId);
    if (active === undefined) return undefined;
    return activeSessionFileMatches(active, link.childSessionFile) ? active : undefined;
  }

  private activeParentForSubsessionLink(link: TrackedSubsessionLink): ActiveSession<PiSessionRuntime> | undefined {
    const active = this.active.get(link.parentSessionId);
    if (active === undefined) return undefined;
    return activeSessionFileMatches(active, link.parentSessionFile) ? active : undefined;
  }

  private subsessionLinkForActiveChild(session: PiAgentSession): TrackedSubsessionLink | undefined {
    const childId = session.sessionId;
    const parentId = this.subsessionParents.get(childId);
    const link = this.subsessionLinks.get(childId);
    if (parentId === undefined || link?.parentSessionId !== parentId) return undefined;
    return sessionFileMatches(session, link.childSessionFile) ? link : undefined;
  }

  private async registerVerifiedSubsession(link: TrackedSubsessionLink): Promise<void> {
    const { childSessionId, parentSessionId } = link;
    const previousParentId = this.subsessionParents.get(childSessionId);
    if (previousParentId !== undefined && previousParentId !== parentSessionId) {
      const previousChildren = this.subsessionChildren.get(previousParentId);
      previousChildren?.delete(childSessionId);
      if (previousChildren?.size === 0) this.subsessionChildren.delete(previousParentId);
    }

    this.subsessionParents.set(childSessionId, parentSessionId);
    const children = this.subsessionChildren.get(parentSessionId) ?? new Set<string>();
    children.add(childSessionId);
    this.subsessionChildren.set(parentSessionId, children);

    this.subsessionLinks.set(childSessionId, link);
    if (!this.subsessionNotifyArmed.has(childSessionId)) this.subsessionNotifyArmed.set(childSessionId, false);

    const cwd = this.cwdForVerifiedSubsession(link);
    await this.publishUnreadMutations(this.unreadStore.excludeSession(childSessionId, cwd));
  }

  private cwdForVerifiedSubsession(link: TrackedSubsessionLink): string {
    const activeCwd = this.activeChildForSubsessionLink(link)?.runtime.session.sessionManager.getCwd();
    const linkedCwd = nonEmptyString(activeCwd) ?? nonEmptyString(link.cwd);
    if (linkedCwd !== undefined) return canonicalizeStoredCwd(linkedCwd);

    const childSessionFile = link.childSessionFile;
    if (childSessionFile !== undefined) {
      try {
        return canonicalizeStoredCwd(this.sessionManager.open(childSessionFile).getCwd());
      } catch (error: unknown) {
        throw new Error("Could not resolve cwd for verified tracked sub-session", { cause: error });
      }
    }
    throw new Error("Could not resolve cwd for verified tracked sub-session");
  }

  private unregisterSubsession(childSessionId: string): void {
    const parentSessionId = this.subsessionParents.get(childSessionId);
    this.subsessionParents.delete(childSessionId);
    this.subsessionLinks.delete(childSessionId);
    this.subsessionNotifyArmed.delete(childSessionId);
    if (parentSessionId === undefined) return;
    const children = this.subsessionChildren.get(parentSessionId);
    children?.delete(childSessionId);
    if (children?.size === 0) this.subsessionChildren.delete(parentSessionId);
  }

  private persistSubsessionLink(link: TrackedSubsessionLink): void {
    const parent = this.activeParentForSubsessionLink(link)?.runtime.session;
    if (parent === undefined) return;
    if (parent.sessionManager.appendCustomEntry === undefined) return;
    try {
      parent.sessionManager.appendCustomEntry(SUBSESSION_LINK_CUSTOM_TYPE, persistedParentSubsessionLinkData(link));
    } catch (error: unknown) {
      this.logger.info(
        { parentSessionId: link.parentSessionId, sessionId: link.childSessionId, error: error instanceof Error ? error.message : String(error) },
        "failed to persist subsession link",
      );
    }
  }

  private persistSubsessionChildMarker(parentSessionId: string, childSessionId: string): void {
    const child = this.active.get(childSessionId)?.runtime.session;
    if (child === undefined) return;
    if (child.sessionManager.appendCustomEntry === undefined) return;
    try {
      child.sessionManager.appendCustomEntry(SUBSESSION_CHILD_LINK_CUSTOM_TYPE, persistedChildSubsessionLinkData(parentSessionId, childSessionId));
    } catch (error: unknown) {
      this.logger.info(
        { parentSessionId, sessionId: childSessionId, error: error instanceof Error ? error.message : String(error) },
        "failed to persist subsession child marker",
      );
    }
  }

  private async hydrateSubsessionsForParent(parentSessionId: string, parentSessionFile?: string): Promise<void> {
    const hydrationKey = subsessionHydratedParentKey(parentSessionId, parentSessionFile);
    if (this.subsessionHydratedParents.has(hydrationKey)) return;

    const activeParent = this.active.get(parentSessionId);
    if (activeParent !== undefined && (parentSessionFile === undefined || activeSessionFileMatches(activeParent, parentSessionFile))) {
      const activeParentFile = nonEmptyString(activeParent.runtime.session.sessionFile);
      const complete = await this.registerPersistedSubsessionLinks(
        parentSessionId,
        activeParent.runtime.session.sessionManager,
        activeParentFile,
      );
      if (complete) this.subsessionHydratedParents.add(hydrationKey);
      return;
    }

    if (parentSessionFile === undefined) return;
    if ((await readSessionHeaderSummary(parentSessionFile))?.id !== parentSessionId) return;

    let parentManager: PiSessionManager;
    try {
      parentManager = this.sessionManager.open(parentSessionFile);
    } catch {
      return;
    }
    const complete = await this.registerPersistedSubsessionLinks(parentSessionId, parentManager, parentSessionFile);
    if (complete) this.subsessionHydratedParents.add(hydrationKey);
  }

  private async registerPersistedSubsessionLinks(parentSessionId: string, parentManager: PiSessionManager, parentSessionFile: string | undefined): Promise<boolean> {
    // Parent custom links are the authoritative recovery record: verify the
    // exact live child file/header before tracking. Do not negatively cache a
    // scan while a candidate child is temporarily unavailable.
    const entries = parentManager.getEntries?.() ?? parentManager.getBranch();
    let complete = true;
    for (const entry of entries) {
      const link = parsePersistedParentSubsessionLink(entry);
      if (link?.spawnedBySessionId !== parentSessionId) continue;
      const verified = await this.verifiedSubsessionLinkFromParentLink(parentSessionId, parentSessionFile, link);
      if (verified === undefined) {
        complete = false;
        continue;
      }
      await this.registerVerifiedSubsession(verified);
    }
    return complete;
  }

  private async verifiedSubsessionLinkFromParentLink(parentSessionId: string, parentSessionFile: string | undefined, link: PersistedParentSubsessionLink): Promise<TrackedSubsessionLink | undefined> {
    if (parentSessionFile === undefined) return undefined;
    if (link.spawnedBySessionId !== parentSessionId) return undefined;
    if (!(await this.parentLinkHasValidChildTarget(parentSessionFile, link))) return undefined;
    return trackedSubsessionLinkFromParentLink(parentSessionId, link, parentSessionFile);
  }

  private async parentLinkHasValidChildTarget(parentSessionFile: string, link: PersistedParentSubsessionLink): Promise<boolean> {
    return link.spawnedSessionFile !== undefined
      && await sessionFileHeaderMatches(link.spawnedSessionFile, { sessionId: link.spawnedSessionId, parentSessionFile });
  }

  private async recoverSubsessionTrackingForOpenedSession(session: PiAgentSession): Promise<void> {
    const link = await this.verifiedSubsessionLinkFromOpenedChild(session);
    if (link === undefined) return;
    await this.registerVerifiedSubsession(link);
  }

  private verifiedSubsessionLinkFromOpenedChild(session: PiAgentSession): Promise<TrackedSubsessionLink | undefined> {
    return verifiedTrackedSubsessionLink(this.sessionManager, {
      sessionId: session.sessionId,
      sessionFile: session.sessionFile,
      sessionManager: session.sessionManager,
      cwd: session.sessionManager.getCwd(),
    });
  }

  private async getOrOpenTrackedSubsession(sessionId: string): Promise<PiAgentSession> {
    const link = this.subsessionLinks.get(sessionId);
    if (link === undefined) throw new SessionNotFoundError();

    const active = this.activeChildForSubsessionLink(link);
    if (active !== undefined) return active.runtime.session;

    if (link.childSessionFile !== undefined) {
      if (!(await sessionFileHeaderMatches(link.childSessionFile, { sessionId, parentSessionFile: link.parentSessionFile }))) throw new SessionNotFoundError();
      const sessionManager = this.sessionManager.open(link.childSessionFile);
      return (await this.create(sessionManager, link.cwd ?? sessionManager.getCwd())).runtime.session;
    }

    throw new SessionNotFoundError();
  }

  private async subsessionSummaryFields(childSessionId: string): Promise<{ cwd: string; status: SubsessionStatus }> {
    const link = this.subsessionLinks.get(childSessionId);
    const active = link === undefined ? undefined : this.activeChildForSubsessionLink(link);
    if (active !== undefined) {
      return { cwd: active.runtime.cwd, status: this.subsessionStatus(active.runtime.session) };
    }
    if (link?.childSessionFile !== undefined && (await sessionFileHeaderMatches(link.childSessionFile, { sessionId: childSessionId, parentSessionFile: link.parentSessionFile }))) {
      return { cwd: link.cwd ?? "", status: "idle" };
    }
    if (link?.cwd !== undefined) return { cwd: link.cwd, status: "unknown" };
    return { cwd: "", status: "unknown" };
  }

  private subsessionStatus(session: PiAgentSession): SubsessionStatus {
    if (this.hasActiveWork(session)) return "working";
    if (this.activities.get(session.sessionId)?.phase === "error") return "error";
    return "idle";
  }

  private workingSubsessionIds(parentSessionId: string): string[] {
    const childIds = this.subsessionChildren.get(parentSessionId);
    if (childIds === undefined) return [];
    return [...childIds].filter((childId) => {
      const link = this.subsessionLinks.get(childId);
      const active = link === undefined ? undefined : this.activeChildForSubsessionLink(link);
      return active !== undefined && this.hasActiveWork(active.runtime.session);
    });
  }

  /**
   * Drive parent notifications from a tracked child's status. Arms a pending
   * notification while the child is working, and when it stops fires a single
   * follow-up message to the parent via {@link prompt} (which queues if the
   * parent is busy and delivers immediately when it is idle).
   */
  private updateSubsessionTracking(session: PiAgentSession): void {
    const link = this.subsessionLinkForActiveChild(session);
    if (link === undefined) return;
    const childId = link.childSessionId;
    if (this.hasActiveWork(session)) {
      this.subsessionNotifyArmed.set(childId, true);
      return;
    }
    if (this.subsessionNotifyArmed.get(childId) !== true) return;
    this.subsessionNotifyArmed.set(childId, false);
    const status: SubsessionStatus = this.activities.get(childId)?.phase === "error" ? "error" : "idle";
    const finalText = finalAssistantText(historyMessages(session));
    const outputSection = formatSubsessionNotificationOutput(childId, finalText);
    const workingIds = this.workingSubsessionIds(link.parentSessionId);
    const next = workingIds.length === 0
      ? "No other tracked subsessions are working."
      : `Still working: ${workingIds.join(", ")}. Further completion notices arrive automatically; do not poll.`;
    const text = `Subsession ${childId} stopped working (${status}).\n${next}\n\n${outputSection}`;
    void this.notifyParentOfSubsession(link.parentSessionId, childId, text);
  }

  private async getOrOpenParentForSubsession(parentSessionId: string, childSessionId: string): Promise<PiAgentSession> {
    const link = this.subsessionLinks.get(childSessionId);
    if (link?.parentSessionId !== parentSessionId) throw new Error(`Parent session ${parentSessionId} is not available for subsession notification`);

    const active = this.activeParentForSubsessionLink(link);
    if (active !== undefined) return active.runtime.session;

    const parentSessionFile = link.parentSessionFile;
    if (parentSessionFile === undefined) throw new Error(`Parent session ${parentSessionId} is not available for subsession notification`);
    if ((await readSessionHeaderSummary(parentSessionFile))?.id !== parentSessionId) {
      throw new Error(`Parent session ${parentSessionId} is not available for subsession notification`);
    }
    const sessionManager = this.sessionManager.open(parentSessionFile);
    return (await this.create(sessionManager, sessionManager.getCwd())).runtime.session;
  }

  /**
   * Deliver a subsession-completion notice to the parent as a system-authored
   * custom message rather than a user message, so it is not attributed to the
   * human in the transcript. It wakes an idle parent and reaches a running one
   * at its next injection point (`AGENT_NOTICE_DELIVERY`, B26).
   */
  private async notifyParentOfSubsession(parentId: string, childId: string, text: string): Promise<void> {
    try {
      const session = await this.getOrOpenParentForSubsession(parentId, childId);
      if (this.treeNavigations.has(session)) {
        const pending = this.deferredSubsessionNotifications.get(session) ?? [];
        pending.push({ parentId, childId, text });
        this.deferredSubsessionNotifications.set(session, pending);
        return;
      }
      await this.deliverSubsessionNotification(session, { parentId, childId, text });
    } catch (error: unknown) {
      this.logSubsessionNotificationFailure(parentId, childId, error);
    }
  }

  private async deliverSubsessionNotification(session: PiAgentSession, notification: DeferredSubsessionNotification): Promise<void> {
    await this.runSessionEntryMutation(session, "deliver a subsession notification", () => session.sendCustomMessage(
      { customType: SUBSESSION_NOTIFICATION_CUSTOM_TYPE, content: notification.text, display: true, details: { sessionId: notification.childId } },
      AGENT_NOTICE_DELIVERY,
    ));
    this.publishStatus(session);
  }

  private logSubsessionNotificationFailure(parentId: string, childId: string, error: unknown): void {
    this.logger.info(
      { parentSessionId: parentId, sessionId: childId, error: error instanceof Error ? error.message : String(error) },
      "failed to notify parent of subsession completion",
    );
  }

  async messages(ref: PiSessionRef, page?: { before?: number; limit?: number }): Promise<ClientMessagePage> {
    const open = this.activeForRef(ref)?.runtime.session;
    if (open !== undefined) return this.openTranscriptPage(open, page);
    const closed = await this.closedSessionFile(ref);
    const branch = closed === undefined ? undefined : await closedBranch(closed.path);
    if (branch !== undefined) return transcriptPage(branch, page);
    const session = await this.getOrOpen(ref);
    return this.openTranscriptPage(session, page);
  }

  /** A page of a session the daemon holds: drawn as its extensions draw it, with the attempts pi is about to retry hidden (D11). */
  private openTranscriptPage(session: PiAgentSession, page?: { before?: number; limit?: number }): ClientMessagePage {
    return transcriptPage(session.sessionManager.getBranch(), page, this.drawingOf(session), this.retryRecoveries.pending(session));
  }

  /**
   * The file a closed session is read from (state-diagram D5, "Reading a closed session never
   * opens it"): its archive file when it is archived in this directory, else its session file
   * there, in the order `getActive` would open them. Undefined: neither holds it. A runtime still
   * closing can write its last entries (steers it took back, the aborted reply) after it has left
   * the active map, so the read waits for that close to finish first.
   */
  private async closedSessionFile(ref: PiSessionRef): Promise<{ readonly id: string; readonly path: string } | undefined> {
    await this.closingSessions.get(ref.id)?.catch(() => undefined);
    const archived = await this.getArchived(ref);
    if (archived?.archivePath !== undefined) return { id: archived.sessionId, path: archived.archivePath };
    const file = await this.sessionManager.resolveSessionFile(ref.cwd, ref.id);
    return file === undefined ? undefined : { id: file.id, path: file.path };
  }

  /**
   * A status read, stamped with the session stream's position in the same tick it is computed,
   * so a browser can tell it from a status frame published after it.
   */
  async status(ref: PiSessionRef): Promise<ClientSessionStatus> {
    const session = await this.sessionForStatusOrDialogClose(ref);
    return this.positionedStatus(session);
  }

  private positionedStatus(session: PiAgentSession): ClientSessionStatus {
    return { ...this.statusFromSession(session), streamPosition: this.streamPosition(session.sessionId) };
  }

  /**
   * Where a session's stream stands now. A status read carries it, and so does the machine-wide
   * copy of a status frame - that socket has no per-session seq, and without the position its
   * copy could land after a newer read and overwrite it.
   */
  /**
   * Where a held session's transcript stands, for the heartbeat (docs/design/sync-convergence.md).
   *
   * Only an appended entry changes the projection, and every append moves pi's leaf, so the head
   * is cached by leaf: a heartbeat on a 69k-entry branch does not walk it again. Keyed by the
   * session manager, so a reopened session starts a fresh entry. Undefined when the daemon does
   * not hold the session: a head it cannot see is unknown, not empty.
   */
  transcriptHeadFor(sessionId: string): TranscriptHead | undefined {
    const session = this.active.get(sessionId)?.runtime.session;
    if (session === undefined) return undefined;
    const manager = session.sessionManager;
    const leafId = manager.getLeafId();
    const cached = this.transcriptHeads.get(manager);
    if (cached?.leafId === leafId) return cached.head;
    const head = transcriptHead(branchTranscript(manager.getBranch(), shownEntriesOf(session.extensionRunner), this.retryRecoveries.pending(session)));
    this.transcriptHeads.set(manager, { leafId, head });
    return head;
  }

  private streamPosition(sessionId: string): { seq: number; epoch: string } {
    return { seq: this.events.currentSeq(sessionId), epoch: this.events.currentEpoch(sessionId) };
  }

  /**
   * The passive listing a plugin reads through the transcript port: the same
   * scanner rows the browser listing starts from, with none of its
   * reconciliation. Listing for a browser is an attended act and may retire
   * stale unread and activity rows; a plugin scanning on a timer must not.
   */
  async listPassive(cwd: string): Promise<ClientSession[]> {
    const [sessions, archivedRecords] = await Promise.all([this.sessionManager.list(cwd), this.archiveStore.list()]);
    const sessionsById = new Map(sessions.map((session) => [session.id, session]));
    const archivedForCwd = archivedRecords.filter((record) => record.cwd === cwd);
    const archivedById = new Map(archivedForCwd.map((record) => [record.sessionId, record]));
    const unarchived = sessions.filter((session) => !archivedById.has(session.id)).map((session) => this.listedSession(session));
    const archived = archivedForCwd.sort(compareArchivedRecords).map((record) => clientSessionFromArchivedRecord(record, sessionsById.get(record.sessionId)));
    return [...unarchived, ...archived.filter((session): session is ClientSession => session !== undefined)];
  }

  /**
   * A transcript page read from the session file without opening the
   * session: no runtime, no extensions, no activity. An open session answers
   * from its live entries so a plugin sees what the browser sees; a closed
   * one is read from disk. Undefined means the file is unreadable or gone -
   * not an empty session.
   */
  async messagesPassive(ref: PiSessionRef, page?: { before?: number; limit?: number }): Promise<ClientMessagePage | undefined> {
    const active = this.activeForRef(ref);
    if (active !== undefined) return this.openTranscriptPage(active.runtime.session, page);
    const listed = await this.sessionManager.findSession(ref.cwd, ref.id);
    if (listed === undefined) return undefined;
    const entries = await readSessionFileEntries(listed.path);
    if (entries === undefined) return undefined;
    migrateSessionEntries(entries);
    return transcriptPage(branchFromFileEntries(entries), page);
  }

  /**
   * The last transcript page and the stream position it is current through,
   * without waiting for the runtime (object model §1.7, P2 slice c).
   *
   * Opening the runtime of a 17.8 MB session takes 1.2-1.8 s; reading and
   * parsing its file takes about 60 ms. An open runtime answers from memory in
   * one tick, like `streamSnapshot`. A closed session is read from its file on
   * the branch the runtime would load, with the stream position taken before
   * the read, so every later frame replays on top. A session whose file is not
   * in its cwd's store (archived, or recorded elsewhere) takes the runtime
   * path, which answers the typed error for a missing one.
   */
  async transcriptTail(ref: PiSessionRef, page?: { limit?: number }): Promise<SessionTranscriptTail> {
    const open = this.activeForRef(ref)?.runtime.session;
    if (open !== undefined) return { page: this.openTranscriptPage(open, page), stream: this.streamSnapshotOf(open) };
    const file = await this.closedSessionFile(ref);
    const stream = file === undefined ? undefined : { ...this.streamPosition(file.id), partial: null };
    const branch = file === undefined ? undefined : await closedBranch(file.path);
    if (stream === undefined || branch === undefined) return { page: await this.messages(ref, page), stream: await this.streamSnapshot(ref) };
    return { page: transcriptPage(branch, page), stream };
  }

  /**
   * The bytes behind a deferred image (a tool result's, or one the reader sent), read as `messages`
   * reads the session (D5, "Reading a closed session never opens it"): a held session answers from
   * its entries, any other from its session or archive file. Only a file the SDK does not read as
   * it is (an older version) takes the runtime path, which migrates it.
   */
  async deferredImage(ref: PiSessionRef, image: DeferredImageRef): Promise<{ mimeType: string; data: string } | undefined> {
    const open = this.activeForRef(ref)?.runtime.session;
    if (open !== undefined) return findDeferredImage(allEntriesOf(open), image);
    const closed = await this.closedSessionFile(ref);
    const entries = closed === undefined ? undefined : await closedEntries(closed.path);
    if (entries !== undefined) return findDeferredImage(entries, image);
    return findDeferredImage(allEntriesOf(await this.getOrOpen(ref)), image);
  }

  /**
   * Join-time snapshot of the in-flight assistant stream. The `seq` watermark and
   * the partial are read together in one synchronous tick (no await between the
   * `currentSeq` read and the `state.streamingMessage` read) so a joining client
   * can seed the partial and then apply only buffered live events with
   * `seq > snapshot.seq`. The partial is browser-projected to strip thinking
   * signatures; it is `null` when no assistant message is mid-stream.
   */
  async streamSnapshot(ref: PiSessionRef): Promise<SessionStreamSnapshot> {
    return this.streamSnapshotOf(await this.getOrOpen(ref));
  }

  private streamSnapshotOf(session: PiAgentSession): SessionStreamSnapshot {
    // Single consistent tick: capture the watermark and the partial together so
    // the seq matches the partial the client seeds against.
    const seq = this.events.currentSeq(session.sessionId);
    const epoch = this.events.currentEpoch(session.sessionId);
    const streamingMessage = session.state.streamingMessage;
    const partial = streamingMessage === undefined || streamingMessage === null
      ? null
      : annotateAssistantThinkingLevel(projectBrowserMessage(streamingMessage), session.thinkingLevel);
    return { seq, epoch, partial };
  }

  /**
   * Gap repair for a client that last saw `sinceSeq`. The hub's replay state
   * decides: frames it still holds come back exactly as live; anything else
   * answers resync and the client falls back to the full snapshot read.
   * `getOrOpen` precedes the ring read, so the verdict can never describe a
   * session other than the one the ref named.
   */
  async streamSync(ref: PiSessionRef, sinceSeq: number, epoch?: string): Promise<SessionStreamSync> {
    const session = await this.getOrOpen(ref);
    const missed = this.events.replaySince(session.sessionId, sinceSeq, epoch);
    if (missed.verdict === "resync") return { kind: "resync", sinceSeq };
    return { kind: "replay", sinceSeq, frames: missed.frames };
  }

  /**
   * Only the runtime's own models. An extension that adds providers registers them with the
   * runtime, so they arrive here; models read from an extension's own files would offer entries
   * that cannot resolve once that extension is gone.
   */
  async availableModels(ref: PiSessionRef): Promise<ClientSessionModel[]> {
    const session = await this.getOrOpen(ref);
    const models = await this.sessionModelCandidates(session);
    return models.map(modelToClientModel);
  }

  async modelCatalog(ref: PiSessionRef): Promise<ClientSessionModelCatalogEntry[]> {
    const session = await this.getOrOpen(ref);
    return (await this.enabledModelCatalog(session)).map(catalogEntryToClientModel);
  }

  /**
   * Add/remove one model to/from pi's `enabledModels` scope, the way pi's own
   * models selector does: the checkbox edit applies to the effective enabled
   * ids (live scope, else configured patterns, else all), persists through the
   * session's `SettingsManager` with pi's "everything enabled" → `undefined`
   * normalization, and updates the live session's cycling scope so the change
   * takes effect without a session restart. Scope is selection UX only — never
   * an authorization boundary. Returns the updated full catalog.
   */
  async setModelEnabled(ref: PiSessionRef, provider: string, modelId: string, enabled: boolean): Promise<ClientSessionModelCatalogEntry[]> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    this.assertTreeNavigationInactive(session, "change enabled models");
    await session.modelRuntime.refresh({ allowNetwork: false });
    const currentIds = await resolveEnabledModelIds(sessionScopeSource(session));
    const available = session.modelRuntime.getAvailableSnapshot();
    const availableIds = available.map(modelScopeId);
    const targetId = `${provider}/${modelId}`;
    if (!availableIds.includes(targetId)) throw new Error(`Model not found: ${targetId}`);
    const nextIds = applyEnabledModelToggle(currentIds, availableIds, targetId, enabled);
    this.assertTreeNavigationInactive(session, "change enabled models");
    if (nextIds !== currentIds) {
      // Decide the live scope before writing so a failure cannot leave the
      // persisted patterns and the session scope disagreeing about the edit.
      const scopeIds = liveScopedModelIds(nextIds, availableIds);
      const modelsById = new Map(available.map((model) => [modelScopeId(model), model]));
      // nextIds holds canonical `provider/id` keys plus possibly stale patterns
      // that matched nothing on this same catalog, so exact lookup resolves the
      // scope exactly the way pi's resolver would (unknown ids drop out).
      const scoped = scopeIds === null
        ? []
        : scopeIds.flatMap((id) => {
          const model = modelsById.get(id);
          return model === undefined ? [] : [{ model }];
        });
      session.settingsManager.setEnabledModels(persistedEnabledModelPatterns(nextIds, availableIds));
      session.setScopedModels(scoped);
    }
    // Respond from a fresh post-edit read (settings + live scope) so the
    // response is exactly what GET models/catalog returns after the edit,
    // including pi's normalizations (re-enabling everything collapses the
    // scope, and an emptied list reads back as "all enabled").
    return (await this.enabledModelCatalog(session)).map(catalogEntryToClientModel);
  }

  /**
   * A remembered switch, saved as pi's default model (owner, 2026-10-06): the next new session
   * starts on the model last switched to, and existing sessions keep the model their own file
   * records. pi's "set as default" does the same, and with an enabled-model scope adds the model
   * to it, since a new session only starts on a default inside its scope. The provider is kept as
   * chosen, whatever registered it: rewriting it to another, machine-wide choice made every other
   * session follow, and a concurrent switch could fail an unrelated session with a 401.
   */
  async setModel(ref: PiSessionRef, provider: string, modelId: string, scope: ModelChoiceScope = "remember"): Promise<ClientSessionStatus> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    this.assertTreeNavigationInactive(session, "change models");
    const candidates = await this.sessionModelCandidates(session);
    this.assertTreeNavigationInactive(session, "change models");
    const model = candidates.find((candidate) => candidate.provider === provider && candidate.id === modelId)
      ?? session.modelRuntime.getModel(provider, modelId);
    if (model === undefined) throw new Error(`Model not found: ${provider}/${modelId}`);
    await this.runSessionEntryMutation(session, "change models", async () => {
      if (scope === "remember") {
        session.settingsManager.drainErrors();
        await session.settingsManager.reload();
      }
      await session.setModel(model, { persist: scope === "remember" });
    });
    if (scope === "remember") await this.reportSettingUnsaved(session, "This session switched models, but the model was not saved as the default for new sessions");
    this.publishActivity(session, `model: ${model.id}`, "idle", model.provider);
    this.publishStatus(session);
    return this.positionedStatus(session);
  }

  /**
   * The settings this session read when it opened may be older than the file: another session's
   * switch or a scope edit since. pi saves the default by merging the keys it changed, but writes
   * `enabledModels` whole, so a stale list would undo the other edit; the switch reads the file
   * first (review triage, model default).
   *
   * pi writes in the background and keeps a failed write, or a settings file it could not read (it
   * then writes nothing), to itself: the route answered that the switch worked, and the next new
   * session started on the old model with nothing said. The session's own switch stands, so the
   * reader is told that the default did not.
   */
  private async reportSettingUnsaved(session: PiAgentSession, what: string): Promise<void> {
    await session.settingsManager.flush();
    const reasons = [...new Set(session.settingsManager.drainErrors().filter((entry) => entry.scope === "global").map((entry) => entry.error.message))];
    if (reasons.length === 0) return;
    this.events.publish(session.sessionId, { type: "session.error", message: `${what}: ${reasons.join("; ")}` });
  }

  /**
   * The reader's thinking level, remembered for the model it was chosen on (owner, 2026-12-14): pi
   * starts a new session, and a switch to that model, on its `modelThinkingLevels` entry, so the next
   * session on the same model starts on the level last used with it. pi writes that map whole from
   * each session's own copy, so the saves of every session here run one at a time, each reading the
   * file first (review triage, #167); errors recorded before this save are not reported as its own,
   * and the level saved is the one the session holds when the file is written.
   */
  private rememberThinkingLevel(session: PiAgentSession): Promise<void> {
    const save = this.thinkingLevelSaves.then(async () => {
      session.settingsManager.drainErrors();
      await session.settingsManager.reload();
      const model = session.model;
      if (model === undefined) return;
      session.settingsManager.setModelThinkingLevel(model.provider, model.id, session.thinkingLevel);
      await this.reportSettingUnsaved(session, "This session changed its thinking level, but the level was not saved for new sessions on this model");
    });
    this.thinkingLevelSaves = save.catch(() => undefined);
    return save;
  }

  /** A cycle is a switch too: the model it lands on becomes the default, as setModel's does. */
  async cycleModel(ref: PiSessionRef, direction: "forward" | "backward"): Promise<ClientSessionStatus> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    const result = await this.runSessionEntryMutation(session, "change models", async () => {
      session.settingsManager.drainErrors();
      await session.settingsManager.reload();
      return session.cycleModel(direction, { persist: true });
    });
    await this.reportSettingUnsaved(session, "This session switched models, but the model was not saved as the default for new sessions");
    if (result === undefined) throw new Error(session.scopedModels.length > 0 ? "Only one model in scope" : "Only one model available");
    this.publishActivity(session, `model: ${result.model.id}`, "idle", result.model.provider);
    this.publishStatus(session);
    return this.statusFromSession(session);
  }

  async availableThinkingLevels(ref: PiSessionRef): Promise<ClientThinkingLevel[]> {
    const session = await this.getOrOpen(ref);
    return session.getAvailableThinkingLevels();
  }

  async setThinkingLevel(ref: PiSessionRef, level: string, scope: ModelChoiceScope = "remember"): Promise<ClientSessionStatus> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    this.assertTreeNavigationInactive(session, "change the thinking level");
    // pi owns the valid set; validate against the session's live levels rather
    // than a hardcoded union so this stays correct if pi changes the set.
    const available = session.getAvailableThinkingLevels();
    const match = available.find((candidate) => candidate === level);
    if (match === undefined) throw new Error(`Invalid thinking level: ${level}`);
    session.setThinkingLevel(match);
    if (scope === "remember") await this.rememberThinkingLevel(session);
    this.publishActivity(session, `thinking: ${session.thinkingLevel}`, "idle");
    this.publishStatus(session);
    return this.positionedStatus(session);
  }

  async cycleThinkingLevel(ref: PiSessionRef): Promise<ClientSessionStatus> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    this.assertTreeNavigationInactive(session, "change the thinking level");
    const level = session.cycleThinkingLevel();
    if (level === undefined) throw new Error("Current model does not support thinking");
    await this.rememberThinkingLevel(session);
    this.publishActivity(session, `thinking: ${level}`, "idle");
    this.publishStatus(session);
    return this.statusFromSession(session);
  }

  /**
   * Web-facing view of the subsessions this session spawned.
   *
   * The agent tools get list/check/read keyed by parent file; the browser only
   * has the parent's ref, so it is resolved here first. A session whose
   * subsessions are not tracked simply has none to show, which also covers a
   * deployment where the feature is disabled.
   */
  async subsessions(ref: PiSessionRef): Promise<SubsessionSummary[]> {
    const session = await this.getOrOpen(ref);
    return this.listSubsessions(session.sessionId, session.sessionManager.getSessionFile());
  }

  /**
   * Start an independent session from this one: the spawn route. The new session
   * inherits this session's model and thinking level unless a `provider/model-id`
   * is requested, exactly as the retired `spawn_session` tool read them.
   */
  async spawnFromSession(ref: PiSessionRef, request: DelegationRequest & { cwd?: string }): Promise<SpawnSessionResult> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    return this.spawnSession({
      spawningCwd: session.sessionManager.getCwd(),
      spawningSessionId: session.sessionId,
      prompt: request.prompt,
      cwd: request.cwd,
      ...inheritedModelFields(session, request.model),
    });
  }

  /** Start a tracked child of this session in its own workspace: the subsession route. */
  async spawnSubsessionFromSession(ref: PiSessionRef, request: DelegationRequest): Promise<SpawnSubsessionResult> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    return this.spawnSubsession({
      spawningCwd: session.sessionManager.getCwd(),
      parentSessionId: session.sessionId,
      parentSessionFile: session.sessionManager.getSessionFile(),
      prompt: request.prompt,
      ...inheritedModelFields(session, request.model),
    });
  }

  /** One tracked child's status and last reply, scoped to this session's children. */
  async subsessionCheck(ref: PiSessionRef, childSessionId: string): Promise<SubsessionCheckResult> {
    const session = await this.getOrOpen(ref);
    return this.checkSubsession(session.sessionId, childSessionId, session.sessionManager.getSessionFile());
  }

  /** One tracked child's filtered, paged transcript, scoped to this session's children. */
  async subsessionTranscript(ref: PiSessionRef, childSessionId: string, query: SubsessionReadQuery): Promise<SubsessionReadResult> {
    const session = await this.getOrOpen(ref);
    return this.readSubsession(session.sessionId, childSessionId, query, session.sessionManager.getSessionFile());
  }

  async commands(ref: PiSessionRef): Promise<ClientCommand[]> {
    const session = await this.getOrOpen(ref);
    const commands: ClientCommand[] = [...BUILTIN_MENU_COMMANDS];
    for (const command of session.extensionRunner.getRegisteredCommands()) {
      if (isUnavailableBuiltinName(command.invocationName)) continue;
      commands.push({ name: command.invocationName, ...(command.description === undefined ? {} : { description: command.description }), source: "extension" });
    }
    for (const template of session.promptTemplates) {
      if (isUnavailableBuiltinName(template.name)) continue;
      commands.push({ name: template.name, ...(template.description === undefined ? {} : { description: template.description }), source: "prompt" });
    }
    for (const skill of session.resourceLoader.getSkills().skills) {
      commands.push({ name: `skill:${skill.name}`, ...(skill.description === undefined ? {} : { description: skill.description }), source: "skill" });
    }
    return commands.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Open every session whose inbox still holds prompts, so they reach the agent without waiting
   * for someone to open the session in a browser (ordering F8). Opening restores the inbox and
   * nudges its consumer; a session that cannot be opened keeps its file for the next attempt.
   */
  async resumeWaitingInboxes(): Promise<string[]> {
    if (this.inboxDataDir === undefined) return [];
    const resumed: string[] = [];
    for (const { sessionId, cwd } of await listWaitingInboxes(this.inboxDataDir)) {
      try {
        if (await this.getArchived({ id: sessionId, cwd }) !== undefined) {
          this.logger.info({ sessionId, cwd }, "messages wait for an archived session; they are handed once it is restored and opened");
          continue;
        }
        await this.getOrOpen({ id: sessionId, cwd });
        resumed.push(sessionId);
      } catch (error: unknown) {
        this.logger.info({ sessionId, cwd, error: error instanceof Error ? error.message : String(error) }, "waiting inbox could not be resumed");
      }
    }
    if (resumed.length > 0) this.logger.info({ sessionIds: resumed }, "resumed sessions with waiting messages");
    return resumed;
  }

  /**
   * Accept a prompt into the session's inbox. Nothing here hands it to the runtime: the inbox
   * consumer does, in acceptance order (`pumpInbox`).
   *
   * Acceptance runs on a per-session chain joined synchronously at call time, so two requests
   * are accepted in the order they reached the daemon even when the first carries a photo that
   * takes longer to decode.
   */
  prompt(ref: PiSessionRef, text: unknown, streamingBehavior?: unknown, attachments?: unknown, options?: { origin?: PromptOrigin; clientMessageId?: unknown; sentAt?: unknown; sentVia?: string; sentBy?: string; command?: QueuedCommand; sequence?: SequencedOperation }): Promise<void> {
    return this.inArrivalOrder(ref.id, async () => {
      const numbered = this.numberedTurn(ref.id, options?.sequence);
      await this.acceptPrompt(ref, text, streamingBehavior, attachments, options, numbered?.turn);
      this.applied(ref.id, numbered, parseClientMessageId(options?.clientMessageId), "accepted");
    });
  }

  /**
   * A device's numbered operation and its turn (docs/design/message-states.md, "Order"), refused
   * at once while an earlier one from the device has not arrived. The daemon's own prompts - a
   * runtime command forwarded to the agent - carry no number and take no turn; every route that
   * takes a device's operation requires one.
   */
  private numberedTurn(sessionId: string, operation: SequencedOperation | undefined): Numbered | undefined {
    return operation === undefined ? undefined : { operation, turn: this.sequences.turn(sessionId, operation) };
  }

  /**
   * Whether an operation with this identity already ran here, whatever its number says. A command
   * or a `!` command that failed ran too, so its resend repeats rather than runs; only `unknown` (a
   * restart lost it) runs again. The number alone cannot say it: two tabs number one outbox, and a
   * lost cursor file forgets.
   */
  private ranBefore(sessionId: string, clientMessageId: string | undefined): boolean {
    if (clientMessageId === undefined) return false;
    const outcome = this.acceptanceLedger.outcomesFor(sessionId, [clientMessageId])[clientMessageId];
    return outcome !== undefined && outcome !== "unknown";
  }

  /** Record that an operation with this identity ran, so a resend of it repeats. */
  private recordRan(sessionId: string, clientMessageId: string | undefined): void {
    if (clientMessageId === undefined) return;
    this.acceptanceLedger.record(sessionId, clientMessageId);
    this.acceptanceLedger.settle(sessionId, clientMessageId, "succeeded");
  }

  /**
   * Record an accepted operation as applied and confirm it on the session's stream, the second
   * path of the acknowledgement: a device whose HTTP answer is lost still learns it landed.
   */
  private applied(sessionId: string, numbered: Numbered | undefined, clientMessageId: string | undefined, outcome: OperationAppliedOutcome): void {
    if (numbered === undefined) return;
    const appliedThrough = numbered.turn.accept();
    this.events.publish(sessionId, { type: "operation.applied", deviceId: numbered.operation.deviceId, seq: numbered.operation.seq, operationSeq: numbered.operation.seq, appliedThrough, outcome, ...(clientMessageId === undefined ? {} : { clientMessageId }) });
  }

  /** What the machine knows of an operation numbered behind its device's cursor: settled, lost to a restart, or never seen. */
  private identityStanding(session: PiAgentSession, clientMessageId: string | undefined): IdentityStanding {
    return this.identityStandingIn(session.sessionId, clientMessageId, () => committedClientMessageIds(session.sessionManager.getBranch()));
  }

  /**
   * `identityStanding` for a session open or not: `committed` reads its branch, from the open runtime
   * or from the file of a session the daemon does not hold (`unopenedAcceptanceTarget`).
   */
  private identityStandingIn(sessionId: string, clientMessageId: string | undefined, committed: () => ReadonlySet<string>): IdentityStanding {
    if (clientMessageId === undefined) return "unseen";
    const outcome = this.acceptanceLedger.outcomesFor(sessionId, [clientMessageId])[clientMessageId];
    if (outcome !== undefined) return READMITTED[outcome] ? "lost" : "known";
    return committed().has(clientMessageId) ? "known" : "unseen";
  }

  /** Where a device stands on a session: reported with every answer to a batch. */
  private standing(sessionId: string, deviceId: string): OperationStanding {
    return { appliedThrough: this.sequences.appliedThrough(sessionId, deviceId), head: { seq: this.events.currentSeq(sessionId), epoch: this.events.currentEpoch(sessionId) } };
  }

  /**
   * Apply a device's batch on one session, in order, stopping at the first operation that is not
   * applied (docs/design/message-states.md, "The machine"). Each operation takes its own turn on
   * the session's arrival chain, so another device's operations may land between two of them;
   * one device's never land out of its order.
   */
  async applyOperations(ref: PiSessionRef, batch: OperationBatch): Promise<OperationBatchAnswer> {
    const results: OperationResult[] = [];
    for (const operation of batch.operations) {
      const previous = results.at(-1);
      if (previous !== undefined && !batchGoesOn(previous)) {
        results.push({ seq: operation.seq, clientMessageId: operation.clientMessageId, status: "notAttempted" });
        continue;
      }
      results.push(await this.applyOne(ref, { deviceId: batch.deviceId, seq: operation.seq, ackedThrough: batch.ackedThrough }, operation));
    }
    return { results, standing: this.standing(ref.id, batch.deviceId) };
  }

  private async applyOne(ref: PiSessionRef, sequence: SequencedOperation, operation: DeviceOperation): Promise<OperationResult> {
    try {
      const outcome = await this.operationAppliers[operation.kind](ref, sequence, operation);
      return { seq: operation.seq, clientMessageId: operation.clientMessageId, status: "applied", outcome };
    } catch (error) {
      return resultForError(operation, error);
    }
  }

  private readonly operationAppliers: Readonly<Record<DeviceOperation["kind"], (ref: PiSessionRef, sequence: SequencedOperation, operation: DeviceOperation) => Promise<OperationAppliedOutcome>>> = {
    message: async (ref, sequence, operation) => {
      if (operation.kind !== "message") throw new Error("Expected a message");
      await this.prompt(ref, operation.text, operation.streamingBehavior, operation.attachments, { clientMessageId: operation.clientMessageId, ...(operation.sentAt === undefined ? {} : { sentAt: operation.sentAt }), ...(operation.via === undefined ? {} : { sentVia: operation.via }), sentBy: sequence.deviceId, sequence });
      return "accepted";
    },
    takeBack: async (ref, sequence, operation) => {
      if (operation.kind !== "takeBack") throw new Error("Expected a take-back");
      const recalled = await this.takeBackInTurn(ref, { text: operation.text, clientMessageId: operation.target, ...(operation.lane === undefined ? {} : { kind: operation.lane }) }, sequence, operation.clientMessageId);
      return recalled ? "takenBack" : "tooLate";
    },
    command: async (ref, sequence, operation) => {
      if (operation.kind !== "command") throw new Error("Expected a command");
      const { run } = await this.admitCommand(ref, operation.text, operation.clientMessageId, sequence, operation.extensionOnly);
      if (ADMISSION_AWAITS_RUN[commandAdmission(operation.text)]) await run.catch(() => undefined);
      return "accepted";
    },
    shell: async (ref, sequence, operation) => {
      if (operation.kind !== "shell") throw new Error("Expected a shell command");
      await this.shell(ref, operation.text, operation.clientMessageId, sequence);
      return "accepted";
    },
  };

  /**
   * A device's command's result, read by its identity once the batch accepted it. A command still
   * running past `waitMs` reads as running and is asked again. An identity this daemon holds no
   * answer for - it restarted, the answer aged out of the newest kept, or it never ran here - reads
   * as done without what it said: the device asks only after the batch accepted the command.
   */
  async commandResult(sessionId: string, clientMessageId: string, waitMs: number): Promise<CommandResultState> {
    const run = this.commandAnswers.repeat(sessionId, clientMessageId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const running = new Promise<CommandResultState>((resolve) => { timer = setTimeout(() => { resolve({ state: "running" }); }, waitMs); });
    try {
      return await Promise.race([run.then((result): CommandResultState => ({ state: "done", result }), (error: unknown): CommandResultState => ({ state: "failed", error: error instanceof Error ? error.message : String(error) })), running]);
    } finally {
      clearTimeout(timer);
    }
  }

  private inArrivalOrder<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.arrivalChains.get(sessionId) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    this.arrivalChains.set(sessionId, next.catch(() => undefined));
    return next;
  }

  private async acceptPrompt(ref: PiSessionRef, text: unknown, streamingBehavior: unknown, attachments: unknown, options: { origin?: PromptOrigin; clientMessageId?: unknown; sentAt?: unknown; sentVia?: string; sentBy?: string; command?: QueuedCommand } | undefined, turn?: SequenceTurn): Promise<void> {
    const promptText = requirePromptText(text);
    const clientMessageId = parseClientMessageId(options?.clientMessageId);
    const originRules = PROMPT_ORIGIN_RULES[options?.origin ?? "message"];
    const echoUserMessage = originRules.echoed;
    parsePromptStreamingBehavior(streamingBehavior);
    const parsedAttachments = parsePromptAttachments(attachments, { enforceInlineSizeLimit: false });
    const images = (await attachmentsToInlineImages(parsedAttachments)).map((entry) => entry.image);
    await this.assertWritable(ref);
    const target = await this.acceptanceTarget(ref, clientMessageId);
    const { session, sessionId, cwd } = target;
    turn?.decide(() => this.identityStandingIn(sessionId, clientMessageId, target.committed));
    if (session !== undefined) {
      this.assertTreeNavigationInactive(session, "send a prompt");
      this.maybeGenerateSessionName(session, promptText);
    }
    const command = options?.command;
    // A repeat of an identity this daemon already accepted is the sender
    // recovering a lost answer, not a second message: the composer mints a
    // fresh id for every deliberate send. Answer with what became of it - the
    // frame rides the ring, so the outbox settles - and run nothing twice.
    if (clientMessageId !== undefined && this.acceptanceLedger.has(sessionId, clientMessageId)) {
      const outcome = this.acceptanceLedger.outcomesFor(sessionId, [clientMessageId])[clientMessageId];
      this.events.publish(sessionId, { type: outcome === undefined ? "prompt.accepted" : REPEAT_ANSWER_FRAME[outcome], clientMessageId });
      if (session !== undefined) this.publishStatus(session);
      return;
    }
    if (clientMessageId !== undefined && target.committed().has(clientMessageId)) {
      this.events.publish(sessionId, { type: "prompt.accepted", clientMessageId });
      if (session !== undefined) this.publishStatus(session);
      return;
    }
    const busy = session !== undefined && (session.isStreaming || session.isCompacting || this.ownedQueue.entries(sessionId).length > 0);
    if (session !== undefined && busy && originRules.textIsIdentity && clientMessageId === undefined && images.length === 0 && this.hasQueuedMessageText(session, promptText)) {
      this.publishStatus(session);
      return;
    }
    if (session === undefined) await this.ownedQueue.open(sessionId, cwd);
    else this.composerFor(session).submitted();
    // Accepted only after the inbox file commits. Otherwise a full disk or a
    // read-only workspace would make the browser settle its outbox for a
    // message the daemon forgets at its next restart.
    const acceptedAt = new Date().toISOString();
    const sentAt = messageSentAt(options?.sentAt, acceptedAt);
    await this.ownedQueue.push(sessionId, cwd, {
      ...(clientMessageId === undefined ? {} : { clientMessageId }),
      ...(command === undefined ? {} : { command }),
      lane: "steer",
      text: promptText,
      images: images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType })),
      acceptedAt,
      sentAt,
      ...senderMarks(options ?? {}),
      echoUserMessage,
    });
    if (clientMessageId !== undefined) {
      this.acceptanceLedger.record(sessionId, clientMessageId);
      this.events.publish(sessionId, { type: "prompt.accepted", clientMessageId });
      this.reportFact({ kind: "message.accepted", session: factScope(sessionId, cwd), clientMessageId });
    }
    // Echoed at acceptance, whether or not it waits: a waiting message that
    // shows nothing until the agent reads it reads as "message disappeared".
    const echoed = clientMessageId === undefined ? userMessage(promptText, images) : { ...userMessage(promptText, images), timestamp: Date.parse(sentAt) };
    if (echoUserMessage) this.events.publish(sessionId, { type: "message.append", message: echoed, echo: true, ...(clientMessageId === undefined ? {} : { clientMessageId }) });
    if (session === undefined) {
      if (clientMessageId === undefined) return;
      void this.openAfterAcceptance(ref, sessionId, clientMessageId, promptText).catch((error: unknown) => {
        this.logger.warn({ sessionId, clientMessageId, error: error instanceof Error ? error.message : String(error) }, "an accepted message's session did not open, and the message could not be refused");
      });
      return;
    }
    this.publishActivity(session, busy ? "message queued" : "prompt accepted", "active");
    this.publishStatus(session);
    this.pumpInbox(session);
  }

  /**
   * The session a message is accepted into. A device's message to a session the daemon does not hold
   * is accepted without opening it (owner, 2026-10-23, Q6): opening loads every extension, and the
   * device waited seconds for an answer that needs only the inbox write. Everything else - a message
   * without an identity, a session the daemon holds, a file only the runtime can read - opens first,
   * as before. So does an identity a restart left `unknown`: opening restores the inbox and records
   * the identities it holds (`restoreOwnedQueue`) before the resend is decided, and a resend decided
   * before that would queue a second copy, behind messages handed before the restart (r157 review).
   */
  private async acceptanceTarget(ref: PiSessionRef, clientMessageId: string | undefined): Promise<AcceptanceTarget> {
    if (clientMessageId === undefined) return this.openedAcceptanceTarget(ref);
    const unopened = await this.unopenedAcceptanceTarget(ref);
    if (unopened !== undefined && this.acceptanceLedger.outcomesFor(unopened.sessionId, [clientMessageId])[clientMessageId] !== "unknown") return unopened;
    return this.openedAcceptanceTarget(ref);
  }

  private async openedAcceptanceTarget(ref: PiSessionRef): Promise<AcceptanceTarget> {
    const session = await this.getOrOpen(ref);
    return { session, sessionId: session.sessionId, cwd: session.sessionManager.getCwd(), committed: () => committedClientMessageIds(session.sessionManager.getBranch()) };
  }

  /**
   * A session the daemon does not hold, known from its file as a closed session's transcript read
   * knows it (`closedSessionFile`, `closedBranch`): no file is a session that does not exist (404),
   * as opening it would answer, and the file's branch names every identity already committed, so a
   * resend of one is answered and never queued again. Undefined when the daemon holds the session,
   * or the file is not one the SDK reads as it is (an older version, which opening migrates): the
   * message then takes the open path.
   */
  private async unopenedAcceptanceTarget(ref: PiSessionRef): Promise<AcceptanceTarget | undefined> {
    if (this.activeForRef(ref) !== undefined) return undefined;
    await this.closingSessions.get(ref.id)?.catch(() => undefined);
    const file = await this.sessionManager.resolveSessionFile(ref.cwd, ref.id);
    if (file === undefined) throw new SessionNotFoundError();
    const branch = await closedBranch(file.path);
    if (branch === undefined || this.activeForRef(ref) !== undefined) return undefined;
    const committed = committedClientMessageIds(branch);
    return { sessionId: file.id, cwd: file.cwd, committed: () => committed };
  }

  /**
   * Open a session after a device's message was accepted into its inbox without it; the existing
   * handoff takes the message from there. The open joins any already running (`openExistingSession`),
   * so messages accepted while it runs wait in acceptance order and start the next run together
   * (`bindRuntime` hands what the inbox holds). The session publishes no status before it is open, so
   * nothing says it works and a device draws the message as said. A session archived meanwhile opens
   * read-only and its handoff takes nothing, so the message is refused as the archive refuses a send.
   */
  private async openAfterAcceptance(ref: PiSessionRef, sessionId: string, clientMessageId: string, promptText: string): Promise<void> {
    let session: PiAgentSession;
    try {
      session = await this.getOrOpen(ref);
    } catch (error: unknown) {
      await this.refuseUnopened(sessionId, clientMessageId, error instanceof Error ? error.message : String(error));
      return;
    }
    if (this.archivedRuntimes.has(session)) {
      await this.refuseUnopened(sessionId, clientMessageId, ARCHIVED_READ_ONLY);
      return;
    }
    this.maybeGenerateSessionName(session, promptText);
    this.publishStatus(session);
    this.pumpInbox(session);
  }

  /**
   * A session that did not open after its message was accepted does not strand the message: it is
   * cancelled with the reason, as the runtime's refusal after acceptance is, and its words go back to
   * the sender's composer. No failure leaves it waiting: nothing would open the session again to
   * hand it (r157 review).
   */
  private async refuseUnopened(sessionId: string, clientMessageId: string, message: string): Promise<void> {
    const entry = await this.ownedQueue.recall(sessionId, { clientMessageId });
    if (entry === undefined) return;
    this.refuseAccepted(sessionId, entry, message);
    this.events.publish(sessionId, { type: "session.error", message });
  }

  /**
   * Re-decide what the inbox hands to the runtime. One decision at a time per session, so a
   * handoff never interleaves with another and acceptance order is handoff order. It holds the
   * queue lock too: a recall empties the runtime's queue and replays the survivors, and a
   * handoff landing in the middle of that would put a newer message ahead of older ones.
   */
  private pumpInbox(session: PiAgentSession): void {
    const sessionId = session.sessionId;
    const previous = this.handoffChains.get(sessionId) ?? Promise.resolve();
    const next = previous.then(() => this.withQueueLock(session, () => this.handOff(session))).catch((error: unknown) => {
      console.warn(`[inbox] handoff for ${sessionId} failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    this.handoffChains.set(sessionId, next);
  }

  private async handOff(session: PiAgentSession): Promise<void> {
    const sessionId = session.sessionId;
    if (this.active.get(sessionId)?.runtime.session !== session) return;
    if (this.compactionStops.has(session) || this.emptying.has(sessionId) || this.archivedRuntimes.has(session) || this.sessionsBeingReplaced.has(session)) return;
    const run = this.runStateFor(session);
    if (run === "idle") await this.takeBackHeldMessages(session);
    const waiting = this.ownedQueue.entries(sessionId);
    const leadingCommands = leadingCommandCount(waiting.map((entry) => queuedCommandDispatch(session, entry) === "extension"));
    const decision = nextHandoff({ waiting: waiting.length, leadingCommands, run });
    if (decision.kind === "wait") return;
    if (decision.kind === "steer") {
      await this.handSteerBatch(session, decision.count);
      return;
    }
    await this.handIdleBatch(session);
  }

  /**
   * The idle injection point (D1, B33): everything waiting up to the first extension command
   * or recovered literal reaches the model in one request. Only fresh input can use the SDK's
   * expanding steer-ahead path. pi's run polls its steering queue once it has emitted the
   * prompt's own entry, so the later messages are queued with `session.steer` before the oldest
   * starts the run, and that first poll takes them all. Measured before: three messages that
   * waited through a restart became three runs.
   */
  private async handIdleBatch(session: PiAgentSession): Promise<void> {
    const sessionId = session.sessionId;
    const size = idleBatchSize(this.ownedQueue.entries(sessionId).map((entry) => entry.prepared === true || this.isExtensionCommand(session, entry.text)));
    if (size <= 1) {
      await this.handDirect(session);
      return;
    }
    const [head, ...rest] = await this.ownedQueue.take(sessionId, size);
    if (head === undefined) return;
    this.handing.add(sessionId);
    session.agent.steeringMode = "all";
    let verdict: HandoffVerdict;
    try {
      await this.steerAheadOf(session, rest);
      verdict = await this.handToRuntime(session, head, undefined);
    } catch (error: unknown) {
      await this.takeBackHeldMessages(session);
      await this.ownedQueue.restoreFront(sessionId, [head]);
      throw error;
    } finally {
      this.handing.delete(sessionId);
    }
    if (verdict !== "handed") await this.takeBackHeldMessages(session);
    if (verdict === "transient") await this.ownedQueue.restoreFront(sessionId, [head]);
    this.publishStatus(session);
    if (verdict !== "transient") this.pumpInbox(session);
  }

  /**
   * Queue the rest of an idle batch in pi's lane, oldest first, as a steer batch: Stop and Clear
   * wait for it, so none of them lands after they emptied the queues. What pi refuses goes back
   * to the inbox with everything after it.
   */
  private async steerAheadOf(session: PiAgentSession, entries: readonly OwnedQueueEntry[]): Promise<void> {
    const sessionId = session.sessionId;
    await this.asSteerBatch(sessionId, async () => {
      for (const [index, entry] of entries.entries()) {
        if (await this.steerAhead(session, entry)) continue;
        await this.ownedQueue.restoreFront(sessionId, entries.slice(index));
        return;
      }
    });
  }

  /**
   * Queue one message of an idle batch ahead of the run that will read it. It lands like a
   * running steer: in pi's lane (held, so recall and take-back find it), or taken by an input
   * handler. False when pi refused it; it and the rest of the batch then wait.
   */
  private async steerAhead(session: PiAgentSession, entry: OwnedQueueEntry): Promise<boolean> {
    const sessionId = session.sessionId;
    if (!this.servesSessionId(session)) return false;
    const dispatch = queuedCommandDispatch(session, entry);
    if (dispatch === "refused") {
      this.refuse(session, entry, "The queued command is no longer available in this session.");
      return true;
    }
    if (dispatch !== "input") return false;
    const images: ImageContent[] = entry.images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType }));
    const queue = this.sdkPromptQueue(session);
    const ticket = queue.begin("steer", this.sdkPromptOwner(session, entry), images, sdkQueueSnapshot(session.agent));
    try {
      const disposition = await session.steer(entry.text, images);
      if (session.sessionId !== sessionId || !this.servesSessionId(session)) {
        queue.cancel(ticket);
        return false;
      }
      if (disposition === "queued") {
        this.finishQueuedHandoff(session, entry, queue, ticket);
        return true;
      }
      queue.cancel(ticket);
      this.settleConsumed(sessionId, entryKey(entry));
      return true;
    } catch {
      queue.cancel(ticket);
      return false;
    }
  }

  private sdkPromptQueue(session: PiAgentSession): SdkPromptQueue {
    const scope = { sessionId: session.sessionId, cwd: session.sessionManager.getCwd() };
    const existing = this.sdkPromptQueues.get(session);
    if (existing?.matches(scope) === true) return existing;
    existing?.forget();
    const queue = new SdkPromptQueue(scope);
    this.sdkPromptQueues.set(session, queue);
    return queue;
  }

  /** The runtime's turn-preparation watch, set on its agent once: a second one would see only the first one's hook. */
  private turnPreparation(session: PiAgentSession): TurnPreparation {
    const existing = this.turnPreparations.get(session);
    if (existing !== undefined) return existing;
    const watch = watchTurnPreparation(session.agent);
    this.turnPreparations.set(session, watch);
    return watch;
  }

  private sdkPromptOwner(session: PiAgentSession, entry: OwnedQueueEntry): SdkPromptOwner {
    return { scope: { sessionId: session.sessionId, cwd: session.sessionManager.getCwd() }, key: entryKey(entry), ...(entry.clientMessageId === undefined ? {} : { clientMessageId: entry.clientMessageId }), handedAt: new Date().toISOString(), ...senderMarks(entry) };
  }

  /**
   * pi queued a handoff's message. Proven ownership holds it (recall and take-back find it) or,
   * when the agent already read it, settles it. An object no single handoff can claim leaves the
   * message pending and unattributed: reporting it read, held or returned would be a guess. Its inbox
   * row ends once pi's queue is folded back (`releaseUnattributed`).
   */
  private finishQueuedHandoff(session: PiAgentSession, entry: OwnedQueueEntry, queue: SdkPromptQueue, ticket: SdkQueueTicket): void {
    if (!queue.matches({ sessionId: session.sessionId, cwd: session.sessionManager.getCwd() })) {
      queue.cancel(ticket);
      return;
    }
    const landing: Record<SdkQueueLanding, () => void> = {
      queued: () => { if (this.ownsSessionId(session)) this.holdSteer(session.sessionId, entry); },
      read: () => { this.settleSucceeded(ticket.owner.scope.sessionId, ticket.owner.key); },
      unknown: () => {
        this.logger.warn({ sessionId: ticket.owner.scope.sessionId, handoffKey: ticket.owner.key }, "pi queued a message that no single handoff can prove is its own");
      },
    };
    landing[queue.finish(ticket, sdkQueueSnapshot(session.agent))]();
  }

  /**
   * What the runtime is doing, for the handoff decision.
   *
   * "Running" reads the agent's own loop flag as well as the session's: before SDK 1.3 a prompt
   * refused because another run was active cleared the session flag and emitted `agent_settled`
   * on its way out while the other run streamed on. SDK 1.3 refuses before touching run state
   * (S2 in the real-SDK ordering test), so the agent flag remains as a guard.
   */
  private runStateFor(session: PiAgentSession): RunState {
    const sessionId = session.sessionId;
    const emittingSettled = isEmittingAgentSettled(session);
    const running = !emittingSettled && (session.isStreaming || session.agent.state?.isStreaming === true);
    const open = this.openRuns.get(sessionId);
    if (open !== undefined) open.quietSince = running ? undefined : open.quietSince ?? Date.now();
    const settling = isSettling(open, Date.now()) || emittingSettled;
    return runStateOf({ isCompacting: session.isCompacting, isStreaming: running, handing: this.handing.has(sessionId), cutByReader: open?.cutByReader === true, settling });
  }

  /**
   * Hand everything waiting to the running agent as steers, in order. Stop and Clear wait for
   * a batch in flight, so a message is never between the inbox and pi's queue when they look.
   */
  private async handSteerBatch(session: PiAgentSession, count: number): Promise<void> {
    const sessionId = session.sessionId;
    session.agent.steeringMode = "all";
    try {
      await this.asSteerBatch(sessionId, async () => {
        const entries = await this.ownedQueue.take(sessionId, count);
        for (const [index, entry] of entries.entries()) {
          if (await this.handToRuntime(session, entry, "steer") !== "transient") continue;
          await this.ownedQueue.restoreFront(sessionId, entries.slice(index));
          return;
        }
      });
    } finally {
      this.publishStatus(session);
    }
  }

  /**
   * Run `work` as the session's steer batch. Stop and Clear wait for it before they empty the
   * queues, so no message is between the inbox and pi's lane when they look.
   */
  private async asSteerBatch(sessionId: string, work: () => Promise<void>): Promise<void> {
    let finished = (): void => undefined;
    const batch = new Promise<void>((resolve) => { finished = resolve; });
    this.steerBatches.set(sessionId, batch);
    try {
      await work();
    } finally {
      if (this.steerBatches.get(sessionId) === batch) this.steerBatches.delete(sessionId);
      finished();
    }
  }

  /** Start a run with the oldest waiting message. A momentary refusal leaves it at the head. */
  private async handDirect(session: PiAgentSession): Promise<void> {
    const sessionId = session.sessionId;
    const [entry] = await this.ownedQueue.take(sessionId, 1);
    if (entry === undefined) return;
    this.handing.add(sessionId);
    if (queuedCommandDispatch(session, entry) === "extension") this.handingCommands.add(sessionId);
    let verdict: HandoffVerdict;
    try {
      verdict = await this.handToRuntime(session, entry, undefined);
    } finally {
      this.handing.delete(sessionId);
      this.handingCommands.delete(sessionId);
    }
    if (verdict === "transient") {
      await this.ownedQueue.restoreFront(sessionId, [entry]);
      return;
    }
    this.publishStatus(session);
    this.pumpInbox(session);
  }

  /**
   * Hand one inbox entry to the runtime and say when it has it.
   *
   * A direct prompt is the runtime's once its own user message starts after preflight: the
   * SDK can pass preflight and still refuse the prompt when another run began meanwhile, so
   * preflight alone is not the handoff. A slash command counts once any run starts, because
   * the command's own run starts before its preflight. A steer is the runtime's when pi has
   * queued it. Anything that never reaches those points is the runtime's when the prompt
   * settles.
   *
   * An extension command leaves the inbox file's handed list before it runs. It writes no user
   * entry, so a restart could not tell a command that ran from one that did not, and returning it
   * would run its handler a second time (review of 8550ee13). A daemon that dies while the handler
   * runs loses the command instead: at most once, as before the handed list existed.
   */
  private async handToRuntime(session: PiAgentSession, entry: OwnedQueueEntry, behavior: "steer" | undefined): Promise<HandoffVerdict> {
    const sessionId = session.sessionId;
    const { text } = entry;
    const images: ImageContent[] = entry.images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType }));
    if (!this.servesSessionId(session)) return "transient";
    const dispatch = queuedCommandDispatch(session, entry);
    if (dispatch === "refused") {
      this.refuse(session, entry, "The queued command is no longer available in this session.");
      return "terminal";
    }
    const isCommand = dispatch === "extension";
    if (!handoffEnters(this.liveRunState(session), behavior ?? "direct", isCommand)) return "transient";
    const queue = this.sdkPromptQueue(session);
    const owner = this.sdkPromptOwner(session, entry);
    const ticket = queue.begin("steer", owner, images, sdkQueueSnapshot(session.agent));
    if (isCommand) this.settleHanded(sessionId, entryKey(entry));
    if (behavior === "steer") this.publishActivity(session, "steering queued", "active");
    let committed = false;
    let landed: HandoffLanding | undefined;
    let markHanded = (): void => undefined;
    const handed = new Promise<"handed">((resolve) => { markHanded = () => { resolve("handed"); }; });
    const onCommit = (): void => {
      committed = true;
      markHanded();
      this.settleSucceeded(sessionId, entryKey(entry));
    };
    const preflightResult = (disposition: PromptDisposition): void => {
      landed = PREFLIGHT_LANDING[disposition];
      if (landed === "lane") this.finishQueuedHandoff(session, entry, queue, ticket);
      else queue.cancel(ticket);
      if (landed !== "run") {
        markHanded();
        return;
      }
      if (session.agent.state?.isStreaming !== true && this.ownsSessionId(session) && queue.matches({ sessionId: session.sessionId, cwd: session.sessionManager.getCwd() })) {
        this.directCommitWatchers.set(sessionId, onCommit);
        queue.startDirect(owner);
      }
    };
    const watchers: HandoffWatchers = { onCommit, markHanded, queue, owner };
    if (behavior === undefined && isCommand) this.runStartWatchers.set(sessionId, markHanded);
    const send = (): Promise<void> => {
      const current = queuedCommandDispatch(session, entry);
      if (current === "refused") throw new Error("The queued command is no longer available in this session.");
      const extension = current === "extension";
      if (!handoffEnters(this.liveRunState(session), behavior ?? "direct", extension)) throw new Error("The agent is already processing or settling another entry.");
      const invoke = (): Promise<void> => {
        if (extension && entry.clientMessageId !== undefined) this.acceptanceLedger.settle(sessionId, entry.clientMessageId, "consumed");
        return session.prompt(text, {
          ...(behavior === undefined ? {} : { streamingBehavior: behavior }),
          ...(images.length === 0 ? {} : { images }),
          ...(current === "prepared" ? { source: "extension", expandPromptTemplates: false } : {}),
          preflightResult,
        });
      };
      return extension ? this.runCommandHandler(sessionId, entry.command?.clientMessageId, invoke) : invoke();
    };
    const settled = this.runSessionEntryMutation(session, "send a prompt", send).then(
      () => ({ verdict: "handed" as const, message: "" }),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        return { verdict: refusalKind(message), message, compaction: error instanceof CompactionRefusal };
      },
    );
    if (behavior === "steer" && isCommand) markHanded();
    const verdict = await Promise.race([handed, settled.then((result) => result.verdict)]);
    if (verdict === "handed") {
      void settled.then((result) => { this.afterHandoff(session, entry, { ...result, committed, landed }, watchers); });
      return "handed";
    }
    this.forgetHandoffWatchers(sessionId, watchers);
    const refusal = await settled;
    this.releaseHandoff(sessionId, entry, landed, queue);
    if (verdict === "transient") return "transient";
    if ("compaction" in refusal && refusal.compaction) this.refuseAccepted(sessionId, entry, refusal.message);
    else this.refuseScopedHandoff(session, entry, refusal.message, queue);
    return "terminal";
  }

  private refuseScopedHandoff(session: PiAgentSession, entry: OwnedQueueEntry, message: string, queue: SdkPromptQueue): void {
    if (queue.matches({ sessionId: session.sessionId, cwd: session.sessionManager.getCwd() })) {
      this.refuse(session, entry, message);
      return;
    }
    this.refuseAccepted(queue.scope.sessionId, entry, message);
    this.events.publish(queue.scope.sessionId, { type: "session.error", message });
  }

  /**
   * Run an extension command's prompt, whose handler pi runs at once, even while a reply streams,
   * and say when the handler returned or threw and what it told the reader meanwhile (`command.settled`).
   * The device's row for the command, and a plugin page waiting on it, settle on that rather than
   * on the session going idle (design B3/S3 v2, 4.2). The notices still reach the chat and the
   * notification store as they are shown.
   *
   * Published only when the prompt resolves. pi catches a handler that throws, reports it as an
   * extension error and resolves the prompt (`_tryExecuteExtensionCommand`), so a handler that ran
   * always settles here. pi runs an extension command before it checks for a compaction, so a
   * command sent during one runs and settles too. A prompt that rejects was refused before any
   * handler ran (the command gone, so pi took it as a prompt): a momentary refusal (a compaction or
   * another run in progress) is handed again and settles then, and one for good answers as a refusal
   * (`refuse`, `command.failed`). Publishing in a `finally` told a page `ran` with no notices for a
   * command that had not run, and dropped the notices of its retry.
   */
  private async runCommandHandler(sessionId: string, clientMessageId: string | undefined, send: () => Promise<void>): Promise<void> {
    const answer: CommandAnswer = { sessionId, notices: [] };
    await this.commandHandlers.run(send, answer);
    if (clientMessageId !== undefined) this.events.publish(sessionId, { type: "command.settled", clientMessageId, notices: answer.notices });
  }

  /**
   * The runtime refused a message the inbox had accepted. The ledger records it failed, and the
   * sender's row hears it per identity (`prompt.refused`) - a session-wide error alone left the
   * row reading "Queued" for good. A message the agent already read keeps its outcome: a run
   * failing after the read is the run's error, not the message's refusal. A device's command has
   * no message id to refuse: its row, and a plugin page waiting on it, hear `command.failed`.
   */
  private refuse(session: PiAgentSession, entry: OwnedQueueEntry, message: string): void {
    const sessionId = session.sessionId;
    this.refuseAccepted(sessionId, entry, message);
    this.publishActivity(session, "error", "error", message);
    this.events.publish(sessionId, { type: "session.error", message });
  }

  /** What a refused accepted message tells its sender and the ledger, open session or not. */
  private refuseAccepted(sessionId: string, entry: OwnedQueueEntry, message: string): void {
    const key = entryKey(entry);
    if (entry.command?.clientMessageId !== undefined) this.events.publish(sessionId, { type: "command.failed", clientMessageId: entry.command.clientMessageId, message, returned: [] });
    this.refuseHanded(sessionId, key, message);
  }

  private refuseHanded(sessionId: string, key: string, message: string): void {
    this.settleHanded(sessionId, key);
    const clientMessageId = publishedId(key);
    if (clientMessageId !== undefined) {
      this.acceptanceLedger.settle(sessionId, clientMessageId, "failed");
      if (this.acceptanceLedger.outcomesFor(sessionId, [clientMessageId])[clientMessageId] === "failed") {
        this.events.publish(sessionId, { type: "prompt.refused", clientMessageId, message });
      }
    }
  }

  /**
   * The run state as it is at this instant, ignoring the consumer's own handoff. Read right
   * before `session.prompt`, whose entry up to the SDK's deferral check is synchronous, so a
   * decision made before an await (the inbox write) cannot hand a steer into a finished run or
   * a direct prompt into a running one.
   */
  private liveRunState(session: PiAgentSession): RunState {
    const sessionId = session.sessionId;
    const handing = this.handing.delete(sessionId);
    try {
      return this.runStateFor(session);
    } finally {
      if (handing) this.handing.add(sessionId);
    }
  }

  /** Whether pi would run the text as an extension command, by the one rule the hand-off dispatches on (`runtimeCommandOf`). */
  private isExtensionCommand(session: PiAgentSession, text: string): boolean {
    return runtimeCommandOf(session, text)?.kind === "extension";
  }

  /**
   * What a handed prompt's promise says once it settles. A message the agent has read is never
   * put back: its promise can still reject later, for a failure of the run or of something the
   * SDK ran after it, and restoring it then would run it twice.
   */
  private afterHandoff(session: PiAgentSession, entry: OwnedQueueEntry, result: { verdict: HandoffVerdict; message: string; committed: boolean; landed: HandoffLanding | undefined }, watchers: HandoffWatchers): void {
    const sessionId = watchers.queue.scope.sessionId;
    this.forgetHandoffWatchers(sessionId, watchers);
    if (!this.ownsSessionId(session)) return;
    if (result.verdict === "handed") {
      if (result.landed !== undefined) this.settleResolved(sessionId, entryKey(entry), SETTLED_WHEN_RESOLVED[result.landed]);
      return;
    }
    if (result.verdict === "transient" && !result.committed) {
      this.releaseHandoff(sessionId, entry, result.landed, watchers.queue);
      void this.ownedQueue.restoreFront(sessionId, [entry]).then(() => {
        if (watchers.queue.matches({ sessionId: session.sessionId, cwd: session.sessionManager.getCwd() }) && this.ownsSessionId(session)) this.publishStatus(session);
      });
      return;
    }
    this.refuseScopedHandoff(session, entry, result.message, watchers.queue);
  }

  private forgetHandoffWatchers(sessionId: string, watchers: HandoffWatchers): void {
    watchers.queue.endDirect(watchers.owner);
    if (this.directCommitWatchers.get(sessionId) === watchers.onCommit) this.directCommitWatchers.delete(sessionId);
    if (this.runStartWatchers.get(sessionId) === watchers.markHanded) this.runStartWatchers.delete(sessionId);
  }

  /**
   * Whether this runtime still owns its session id. Steer records, lane accounting and take-back
   * are kept per session id; a runtime closed and replaced (its bounded teardown gave up, and the
   * id reopened) must not touch the new runtime's with late work of its own.
   */
  private ownsSessionId(session: PiAgentSession): boolean {
    const current = this.active.get(session.sessionId)?.runtime.session;
    return current === undefined || current === session;
  }

  /**
   * Whether this runtime is still the one serving its session id - the check a handoff makes
   * right before `session.prompt`. A runtime being closed or shut down is no longer active; a
   * message handed to it would run on a torn-down runtime, unseen and unpersisted, so it goes
   * back to the inbox instead, where the next runtime hands it.
   */
  private servesSessionId(session: PiAgentSession): boolean {
    return this.active.get(session.sessionId)?.runtime.session === session;
  }

  /** A steer is pi's once `_queueSteer` has pushed it, which is when the SDK calls its preflight. */
  private holdSteer(sessionId: string, entry: OwnedQueueEntry): void {
    this.recordQueuedPromptClientId(sessionId, entryKey(entry), entry);
  }

  /** `key` is the message's sender id, or its local hold id (`entryKey`) when it was sent without one. */
  private settleResolved(sessionId: string, key: string | undefined, settlement: ResolvedSettlement): void {
    const settle: Record<ResolvedSettlement, () => void> = {
      none: () => undefined,
      read: () => { this.settleSucceeded(sessionId, key); },
      consumed: () => { this.settleConsumed(sessionId, key); },
    };
    settle[settlement]();
  }

  /** Taken without a user entry: the ledger says so, and the page drops the row it was waiting on (D1). */
  private settleConsumed(sessionId: string, key: string | undefined): void {
    this.settleHanded(sessionId, key);
    const id = publishedId(key);
    if (id === undefined) return;
    this.acceptanceLedger.settle(sessionId, id, "consumed");
    this.events.publish(sessionId, { type: "prompt.consumed", clientMessageId: id });
  }

  /** `key` is the message's sender id, or its local hold id (`entryKey`) when it was sent without one. */
  private settleSucceeded(sessionId: string, key: string | undefined): void {
    this.settleHanded(sessionId, key);
    const id = publishedId(key);
    if (id !== undefined) this.acceptanceLedger.settle(sessionId, id, "succeeded");
  }

  /**
   * The message is no longer in pi's hands as an unread message - read, consumed, refused or withdrawn - so
   * the inbox file stops keeping it for a restart (D1, B33). Every path that ends a handed message
   * comes through here: `settleSucceeded`, `settleConsumed`, `refuse` and `withdraw`; a take-back moves it with
   * `restoreFront` instead.
   */
  private settleHanded(sessionId: string, key: string | undefined): void {
    if (key === undefined) return;
    void this.ownedQueue.settleHanded(sessionId, key).catch((error: unknown) => {
      console.warn(`[inbox] could not settle a handed message for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /** Undo the bookkeeping of a handoff the runtime did not take. */
  private releaseHandoff(sessionId: string, entry: OwnedQueueEntry, landed: HandoffLanding | undefined, queue: SdkPromptQueue): void {
    queue.cancelOwner(entryKey(entry));
    if (landed !== "lane") return;
    this.forgetQueuedPromptClientId(sessionId, entryKey(entry));
  }

  /**
   * The runtime facts the inbox consumer and the ledger follow: when a run opens and settles,
   * and when the agent reads a user message.
   */
  private observeInboxFacts(session: PiAgentSession, event: unknown, commit: SdkPromptRead | undefined): void {
    const sessionId = session.sessionId;
    const eventType = getString(event, "type");
    if (eventType === "agent_start") {
      const prior = this.openRuns.get(sessionId);
      if (prior === undefined) this.reportFact({ kind: "run.started", session: factScope(sessionId, session.sessionManager.getCwd()) });
      this.openRuns.set(sessionId, { quietSince: undefined, ...(prior?.cutByReader === true ? { cutByReader: true } : {}) });
      const onRunStart = this.runStartWatchers.get(sessionId);
      this.runStartWatchers.delete(sessionId);
      onRunStart?.();
    }
    if (eventType === "agent_end") {
      const open = this.openRuns.get(sessionId);
      if (open !== undefined) open.lastReply = runLastReply(event);
    }
    if (eventType === "agent_settled") {
      const open = this.openRuns.get(sessionId);
      const ending = open?.compactionFailure === undefined || open.cutByReader === true
        ? settledRunEnding(getProperty(event, "aborted") === true, open?.lastReply, open?.cutByReader === true)
        : { outcome: "failed" as const, error: open.compactionFailure };
      this.endRun(session, ending);
    }
    if (eventType === "queue_update") this.sdkPromptQueue(session).observe(sdkQueueSnapshot(session.agent));
    if (eventType !== "message_start" || commit === undefined) return;
    if (commit.source === "direct") {
      const onCommit = this.directCommitWatchers.get(sessionId);
      this.directCommitWatchers.delete(sessionId);
      onCommit?.();
      return;
    }
    if (commit.owner === undefined) return;
    this.settleSucceeded(sessionId, commit.owner.key);
    this.forgetQueuedPromptClientId(sessionId, commit.owner.key);
  }

  /** The SDK lanes have already been cleared. One unreadable image must not take the other messages with it. */
  private recoveredEntries(sessionId: string, { waiting, records }: TakenFromLanes): OwnedQueueEntry[] {
    return waiting.flatMap((held) => {
      try {
        return [ownedEntryOf(held, records)];
      } catch {
        const message = "A queued message could not be restored with its images and was not sent.";
        if (held.clientMessageId !== undefined) this.refuseHanded(sessionId, held.clientMessageId, message);
        this.events.publish(sessionId, { type: "session.error", message });
        return [];
      }
    });
  }

  /**
   * Take back what the runtime still holds, to the head of the inbox, with each message's
   * identity and images.
   *
   * At idle, a steer handed at the run's last gap can have landed after pi's final look at its
   * queue; nothing would read it until some later prompt, which it would then follow. When a
   * session closes, whatever pi holds dies with the runtime. Either way the messages were
   * accepted and never read, so they wait again, first. Messages the agent loop has already
   * taken are the exception: the loop commits them even if the run is aborted, so they stay.
   */
  private async takeBackHeldMessages(session: PiAgentSession, recall?: object): Promise<LaneEntry | undefined> {
    const sessionId = session.sessionId;
    if (!this.ownsSessionId(session)) return;
    const records = this.queuedPromptClientIds.get(sessionId) ?? [];
    const queue = this.sdkPromptQueue(session);
    const { loopHeld, waiting } = partitionLanes(session, queue);
    this.settleLoopHeld(sessionId, loopHeld);
    if (waiting.length === 0) {
      this.releaseUnattributed(session);
      return;
    }
    const snapshot = sdkQueueSnapshot(session.agent);
    this.notices.clearLanesKeepingNotices(session);
    queue.clearShown(snapshot);
    const recalled = recall === undefined ? undefined : waiting.find((entry) => entry.message === recall);
    const remaining = recalled === undefined ? waiting : waiting.filter((entry) => entry !== recalled);
    const entries = this.recoveredEntries(sessionId, { waiting: remaining, records });
    this.queuedPromptClientIds.delete(sessionId);
    await this.ownedQueue.restoreFront(sessionId, entries, recalled?.clientMessageId);
    this.releaseUnattributed(session);
    return recalled;
  }

  /**
   * End the inbox rows of handoffs pi queued but no object could be proven to be (`finishQueuedHandoff`),
   * once pi's queue has been folded back: taken back, returned by Stop or Clear, or read. Each such message
   * then exists once, as the take-back's unowned copy or as its committed entry, so a row left behind would
   * run it again after a restart or a reopen. Its ledger row stays pending and unlabeled: nothing proves
   * what became of that one message, and naming it from text or position would be a guess.
   */
  private releaseUnattributed(session: PiAgentSession): void {
    const queue = this.sdkPromptQueues.get(session);
    if (queue === undefined) return;
    for (const key of queue.takeUnattributed()) this.settleHanded(queue.scope.sessionId, key);
  }

  /**
   * The inbox as this runtime finds it. A message handed to pi before a restart, and not on the
   * transcript as a user entry with its id, was never read: it waits again, first. One that is was
   * read and is settled (D1, B33). The id is on the stored entry because the daemon stamps it at
   * `message_start`, before pi appends the entry.
   *
   * One whose ledger row had already settled - withdrawn, refused, or read - ended before the
   * restart too. The ledger is written synchronously and the inbox file after it, so a daemon that
   * died between the two left a recalled message in the handed list; returning it ran a message its
   * sender had taken back (review of 8550ee13). It is dropped, and its row keeps its outcome.
   */
  private async restoreOwnedQueue(session: PiAgentSession, cwd: string): Promise<OwnedQueueEntry[]> {
    const sessionId = session.sessionId;
    await this.ownedQueue.open(sessionId, cwd);
    const onTranscript = committedClientMessageIds(session.sessionManager.getBranch());
    const read = (entry: OwnedQueueEntry): boolean => entry.clientMessageId !== undefined && onTranscript.has(entry.clientMessageId);
    const settledBefore = (entry: OwnedQueueEntry): boolean => {
      const id = entry.clientMessageId;
      if (id === undefined) return false;
      const outcome = this.acceptanceLedger.outcomesFor(sessionId, [id])[id];
      return outcome !== undefined && !SETTLEABLE[outcome];
    };
    const { ended } = await this.ownedQueue.returnHanded(sessionId, (entry) => read(entry) || settledBefore(entry));
    const committed = ended.filter(read);
    const entries = this.ownedQueue.entries(sessionId);
    this.publishStatus(session);
    // The queue survived the restart; its acceptances must too, or the
    // sender's outbox retry of a parked id is accepted a second time and the
    // prompt runs twice.
    for (const entry of [...entries, ...committed]) {
      if (entry.clientMessageId !== undefined) this.acceptanceLedger.record(sessionId, entry.clientMessageId);
    }
    for (const entry of committed) {
      if (entry.clientMessageId !== undefined) this.acceptanceLedger.settle(sessionId, entry.clientMessageId, "succeeded");
    }
    return entries;
  }

  /** The latest activity the session published, with the step it is in now (B25). */
  private currentActivity(sessionId: string): SessionActivity | undefined {
    const stored = this.activities.get(sessionId);
    if (stored === undefined) return undefined;
    const current = this.steps.get(sessionId);
    return current === undefined ? { sessionId, ...stored } : { sessionId, ...stored, step: current.step, stepSince: current.since };
  }

  /**
   * What waits for the agent, as the status lists it (see `queuedMessagesFromSession`).
   */
  private queuedMessages(session: PiAgentSession): QueuedSessionMessage[] {
    return queuedMessagesFromSession(session, this.ownedQueue.entries(session.sessionId), this.queuedPromptClientIds.get(session.sessionId) ?? [], this.sdkPromptQueue(session));
  }

  /** Remember which browser message a queued prompt came from, and the entry its images and command ride on. */
  private recordQueuedPromptClientId(sessionId: string, clientMessageId: string, entry: OwnedQueueEntry): void {
    const records = this.queuedPromptClientIds.get(sessionId) ?? [];
    records.push({ clientMessageId, entry });
    this.queuedPromptClientIds.set(sessionId, records);
  }

  /**
   * Stamp the runtime's committed copy of a user prompt with the id its
   * sender minted and the time it was sent. The message object is mutated in
   * place before the event is converted and published: the runtime persists
   * the same object, so both survive into the stored transcript, and every
   * client - the sender, other devices, a reload - receives a committed copy it
   * can claim by identity and that keeps the time its sender saw (B5). pi's
   * own stamp is the moment the daemon handed the message over. The
   * acceptance echo carries the same time only for a message with a sender
   * id, the only kind this stamp can claim; one without keeps pi's time.
   * It runs on message_start so the published start event already carries the
   * sender id, and on message_end as a fallback; the claim is consumed on first
   * sight, so the end event finds the id present and returns early.
   */
  private stampCommittedUserMessage(session: PiAgentSession, event: unknown): SdkPromptRead | undefined {
    const eventType = getString(event, "type");
    if (eventType !== "message_start" && eventType !== "message_end") return undefined;
    const message = getProperty(event, "message");
    if (!isRecord(message) || message["role"] !== "user") return undefined;
    const read = this.sdkPromptQueue(session).read(message);
    const owner = read.owner;
    if (owner?.clientMessageId === undefined || typeof message["clientMessageId"] === "string") return read;
    message["clientMessageId"] = owner.clientMessageId;
    message["timestamp"] = Date.parse(owner.handedAt);
    if (owner.sentVia !== undefined) message["sentVia"] = owner.sentVia;
    if (owner.sentBy !== undefined) message["sentBy"] = owner.sentBy;
    return read;
  }

  /**
   * Remember that the reader stopped this turn, durably and once. The custom entry is what
   * history reads after a reload (`branchMessages`); the map marks the live reply.
   */
  private recordStopByReader(session: PiAgentSession): void {
    /** Once a run: a Stop recorded at a cut can settle on the reply it cut before the rest of that Stop runs. */
    const open = this.openRuns.get(session.sessionId);
    if (this.stoppedByReader.has(session.sessionId) || open?.stopRecorded === true) return;
    if (open !== undefined) open.stopRecorded = true;
    const at = new Date().toISOString();
    this.stoppedByReader.set(session.sessionId, at);
    try {
      session.sessionManager.appendCustomEntry?.(TURN_STOPPED_CUSTOM_TYPE, { by: "you", at });
    } catch (error) {
      console.error("[stop] could not record the reader's stop", String(error));
    }
  }

  /**
   * Settle the reader's Stop live, by the rule history reads (`stopOutcomes`): the first reply it
   * cut settles it, and carries the mark when the Stop ended it (`stopEndedReply`); a user message
   * or the end of the work it stopped, reached first, settles it on its own, returned here as the
   * message_end the transcript and the command watch both receive. pi schedules a retry after the
   * failed run's `agent_end`, so a Stop during that wait is ended by `auto_retry_end`; a Stop during
   * the compaction after a finished reply, by `compaction_end`. A compaction inside a run is not such
   * an end: pi's loop goes on to the request the Stop cut, and that reply carries the mark. Settled on its own, the outcome is appended for history to honour (D1, B30).
   */
  private settleStopByReader(session: PiAgentSession, event: unknown): unknown {
    const at = this.stoppedByReader.get(session.sessionId);
    if (at === undefined) return undefined;
    const eventType = getString(event, "type");
    const message = getProperty(event, "message");
    if (eventType === "message_end" && isRecord(message) && isCutAssistant(message)) {
      if (stopEndedReply(message, at)) message["stoppedBy"] = "you";
      this.stoppedByReader.delete(session.sessionId);
      return undefined;
    }
    /** A compaction inside the loop's preparation is followed by the reply the Stop cut, and that reply settles it. */
    const cutReplyFollows = eventType === "compaction_end" && this.turnPreparation(session).inside;
    const reachedFirst = (STOP_SETTLING_EVENTS.has(eventType ?? "") && !cutReplyFollows) || (eventType === "message_end" && getString(message, "role") === "user");
    if (!reachedFirst) return undefined;
    this.stoppedByReader.delete(session.sessionId);
    try {
      session.sessionManager.appendCustomEntry?.(TURN_STOP_SETTLED_CUSTOM_TYPE, { outcome: "alone", at });
    } catch (error) {
      console.error("[stop] could not record where the reader's stop settled", String(error));
    }
    return { type: "message_end", message: stoppedTurnMessage(at) };
  }

  /**
   * Follow a failed attempt pi took back to retry it (state-diagram D11): hidden while the retry is
   * to come; when none came, recorded and shown again with the row saying why. It runs before a
   * Stop settles on the same event, so the Stop's own row follows the attempt live as in history.
   */
  private followRetryRecovery(session: PiAgentSession, event: unknown, held = false): readonly RetryRecoveryEffect[] {
    const manager = session.sessionManager;
    const effects = getString(event, "type") === "agent_start"
      ? this.retryRecoveries.firstRun(session, () => attemptsAwaitingRetry(manager.getBranch()))
      : this.observedRetryRecovery(session, event);
    for (const effect of effects) this.applyRetryRecoveryEffect(session, effect, held);
    return effects;
  }

  private observedRetryRecovery(session: PiAgentSession, event: unknown): readonly RetryRecoveryEffect[] {
    const recovery = retryRecoveryEventOf(event, (entryId) => isErroredReplyEntry(session.sessionManager.getEntry?.(entryId)));
    return recovery === undefined ? [] : this.retryRecoveries.observe(session, recovery);
  }

  private applyRetryRecoveryEffect(session: PiAgentSession, effect: RetryRecoveryEffect, held = false): void {
    const attempts = this.attemptMessages(session, effect.attempts);
    if (effect.kind === "hide") {
      this.events.publish(session.sessionId, { type: "attempt.retry", state: "pending", messages: attempts });
      return;
    }
    const at = new Date().toISOString();
    try {
      session.sessionManager.appendCustomEntry?.(RETRY_UNREPLACED_CUSTOM_TYPE, { attemptIds: effect.attempts, reason: effect.reason, at, ...(held ? { held: true } : {}) });
    } catch (error) {
      console.error("[retry] could not record an attempt no retry replaced", String(error));
    }
    this.events.publish(session.sessionId, { type: "attempt.retry", state: "unreplaced", messages: [...attempts, retryUnreplacedMessage(effect.reason, at, held)] });
  }

  /**
   * Keep a compaction that failed in the conversation (D13): the record a reload and every device
   * read back, and the same row live. A failed overflow recovery that ended an attempt waiting for
   * its retry is that attempt's row already (D11), so `recovery`, what D11 did on this event,
   * leaves it out. How full the context still is comes from pi's own measure at the failure, said
   * only when pi can tell.
   */
  private followRecoveryAndCompaction(session: PiAgentSession, event: unknown): void {
    const reason = compactionFailureReason(event);
    if (reason === undefined) {
      this.followRetryRecovery(session, event);
      return;
    }
    const automatic = getString(event, "reason") !== "manual";
    const at = new Date().toISOString();
    const gate = this.compactionGates.get(session);
    const held = automatic && gate?.hold(at) === true;
    const recovery = this.followRetryRecovery(session, event, held);
    if (!recovery.some((effect) => effect.kind === "unreplaced")) {
      const failure: CompactionFailure = { reason, ...measuredContext(session), ...(held ? { held: true } : {}) };
      try {
        session.sessionManager.appendCustomEntry?.(COMPACTION_FAILED_CUSTOM_TYPE, { ...failure, at });
      } catch (error) {
        console.error("[compaction] could not record a failed compaction", String(error));
      }
      this.events.publish(session.sessionId, { type: "message.end", message: compactionFailedMessage(failure, at) });
    }
    if (!automatic || !this.servesSessionId(session) || this.compactionStops.has(session)) return;
    const stopping = this.stopOnFailedCompaction(session, reason, gate?.refusePreflight() === true);
    this.compactionStops.set(session, stopping);
    void stopping.catch((error: unknown) => {
      console.error("[compaction] could not return the waiting messages", String(error));
    }).finally(() => {
      this.compactionStops.delete(session);
      if (!this.servesSessionId(session)) return;
      this.publishStatus(session);
      this.pumpInbox(session);
    });
  }

  /**
   * A failed preflight rejects the initial prompt through its own handoff. Cut a running loop
   * synchronously, before pi can write the messages it drained. Return them to steering:
   * the queue already knows those objects and their owners. Never invent a reader's Stop.
   * The queue lock puts the handoff's refusal before its batch and any later inbox entries.
   */
  private async stopOnFailedCompaction(session: PiAgentSession, reason: string, preflight: boolean): Promise<void> {
    const sessionId = session.sessionId;
    const open = this.openRuns.get(sessionId);
    if (open !== undefined) open.compactionFailure = reason;
    const batch = this.turnPreparation(session).cut(new CompactionRefusal()) ?? [];
    returnToSteeringLane(session.agent, batch.filter(isUserMessage));
    this.abortRunScopedExtensionDialogs(sessionId);
    const stopped = preflight ? Promise.resolve() : session.abort();
    const returned = this.withQueueLock(session, async () => {
      if (!this.ownsSessionId(session)) return;
      const taken = await this.takeEverythingWaiting(session);
      if (!this.ownsSessionId(session)) return;
      const waiting = [...this.recoveredEntries(sessionId, taken.lanes), ...taken.inbox];
      const refusal = new CompactionRefusal();
      for (const entry of waiting) if (hasSender(entry)) this.refuseAccepted(sessionId, entry, refusal.message);
      await this.ownedQueue.restoreFront(sessionId, waiting.filter((entry) => !hasSender(entry)));
    });
    try {
      await Promise.all([stopped, returned]);
    } finally {
      returnToSteeringLane(session.agent, batch.filter((message) => !isUserMessage(message)));
      await this.notices.commit(session);
    }
  }

  /** A runtime closing, the daemon's shutdown included, ends its wait: no retry of it will replace an attempt still waiting (D11). */
  private closeRetryRecovery(session: PiAgentSession): void {
    for (const effect of this.retryRecoveries.observe(session, { kind: "ended", reason: RETRY_REASON_SESSION_CLOSED })) this.applyRetryRecoveryEffect(session, effect);
  }

  /** The attempts' replies as the transcript draws them, for the browsers that drew them live or never did. */
  private attemptMessages(session: PiAgentSession, attemptIds: readonly string[]): unknown[] {
    return attemptIds.flatMap((id) => {
      const entry = session.sessionManager.getEntry?.(id);
      return isRecord(entry) && entry["message"] !== undefined ? [annotateAssistantThinkingLevel(entry["message"], session.thinkingLevel)] : [];
    });
  }

  async saveAttachments(ref: PiSessionRef, attachments: unknown, folder?: string): Promise<SavedPromptAttachment[]> {
    const parsed = parsePromptAttachments(attachments, { enforceInlineSizeLimit: false, allowFileAttachments: true });
    if (parsed.length === 0) return [];
    await this.assertWritable(ref);
    const active = await this.getActive(ref);
    return saveAttachmentsToWorkspace(active.runtime.cwd, parsed, folder === undefined ? {} : { folder });
  }

  /** A device's `!` command, in its turn: run once, and a resend answered without running it again. */
  shell(ref: PiSessionRef, text: string, clientMessageId?: string, sequence?: SequencedOperation): Promise<void> {
    return this.inArrivalOrder(ref.id, async () => {
      const numbered = this.numberedTurn(ref.id, sequence);
      const active = await this.getActive(ref);
      const sessionId = active.runtime.session.sessionId;
      const verdict = numbered?.turn.decide(() => this.identityStanding(active.runtime.session, clientMessageId));
      if (verdict !== "repeat" && !this.ranBefore(sessionId, clientMessageId)) {
        await this.shellNow(ref, text);
        this.recordRan(sessionId, clientMessageId);
      }
      this.applied(ref.id, numbered, clientMessageId, "accepted");
    });
  }

  private async shellNow(ref: PiSessionRef, text: string): Promise<void> {
    await this.assertWritable(ref);
    const active = await this.getActive(ref);
    const { session } = active.runtime;
    this.assertTreeNavigationInactive(session, "run a shell command");
    const isExcluded = text.startsWith("!!");
    const command = (isExcluded ? text.slice(2) : text.slice(1)).trim();
    if (!command) throw new Error("Usage: !<shell command>");
    if (session.isBashRunning) throw new Error("A bash command is already running");

    this.shellStartedAt.set(session.sessionId, new Date().toISOString());
    this.publishActivityForEvent(session, { type: "bash_execution_start", command });
    this.events.publish(session.sessionId, { type: "shell.start", command, excludeFromContext: isExcluded });
    void this.runSessionEntryMutation(session, "run a shell command", () => session.executeBash(command, (chunk) => {
      this.events.publish(session.sessionId, { type: "shell.chunk", chunk });
      this.publishStatus(session);
    }, { excludeFromContext: isExcluded })).then((result) => {
      this.shellStartedAt.delete(session.sessionId);
      const beforeShellEnd = this.events.currentSeq(session.sessionId);
      this.events.publish(session.sessionId, {
        type: "shell.end",
        output: result.output,
        ...(result.exitCode === undefined ? {} : { exitCode: result.exitCode }),
        cancelled: result.cancelled,
        truncated: result.truncated,
        ...(result.fullOutputPath === undefined ? {} : { fullOutputPath: result.fullOutputPath }),
        ...(result.fullOutputError === undefined ? {} : { fullOutputError: result.fullOutputError }),
      });
      this.recordWorkEnded(session, beforeShellEnd);
      this.publishActivityForEvent(session, { type: "bash_execution_end" });
      this.publishActivity(session, "bash complete", result.exitCode === 0 ? "idle" : "error", command);
      this.publishStatus(session);
    }).catch((error: unknown) => {
      this.shellStartedAt.delete(session.sessionId);
      const message = error instanceof Error ? error.message : String(error);
      const beforeShellEnd = this.events.currentSeq(session.sessionId);
      this.events.publish(session.sessionId, { type: "shell.end", output: message, isError: true });
      this.recordWorkEnded(session, beforeShellEnd);
      this.events.publish(session.sessionId, { type: "session.error", message });
      this.publishActivityForEvent(session, { type: "bash_execution_end" });
      this.publishActivity(session, "bash failed", "error", message);
      this.publishStatus(session);
    });
  }

  /**
   * A command the page runs itself (the tree button), unnumbered and answered with its result.
   * Only its admission holds the session's arrival chain: the command runs outside it, because a
   * runtime command forwards a prompt that takes its own turn on the chain.
   */
  async runCommand(ref: PiSessionRef, text: string): Promise<ClientCommandResult> {
    const admitted = await this.admitCommand(ref, text, undefined, undefined);
    return admitted.run;
  }

  /**
   * Admit a command in its turn and start it; the caller decides whether to wait for its result. A
   * command a device sent before is answered with what it answered then, and runs once.
   */
  private admitCommand(ref: PiSessionRef, text: string, clientMessageId: string | undefined, sequence: SequencedOperation | undefined, extensionOnly?: true): Promise<{ run: Promise<ClientCommandResult> }> {
    return this.inArrivalOrder(ref.id, async () => {
      const numbered = this.numberedTurn(ref.id, sequence);
      const active = await this.getActive(ref);
      const sessionId = active.runtime.session.sessionId;
      const verdict = numbered?.turn.decide(() => this.identityStanding(active.runtime.session, clientMessageId));
      const repeat = verdict === "repeat" || this.ranBefore(sessionId, clientMessageId);
      const run = repeat && clientMessageId !== undefined ? this.commandAnswers.repeat(ref.id, clientMessageId) : this.startCommand(ref, sessionId, text, clientMessageId, extensionOnly);
      run.catch(() => undefined);
      this.applied(ref.id, numbered, clientMessageId, "accepted");
      return { run };
    });
  }

  private startCommand(ref: PiSessionRef, sessionId: string, text: string, clientMessageId: string | undefined, extensionOnly: true | undefined): Promise<ClientCommandResult> {
    if (clientMessageId !== undefined) this.acceptanceLedger.record(sessionId, clientMessageId);
    const run = this.runCommandNow(ref, text, clientMessageId, extensionOnly);
    if (clientMessageId === undefined) return run;
    this.commandAnswers.remember(ref.id, clientMessageId, run);
    run.then(() => { this.acceptanceLedger.settle(sessionId, clientMessageId, "succeeded"); }, () => { this.acceptanceLedger.settle(sessionId, clientMessageId, "failed"); });
    return run;
  }

  private async runCommandNow(ref: PiSessionRef, text: string, clientMessageId: string | undefined, extensionOnly: true | undefined): Promise<ClientCommandResult> {
    await this.assertWritable(ref);
    const active = await this.getActive(ref);
    this.composerFor(active.runtime.session).submitted();
    return this.commandService.run(active.runtime.session.sessionId, text, clientMessageId, extensionOnly);
  }

  async respondToCommand(ref: PiSessionRef, requestId: string, value: string): Promise<ClientCommandResult> {
    await this.assertWritable(ref);
    const active = await this.getActive(ref);
    return this.commandService.respond(active.runtime.session.sessionId, requestId, value);
  }

  async navigateTree(ref: PiSessionRef, request: ClientSessionTreeNavigateRequest): Promise<ClientSessionTreeNavigateResult> {
    if (request.targetId.trim() === "") throw new Error("Session tree target is required");
    if (this.isTreeExclusiveSessionIdentityActive(ref.id)) {
      throw new Error("Stop current session activity before navigating the session tree");
    }
    await this.assertWritable(ref);
    const options = sessionTreeNavigationOptions(request);
    const session = await this.getOrOpen(ref);
    if (typeof session.navigateTree !== "function") throw new Error("Session tree navigation is not supported by this Pi runtime");
    if (this.hasActiveWork(session)) throw new Error("Stop current session activity before navigating the session tree");

    // Acquire synchronously after the active-work check. No leaf-producing work
    // may enter this runtime until Pi's potentially asynchronous summary settles.
    this.treeNavigations.add(session);
    try {
      if (!sessionTreeLeafMatches(session.sessionManager.getLeafId(), request.expectedLeafId, (id) => session.sessionManager.getEntry?.(id))) {
        throw new Error("The session changed since /tree was opened. Reopen /tree and try again.");
      }

      this.publishActivity(session, options.summarize ? "summarizing branch" : "navigating session tree", "active");
      this.publishStatus(session);
      const result = await session.navigateTree(request.targetId, options);
      if (result.cancelled) {
        if (this.isCurrentActiveSession(session)) {
          this.publishActivity(session, result.aborted === true ? "branch summary aborted" : "tree navigation cancelled", "idle");
        }
        return { cancelled: true, ...(result.aborted === undefined ? {} : { aborted: result.aborted }) };
      }

      if (this.isCurrentActiveSession(session)) this.publishActivity(session, "session tree navigated", "idle");
      return { cancelled: false, ...(result.editorText === undefined ? {} : { editorText: result.editorText }) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (this.isCurrentActiveSession(session)) {
        this.publishActivity(session, "tree navigation failed", "error", message);
        this.events.publish(session.sessionId, { type: "session.error", message });
      }
      throw error;
    } finally {
      this.treeNavigations.delete(session);
      if (this.isCurrentActiveSession(session)) {
        this.flushDeferredTreeNavigationWork(session);
        this.publishStatus(session);
      } else {
        this.deferredGeneratedSessionNames.delete(session);
        this.deferredSubsessionNotifications.delete(session);
      }
    }
  }

  /**
   * Fork the session from one entry of its tree into a new session file,
   * leaving the original session untouched. The forked runtime replaces the
   * current one, so the outcome is reported for the session the client is
   * about to join rather than the forked-from record.
   */
  async forkFromTree(ref: PiSessionRef, request: ClientSessionTreeForkRequest): Promise<ClientSessionTreeForkResult> {
    if (request.entryId.trim() === "") throw new Error("Session tree entry is required");
    if (this.isTreeExclusiveSessionIdentityActive(ref.id)) {
      throw new Error("Stop current session activity before forking the session tree");
    }
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    if (this.hasActiveWork(session)) throw new Error("Stop current session activity before forking the session tree");
    if (!sessionTreeLeafMatches(session.sessionManager.getLeafId(), request.expectedLeafId, (id) => session.sessionManager.getEntry?.(id))) {
      throw new Error("The session changed since /tree was opened. Reopen /tree and try again.");
    }

    this.publishActivity(session, "forking session from entry", "opening");
    this.publishStatus(session);
    try {
      const result = await this.commandService.forkEntry(session.sessionId, request.entryId, {
        expectedLeafId: request.expectedLeafId,
      });
      if (result.type === "unsupported") throw new Error(result.message);
      if (result.type !== "done") throw new Error("Session fork is unavailable");
      if (result.session === undefined) {
        if (this.isCurrentActiveSession(session)) {
          this.publishActivity(session, "fork cancelled", "idle");
          this.publishStatus(session);
        }
        return { cancelled: true };
      }

      const forkedSession = this.active.get(result.session.id)?.runtime.session;
      if (forkedSession !== undefined && this.isCurrentActiveSession(forkedSession)) {
        this.publishActivity(forkedSession, "session forked", "idle");
        this.publishStatus(forkedSession);
      }
      return {
        cancelled: false,
        session: result.session,
        ...(result.promptDraft === undefined ? {} : { promptDraft: result.promptDraft }),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (this.isCurrentActiveSession(session)) {
        this.publishActivity(session, "fork failed", "error", message);
        this.events.publish(session.sessionId, { type: "session.error", message });
        this.publishStatus(session);
      }
      throw error;
    }
  }

  /**
   * A session whose folder is gone continues in a folder that exists (owner, 2026-11-14: copy, do not
   * move): pi copies its whole history into a new session there (`SessionManager.forkFrom`), and the
   * original file stays where it is, still listed with its missing folder. Nothing runs on the
   * original, which has no folder to run in. A source still running is refused, as Continue refuses
   * it, since its copy would end mid-run (review of the folder-gone copy, round 2, P3). The source is
   * read once nothing closes or moves it: its activity and holds are checked after the last wait, so
   * nothing starts between the check and the copy (round 3, P3), and a close, an archive, a reload, a
   * restore or a delete under way refuses it, open or not (round 4, P3), in words of its own (round
   * 8, P3). The checks name the
   * session by the id its file was found under, not a prefix the request may carry, and a source
   * Session cleanup archived meanwhile, holding nothing, answers as not found (round 8, P3). The target
   * is checked before the copy is written, and a copy whose upgrade or start then fails is removed, so
   * a refusal leaves nothing behind, or the log names the copy a failed removal left; a copy cut short
   * while it is written (a full disk), or a daemon killed between the copy and its upgrade, can leave
   * one in the target's list. An older pi format is upgraded in the copy (`copyWholeSession`).
   */
  async continueInFolder(ref: PiSessionRef, targetCwd: string): Promise<ClientSession> {
    await this.closingSessions.get(ref.id)?.catch(() => undefined);
    const source = await this.sessionManager.resolveSessionFile(ref.cwd, ref.id);
    if (source === undefined) {
      console.warn(`[session ${ref.id}] not found for the copy in ${ref.cwd}; it was archived or removed since the list`);
      throw new SessionNotFoundError();
    }
    if (this.closingSessions.has(source.id)) {
      await this.closingSessions.get(source.id)?.catch(() => undefined);
      const again = await this.sessionManager.resolveSessionFile(ref.cwd, source.id);
      if (again === undefined) throw new SessionNotFoundError();
      source.path = again.path;
    }
    const missing = missingFolderRefusal(targetCwd);
    if (missing !== undefined) throw new Error(missing);
    const blocked = this.continueInFolderBlock(source.id, this.activeForRef({ ...ref, id: source.id }));
    if (blocked !== undefined) throw new Error(CONTINUE_IN_FOLDER_BLOCKED[blocked]);
    this.folderHolds.assertFree(ref.cwd, source.path);
    this.folderHolds.assertFree(targetCwd);
    const copy = this.sessionManager.create(targetCwd, { copyFrom: source.path });
    try {
      return await this.startSession(targetCwd, { parentSession: source.path }, copy);
    } catch (error) {
      const file = copy.getSessionFile();
      if (file !== undefined) {
        await rm(file, { force: true }).catch((removal: unknown) => {
          console.warn(`[session ${source.id}] the copy a failed continuation left could not be removed: ${file}: ${removal instanceof Error ? removal.message : String(removal)}`);
        });
      }
      throw error;
    }
  }

  private continueInFolderBlock(sessionId: string, active: ActiveSession<PiSessionRuntime> | undefined): ContinueInFolderBlock | undefined {
    if (this.closingSessions.has(sessionId) || this.isTreeExclusiveSessionIdentityActive(sessionId)) return "held";
    if (active !== undefined && this.hasActiveWork(active.runtime.session)) return "working";
    return undefined;
  }

  /**
   * Continue a session in a new one (owner, 2026-10-08, ask c74272fa): a fork at its newest entry,
   * so the new session carries the whole history and the source file is left as it is. The leaf is
   * read here, where the fork happens, because the browser only knows the last message, and a
   * session's newest entry is not always a message.
   */
  async continueInNewSession(ref: PiSessionRef): Promise<ClientSessionTreeForkResult> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    if (this.isTreeExclusiveSessionIdentityActive(ref.id) || this.hasActiveWork(session)) throw new Error("Stop current session activity before continuing in a new session");
    const leafId = session.sessionManager.getLeafId();
    if (leafId === null) throw new Error("This session has nothing to continue from yet.");
    return this.forkFromTree(ref, { entryId: leafId, expectedLeafId: leafId });
  }

  /**
   * `/new`, at once, busy or idle, as in pi's terminal (owner, 2026-10-18): pi's own `newSession`
   * replaces the session in this runtime, and every browser on the old session follows
   * (`retireReplacedSession`). pi asks the extensions first (`session_before_switch`); only once
   * none cancelled does PI WEB stop the session as Stop does (`stopForNewSession`, at the seam
   * newSessionSeam.ts names), so a cancelled `/new` stops nothing and leaves the queue as it was.
   * What the stop took goes back to the composer of the device that sent the `/new`. Refused while
   * another replacement holds the session, and on a runtime whose seam is not the last extension pi
   * calls, where pi would tear the session down before PI WEB could stop it.
   */
  private async startNewSession(session: PiAgentSession, commandRow: string | undefined): Promise<ClientCommandResult> {
    const runtime = this.activeRuntimeForSession(session);
    if (runtime === undefined || !newSessionSeamRunsLast(session.extensionRunner.getExtensionPaths?.())) return { type: "unsupported", message: "/new is not available for this session runtime." };
    if (this.isTreeExclusiveOperationActive(session)) return { type: "unsupported", message: PiSessionService.replacementRefusalMessages.stops };
    const replacement: PendingReplacement = { kind: "new", returned: [], release: noop, ...(commandRow === undefined ? {} : { commandClientMessageId: commandRow }) };
    try {
      const result = await this.runSessionReplacement(session, replacement, () => runtime.newSession());
      if (!result.cancelled) return this.reportNewSessionStarted(session, runtime.session);
      if (replacement.stopFailure === undefined) return this.reportNewSessionCancelled(session, commandRow);
      return await this.newSessionFailureReports.onOldSession({ previous: session, current: session, replacement }, replacement.stopFailure);
    } catch (error: unknown) {
      const failure: NewSessionFailure = runtime.session !== session ? "onNewSession" : this.isCurrentActiveSession(session) ? "onOldSession" : "oldSessionClosed";
      return await this.newSessionFailureReports[failure]({ previous: session, current: runtime.session, replacement }, error instanceof Error ? error.message : String(error));
    } finally {
      replacement.release();
      if (this.sessionsBeingReplaced.get(session) === replacement && this.sessionsBeingReplaced.delete(session) && this.isCurrentActiveSession(session)) this.pumpInbox(session);
    }
  }

  /**
   * The seam (newSessionSeam.ts): the `/new` PI WEB started on this session is certain to switch,
   * and pi tears the session down next. It is stopped here as Stop stops it - the inbox and pi's
   * lanes emptied, the run's dialogs settled, its reply marked stopped by you, the run, a
   * compaction or a branch summary aborted - before pi's own abort, which then finds it idle. From
   * here the inbox hands it nothing, and the old id waits for the switch to end before it can open
   * again. Answers a cancel only when stopping failed: pi must not tear down a session PI WEB could
   * not stop. A switch PI WEB did not start passes untouched.
   */
  private async stopForNewSession(sessionId: string): Promise<{ cancel: true } | undefined> {
    const runtime = this.active.get(sessionId)?.runtime;
    const replacement = runtime === undefined ? undefined : this.pendingReplacements.get(runtime);
    if (runtime === undefined || replacement?.kind !== "new") return undefined;
    const session = runtime.session;
    replacement.release = this.markClosing(sessionId);
    this.sessionsBeingReplaced.set(session, replacement);
    try {
      replacement.returned.push(...await this.emptyQueues(session, stoppedEnding()));
      this.stopByReader(session);
      await this.endStoppedWork(session);
      this.publishActivity(session, "starting a new session", "opening");
      this.publishStatus(session);
      return undefined;
    } catch (error: unknown) {
      replacement.stopFailure = error instanceof Error ? error.message : String(error);
      return { cancel: true };
    }
  }

  private reportNewSessionStarted(previous: PiAgentSession, next: PiAgentSession): ClientCommandResult {
    this.events.publish(previous.sessionId, { type: "command.output", level: "success", message: NEW_SESSION_STARTED });
    this.publishActivity(next, "new session started", "idle");
    this.publishStatus(next);
    return { type: "done", message: NEW_SESSION_STARTED };
  }

  /** Nothing was stopped and nothing left the queue: the session carries on as it was. */
  private reportNewSessionCancelled(session: PiAgentSession, commandRow: string | undefined): ClientCommandResult {
    const message = "An extension cancelled /new.";
    this.events.publish(session.sessionId, { type: "command.output", level: "info", message });
    this.failCommandRow(session.sessionId, commandRow, message, []);
    return { type: "unsupported", message };
  }

  /**
   * A failed `/new`, said where its readers are. On the new session: its rebind failed after the
   * browsers moved there, and the `/new` stands as started. On the old session still open: nothing
   * was torn down. On the old session closed: pi tore it down before the failure, so it was closed
   * (`closeTornDownSession`) and opens again from its unchanged file; what reached its inbox during
   * the teardown is handed back with what the stop took. Where no session started, the device that
   * sent the `/new` gets the stopped queue back in its composer.
   */
  private readonly newSessionFailureReports: Readonly<Record<NewSessionFailure, (facts: { previous: PiAgentSession; current: PiAgentSession; replacement: PendingReplacement }, message: string) => Promise<ClientCommandResult>>> = {
    onNewSession: ({ current }, message) => {
      this.publishActivity(current, "new session failed", "error", message);
      this.events.publish(current.sessionId, { type: "session.error", message });
      this.publishStatus(current);
      return Promise.resolve({ type: "done", message: NEW_SESSION_STARTED });
    },
    onOldSession: ({ previous, replacement }, message) => {
      const result = this.reportNewSessionFailure(previous.sessionId, replacement, message);
      this.publishActivity(previous, "new session failed", "error", message);
      this.publishStatus(previous);
      return Promise.resolve(result);
    },
    oldSessionClosed: async ({ previous, replacement }, message) => {
      replacement.returned.push(...await this.emptyQueues(previous));
      return this.reportNewSessionFailure(previous.sessionId, replacement, message);
    },
  };

  private reportNewSessionFailure(sessionId: string, replacement: PendingReplacement, error: string): ClientCommandResult {
    const message = `Could not start a new session: ${error}`;
    this.events.publish(sessionId, { type: "command.output", level: "error", message });
    this.failCommandRow(sessionId, replacement.commandClientMessageId, message, replacement.returned);
    this.events.publish(sessionId, { type: "session.error", message: error });
    return { type: "unsupported", message };
  }

  /**
   * A `/new` that did not start a session: the row of the device that sent it reads failed, with
   * why, and that device gets back what the `/new` took from the queues.
   */
  private failCommandRow(sessionId: string, clientMessageId: string | undefined, message: string, returned: readonly QueuedSessionMessage[]): void {
    if (clientMessageId !== undefined) this.events.publish(sessionId, { type: "command.failed", clientMessageId, message, returned: [...returned] });
  }

  /**
   * Every replacement of a session in its runtime - fork, clone, `/new` - runs here: exclusive of
   * tree work on the session, and announced to the rebind hook. A fork or clone is refused while
   * the session works; a `/new` stops the work instead, and is refused only while another
   * replacement holds the session (sessionReplacement.ts). A replacement that throws after pi tore
   * the session down leaves the runtime holding a disposed session, to which a prompt is silently
   * lost; that runtime is closed, and the session opens again from its unchanged file. A refused
   * replacement never started, so it closes nothing: a second `/new` refused during the first one's
   * switch must not close the runtime the first is still switching.
   */
  private async runSessionReplacement<T>(session: PiAgentSession, replacement: PendingReplacement, operation: () => Promise<T>): Promise<T> {
    const runtime = this.activeRuntimeForSession(session);
    const whileWorking = REPLACEMENT_POLICIES[replacement.kind].whileWorking;
    const operationState = { started: false };
    try {
      return await this.runTreeExclusiveOperation(
        [{ sessionId: session.sessionId, session }],
        PiSessionService.replacementRefusalMessages[whileWorking],
        () => {
          operationState.started = true;
          if (runtime !== undefined) this.pendingReplacements.set(runtime, replacement);
          return operation();
        },
        this.replacementRefusals[whileWorking],
      );
    } catch (error: unknown) {
      if (operationState.started) await this.closeTornDownSession(session);
      throw error;
    } finally {
      if (runtime !== undefined && this.pendingReplacements.get(runtime) === replacement) this.pendingReplacements.delete(runtime);
    }
  }

  /**
   * Close a runtime left holding a session pi tore down. A session never written is written first,
   * so it stays listed and reopens from its file, as an empty session a `/new` replaced does (owner,
   * 2026-10-17). The close is not awaited: the runtime leaves the active map at once, and the
   * replacement answers without waiting for pi's dispose. The replacement still holds the old id,
   * so nothing reopens it before the file is there.
   */
  private async closeTornDownSession(session: PiAgentSession): Promise<void> {
    if (!this.tornDownSessions.has(session) || !this.isCurrentActiveSession(session)) return;
    await writeIfUnwritten(session).catch((error: unknown) => {
      console.warn(`[session ${session.sessionId}] keeping the torn-down empty session listed failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!this.isCurrentActiveSession(session)) return;
    this.clearSupersededSessionActivity(session);
    void this.closeActive(session.sessionId).catch((error: unknown) => {
      console.warn(`[session ${session.sessionId}] closing the runtime a failed replacement tore down failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /**
   * The rebind hook's step for a replacement that moved the runtime to another id: the old id keeps
   * no live record - activity, background watch, inbox bookkeeping, a queued reload - whichever
   * replacement it was. Then what the replacement's policy asks (sessionReplacement.ts): a `/new`
   * hands back what reached the old inbox during teardown with what its stop took, keeps an empty
   * old session listed, lets the old id reopen, and moves every browser showing the old session,
   * the device that sent it getting the queue back on the way. That frame goes out before the new
   * session's extensions bind, so a `session_start` dialog opens where the readers already are.
   */
  private async retireReplacedSession(runtime: PiSessionRuntime, previous: PiAgentSession, next: PiAgentSession): Promise<void> {
    const previousId = previous.sessionId;
    this.clearSupersededSessionActivity(previous);
    this.backgroundWorkWatcher.forget(previousId);
    this.watchBackgroundWork(next);
    this.forgetInboxState(previous);
    this.commandService.cancelQueuedReload(previousId);
    await this.forgetRunInFlight(previousId);
    const replacement = this.pendingReplacements.get(runtime);
    if (replacement === undefined) return;
    const policy = REPLACEMENT_POLICIES[replacement.kind];
    if (policy.whileWorking === "stops") replacement.returned.push(...await this.emptyQueues(previous));
    if (policy.keepsOldSessionListed) {
      await writeIfUnwritten(previous).catch((error: unknown) => {
        console.warn(`[session ${previousId}] keeping the replaced empty session listed failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    replacement.release();
    this.reportFact({ kind: "session.created", session: factScope(next.sessionId, next.sessionManager.getCwd()), reason: replacement.kind });
    if (policy.following === "everyViewer") {
      const session = freshClientSession(next, runtime.cwd);
      const startedBy = replacement.commandClientMessageId;
      this.events.publish(previousId, { type: "session.replaced", sessionId: previousId, session, returned: [...replacement.returned], ...(startedBy === undefined ? {} : { commandClientMessageId: startedBy }) });
      this.events.publishGlobal({ type: "session.created", session });
    }
  }

  /**
   * A changed-id fork can rebind its runtime after a heartbeat published the
   * prior identity as active. Clear every observable owner before forgetting
   * that identity's local activity record.
   */
  private clearSupersededSessionActivity(session: PiAgentSession): void {
    const sessionId = session.sessionId;
    if (this.activities.get(sessionId)?.phase === "active") {
      const at = new Date().toISOString();
      const stored = { phase: "idle" as const, label: "idle", at };
      this.activities.set(sessionId, stored);
      const activity = { sessionId, ...stored };
      this.events.publish(sessionId, { type: "activity.update", activity });
      this.events.publishGlobal({ type: "activity.update", activity });
    }
    this.workspaceActivity?.removeSession(sessionId, session.sessionManager.getCwd());
    this.activities.delete(sessionId);
    this.steps.delete(sessionId);
  }

  /**
   * Reload the session's extensions in place. What they left standing is cleared as the reload
   * starts, as pi's resetExtensionUI does, and again just before the new session_start, which
   * drops whatever the old extensions' shutdown handlers wrote.
   */
  private async reloadSessionRuntime(session: PiAgentSession): Promise<void> {
    if (this.hasActiveWork(session)) throw new Error("Stop current session activity before reloading");
    await this.runTreeExclusiveOperation(
      [{ sessionId: session.sessionId, session }],
      "Stop current session activity before reloading",
      async () => {
        this.publishActivity(session, "reloading resources", "opening");
        this.extensionStanding.get(session)?.clear();
        this.extensionOrigins.forget();
        const priorGeneration = this.notificationGenerationBySession.get(session);
        let candidateGeneration: SessionNotificationGeneration | undefined;
        try {
          await session.reload({
            beforeSessionStart: () => {
              session.extensionBus?.forget();
              this.declareBusChannels(session);
              this.extensionStanding.get(session)?.clear();
              if (priorGeneration === undefined) return;
              candidateGeneration = this.notificationStore.beginReplacement(priorGeneration, notificationIdentityForSession(session));
              this.notificationGenerationBySession.set(session, candidateGeneration);
              this.replaceSessionNotificationContext(session, candidateGeneration);
            },
          });
          applyProviderSafeToolSchemas(session);
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.commitReplacement(candidateGeneration));
          }
          this.publishActivity(session, "resources reloaded", "idle");
          this.publishStatus(session);
        } catch (error: unknown) {
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.abortReplacement(candidateGeneration, "candidate"));
            this.notificationGenerationBySession.set(session, candidateGeneration);
          }
          const message = error instanceof Error ? error.message : String(error);
          this.publishActivity(session, "reload failed", "error", message);
          this.events.publish(session.sessionId, { type: "session.error", message });
          this.publishStatus(session);
          throw error;
        }
      },
    );
  }

  async archive(ref: PiSessionRef): Promise<void> {
    const session = await this.getOrOpen(ref);
    if (this.hasActiveWork(session)) throw new Error("Stop current session activity before archiving");
    await this.runTreeExclusiveOperation(
      [{ sessionId: session.sessionId, session }],
      "Stop current session activity before archiving",
      async () => {
        const archiveInput = await this.archiveInputForSession(session);
        await this.closeActive(session.sessionId, { kind: "clear", reason: "archive" });
        await writeIfUnwritten(session);
        await this.archiveStoreArchiveMany([archiveInput]);
        await this.forgetUnreadSessions([archiveInput]);
      },
    );
  }

  async archiveMany(refs: readonly SessionBulkMutationRef[]): Promise<SessionBulkArchiveResponse> {
    const uniqueRefs = uniqueBulkSessionRefs(refs);
    const [archivedRecords, sessionContext] = await Promise.all([
      this.archiveStore.list(),
      this.bulkSessionRefContext(uniqueRefs),
    ]);
    const failures: SessionBulkFailure[] = [];
    const alreadyArchivedSessionIds: string[] = [];
    const unreadArchivedIdentities: { sessionId: string; cwd: string }[] = [];
    const planItems: BulkArchivePlanItem[] = [];

    for (const ref of uniqueRefs) {
      const archived = findArchivedRecordForBulkRef(archivedRecords, ref);
      if (archived !== undefined) {
        this.publishNotificationMutations(this.notificationStore.clearSession(archived.sessionId, "archive"));
        alreadyArchivedSessionIds.push(archived.sessionId);
        unreadArchivedIdentities.push(archived);
        continue;
      }

      const active = this.activeForRef(bulkRefToSessionRef(ref));
      const listed = findListedSessionForBulkRef(sessionContext, ref);
      const resolvedSessionId = active?.runtime.session.sessionId ?? listed?.id ?? ref.id;
      if (active !== undefined && this.hasActiveWork(active.runtime.session)) {
        failures.push({ sessionId: resolvedSessionId, error: "Stop current session activity before archiving" });
        continue;
      }

      try {
        if (listed !== undefined) {
          planItems.push({ input: archiveInputFromListEntry(listed) });
        } else if (active !== undefined) {
          planItems.push({ input: archiveInputFromActiveSession(active.runtime.session) });
        } else {
          failures.push({ sessionId: ref.id, error: "Session not found" });
        }
      } catch (error: unknown) {
        failures.push({ sessionId: resolvedSessionId, error: errorMessage(error) });
      }
    }

    const readyPlanItems: { input: ArchiveSessionInput; active?: ActiveSession<PiSessionRuntime> }[] = [];
    for (const item of planItems) {
      const held = this.folderHolds.refusal(item.input.cwd, item.input.path);
      if (held !== undefined) {
        failures.push({ sessionId: item.input.sessionId, error: held });
        continue;
      }
      const active = this.activeForRef({ id: item.input.sessionId, cwd: item.input.cwd });
      if (active !== undefined && this.hasActiveWork(active.runtime.session)) {
        failures.push({ sessionId: item.input.sessionId, error: "Stop current session activity before archiving" });
        continue;
      }
      if (await this.closedSessionHasWaiting(item.input.sessionId, item.input.cwd)) {
        failures.push({ sessionId: item.input.sessionId, error: WAITING_MESSAGES_BLOCK_ARCHIVE });
        continue;
      }
      readyPlanItems.push(active === undefined ? item : { ...item, active });
    }

    const readyInputs: ArchiveSessionInput[] = [];
    const archivedSessionIds = [...alreadyArchivedSessionIds];
    await this.runTreeExclusiveOperation(
      readyPlanItems.map(({ input, active }) => ({
        sessionId: input.sessionId,
        ...(active === undefined ? {} : { session: active.runtime.session, runtime: active.runtime }),
      })),
      "Stop current session activity before archiving",
      async () => {
        for (const item of readyPlanItems) {
          try {
            await this.closeActive(item.input.sessionId, { kind: "clear", reason: "archive" });
            if (item.active !== undefined) await writeIfUnwritten(item.active.runtime.session);
            readyInputs.push(item.input);
          } catch (error: unknown) {
            failures.push({ sessionId: item.input.sessionId, error: errorMessage(error) });
          }
        }

        try {
          const archived = await this.archiveStoreArchiveMany(readyInputs);
          archivedSessionIds.push(...archived.map((record) => record.sessionId));
          unreadArchivedIdentities.push(...archived);
        } catch (error: unknown) {
          for (const input of readyInputs) failures.push({ sessionId: input.sessionId, error: errorMessage(error) });
        }
      },
    );
    await this.forgetUnreadSessions(unreadArchivedIdentities);

    return {
      archived: true,
      archivedSessionIds: uniqueStrings(archivedSessionIds),
      failures,
      generatedAt: new Date().toISOString(),
    };
  }

  async archiveTree(ref: PiSessionRef): Promise<ClientArchiveSessionsResponse> {
    const session = await this.getOrOpen(ref);
    const catalog = await this.workspaceArchiveCandidates(session.sessionManager.getCwd());
    const root = findArchiveCandidateByIdOrPrefix(catalog, session.sessionId) ?? archiveCandidateFromActiveSession(session, false);
    const plan = planSessionArchiveTree(root, catalog);
    const busy = plan.targets.map((target) => target.activeSession).find((target) => target !== undefined && this.hasActiveWork(target));
    if (busy !== undefined) throw new Error(`Stop current session activity before archiving ${sessionDisplayName(busy)}`);

    for (const target of plan.unarchivedTargets) this.folderHolds.assertFree(target.cwd, target.path);
    const archiveInputs = plan.unarchivedTargets.map((target) => archiveInputFromCandidate(target));
    await this.runTreeExclusiveOperation(
      plan.unarchivedTargets.map((target) => ({
        sessionId: target.id,
        ...(target.activeSession === undefined ? {} : { session: target.activeSession }),
      })),
      `Stop current session activity before archiving ${sessionDisplayName(session)}`,
      async () => {
        for (const target of plan.targets) {
          if (target.archived) this.publishNotificationMutations(this.notificationStore.clearSession(target.id, "archive"));
        }
        for (const input of archiveInputs) await this.closeActive(input.sessionId, { kind: "clear", reason: "archive" });
        await this.archiveStoreArchiveMany(archiveInputs);
      },
    );
    await this.forgetUnreadSessions(plan.targets.map((target) => ({ sessionId: target.id, cwd: target.cwd })));

    return {
      archived: true,
      sessionIds: archiveInputs.map((input) => input.sessionId),
      archivedCount: archiveInputs.length,
      skippedAlreadyArchivedCount: plan.skippedAlreadyArchivedCount,
    };
  }

  async restore(ref: PiSessionRef): Promise<void> {
    const archived = await this.getArchived(ref);
    if (archived === undefined) throw new SessionNotFoundError({ archived: true });
    this.folderHolds.assertFree(archived.cwd, archived.archivePath);
    await this.closeActive(archived.sessionId, { kind: "clear", reason: "restore" });
    await this.archiveStore.restore(archived.sessionId);
    this.reportFact({ kind: "session.restored", session: factScope(archived.sessionId, archived.cwd) });
    await this.forgetUnreadSessions([archived]);
  }

  async deleteArchivedMany(refs: readonly SessionBulkMutationRef[]): Promise<SessionBulkDeleteArchivedResponse> {
    if (this.archiveStore.deleteArchived === undefined && this.archiveStore.deleteArchivedMany === undefined) throw new Error("Archive store does not support deletion");

    const uniqueRefs = uniqueBulkSessionRefs(refs);
    const archivedRecords = await this.archiveStore.list();
    const failures: SessionBulkFailure[] = [];
    const planItems: BulkDeletePlanItem[] = [];

    for (const ref of uniqueRefs) {
      const record = findArchivedRecordForBulkRef(archivedRecords, ref);
      if (record === undefined) {
        failures.push({ sessionId: ref.id, error: "Archived session not found" });
        continue;
      }

      const active = this.activeForRef({ id: record.sessionId, cwd: record.cwd });
      if (active !== undefined && this.hasActiveWork(active.runtime.session)) {
        failures.push({ sessionId: record.sessionId, error: "Stop current session activity before deleting archived session" });
        continue;
      }
      if (await this.closedSessionHasWaiting(record.sessionId, record.cwd)) {
        failures.push({ sessionId: record.sessionId, error: WAITING_MESSAGES_BLOCK_DELETE });
        continue;
      }
      planItems.push({ record });
    }

    const readyRecords: ArchivedSessionRecord[] = [];
    for (const item of planItems) {
      try {
        await this.closeActive(item.record.sessionId, { kind: "clear", reason: "delete" });
        readyRecords.push(item.record);
      } catch (error: unknown) {
        failures.push({ sessionId: item.record.sessionId, error: errorMessage(error) });
      }
    }

    let deletedSessionIds: string[] = [];
    try {
      deletedSessionIds = await this.archiveStoreDeleteArchivedMany(readyRecords);
    } catch (error: unknown) {
      for (const record of readyRecords) failures.push({ sessionId: record.sessionId, error: errorMessage(error) });
    }
    const deletedIdSet = new Set(deletedSessionIds);
    await this.forgetUnreadSessions(readyRecords.filter((record) => deletedIdSet.has(record.sessionId)));

    return {
      deleted: true,
      deletedSessionIds,
      failures,
      generatedAt: new Date().toISOString(),
    };
  }

  async reload(ref: PiSessionRef): Promise<void> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    if (this.hasActiveWork(session)) throw new Error("Stop current session activity before reloading");

    const reopenedSession = await this.runTreeExclusiveOperation(
      [{ sessionId: session.sessionId, session }],
      "Stop current session activity before reloading",
      async () => {
        const priorGeneration = this.notificationGenerationBySession.get(session);
        const { sessionId, cwd } = notificationIdentityForSession(session);
        let candidateGeneration: SessionNotificationGeneration | undefined;
        try {
          await this.closeActive(
            sessionId,
            priorGeneration === undefined ? CLEAR_RUNTIME_NOTIFICATIONS : DEFER_RUNTIME_NOTIFICATIONS,
          );
          candidateGeneration = priorGeneration === undefined
            ? undefined
            : this.notificationStore.beginReplacement(priorGeneration, { sessionId, cwd });
          const reopened = await this.getActive(ref, candidateGeneration === undefined ? {} : { notificationGeneration: candidateGeneration });
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.commitReplacement(candidateGeneration));
          }
          return reopened.runtime.session;
        } catch (error: unknown) {
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.abortReplacement(candidateGeneration));
          }
          throw error;
        }
      },
    );
    this.publishStatus(reopenedSession);
  }

  async detachParent(ref: PiSessionRef): Promise<void> {
    const session = await this.getOrOpen(ref);
    const sessionFile = session.sessionFile;
    if (sessionFile === undefined || sessionFile === "") throw new Error("Session is not persisted");
    await clearParentSession(sessionFile);
    // The header rewrite keeps the inode, and whenever it leaves the file's
    // size unchanged it is invisible to the gateway's summary memo, which
    // cannot detect such rewrites from identity + size alone and would keep
    // listing the old parent link until restart.
    this.sessionManager.invalidateSessionFile(sessionFile);
    clearParentSessionHeader(session.sessionManager);
    this.unregisterSubsession(session.sessionId);
    await this.forgetUnreadSessions([{ sessionId: session.sessionId, cwd: session.sessionManager.getCwd() }]);
  }

  async clearQueue(ref: PiSessionRef): Promise<ClientSessionStatus> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);
    await this.emptyQueues(session);
    this.publishStatus(session);
    return this.statusFromSession(session);
  }

  /** Take one message back in its turn, unnumbered and outside any device's order. */
  recallQueuedMessage(ref: PiSessionRef, target: { kind?: QueuedPromptKind; text: string; clientMessageId?: string }): Promise<{ recalled: boolean; status: ClientSessionStatus }> {
    return this.inArrivalOrder(ref.id, () => this.recallNow(ref, target));
  }

  /**
   * Take one message back, as a device's numbered take-back with its own identity
   * (docs/design/message-states.md, "Take-back answers"). The runtime has no such operation -
   * `clearQueue()` empties both lanes and hands them back - so `recallNow` takes the messages pi still
   * holds back into the inbox, each with its own identity and payload, and recalls the target from
   * there; the inbox hands the rest again (`recallFromRuntime`). A repeat of the take-back is answered
   * from the ledger and recalls nothing.
   */
  private takeBackInTurn(ref: PiSessionRef, target: { kind?: QueuedPromptKind; text: string; clientMessageId: string }, sequence: SequencedOperation, takeBackId: string): Promise<boolean> {
    return this.inArrivalOrder(ref.id, async () => {
      const numbered = this.numberedTurn(ref.id, sequence);
      const known = (await this.getArchived(ref) === undefined ? await this.unopenedAcceptanceTarget(ref) : undefined) ?? await this.openedAcceptanceTarget(ref);
      const verdict = numbered?.turn.decide(() => this.identityStandingIn(known.sessionId, takeBackId, known.committed));
      const repeat = verdict === "repeat" || this.ranBefore(known.sessionId, takeBackId);
      const recalled = repeat ? this.takenBackBefore(known.sessionId, target.clientMessageId) : await this.recallTakenBack(ref, known, target);
      if (!repeat) this.recordRan(known.sessionId, takeBackId);
      this.applied(ref.id, numbered, takeBackId, recalled ? "takenBack" : "tooLate");
      return recalled;
    });
  }

  /**
   * A take-back of a message to a session the daemon does not hold recalls it from the inbox without
   * opening the session (r157 review): the open hands the inbox to the agent first, so a take-back
   * that waited for it read "too late" for a message still waiting. The inbox is loaded from disk
   * first, as `acceptPrompt` loads it, and it serializes the recall against the handoff's take, so
   * whichever comes first wins. A message the inbox does not hold waiting is recalled as before.
   */
  private async recallTakenBack(ref: PiSessionRef, known: AcceptanceTarget, target: { kind?: QueuedPromptKind; text: string; clientMessageId: string }): Promise<boolean> {
    if (known.session === undefined) {
      await this.ownedQueue.open(known.sessionId, known.cwd);
      const entry = await this.ownedQueue.recall(known.sessionId, { clientMessageId: target.clientMessageId });
      if (entry !== undefined) {
        this.withdrawAccepted(known.sessionId, known.cwd, entry.clientMessageId);
        return true;
      }
    }
    return (await this.recallNow(ref, target)).recalled;
  }

  /**
   * A take-back's resend is answered from what became of its message - withdrawn means taken back -
   * and never recalls again: the recall matches the runtime's queue by text, so a second pass could
   * take a later message with the same words.
   */
  private takenBackBefore(sessionId: string, clientMessageId: string): boolean {
    return this.acceptanceLedger.outcomesFor(sessionId, [clientMessageId])[clientMessageId] === "withdrawn";
  }

  /**
   * A take-back of an identity the daemon holds no live row for - never seen, or lost to a
   * restart - writes a tombstone and counts as taken back: a send of it still on the wire is
   * answered withdrawn and never runs.
   */
  private async recallNow(ref: PiSessionRef, target: { kind?: QueuedPromptKind; text: string; clientMessageId?: string }): Promise<{ recalled: boolean; status: ClientSessionStatus }> {
    await this.assertWritable(ref);
    const session = await this.getOrOpen(ref);

    const owned = await this.ownedQueue.recall(session.sessionId, { ...(target.clientMessageId === undefined ? {} : { clientMessageId: target.clientMessageId }), ...(target.kind === undefined ? {} : { lane: target.kind }), text: target.text });
    if (owned !== undefined) {
      this.withdraw(session, owned.clientMessageId);
      this.publishStatus(session);
      return { recalled: true, status: this.statusFromSession(session) };
    }

    // Inside the session-entry mutation, because the queue is empty in the
    // middle of this: a prompt that arrives between the clear and the last
    // replay would either be pushed behind messages that were queued before it
    // or be dropped by the replay's own writes. Everything else that touches
    // session entries is serialized the same way.
    const recalled = await this.withQueueLock(session, () => this.recallFromRuntime(session, target));
    const removed = recalled.removed || (target.clientMessageId !== undefined && this.acceptanceLedger.tombstone(session.sessionId, target.clientMessageId));
    if (recalled.removed) this.withdraw(session, recalled.clientMessageId);
    else if (removed) this.withdraw(session, target.clientMessageId);
    this.publishStatus(session);
    this.pumpInbox(session);
    // Whether anything was actually taken back is the caller's business: the
    // agent can read a message between the click and this request, and a client
    // that assumes success would delete a bubble the conversation already
    // contains - the message would vanish from the transcript and reappear in
    // the composer, ready to be sent a second time.
    return { recalled: removed, status: this.statusFromSession(session) };
  }

  /**
   * Take one message out of what pi holds. Messages the agent loop has already taken are about
   * to be read and cannot be recalled. Once selected, recall by object: conversion can reject a
   * neighbor with the same text or restore a follow-up's original lane instead of its shown one.
   */
  private async recallFromRuntime(session: PiAgentSession, target: { kind?: QueuedPromptKind; text: string; clientMessageId?: string }): Promise<{ removed: boolean; clientMessageId?: string }> {
    const { loopHeld, waiting } = partitionLanes(session, this.sdkPromptQueue(session));
    const matchesTarget = (entry: LaneEntry): boolean => (target.kind === undefined || target.kind === entry.kind)
      && (target.clientMessageId === undefined ? entry.text === target.text : entry.clientMessageId === target.clientMessageId);
    const selected = waiting.find(matchesTarget);
    if (selected === undefined || loopHeld.some(matchesTarget)) return { removed: false };
    const recalled = await this.takeBackHeldMessages(session, selected.message);
    if (recalled === undefined) return { removed: false };
    const clientMessageId = publishedId(recalled.clientMessageId);
    return { removed: true, ...(clientMessageId === undefined ? {} : { clientMessageId }) };
  }

  /** Drop the correlation record of a message the agent has read or that was withdrawn, so the sender's bubble is not later re-stamped as still queued. */
  private forgetQueuedPromptClientId(sessionId: string, clientMessageId: string): void {
    const records = this.queuedPromptClientIds.get(sessionId);
    if (records === undefined) return;
    const index = records.findIndex((record) => record.clientMessageId === clientMessageId);
    if (index === -1) return;
    records.splice(index, 1);
    if (records.length === 0) this.queuedPromptClientIds.delete(sessionId);
    else this.queuedPromptClientIds.set(sessionId, records);
  }

  /**
   * Tell every device the reader took this message back.
   *
   * Without the frame, another browser's bubble waits on a transcript claim
   * that will never come - the daemon deleted the entry, so absence is all the
   * other device would ever see, and its row would sit at "Queued" forever.
   */
  /**
   * Empty the inbox and pi's lanes, withdrawing every message in them, and return what was
   * waiting so the caller can hand it back.
   *
   * Nothing is handed while it runs, and it waits for a steer batch already in flight, so no
   * message is between the inbox and pi's queue when it looks: one would otherwise land after
   * the clear and run as a message every device was told was withdrawn. A batch that met a
   * finished run puts its rest back into the inbox, so the inbox is cleared again after it. Consumed steers are settled first, so a message the agent
   * already read is never announced withdrawn. Stop and Clear are confirmed removals like a
   * recall and announce the same way: the pressing device cleans its rows from the answer,
   * every other device needs the frame. A returned command names its command row, as the queue
   * listing does, so the device that sent it for a plugin keeps it out of the reader's composer.
   */
  private async emptyQueues(session: PiAgentSession, cut?: Error): Promise<QueuedSessionMessage[]> {
    const sessionId = session.sessionId;
    const activeStop = this.compactionStops.get(session);
    if (activeStop !== undefined) await activeStop;
    const taken = await this.takeEverythingWaiting(session, cut);
    const discarded = taken.lanes.waiting.map((held) => returnedMessage(held, taken.lanes.records));
    for (const entry of taken.inbox) discarded.push({ kind: entry.lane, text: entry.text, ...(entry.clientMessageId === undefined ? {} : { clientMessageId: entry.clientMessageId }), imageCount: entry.images.length, ...(entry.command?.clientMessageId === undefined ? {} : { commandClientMessageId: entry.command.clientMessageId }) });
    for (const entry of discarded) this.withdraw(session, entry.clientMessageId);
    for (const entry of taken.inbox) this.answerReturnedCommand(sessionId, entry.command);
    return discarded;
  }

  /** The inbox and pi's lanes, emptied with nothing handed meanwhile; the inbox's entries oldest first. What became of them is the caller's to tell. */
  private async takeEverythingWaiting(session: PiAgentSession, cut?: Error): Promise<{ lanes: TakenFromLanes; inbox: OwnedQueueEntry[] }> {
    const sessionId = session.sessionId;
    this.emptying.add(sessionId);
    try {
      const inbox = await this.ownedQueue.clear(sessionId);
      await this.steerBatches.get(sessionId);
      const restoredMeanwhile = await this.ownedQueue.clear(sessionId);
      return { lanes: this.takeRuntimeLanes(session, cut), inbox: [...restoredMeanwhile, ...inbox] };
    } finally {
      this.emptying.delete(sessionId);
    }
  }

  /**
   * Empty pi's lanes and return what still waited there, with identities. Messages the agent
   * loop has already taken and will write are neither handed back nor withdrawn: the loop commits
   * them even when the run is aborted, so handing them back would have them read twice. Clearing
   * pi's copy of them is harmless, since the loop holds its own.
   *
   * With `cut`, the caller is ending the run, and `cut` is what the cut reply states. A loop that
   * holds messages while it prepares its next turn is cut there and never writes them, so the
   * reader's are returned as well, in front: they were queued first (owner report, 2026-12-22;
   * turnPreparation.ts). Whatever else the loop held goes back to the head of pi's steering lane
   * once the lane is emptied: PI WEB's notices, which the stop then writes, and another
   * extension's messages, which wait there as any of them does, for the next run to read first.
   */
  private takeRuntimeLanes(session: PiAgentSession, cut?: Error): TakenFromLanes {
    const sessionId = session.sessionId;
    const records = this.queuedPromptClientIds.get(sessionId) ?? [];
    const queue = this.sdkPromptQueue(session);
    const { loopHeld, waiting: pending } = partitionLanes(session, queue);
    const givenUp = cut === undefined ? undefined : this.cutLoopHeld(session, queue, loopHeld, cut);
    if (givenUp === undefined) this.settleLoopHeld(sessionId, loopHeld);
    const waiting = [...(givenUp?.entries ?? []), ...pending];
    for (const entry of waiting) this.settleHanded(sessionId, entry.clientMessageId);
    const snapshot = sdkQueueSnapshot(session.agent);
    this.notices.clearLanesKeepingNotices(session);
    if (givenUp !== undefined) returnToSteeringLane(session.agent, givenUp.others);
    queue.clearShown(snapshot);
    this.queuedPromptClientIds.delete(sessionId);
    this.releaseUnattributed(session);
    return { waiting, records };
  }

  /**
   * End the run inside its loop's preparation and take what the loop holds. Undefined, and
   * nothing is cut, when the loop is not preparing a turn, holds none of the reader's messages,
   * or holds less than this queue saw it take: then it writes what it took, as it always did, and
   * the caller settles those as read.
   *
   * The reader's Stop is recorded before the cut, and the abort starts with it. The rest of the
   * stop follows a few awaits later, and the cut reply, which the Stop settles on, can end before
   * that: pi must already know the run was asked to stop, or it goes on with what is queued.
   */
  private cutLoopHeld(session: PiAgentSession, queue: SdkPromptQueue, loopHeld: readonly LaneEntry[], ending: Error): CutBatch | undefined {
    const preparation = this.turnPreparation(session);
    const holding = preparation.holding;
    const users = holding.filter(isUserMessage);
    if (users.length === 0 || !loopHeld.every((entry) => holding.includes(entry.message))) return undefined;
    this.recordStopByReader(session);
    const given = preparation.cut(ending);
    if (given === undefined) return undefined;
    void session.abort().catch(() => undefined);
    const entries = users.map((message): LaneEntry => {
      const known = queue.held(message);
      return known === undefined ? { kind: "steer", text: sdkQueuedText(message), message } : sdkLaneEntry(known);
    });
    queue.release(users);
    return { entries, others: given.filter((message) => !isUserMessage(message)) };
  }

  /**
   * Settle messages the agent loop holds as read. Their queued objects keep their owners, so the
   * commit that follows is still stamped with its sender's id - at close too, where a stamp-only
   * listener stays attached through the abort that lets the loop commit them.
   */
  private settleLoopHeld(sessionId: string, loopHeld: readonly LaneEntry[]): void {
    for (const entry of loopHeld) this.settleSucceeded(sessionId, entry.clientMessageId);
  }

  /** A queued command handed back to the composer: its row leaves, as a returned message's row does. */
  private answerReturnedCommand(sessionId: string, command: QueuedCommand | undefined): void {
    if (command?.clientMessageId !== undefined) this.events.publish(sessionId, { type: "prompt.withdrawn", clientMessageId: command.clientMessageId });
  }

  private withdraw(session: PiAgentSession, candidate: string | undefined): void {
    this.withdrawAccepted(session.sessionId, session.sessionManager.getCwd(), candidate);
  }

  private withdrawAccepted(sessionId: string, cwd: string, candidate: string | undefined): void {
    const clientMessageId = publishedId(candidate);
    this.settleHanded(sessionId, candidate);
    if (clientMessageId === undefined) return;
    this.acceptanceLedger.settle(sessionId, clientMessageId, "withdrawn");
    this.events.publish(sessionId, { type: "prompt.withdrawn", clientMessageId });
    this.reportFact({ kind: "message.withdrawn", session: factScope(sessionId, cwd), clientMessageId });
  }

  async dismissWarning(ref: PiSessionRef, dismissId: string): Promise<ClientSessionStatus> {
    const session = await this.getOrOpen(ref);
    dismissSessionWarning(session, dismissId);
    this.publishStatus(session);
    return this.statusFromSession(session);
  }

  /**
   * Stop the current work and hand back anything that was waiting.
   *
   * Aborting has to empty the queue - those messages were written for a turn
   * that is being cancelled - but emptying it used to destroy them outright, so
   * pressing stop silently deleted work the user had already typed and could
   * not get back. The texts are returned instead, and the caller puts them in
   * the composer: same transition as a recall, different trigger.
   *
   * A session with no runtime has nothing to stop, which is an answer only when the session
   * exists: one no store holds answers `session-not-found`, so a Stop on a session deleted
   * elsewhere is not a quiet success (P2 slice b part 2, G5).
   */
  async abort(ref: PiSessionRef, seen?: StreamPosition): Promise<{ discarded: QueuedSessionMessage[]; stale?: true }> {
    const active = this.activeForRef(ref);
    if (active === undefined) {
      await this.locate(ref);
      return { discarded: [] };
    }
    const sessionId = active.runtime.session.sessionId;
    /** A Stop for work that has since ended stops nothing and returns nothing from the queues, which were filled for the turn after it. */
    if (stopVerdict(seen, this.events.currentEpoch(sessionId), this.workEndedAt.get(sessionId)) === "stale") return { discarded: [], stale: true };
    const discarded = await this.emptyQueues(active.runtime.session, stoppedEnding());
    this.stopByReader(active.runtime.session);
    try {
      await this.endStoppedWork(active.runtime.session);
      this.publishActivity(active.runtime.session, "stopped", "idle");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.publishActivity(active.runtime.session, "stop failed", "error", message);
      throw error;
    } finally {
      this.publishStatus(active.runtime.session);
    }
    return { discarded };
  }

  /**
   * Stop's first step once the queues are empty, for the reader's Stop and a `/new`. Run-scoped
   * dialogs settle now, at abort-request time: pi's agent loop waits for a parked `tool_call`
   * dialog handler before it can emit `agent_end`, so leaving settlement to the `agent_end`
   * observer would strand the dialog until its timeout. Settling before the runtime abort also
   * means a failing or hung abort cannot strand the parked waiter.
   */
  private stopByReader(session: PiAgentSession): void {
    this.abortRunScopedExtensionDialogs(session.sessionId);
    this.events.publish(session.sessionId, { type: "session.stopped", cause: "user" });
    const open = this.openRuns.get(session.sessionId);
    if (open !== undefined) open.cutByReader = true;
    if (session.isStreaming) this.recordStopByReader(session);
  }

  /** Stop's second step: the run, a compaction or a branch summary, and a handoff about to start a run, end. */
  private async endStoppedWork(session: PiAgentSession): Promise<void> {
    await this.abortSessionOperations(session);
    await this.stopHandoffInFlight(session);
    await this.notices.commit(session);
  }

  async stop(ref: PiSessionRef): Promise<void> {
    const active = this.activeForRef(ref);
    if (active !== undefined) {
      await this.closeActive(active.runtime.session.sessionId);
      return;
    }
    // A session whose open is parked (e.g. on a session_start dialog) is not
    // active yet; close it through the same path so stopping cannot block
    // behind the dialog timeout.
    const startup = this.startupSessionForRef(ref);
    if (startup !== undefined) {
      await this.closeActive(startup.sessionId);
      return;
    }
    await this.locate(ref);
    this.publishNotificationMutations(this.notificationStore.clearSessionIdentity(ref.id, canonicalizeStoredCwd(ref.cwd), "runtime-close"));
  }

  private async bulkSessionRefContext(refs: readonly SessionBulkMutationRef[]): Promise<BulkSessionRefContext> {
    const cwdSet = new Set<string>();
    for (const ref of refs) cwdSet.add(ref.cwd);
    return { sessionsByCwd: await this.listSessionsByCwd([...cwdSet]) };
  }

  private async listSessionsByCwd(cwds: readonly string[]): Promise<Map<string, PiSessionListEntry[]>> {
    const uniqueCwds = uniqueStrings(cwds);
    const entries = await Promise.all(uniqueCwds.map(async (cwd) => [cwd, await this.sessionManager.list(cwd)] as const));
    return new Map(entries);
  }

  /** Every archive goes through here, so the plugins hear each archived session once. */
  private async archiveStoreArchiveMany(inputs: readonly ArchiveSessionInput[]): Promise<ArchivedSessionRecord[]> {
    const records = await this.archiveRecords(inputs);
    for (const record of records) this.reportFact({ kind: "session.archived", session: factScope(record.sessionId, record.cwd) });
    return records;
  }

  private async archiveRecords(inputs: readonly ArchiveSessionInput[]): Promise<ArchivedSessionRecord[]> {
    if (inputs.length === 0) return [];
    if (this.archiveStore.archiveMany !== undefined) return this.archiveStore.archiveMany(inputs);
    const records: ArchivedSessionRecord[] = [];
    for (const input of inputs) records.push(await this.archiveStore.archive(input));
    return records;
  }

  /** Every deletion goes through here, so the plugins hear each deleted session once. */
  private async archiveStoreDeleteArchivedMany(records: readonly ArchivedSessionRecord[]): Promise<string[]> {
    const deleted = await this.deleteArchivedRecords(records.map((record) => record.sessionId));
    const deletedIds = new Set(deleted);
    for (const record of records) if (deletedIds.has(record.sessionId)) this.reportFact({ kind: "session.deleted", session: factScope(record.sessionId, record.cwd) });
    return deleted;
  }

  private async deleteArchivedRecords(sessionIds: readonly string[]): Promise<string[]> {
    if (sessionIds.length === 0) return [];
    if (this.archiveStore.deleteArchivedMany !== undefined) return this.archiveStore.deleteArchivedMany(sessionIds);
    if (this.archiveStore.deleteArchived === undefined) throw new Error("Archive store does not support deletion");
    for (const sessionId of sessionIds) await this.archiveStore.deleteArchived(sessionId);
    return [...sessionIds];
  }

  /** Tell the server plugins a fact this service just decided; they hear it later, and nothing here waits on them. */
  private reportFact(fact: SessionServerFact): void {
    this.serverFacts?.report(fact);
  }

  /** End a run this service saw open, once: the next `agent_start` is a new run. */
  private endRun(session: PiAgentSession, ending: RunEnding): void {
    if (!this.openRuns.delete(session.sessionId)) return;
    this.reportFact({ kind: "run.ended", session: factScope(session.sessionId, session.sessionManager.getCwd()), ...ending });
  }

  /** A run still open when its session closes, or the daemon shuts down, is cut off: stopped when the reader's Stop or `/new` cut it, interrupted otherwise. */
  private cutOpenRun(session: PiAgentSession): void {
    /** A run cut by its session closing ends with no frame of its own; a page behind the stream as it stands pressed Stop for that run. */
    if (this.openRuns.has(session.sessionId)) this.workEndedAt.set(session.sessionId, { seq: this.events.currentSeq(session.sessionId), epoch: this.events.currentEpoch(session.sessionId) });
    this.endRun(session, cutRunEnding(this.openRuns.get(session.sessionId)?.cutByReader === true));
  }

  private async cleanupPlan(request: NormalizedSessionCleanupRequest) {
    const [sessions, archivedRecords] = await Promise.all([this.sessionManager.listAll(), this.archiveStore.list()]);
    return planSessionCleanup({
      sessions,
      archivedRecords,
      activeSessions: this.cleanupActiveSessionStatuses(),
      thresholds: request.thresholds,
      ...(request.projectCwds === undefined ? {} : { projectCwds: request.projectCwds }),
      now: this.now(),
    });
  }

  /**
   * Sessions whose work should not be interrupted by a restart.
   *
   * Used by the shutdown drain, which is why it reports only genuinely active
   * work rather than every loaded session: a restart should wait for a running
   * turn, not for every session that happens to be open.
   */
  /**
   * Sessions with work in flight, with the cwd needed to reopen them.
   *
   * Used when a shutdown has to interrupt work: an id alone is not enough to
   * find the session again, and the record is written when the daemon is
   * already past its drain deadline.
   */
  /**
   * Write, into each session a previous daemon left mid-run, the row that says so
   * (`RUN_INTERRUPTED_CUSTOM_TYPE`). The caller runs this at start before anything opens a session
   * (the waiting inboxes are resumed after it): a runtime that had the file open would append its
   * next message beside the row, on another branch, and the row would never be drawn.
   *
   * Opening a transcript parses all of it, before the daemon listens, so a very large one is left
   * without the row; the list still marks it. A session whose last entry is already the row gets no
   * second one. The file's modified time is put back, so a restart does not move every interrupted
   * session to the top of the lists as "just now".
   */
  async recordRunsInterruptedByRestart(runs: readonly { sessionId: string; cwd: string }[]): Promise<string[]> {
    const written: string[] = [];
    for (const run of runs) {
      try {
        const file = await this.sessionManager.resolveSessionFile(run.cwd, run.sessionId);
        if (file === undefined) continue;
        const before = await stat(file.path);
        if (before.size > RUN_INTERRUPTED_ROW_MAX_FILE_BYTES) {
          console.warn(`[session ${run.sessionId}] a restart interrupted its run; its transcript is too large to open at start, so no row was written`);
          continue;
        }
        const manager = this.sessionManager.open(file.path);
        const last = manager.getBranch().at(-1);
        if (manager.appendCustomEntry === undefined || (isRecord(last) && last["type"] === "custom" && last["customType"] === RUN_INTERRUPTED_CUSTOM_TYPE)) continue;
        /** The record's own time is when the run began. When it stopped is not known; this start of the next daemon is the first moment it is known to have. */
        manager.appendCustomEntry(RUN_INTERRUPTED_CUSTOM_TYPE, { by: "restart", at: new Date(this.now()).toISOString() });
        await utimes(file.path, before.atime, before.mtime);
        written.push(run.sessionId);
      } catch (error: unknown) {
        console.warn(`[session ${run.sessionId}] could not record that a restart interrupted its run: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return written;
  }

  activeWorkSessions(): { sessionId: string; cwd: string }[] {
    return [...new Set(this.active.values())]
      .filter((active) => this.hasActiveWork(active.runtime.session))
      .map((active) => ({
        sessionId: active.runtime.session.sessionId,
        cwd: canonicalizeStoredCwd(active.runtime.session.sessionManager.getCwd()),
      }));
  }

  activeWorkSessionIds(): string[] {
    return [...new Set(this.active.values())]
      .filter((active) => this.hasActiveWork(active.runtime.session))
      .map((active) => active.runtime.session.sessionId);
  }

  /**
   * The sessions open, or opening, inside `folder`, each with what it is doing. A project rename
   * moves the folder only when none of them works, and closes the idle ones first: a runtime left
   * open would go on writing its file at the old path.
   */
  async sessionsInside(folder: string): Promise<SessionInsideFolder[]> {
    const inside = new Map<string, SessionInsideFolder>();
    for (const active of new Set(this.active.values())) {
      const session = active.runtime.session;
      if (!insideFolder(session.sessionManager.getCwd(), folder)) continue;
      inside.set(session.sessionId, { sessionId: session.sessionId, label: folderSessionLabel(session), activity: await this.folderActivity(session) });
    }
    const opening = [
      ...[...this.constructing.entries()].map(([sessionId, { cwd }]): [string, string] => [sessionId, cwd]),
      ...[...this.startupSessions.values()].map((session): [string, string] => [session.sessionId, session.sessionManager.getCwd()]),
      ...[...this.pendingSessionOpens.values()].map((pending): [string, string] => [pending.sessionId, pending.cwd]),
    ];
    for (const [sessionId, cwd] of opening) {
      if (inside.has(sessionId) || !insideFolder(cwd, folder)) continue;
      inside.set(sessionId, { sessionId, label: sessionId, activity: "opening" });
    }
    return [...inside.values()];
  }

  /**
   * Close every session open inside `folder` that is not working; a working one is left to its
   * caller's refusal. Each is looked at again just before it closes: a prompt that reached it since
   * the folder was looked at makes it working, and it stays open.
   */
  async closeIdleInside(folder: string): Promise<void> {
    for (const { sessionId, activity } of await this.sessionsInside(folder)) {
      if (activity !== "idle") continue;
      const session = this.active.get(sessionId)?.runtime.session;
      if (session !== undefined && this.hasActiveWork(session)) continue;
      await this.closeActive(sessionId, { kind: "clear", reason: "runtime-close" });
    }
  }

  /** The session files open, or opening, outside `folder`: they are being written, so a rename leaves their headers alone. */
  sessionFilesOpenOutside(folder: string): Set<string> {
    return new Set(this.openSessionFiles().flatMap(({ cwd, file }) => insideFolder(cwd, folder) ? [] : [file]));
  }

  /** Every session file open, or opening, wherever its session runs. */
  sessionFilesOpen(): Set<string> {
    return new Set(this.openSessionFiles().map(({ file }) => file));
  }

  private openSessionFiles(): { cwd: string; file: string }[] {
    const sessions = [...[...new Set(this.active.values())].map((active) => active.runtime.session), ...this.startupSessions.values()];
    const open = [
      ...sessions.map((session) => ({ cwd: session.sessionManager.getCwd(), file: session.sessionFile })),
      ...this.constructing.values(),
    ];
    return open.flatMap(({ cwd, file }) => file === undefined ? [] : [{ cwd, file }]);
  }

  /**
   * Carry what this service keeps per session to the folder each now runs in: unread rows, which
   * browsers hold by session and folder, and the inbox, whose file names the folder a restart
   * reopens the session in. Each move applies only while it still names `from`.
   */
  async relocateSessions(moves: readonly { sessionId: string; from: string; to: string }[]): Promise<void> {
    const mutations: SessionUnreadMutation[] = [];
    for (const move of moves) {
      mutations.push(...this.unreadStore.moveSession(move.sessionId, canonicalizeStoredCwd(move.from), canonicalizeStoredCwd(move.to)));
      await this.ownedQueue.relocate(move.sessionId, move.from, move.to);
    }
    await this.publishUnreadMutations(mutations);
  }

  /** Forget listing summaries of files a rename moved or rewrote. */
  forgetSessionFiles(files: readonly string[]): void {
    for (const file of files) this.sessionManager.invalidateSessionFile(file);
  }

  private async folderActivity(session: PiAgentSession): Promise<SessionInsideFolderActivity> {
    if (this.hasActiveWork(session)) return "working";
    const background = await countBackgroundRuns({
      sessionId: session.sessionId,
      cwd: session.sessionManager.getCwd(),
      sessionFile: session.sessionManager.getSessionFile(),
      parentActive: session.isStreaming,
      workingSubsessionCount: this.workingSubsessionIds(session.sessionId).length,
    }, { pluginBackgroundWork: this.pluginBackgroundWork }).catch(() => undefined);
    if (background === undefined) return "unchecked";
    return background > 0 || busyStates(session.extensionBus?.declaredStates()).length > 0 ? "background" : "idle";
  }

  private cleanupActiveSessionStatuses(): { sessionId: string; hasActiveWork: boolean }[] {
    return [...new Set(this.active.values())].map((active) => ({
      sessionId: active.runtime.session.sessionId,
      hasActiveWork: this.hasActiveWork(active.runtime.session),
    }));
  }

  private activeSessionHasWork(sessionId: string): boolean {
    const active = this.active.get(sessionId);
    return active !== undefined && this.hasActiveWork(active.runtime.session);
  }

  /**
   * Messages waiting for a session that is not open keep it from being archived or deleted, as
   * they keep an open one: archived, they would wait for a read-only session; deleted, they would
   * never be delivered nor handed back. Opening the session delivers them.
   */
  private async closedSessionHasWaiting(sessionId: string, cwd: string): Promise<boolean> {
    return this.active.get(sessionId) === undefined && await this.ownedQueue.hasWaiting(sessionId, cwd);
  }

  private reconcilableSessionIds(cwd: string, listedSessionIds: string[], archivedById: Map<string, ArchivedSessionRecord>): string[] {
    const sessionIds = new Set(listedSessionIds);
    for (const active of new Set(this.active.values())) {
      const session = active.runtime.session;
      if (session.sessionManager.getCwd() === cwd && !archivedById.has(session.sessionId)) sessionIds.add(session.sessionId);
    }
    return [...sessionIds];
  }

  private async archiveInputForSession(session: PiAgentSession): Promise<ArchiveSessionInput> {
    const cwd = session.sessionManager.getCwd();
    const sessionFile = session.sessionFile;
    if (sessionFile === undefined || sessionFile === "") throw new Error("Session is not persisted");
    const listed = (await this.sessionManager.list(cwd)).find((candidate) => candidate.id === session.sessionId);
    if (listed !== undefined) return archiveInputFromListEntry(listed);
    return archiveInputFromActiveSession(session);
  }

  private async workspaceArchiveCandidates(cwd: string): Promise<WorkspaceArchiveCandidate[]> {
    const [sessions, archivedRecords] = await Promise.all([this.sessionManager.list(cwd), this.archiveStore.list()]);
    const candidates = new Map<string, WorkspaceArchiveCandidate>();
    const archivedById = new Map<string, ArchivedSessionRecord>();

    for (const record of archivedRecords) {
      if (record.cwd === cwd) archivedById.set(record.sessionId, record);
    }

    for (const session of sessions) {
      const archived = archivedById.get(session.id);
      if (archived === undefined) candidates.set(session.id, archiveCandidateFromListEntry(session));
      else {
        const candidate = archiveCandidateFromArchivedRecord(archived, session);
        if (candidate !== undefined) candidates.set(candidate.id, candidate);
      }
    }

    for (const record of archivedById.values()) {
      if (candidates.has(record.sessionId)) continue;
      const candidate = archiveCandidateFromArchivedRecord(record, undefined);
      if (candidate !== undefined) candidates.set(candidate.id, candidate);
    }

    for (const active of new Set(this.active.values())) {
      const session = active.runtime.session;
      if (session.sessionManager.getCwd() !== cwd || archivedById.has(session.sessionId)) continue;
      const existing = candidates.get(session.sessionId);
      candidates.set(session.sessionId, { ...(existing ?? archiveCandidateFromActiveSession(session, false)), activeSession: session });
    }

    return [...candidates.values()];
  }

  private async listSessionNames(cwd: string): Promise<string[]> {
    const [sessions, archivedRecords] = await Promise.all([this.sessionManager.list(cwd), this.archiveStore.list()]);
    const names = new Set<string>();
    for (const session of sessions) addSessionName(names, session.name);
    for (const record of archivedRecords) {
      if (record.cwd === cwd) addSessionName(names, record.name);
    }
    for (const active of new Set(this.active.values())) {
      const session = active.runtime.session;
      if (session.sessionManager.getCwd() === cwd) addSessionName(names, session.sessionName);
    }
    return [...names];
  }

  private async closeActive(sessionId: string, notificationPolicy: NotificationClosePolicy = CLEAR_RUNTIME_NOTIFICATIONS): Promise<void> {
    // A session whose open is parked on a `session_start` dialog holds its
    // pending open until the dialog settles; settle it first so closing cannot
    // block behind the dialog timeout (which `0` makes infinite).
    if (this.startupSessions.has(sessionId)) this.endSessionExtensionDialogs(sessionId);
    const pendingOpens = this.pendingSessionOpenPromises(sessionId);
    const closed = this.markClosing(sessionId);
    try {
      await this.closeActiveRuntime(sessionId, notificationPolicy, pendingOpens);
    } finally {
      await this.forgetRunInFlight(sessionId);
      closed();
    }
  }

  /**
   * Hold back any reopen of this session id until its close finishes. Everything the inbox keeps
   * per session - lane accounting, handoff watchers, commit expectations, the queue's memory - is
   * keyed by session id, and a runtime reopened while the old one aborts would share it: the old
   * close would forget the new runtime's state, or leave its own stale state for the new one.
   * Opens already pending when the close began are awaited by the close, not held back.
   */
  private markClosing(sessionId: string): () => void {
    let finish = (): void => undefined;
    const closing = new Promise<void>((resolve) => { finish = resolve; });
    const earlier = this.closingSessions.get(sessionId);
    const pending = earlier === undefined ? closing : Promise.all([earlier, closing]).then(() => undefined);
    this.closingSessions.set(sessionId, pending);
    const release = (): void => {
      clearTimeout(ceiling);
      finish();
      if (this.closingSessions.get(sessionId) === pending) this.closingSessions.delete(sessionId);
    };
    const ceiling = setTimeout(release, CLOSE_LOCK_MAX_MS);
    return release;
  }

  private async closeActiveRuntime(sessionId: string, notificationPolicy: NotificationClosePolicy, pendingOpens: readonly Promise<unknown>[]): Promise<void> {
    if (pendingOpens.length > 0) await Promise.allSettled(pendingOpens);
    const active = this.active.get(sessionId);
    if (notificationPolicy.kind === "clear") {
      const generation = active === undefined ? undefined : this.notificationGenerationBySession.get(active.runtime.session);
      const mutations = generation === undefined
        ? this.notificationStore.clearSession(sessionId, notificationPolicy.reason)
        : this.notificationStore.clearGeneration(generation, notificationPolicy.reason);
      this.publishNotificationMutations(mutations);
    }
    if (!active) return;
    this.closeRetryRecovery(active.runtime.session);
    this.forgetUnreadActivity(active.runtime.session);
    this.extensionStanding.get(active.runtime.session)?.clear();
    // Open dialogs share that stance, but their extension waiters are parked
    // Promises inside the dying runtime: settle them rather than dropping them.
    this.endSessionExtensionDialogs(sessionId);
    this.active.delete(sessionId);
    this.backgroundWorkWatcher.forget(sessionId);
    this.releaseWorkspaceWatch(active.runtime.session);
    this.activities.delete(sessionId);
    this.steps.delete(sessionId);
    this.workspaceActivity?.removeSession(sessionId, active.runtime.session.sessionManager.getCwd());
    this.clearAuthLossWarningsForSession(sessionId);
    await this.keepWhatThePiHolds(active.runtime.session);
    this.forgetInboxState(active.runtime.session);
    // A reload queued against a session that is going away has nothing left to
    // reload; saying so beats leaving the person waiting for it.
    this.commandService.cancelQueuedReload(sessionId);
    // Disarm subsession notification before teardown so the abort below cannot
    // emit a "stopped working" event that notifies the parent (e.g. on archive).
    // The parent/children link is kept so the parent can still see the child.
    if (this.subsessionLinkForActiveChild(active.runtime.session) !== undefined) this.subsessionNotifyArmed.delete(sessionId);
    const closingSnapshot = sdkQueueSnapshot(active.runtime.session.agent);
    this.notices.clearLanesKeepingNotices(active.runtime.session);
    this.sdkPromptQueues.get(active.runtime.session)?.clearShown(closingSnapshot);
    active.unsubscribe();
    active.runtime.setRebindSession(undefined);
    try {
      this.events.publish(sessionId, { type: "session.stopped", cause: "closed" });
      await this.abortStampingCommits(active.runtime.session);
      await this.notices.commit(active.runtime.session);
    } finally {
      if (!this.tornDownSessions.has(active.runtime.session)) await active.runtime.dispose();
    }
  }

  /**
   * Before a runtime goes away: let the handoff in flight finish (a message it no longer may
   * hand goes back to the inbox, see `servesSessionId`), then take back what pi holds
   * unread into the inbox file, where the next runtime - or the next daemon - hands it again.
   * Steers the agent loop already holds stay; the abort lets the loop commit them.
   *
   * A handoff that does not settle within the bound (an idle batch whose oldest message is in a
   * long pre-prompt compaction) does not delay the take-back: the close empties pi's lanes next,
   * and a take-back after that would read the messages missing from them as read (review of the
   * idle batch, B33).
   */
  private async keepWhatThePiHolds(session: PiAgentSession): Promise<void> {
    try {
      const outcome = await withinHandoffBound((async () => {
        await this.handoffChains.get(session.sessionId);
        await this.takeBackHeldMessages(session);
      })());
      if (outcome === "timed out") {
        console.warn(`[inbox] ${session.sessionId}: a handoff did not settle within ${String(TEARDOWN_TAKE_BACK_MS)} ms; taking back what pi holds without it`);
        await this.takeBackHeldMessages(session);
      }
    } catch (error: unknown) {
      console.warn(`[inbox] ${session.sessionId}: keeping pi's unread messages failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * A Stop while a direct handoff is before its run - a pre-prompt compaction, extension input
   * handlers, image preparation - aborts nothing the SDK then starts: the message has left the
   * inbox and is in no lane, and the run it starts after the abort would ignore the Stop. Wait,
   * bounded, for that handoff to land (the chain ends at the message's commit), and stop the run.
   * Not for a slash command: its handler may wait on anything, and Stop does not wait for it, as
   * it does not inside a steer batch.
   */
  private async stopHandoffInFlight(session: PiAgentSession): Promise<void> {
    if (!this.handing.has(session.sessionId) || this.handingCommands.has(session.sessionId)) return;
    const outcome = await withinHandoffBound(this.handoffChains.get(session.sessionId) ?? Promise.resolve());
    if (outcome !== "done" || !session.isStreaming) return;
    this.recordStopByReader(session);
    await this.abortSessionOperations(session);
  }

  /**
   * Per-session inbox state. Safe to drop at close: no runtime can reopen the id until the close ends.
   * A run still open here is cut off with its session: stopped when the reader's Stop or `/new` cut
   * it, interrupted otherwise.
   */
  private forgetInboxState(session: PiAgentSession): void {
    const sessionId = session.sessionId;
    this.cutOpenRun(session);
    this.directCommitWatchers.delete(sessionId);
    this.runStartWatchers.delete(sessionId);
  }

  /**
   * Abort a runtime whose main listener is already gone, still stamping the commits the abort
   * lets its loop make (steers it had drained), then forget what this runtime's queue tracked -
   * and only that: a runtime reopened under the same session id meanwhile has its own.
   */
  private async abortStampingCommits(session: PiAgentSession): Promise<void> {
    const queue = this.sdkPromptQueue(session);
    const stampOnly = session.subscribe((event) => { this.stampCommittedUserMessage(session, event); });
    try {
      await this.abortSessionOperations(session);
    } finally {
      stampOnly();
      queue.forget();
    }
  }

  private async abortSessionOperations(session: PiAgentSession): Promise<void> {
    let branchSummaryAbortFailed = false;
    let branchSummaryAbortError: unknown;
    try {
      session.abortBranchSummary?.();
    } catch (error: unknown) {
      branchSummaryAbortFailed = true;
      branchSummaryAbortError = error;
    }

    try {
      await session.abort();
    } catch (abortError: unknown) {
      if (branchSummaryAbortFailed) {
        throw new AggregateError([branchSummaryAbortError, abortError], "Failed to abort session operations", { cause: abortError });
      }
      throw abortError;
    }
    if (branchSummaryAbortFailed) throw branchSummaryAbortError;
  }

  private async assertWritable(ref: PiSessionRef): Promise<void> {
    if (await this.getArchived(ref) !== undefined) throw new Error(ARCHIVED_READ_ONLY);
  }

  private async getOrOpen(ref: PiSessionRef): Promise<PiAgentSession> {
    return (await this.getActive(ref)).runtime.session;
  }

  private async getActive(ref: PiSessionRef, options: Pick<CreateSessionRuntimeOptions, "notificationGeneration"> = {}): Promise<ActiveSession<PiSessionRuntime>> {
    const active = this.activeForRef(ref);
    if (active !== undefined) return active;

    const archived = await this.getArchived(ref);
    if (archived?.archivePath !== undefined) {
      const { archivePath } = archived;
      return this.openExistingSession(
        archived.sessionId,
        archived.cwd,
        () => this.sessionManager.open(archivePath),
        { notifications: "disabled" },
      );
    }

    // Resolve the session file directly by id: opening one known session must
    // not depend on — or wait behind — a full transcript listing of its whole
    // workspace. `getActive` routes prompt/shell/runCommand, so coupling it to
    // the listing would let an in-flight listing serialize unrelated sends.
    const match = await this.sessionManager.resolveSessionFile(ref.cwd, ref.id);
    if (!match) throw new SessionNotFoundError();
    return this.openExistingSession(match.id, match.cwd, () => this.sessionManager.open(match.path), options);
  }

  private openExistingSession(
    sessionId: string,
    cwd: string,
    openSessionManager: () => PiSessionManager,
    options: Pick<CreateSessionRuntimeOptions, "notificationGeneration" | "notifications"> = {},
  ): Promise<ActiveSession<PiSessionRuntime>> {
    const active = this.activeForRef({ id: sessionId, cwd });
    if (active !== undefined) return Promise.resolve(active);

    const key = JSON.stringify([canonicalizeStoredCwd(cwd), sessionId]);
    const existing = this.pendingSessionOpens.get(key);
    if (existing !== undefined) return existing.promise;

    const closing = this.closingSessions.get(sessionId);
    const pending: PendingSessionOpen = {
      sessionId,
      cwd: canonicalizeStoredCwd(cwd),
      promise: closing === undefined
        ? this.createUnlocked(openSessionManager(), cwd, options)
        : closing.then(() => this.createUnlocked(openSessionManager(), cwd, options)),
    };
    pending.promise = pending.promise.finally(() => {
      if (this.pendingSessionOpens.get(key) === pending) this.pendingSessionOpens.delete(key);
    });
    this.pendingSessionOpens.set(key, pending);
    return pending.promise;
  }

  private pendingSessionOpenPromises(sessionId?: string): Promise<ActiveSession<PiSessionRuntime>>[] {
    return [...this.pendingSessionOpens.values()]
      .filter((pending) => sessionId === undefined || pending.sessionId === sessionId)
      .map((pending) => pending.promise);
  }

  private async getArchived(ref: PiSessionRef): Promise<ArchivedSessionRecord | undefined> {
    const archived = await this.archiveStore.get(ref.id);
    if (archived === undefined) return undefined;
    if (archived.cwd !== ref.cwd) return undefined;
    return archived;
  }

  private isCurrentActiveSession(session: PiAgentSession): boolean {
    return this.active.get(session.sessionId)?.runtime.session === session;
  }

  /**
   * The command service tracks sessions by id alone; its callbacks only ever
   * run against a session the caller just resolved as active, so the cwd
   * needed for a full ref comes from that active runtime.
   */
  private activeSessionRef(sessionId: string): PiSessionRef {
    const active = this.active.get(sessionId);
    if (active === undefined) throw new SessionNotFoundError();
    return { id: sessionId, cwd: active.runtime.cwd };
  }

  /**
   * Debug-only capture of the exact model surface an active session was
   * constructed with (match-tui-prompt 4.1). Returns undefined when the
   * session is not active or its runtime does not carry the capture (light
   * test runtimes) — absence is "unavailable", never an empty claim.
   */
  captureModelSurface(sessionId: string): { systemPrompt: string; tools: readonly { name: string; description: string }[] } | undefined {
    const active = this.active.get(sessionId);
    if (active === undefined) return undefined;
    const session = active.runtime.session;
    if (session.captureModelSurface === undefined) return undefined;
    return session.captureModelSurface();
  }

  /**
   * The active runtime serving this session. Only one that still holds it: pi installs a
   * replacement's new session in the runtime before the rebind hook moves the map's key, and a
   * request for the old id meanwhile reached the new session (review of /new, F1). It waits for
   * the replacement instead (`openExistingSession`, the replacement's closing hold).
   */
  private activeForRef(ref: PiSessionRef): ActiveSession<PiSessionRuntime> | undefined {
    const sessionId = ref.id;
    const exact = this.active.get(sessionId);
    if (exact !== undefined && servesActiveKey(exact, sessionId) && refMatchesActiveSession(ref, exact)) return exact;
    for (const [candidateId, active] of this.active.entries()) {
      if (candidateId.startsWith(sessionId) && servesActiveKey(active, candidateId) && refMatchesActiveSession(ref, active)) return active;
    }
    return undefined;
  }

  private startupSessionForRef(ref: PiSessionRef): PiAgentSession | undefined {
    const sessionId = ref.id;
    const exact = this.startupSessions.get(sessionId);
    if (exact !== undefined && refMatchesStartupSession(ref, exact)) return exact;
    for (const [candidateId, session] of this.startupSessions.entries()) {
      if (candidateId.startsWith(sessionId) && refMatchesStartupSession(ref, session)) return session;
    }
    return undefined;
  }

  /**
   * The session to serve a read-only status or a dialog close for, while it
   * can still be found: active first, then still starting up, and only then
   * the on-demand open path (which a stale close on an idle session needs for
   * its status projection).
   */
  private async sessionForStatusOrDialogClose(ref: PiSessionRef): Promise<PiAgentSession> {
    const reachable = this.activeForRef(ref)?.runtime.session ?? this.startupSessionForRef(ref);
    if (reachable !== undefined) return reachable;
    return this.getOrOpen(ref);
  }

  /**
   * Construct a session while telling waiting browsers which phase of startup
   * they are waiting on. The reporting wraps the *whole* construction rather
   * than the inner bookkeeping `try`, because the runtime construction that runs
   * first is both the slowest phase and one that can fail on its own; a clear
   * that only ran for the later phases would leave a stale label behind.
   */
  private async create(
    sessionManager: PiSessionManager,
    cwd: string,
    options: CreateSessionRuntimeOptions = {},
  ): Promise<ActiveSession<PiSessionRuntime>> {
    const closing = this.closingSessions.get(sessionManager.getSessionId());
    if (closing !== undefined) await closing;
    return this.createUnlocked(sessionManager, cwd, options);
  }

  /**
   * Create a runtime without consulting the closing lock. An open waits only for the close it
   * saw when it was requested: re-reading the lock later could find it combined with a newer
   * close that is itself waiting for this open, and neither would ever finish.
   */
  private async createUnlocked(
    sessionManager: PiSessionManager,
    cwd: string,
    options: CreateSessionRuntimeOptions = {},
  ): Promise<ActiveSession<PiSessionRuntime>> {
    const file = sessionManager.getSessionFile();
    this.folderHolds.assertFree(cwd, file);
    const sessionId = sessionManager.getSessionId();
    const constructing = { cwd, file };
    this.constructing.set(sessionId, constructing);
    const startup = this.startupProgress(sessionManager, options.startupIntent ?? "open", options.startupToken);
    try {
      return await this.createSessionRuntime(sessionManager, cwd, options, startup);
    } finally {
      if (this.constructing.get(sessionId) === constructing) this.constructing.delete(sessionId);
      startup.end();
    }
  }

  private async createSessionRuntime(
    sessionManager: PiSessionManager,
    cwd: string,
    options: CreateSessionRuntimeOptions,
    startup: SessionStartupProgressReporter,
  ): Promise<ActiveSession<PiSessionRuntime>> {
    startup.report(STARTUP_PHASE_RUNTIME);
    let runtime: PiSessionRuntime;
    try {
      runtime = await this.createAgentRuntime(this.createRuntime, {
        cwd,
        agentDir: this.agentDir,
        sessionManager,
        ...(options.initialModel === undefined ? {} : { initialModel: options.initialModel }),
        ...(options.initialThinkingLevel === undefined ? {} : { initialThinkingLevel: options.initialThinkingLevel }),
      });
    } catch (error) {
      throw folderRefusalOf(error, cwd);
    }
    const active: ActiveSession<PiSessionRuntime> = { runtime, unsubscribe: noop };
    if (options.notifications === "disabled") this.archivedRuntimes.add(runtime.session);
    let boundSession = runtime.session;
    let notificationGeneration = options.notificationGeneration;
    let notificationOwnership: "disabled" | "external" | "registered" | "replacement" = options.notifications === "disabled"
      ? "disabled"
      : notificationGeneration === undefined
        ? "registered"
        : "external";

    if (notificationOwnership === "registered") {
      const notificationIdentity = notificationIdentityForSession(runtime.session);
      const existingCandidate = this.notificationStore.beginReplacementForSession(
        notificationIdentity.sessionId,
        notificationIdentity.cwd,
      );
      if (existingCandidate !== undefined) {
        notificationGeneration = existingCandidate;
        notificationOwnership = "replacement";
      } else {
        const registration = this.notificationStore.registerSession(
          notificationIdentity.sessionId,
          notificationIdentity.cwd,
        );
        notificationGeneration = registration.generation;
        this.publishNotificationMutations(registration.mutations);
      }
    }
    if (notificationGeneration !== undefined) this.notificationGenerationBySession.set(runtime.session, notificationGeneration);

    try {
      if (options.creationProvenance === "tracked-subsession") {
        await this.publishUnreadMutations(this.unreadStore.excludeSession(
          runtime.session.sessionId,
          canonicalizeStoredCwd(runtime.session.sessionManager.getCwd()),
        ));
      } else {
        await this.recoverSubsessionTrackingForOpenedSession(runtime.session);
      }
      startup.report(STARTUP_PHASE_EXTENSIONS);
      await this.bindSessionExtensions(runtime.session, notificationGeneration);
      await this.bindRuntime(active);
      runtime.setBeforeSessionInvalidate(() => { this.tornDownSessions.add(runtime.session); });
      runtime.setRebindSession(async (session) => {
        const priorGeneration = notificationGeneration;
        let candidateGeneration: SessionNotificationGeneration | undefined;
        try {
          await this.prepareUnreadRuntimeRebind(boundSession, session);
          await this.recoverSubsessionTrackingForOpenedSession(session);
          if (priorGeneration !== undefined) {
            candidateGeneration = this.notificationStore.beginReplacement(priorGeneration, notificationIdentityForSession(session));
            this.notificationGenerationBySession.set(session, candidateGeneration);
          }
          this.releaseWorkspaceWatch(boundSession);
          if (this.archivedRuntimes.has(boundSession)) this.archivedRuntimes.add(session);
          await this.bindRuntime(active, session);
          this.holdWorkspaceWatch(session);
          // The runtime being replaced parked every dialog the store still
          // holds for this session; settle those waits before the new
          // runtime's extensions can open fresh dialogs under the same id.
          this.endSessionExtensionDialogs(boundSession.sessionId);
          this.extensionStanding.get(boundSession)?.clear();
          if (boundSession.sessionId !== session.sessionId) await this.retireReplacedSession(runtime, boundSession, session);
          boundSession = session;
          await this.bindSessionExtensions(session, candidateGeneration);
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.commitReplacement(candidateGeneration));
            notificationGeneration = candidateGeneration;
          }
        } catch (error: unknown) {
          if (candidateGeneration !== undefined) {
            this.publishNotificationMutations(this.notificationStore.abortReplacement(candidateGeneration, "candidate"));
            notificationGeneration = candidateGeneration;
            this.notificationGenerationBySession.set(session, candidateGeneration);
          }
          throw error;
        }
      });
      this.active.set(runtime.session.sessionId, active);
      this.watchBackgroundWork(runtime.session);
      this.holdWorkspaceWatch(runtime.session);
      this.recountBackgroundRuns();
      if (notificationOwnership === "replacement" && notificationGeneration !== undefined) {
        this.publishNotificationMutations(this.notificationStore.commitReplacement(notificationGeneration));
        notificationOwnership = "external";
      }
      this.publishStatus(runtime.session);
      return active;
    } catch (error: unknown) {
      if (notificationGeneration !== undefined) {
        if (notificationOwnership === "registered") {
          this.publishNotificationMutations(this.notificationStore.clearSession(runtime.session.sessionId, "initialization-failed"));
        } else if (notificationOwnership === "replacement") {
          this.publishNotificationMutations(this.notificationStore.abortReplacement(notificationGeneration));
        }
      }
      active.unsubscribe();
      this.forgetUnreadActivity(boundSession);
      // A session_start dialog may already be parked when a later startup
      // step fails; its waiter dies with the runtime being torn down here.
      this.endSessionExtensionDialogs(boundSession.sessionId);
      this.extensionStanding.get(boundSession)?.clear();
      let removedActive = false;
      for (const [sessionId, candidate] of this.active.entries()) {
        if (candidate !== active) continue;
        this.active.delete(sessionId);
        this.activities.delete(sessionId);
        this.steps.delete(sessionId);
        this.clearAuthLossWarningsForSession(sessionId);
        this.commandService.cancelQueuedReload(sessionId);
        removedActive = true;
      }
      if (removedActive) {
        this.workspaceActivity?.removeSession(runtime.session.sessionId, runtime.session.sessionManager.getCwd());
        this.releaseWorkspaceWatch(runtime.session);
      }
      try {
        await runtime.session.abort();
      } finally {
        await runtime.dispose();
      }
      throw error;
    }
  }

  private async bindSessionExtensions(
    session: PiAgentSession,
    generation: SessionNotificationGeneration | undefined,
  ): Promise<void> {
    const uiContext = this.sessionUiContext(session, generation);
    // A `session_start` hook can park this bind on a dialog the browser has
    // not answered yet. On the initial create/open path the session becomes
    // active only after this returns, so register it for the duration: the
    // answer that unblocks startup has to be reachable while it waits.
    this.startupSessions.set(session.sessionId, session);
    try {
      await session.bindExtensions({
        uiContext,
        mode: "rpc",
        onError: (error) => {
          const message = `${error.extensionPath}: ${error.error}`;
          this.publishActivity(session, "extension error", "error", message);
          this.events.publish(session.sessionId, { type: "session.error", message });
          this.commandHandlers.heard(session.sessionId, { level: "error", message });
        },
      });
    } finally {
      this.startupSessions.delete(session.sessionId);
    }
  }

  private replaceSessionNotificationContext(session: PiAgentSession, generation: SessionNotificationGeneration): void {
    session.extensionRunner.setUIContext(this.sessionUiContext(session, generation), "rpc");
  }

  /**
   * The UI context the session's extensions get. pi 1.0.4 hands extensions a copy of it
   * (`{ ...ui, select, confirm, input, editor, custom }`, its prompt bookkeeping), and a copy
   * keeps only the context's own properties: a member only the Proxy's `get` answered was
   * dropped. `piWebScreens` was such a member, so since 1.0.4 an extension that declares its
   * screens read none, sent its terminal component, and the reader met the same question twice: a
   * terminal dump, then the native card behind it (owner, 2026-10-08). The Proxy now reports it
   * as an own property, so the copy keeps it; every other member the trap answers is one pi's
   * context already has. The base is not copied into a new target: a copy would read every
   * getter of it at once, before any extension asked for one.
   */
  private sessionUiContext(
    session: PiAgentSession,
    generation: SessionNotificationGeneration | undefined,
  ): ExtensionUIContext {
    const baseUiContext = session.extensionRunner.getUIContext();
    const standing = this.standingFor(session);
    const callerOrigin = (call: { stack?: string }) => this.extensionOrigins.originOf(call.stack, loadedExtensionFiles(session), declaredAgentFacts().surfaces);
    const setWidget = (key: string, content: unknown, options?: { placement?: unknown }): void => {
      const call: { stack?: string } = {};
      Error.captureStackTrace(call, setWidget);
      standing.setWidget(key, content, options, callerOrigin(call));
    };
    const setHeader = (content: unknown): void => {
      const call: { stack?: string } = {};
      Error.captureStackTrace(call, setHeader);
      standing.setHeader(content, callerOrigin(call));
    };
    const setFooter = (content: unknown): void => {
      const call: { stack?: string } = {};
      Error.captureStackTrace(call, setFooter);
      const footerData = extensionFooterData({
        cwd: session.sessionManager.getCwd(),
        statuses: () => standing.statusTexts(),
        providerCount: () => availableProviderCount(session),
      });
      standing.setFooter(content, callerOrigin(call), footerData);
    };
    const standingMembers: Readonly<Record<string, unknown>> = {
      setStatus: (key: string, text: unknown) => { standing.setStatus(key, text); },
      setWidget,
      setHeader,
      setFooter,
      getToolsExpanded: () => standing.toolsExpanded(),
      onTerminalInput: (listener: unknown) => standing.addTerminalInputListener(listener),
      setToolsExpanded: (expanded: unknown) => { standing.setToolsExpanded(expanded === true); },
      setTheme: () => THEME_DOES_NOT_APPLY,
      addAutocompleteProvider: (factory: unknown) => { standing.addCompletionProvider(factory); },
      setWorkingMessage: (message?: string) => { standing.setWorkingMessage(message); },
      setWorkingVisible: (visible: boolean) => { standing.setWorkingVisible(visible); },
      setWorkingIndicator: (options?: { frames?: string[] }) => { standing.setWorkingIndicator(options); },
      setHiddenThinkingLabel: (label?: string) => { standing.setHiddenThinkingLabel(label); },
      setTitle: (title: string) => { standing.setTitle(title); },
    };
    const composer = this.composerFor(session);
    const composerMembers: Readonly<Record<string, unknown>> = {
      setEditorText: (text: unknown) => { composer.write("set", text); },
      pasteToEditor: (text: unknown) => { composer.write("paste", text); },
      getEditorText: () => composer.text(),
    };
    // A notification is written twice on purpose: to the browsers attached now,
    // which draw it as pi's terminal does (extension-ui-counterpart.md), and into
    // the notification store, which carries the unread state.
    const notify: ExtensionUIContext["notify"] = (message, type) => {
      this.events.publish(session.sessionId, { type: "extension.ui", kind: "notify", level: noticeLevel(type), message });
      this.commandHandlers.heard(session.sessionId, { level: noticeLevel(type), message });
      if (generation === undefined) return;
      const added = this.notificationStore.addNotification(generation, message, type);
      this.publishNotificationMutations(added.mutations);
    };
    // PI WEB owns the browser-facing dialog, notification, and text-formatting
    // boundaries: the three dialog primitives park daemon-held Promises that
    // the browser answers, while every other UI method delegates to Pi's
    // headless defaults so unsupported surfaces cancel safely instead of
    // hanging.
    return new Proxy(baseUiContext, {
      ownKeys: (target) => [...new Set([...Reflect.ownKeys(target), "piWebScreens"])],
      getOwnPropertyDescriptor: (target, property) => (property === "piWebScreens"
        ? { value: DECLARABLE_SCREENS, enumerable: true, configurable: true, writable: false }
        : Reflect.getOwnPropertyDescriptor(target, property)),
      get: (target, property, receiver): unknown => {
        if (property === "notify") return notify;
        if (typeof property === "string" && Object.hasOwn(standingMembers, property)) return standingMembers[property];
        if (typeof property === "string" && Object.hasOwn(composerMembers, property)) return composerMembers[property];
        if (property === "theme") return plainTextTheme;
        if (property === "piWebScreens") return DECLARABLE_SCREENS;
        // The headless default resolves `custom` to undefined without a word,
        // so an extension waiting on an answer - the updater's version prompt,
        // for instance - believed the user chose nothing and asked again next
        // session. The cancellation stays; the silence goes.
        if (property === "custom") {
          // Rendered, not cancelled. Pi's headless default resolves this promise
          // without running the factory, so a screen the extension meant to show
          // was an immediate no-op; here the factory runs, its component draws
          // into lines, and the browser shows them.
          return (factory: unknown, opts?: unknown) => this.openCustomScreen(session, factory, opts);
        }
        if (property === "confirm") {
          return (title: string, message: string, opts?: ExtensionUIDialogOptions) =>
            this.openExtensionDialog(session, { kind: "confirm", title, message }, opts);
        }
        if (property === "select") {
          return (title: string, options: string[], opts?: ExtensionUIDialogOptions) =>
            this.openExtensionDialog(session, { kind: "select", title, options }, opts);
        }
        if (property === "input") {
          return (title: string, placeholder: string | undefined, opts?: ExtensionUIDialogOptions) =>
            this.openExtensionDialog(session, { kind: "input", title, placeholder }, opts);
        }
        if (property === "editor") {
          return (title: string, prefill?: string) =>
            this.openExtensionDialog(session, { kind: "editor", title, prefill }, undefined);
        }
        const value: unknown = Reflect.get(target, property, receiver);
        return value;
      },
    });
  }

  private composerFor(session: PiAgentSession): ExtensionComposer {
    const existing = this.extensionComposers.get(session);
    if (existing !== undefined) return existing;
    const composer = new ExtensionComposer((mode, text) => {
      this.events.publish(session.sessionId, { type: "extension.ui", kind: "editorText", mode, text });
    });
    this.extensionComposers.set(session, composer);
    return composer;
  }

  private standingFor(session: PiAgentSession): ExtensionStanding {
    const existing = this.extensionStanding.get(session);
    if (existing !== undefined) return existing;
    const standing = new ExtensionStanding(() => { this.scheduleStandingPublish(session); }, { theme: plainTextTheme });
    this.extensionStanding.set(session, standing);
    return standing;
  }

  /**
   * A standing value reaches the browsers on the session's status. Writes are coalesced, and a
   * window whose writes left the values as the last broadcast status carried them publishes
   * nothing (ExtensionStanding.changedSinceSent).
   * shortcut: a fixed 100 ms window, so an extension that animates its working words at 60 fps
   * costs ten status frames a second to every browser on the machine (a status frame also goes
   * out machine-wide); make it per-slot if a status frame ever grows expensive.
   */
  private scheduleStandingPublish(session: PiAgentSession): void {
    if (this.standingPublishPending.has(session)) return;
    this.standingPublishPending.add(session);
    setTimeout(() => {
      this.standingPublishPending.delete(session);
      if (this.extensionStanding.get(session)?.changedSinceSent() !== true) return;
      this.publishStatusForSessionId(session.sessionId);
    }, STANDING_PUBLISH_MS).unref();
  }

  private publishNotificationMutations(mutations: readonly SessionNotificationMutation[]): void {
    for (const mutation of mutations) {
      this.events.publish(mutation.sessionId, mutation.inboxEvent);
      this.events.publishNotificationSummary(mutation.summaryEvent);
    }
  }

  private async prepareUnreadRuntimeRebind(previous: PiAgentSession, next: PiAgentSession): Promise<void> {
    const previousCwd = canonicalizeStoredCwd(previous.sessionManager.getCwd());
    this.unreadStore.forgetActivity(previous.sessionId, previousCwd);
    const nextCwd = canonicalizeStoredCwd(next.sessionManager.getCwd());
    if (previous.sessionId === next.sessionId && cwdPathsEqual(previousCwd, nextCwd)) return;
    await this.publishUnreadMutations(this.unreadStore.forgetSession(previous.sessionId, previousCwd));
  }

  private forgetUnreadActivity(session: PiAgentSession): void {
    this.unreadStore.forgetActivity(
      session.sessionId,
      canonicalizeStoredCwd(session.sessionManager.getCwd()),
    );
  }

  private async forgetUnreadSessions(identities: readonly { sessionId: string; cwd: string }[]): Promise<void> {
    const mutations: SessionUnreadMutation[] = [];
    for (const identity of identities) {
      mutations.push(...this.unreadStore.forgetSession(
        identity.sessionId,
        canonicalizeStoredCwd(identity.cwd),
      ));
    }
    await this.publishUnreadMutations(mutations);
  }

  private observeUnreadActivityState(session: PiAgentSession): void {
    const mutations = this.unreadStore.observeActivityState(
      session.sessionId,
      canonicalizeStoredCwd(session.sessionManager.getCwd()),
      this.hasActiveWork(session),
    );
    if (mutations.length === 0) return;
    void this.publishUnreadMutations(mutations).catch(() => undefined);
  }

  private publishUnreadMutations(mutations: readonly SessionUnreadMutation[]): Promise<void> {
    // The store applied the mutations already, so the status projection is told
    // now rather than after the durable flush: it reads in-memory unread state
    // and must not lag behind the rows the browser is about to see.
    if (mutations.length > 0) this.onUnreadChanged?.();
    this.enqueueUnreadMutations(mutations);
    this.unreadPublicationFlushRequested = true;
    if (this.unreadPublication === undefined && this.unreadPublicationRetryTimer !== undefined) {
      const failure = this.unreadPublicationFailure;
      return Promise.reject(failure instanceof Error
        ? failure
        : new Error("Session unread publication is awaiting retry", { cause: failure }));
    }
    return this.ensureUnreadPublication();
  }

  private ensureUnreadPublication(): Promise<void> {
    const existing = this.unreadPublication;
    if (existing !== undefined) return existing;

    const publication = this.drainUnreadPublication();
    this.unreadPublication = publication;
    void publication.then(
      () => {
        if (this.unreadPublication === publication) this.unreadPublication = undefined;
      },
      (error: unknown) => {
        if (this.unreadPublication === publication) this.unreadPublication = undefined;
        this.unreadPublicationFailure = error;
        this.logger.info(
          { error: error instanceof Error ? error.message : String(error) },
          "failed to publish durable session unread mutations",
        );
        this.scheduleUnreadPublicationRetry();
      },
    );
    return publication;
  }

  private async drainUnreadPublication(): Promise<void> {
    while (this.unreadPublicationFlushRequested || this.pendingUnreadMutations.length > 0) {
      this.unreadPublicationFlushRequested = false;
      const batch = this.pendingUnreadMutations.splice(0);
      let publishedCount = 0;
      try {
        await this.unreadStore.flush();
        for (const mutation of batch) {
          this.events.publishGlobal(mutation.event);
          publishedCount += 1;
        }
      } catch (error: unknown) {
        this.prependUnreadMutations(batch.slice(publishedCount));
        this.unreadPublicationFlushRequested = true;
        throw error;
      }
      this.unreadPublicationFailure = undefined;
      this.clearUnreadPublicationRetry();
    }
  }

  private enqueueUnreadMutations(mutations: readonly SessionUnreadMutation[]): void {
    this.pendingUnreadMutations.push(...mutations);
    this.trimPendingUnreadMutations();
  }

  private prependUnreadMutations(mutations: readonly SessionUnreadMutation[]): void {
    this.pendingUnreadMutations.unshift(...mutations);
    this.trimPendingUnreadMutations();
  }

  private trimPendingUnreadMutations(): void {
    const excess = this.pendingUnreadMutations.length - MAX_PENDING_UNREAD_MUTATIONS;
    if (excess > 0) this.pendingUnreadMutations.splice(0, excess);
  }

  private scheduleUnreadPublicationRetry(): void {
    if (this.unreadPublicationStopped || this.unreadPublicationRetryTimer !== undefined) return;
    const delay = this.unreadPublicationRetryDelayMs;
    this.unreadPublicationRetryDelayMs = Math.min(
      Math.max(delay * 2, this.unreadPublicationRetryInitialMs),
      Math.max(MAX_UNREAD_PUBLICATION_RETRY_MS, this.unreadPublicationRetryInitialMs),
    );
    this.unreadPublicationRetryTimer = setTimeout(() => {
      this.unreadPublicationRetryTimer = undefined;
      void this.ensureUnreadPublication().catch(() => undefined);
    }, delay);
    this.unreadPublicationRetryTimer.unref();
  }

  private clearUnreadPublicationRetry(): void {
    if (this.unreadPublicationRetryTimer !== undefined) clearTimeout(this.unreadPublicationRetryTimer);
    this.unreadPublicationRetryTimer = undefined;
    this.unreadPublicationRetryDelayMs = this.unreadPublicationRetryInitialMs;
  }

  private async bindRuntime(active: ActiveSession<PiSessionRuntime>, session: PiAgentSession = active.runtime.session): Promise<void> {
    active.unsubscribe();
    for (const [sessionId, candidate] of this.active.entries()) {
      if (candidate === active) {
        this.active.delete(sessionId);
      }
    }
    // Accepting a retry before this finishes would miss an id restored from the
    // durable queue and execute the same prompt twice after a daemon restart.
    // Subscribe before draining so the first restored delivery cannot emit
    // runtime events before this session has a client event bridge.
    const restoredQueue = await this.restoreOwnedQueue(session, active.runtime.cwd);
    session.agent.steeringMode = "all";
    this.turnPreparation(session);
    if (!this.compactionGates.has(session)) this.compactionGates.set(session, new CompactionGate(session));
    active.unsubscribe = session.subscribe((event) => { this.observeRuntimeEvent(session, event); });
    this.active.set(session.sessionId, active);
    this.watchExtensionBus(session);
    if (restoredQueue.length > 0) this.pumpInbox(session);
  }

  /**
   * Everything pi-web does with a runtime event. A fault here is logged and contained: pi calls
   * its listeners inside the agent loop without a catch, so a throw would fail the run between
   * draining the waiting messages and committing them, and they would be lost.
   */
  private observeRuntimeEvent(session: PiAgentSession, event: unknown): void {
    try {
      this.handleRuntimeEvent(session, event);
    } catch (error: unknown) {
      console.warn(`[session ${session.sessionId}] runtime event ${getString(event, "type") ?? "unknown"} handling failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * A unit of work ended with the frames published since `before`: the first of them is where it
   * ended for a page (`stopTurn.ts`). With none published, a page level with `before` has seen all
   * there is to see of it.
   */
  private recordWorkEnded(session: PiAgentSession, before: number): void {
    /**
     * Only when nothing else goes on: a `!` command can end inside a run and a run can settle while
     * a `!` command runs, and a compaction before a run's first reply is that run's. A Stop for
     * what still goes on must not be read as one for what just ended; unrecorded, it is taken as before.
     */
    if (session.isStreaming || session.isCompacting || session.isBashRunning) return;
    const sessionId = session.sessionId;
    const published = this.events.currentSeq(sessionId) > before;
    this.workEndedAt.set(sessionId, { seq: published ? before + 1 : before, epoch: this.events.currentEpoch(sessionId) });
  }

  private handleRuntimeEvent(session: PiAgentSession, event: unknown): void {
    const endsWork = runtimeEventEndsWork(getString(event, "type"), this.openRuns.has(session.sessionId));
    const before = this.events.currentSeq(session.sessionId);
    try {
      if (this.compactionGates.get(session)?.skip(event, this.openRuns.get(session.sessionId)?.cutByReader === true || session.agent.signal?.aborted === true) === true) {
        if (getString(event, "type") === "compaction_end") this.pumpInbox(session);
        return;
      }
      this.handleRuntimeEventFrames(session, event);
    } finally {
      if (endsWork) this.recordWorkEnded(session, before);
    }
  }

  private handleRuntimeEventFrames(session: PiAgentSession, event: unknown): void {
    if (getString(event, "type") === "message_start") this.turnPreparation(session).written(getProperty(event, "message"));
    const committedRead = this.stampCommittedUserMessage(session, event);
    this.followRecoveryAndCompaction(session, event);
    if (getString(event, "type") === "message_end" && this.openRuns.get(session.sessionId)?.compactionFailure !== undefined) {
      const message = getProperty(event, "message");
      if (isRecord(message) && isCutAssistant(message)) message["stoppedBy"] = "compaction";
    }
    const settledStop = this.settleStopByReader(session, event);
    if (settledStop !== undefined) {
      this.events.publish(session.sessionId, { type: "message.end", message: getProperty(settledStop, "message") });
      this.commandService.observeSessionEvent(session.sessionId, settledStop);
    }
    this.observeInboxFacts(session, event, committedRead);
    if (!isNestedToolEvent(event)) this.events.publish(session.sessionId, this.withExtensionDrawing(session, event, toClientEvent(event, session.thinkingLevel)));
    const shownEntry = shownAppendedEntry(event, this.drawingOf(session));
    if (shownEntry !== undefined) this.events.publish(session.sessionId, { type: "message.end", message: shownEntry });
    this.publishActivityForEvent(session, event);
    const eventType = getString(event, "type");
    if (eventType === "agent_end") this.abortRunScopedExtensionDialogs(session.sessionId);
    if (eventType !== undefined && HANDOFF_WAKE_EVENTS.has(eventType)) this.pumpInbox(session);
    // A /reload issued mid-turn waits here. agent_end can fire while the turn
    // is still winding down, so runQueuedReload re-checks for active work and
    // simply returns if it is early; the heartbeat below is what makes sure a
    // session that goes quiet without another event still gets its reload.
    if (eventType === "agent_end" || eventType === "turn_end") this.commandService.runQueuedReload(session);
    this.commandService.observeSessionEvent(session.sessionId, event);
    // Delta-only events (streaming text, thinking and tool-call arguments) carry
    // no status change: publishing the full status for every token would
    // synchronously re-serialize and broadcast the session state on the agent's
    // own event loop, which measurably slows streaming relative to the TUI. The
    // other events publish only a status that changed; the heartbeat settles a
    // burst into a fresh status.
    if (!isStreamingDeltaEvent(event)) this.publishStatus(session, "if-changed");
    this.updateSubsessionTracking(session);
  }

  /**
   * A live frame with what the session's extensions draw for it (pi-insertion-points.md slices 1
   * and 2): a custom message's drawing, a tool call's drawn arguments, a tool result's drawn
   * output. pi's tool end event does not repeat the call's arguments, so they are kept from its
   * start until its end.
   */
  private withExtensionDrawing(session: PiAgentSession, raw: unknown, event: SessionUiEvent): SessionUiEvent {
    const drawing = this.drawingOf(session);
    if (event.type === "message.end") return withMarkdownDisplay(withCustomDrawing(event, drawing), drawing.renderers);
    if (event.type !== "tool.start" && event.type !== "tool.update" && event.type !== "tool.end") return event;
    const args = this.toolCallArgs(session, event, getProperty(raw, "args"));
    const call = { toolName: event.toolName, toolCallId: event.toolCallId, args, cwd: drawing.cwd, expanded: drawing.expanded, outputPad: drawing.outputPad };
    if (event.type === "tool.start") {
      const drawnCall = drawToolCall(drawing.renderers, call);
      return drawnCall === undefined ? event : { ...event, drawnCall };
    }
    const isPartial = event.type === "tool.update";
    const result = getProperty(raw, isPartial ? "partialResult" : "result");
    const drawnResult = drawToolResult(drawing.renderers, call, { result, isError: event.type === "tool.end" && event.isError, isPartial, durationMs: event.type === "tool.end" ? event.durationMs : undefined });
    return drawnResult === undefined ? event : { ...event, drawnResult };
  }

  /** What the session's extensions draw with: their renderers, the session's folder, pi's tool expansion and its output padding (pi's default when the settings cannot say). */
  private drawingOf(session: PiAgentSession): TranscriptDrawing {
    return { renderers: session.extensionRunner, cwd: session.sessionManager.getCwd(), expanded: this.extensionStanding.get(session)?.toolsExpanded() === true, outputPad: session.settingsManager.getOutputPad?.() ?? PI_DEFAULT_OUTPUT_PAD };
  }

  private toolCallArgs(session: PiAgentSession, event: Extract<SessionUiEvent, { type: "tool.start" | "tool.update" | "tool.end" }>, args: unknown): unknown {
    let calls = this.liveToolCallArgs.get(session);
    if (calls === undefined) {
      calls = new Map();
      this.liveToolCallArgs.set(session, calls);
    }
    if (event.type === "tool.start") calls.set(event.toolCallId, args);
    const known = args ?? calls.get(event.toolCallId);
    if (event.type === "tool.end") calls.delete(event.toolCallId);
    return known;
  }

  private readonly liveToolCallArgs = new WeakMap<PiAgentSession, Map<string, unknown>>();

  /**
   * Name an unnamed, empty session from its first words that reach the model. An extension command
   * is run by its extension in this process and never reaches the model, so its arguments must not
   * be sent to the title model either; a skill or a prompt template expands into a model prompt and
   * may name the session.
   */
  private maybeGenerateSessionName(session: PiAgentSession, firstMessage: string): void {
    if (session.sessionName !== undefined || session.messages.length !== 0 || session.isStreaming || session.isCompacting) return;
    if (this.isExtensionCommand(session, firstMessage)) return;

    const deterministicName = deterministicSessionName(firstMessage);
    if (deterministicName !== undefined) {
      this.applyGeneratedSessionName(session, deterministicName);
      return;
    }

    const model = session.model;
    if (model === undefined) return;

    void generateShortSessionName(session.agent.streamFunction, model, firstMessage).then((name) => {
      this.applyGeneratedSessionName(session, name ?? fallbackSessionName(firstMessage));
    }).catch(() => {
      this.applyGeneratedSessionName(session, fallbackSessionName(firstMessage));
    });
  }

  private applyGeneratedSessionName(session: PiAgentSession, name: string | undefined): void {
    if (name === undefined || session.sessionName !== undefined) return;
    if (this.treeNavigations.has(session)) {
      this.deferredGeneratedSessionNames.set(session, name);
      return;
    }
    session.setSessionName(name);
    this.publishSessionName(session);
  }

  private flushDeferredTreeNavigationWork(session: PiAgentSession): void {
    const generatedName = this.deferredGeneratedSessionNames.get(session);
    this.deferredGeneratedSessionNames.delete(session);
    if (generatedName !== undefined) {
      try {
        this.applyGeneratedSessionName(session, generatedName);
      } catch (error: unknown) {
        this.logger.info(
          { sessionId: session.sessionId, error: error instanceof Error ? error.message : String(error) },
          "failed to apply deferred session name",
        );
      }
    }

    const notifications = this.deferredSubsessionNotifications.get(session) ?? [];
    this.deferredSubsessionNotifications.delete(session);
    for (const notification of notifications) {
      void this.deliverSubsessionNotification(session, notification).catch((error: unknown) => {
        this.logSubsessionNotificationFailure(notification.parentId, notification.childId, error);
      });
    }
  }

  applyAuthChange(change: AuthChange = {}): void {
    // ModelRuntime.login()/logout() refresh the shared runtime before AuthService
    // emits the change, so no refresh is needed here. Keeping this synchronous
    // also lets every active session observe the same committed auth snapshot.
    for (const active of this.active.values()) {
      const { session } = active.runtime;
      this.syncCurrentModelAuthWarning(session, change.removedProviderId);
      this.publishStatus(session);
    }
  }

  private syncCurrentModelAuthWarning(session: PiAgentSession, removedProviderId: string | undefined): void {
    const model = session.model;
    if (model === undefined) return;
    if (model.provider === "unknown" && model.id === "unknown") return;
    const warningKey = authLossWarningKey(session.sessionId, model.provider, model.id);
    const registered = session.modelRuntime.getModel(model.provider, model.id);
    if (registered === undefined) return;
    if (session.modelRuntime.hasConfiguredAuth(model.provider)) {
      this.authLossWarnings.delete(warningKey);
      return;
    }
    if (removedProviderId === undefined || model.provider !== removedProviderId || this.authLossWarnings.has(warningKey)) return;
    this.authLossWarnings.add(warningKey);
    this.events.publish(session.sessionId, {
      type: "command.output",
      level: "error",
      message: `Authentication for ${model.provider}/${model.id} was removed. Use /model to select another model.`,
    });
  }

  private clearAuthLossWarningsForSession(sessionId: string): void {
    const prefix = `${sessionId}:`;
    for (const key of this.authLossWarnings) {
      if (key.startsWith(prefix)) this.authLossWarnings.delete(key);
    }
  }

  private publishSessionName(session: PiAgentSession): void {
    const event = session.sessionName === undefined
      ? { type: "session.name", sessionId: session.sessionId } as const
      : { type: "session.name", sessionId: session.sessionId, name: session.sessionName } as const;
    this.events.publish(session.sessionId, event);
    this.events.publishGlobal(event);
  }

  private publishHeartbeats(): void {
    void this.refreshBackgroundRunCounts();
    for (const active of this.active.values()) {
      const { session } = active.runtime;
      // Re-evaluate subsession completion here too: agent_end can arrive while
      // the session still reports active work transiently, so the event-driven
      // latch may not fire. The heartbeat re-checks once the session settles.
      this.updateSubsessionTracking(session);
      this.pumpInbox(session);
      const activity = this.activities.get(session.sessionId);
      if (!this.hasActiveWork(session)) {
        if (activity?.phase === "active") this.publishStatus(session, "if-changed");
        continue;
      }
      this.publishStatus(session, "if-changed");
      if (activity?.phase === "active") this.publishActivity(session, activity.label, activity.startup === true ? "opening" : "active", activity.detail);
      else this.publishActivity(session, this.activityLabelFromStatus(session), "active");
    }
  }

  private activityLabelFromStatus(session: PiAgentSession): string {
    return sessionActivityLabel({
      treeNavigationActive: this.treeNavigations.has(session),
      entryMutationActive: this.isSessionEntryMutationActive(session),
      isCompacting: session.isCompacting,
      isBashRunning: session.isBashRunning,
      isStreaming: session.isStreaming,
      pendingMessageCount: this.pendingMessageCount(session),
    });
  }

  private hasActiveWork(session: PiAgentSession): boolean {
    return this.isTreeExclusiveOperationActive(session) || this.hasRunWork(session);
  }

  /**
   * The work a restart would cut off. A tree-exclusive operation (archive, delete, reload,
   * restore) holds the session only to refuse other work, it is not a run: counted as one, the
   * status an idle archive publishes while closing the runtime marked the session in flight, and
   * the closed runtime never cleared it.
   */
  private hasRunWork(session: PiAgentSession): boolean {
    return this.treeNavigations.has(session)
      || this.isSessionEntryMutationActive(session)
      || sessionHasActiveWork(session, this.ownedQueue.entries(session.sessionId).length);
  }

  private async runTreeExclusiveOperation<T>(
    targets: readonly TreeExclusiveOperationTarget[],
    activeError: string,
    operation: () => Promise<T>,
    isBusy: (session: PiAgentSession) => boolean = (session) => this.hasActiveWork(session),
  ): Promise<T> {
    const sessionIds = new Set<string>();
    const runtimes = new Set<PiSessionRuntime>();
    const sessions = new Set<PiAgentSession>();
    for (const target of targets) {
      const runtime = target.runtime ?? (target.session === undefined ? undefined : this.activeRuntimeForSession(target.session));
      const session = target.session ?? runtime?.session;
      if (session !== undefined && isBusy(session)) throw new Error(activeError);
      sessionIds.add(target.sessionId);
      if (runtime !== undefined) runtimes.add(runtime);
      if (session !== undefined) sessions.add(session);
    }

    for (const sessionId of sessionIds) {
      this.treeExclusiveSessionOperationCounts.set(sessionId, (this.treeExclusiveSessionOperationCounts.get(sessionId) ?? 0) + 1);
    }
    for (const runtime of runtimes) {
      this.treeExclusiveRuntimeOperationCounts.set(runtime, (this.treeExclusiveRuntimeOperationCounts.get(runtime) ?? 0) + 1);
    }
    for (const session of sessions) this.observeUnreadActivityState(session);

    try {
      return await operation();
    } finally {
      for (const runtime of runtimes) decrementWeakCount(this.treeExclusiveRuntimeOperationCounts, runtime);
      for (const sessionId of sessionIds) decrementMapCount(this.treeExclusiveSessionOperationCounts, sessionId);
      for (const session of sessions) {
        if (this.isCurrentActiveSession(session)) this.observeUnreadActivityState(session);
      }
    }
  }

  /** What refuses a replacement, by how it treats a working session (sessionReplacement.ts): any work, or only another replacement. */
  private readonly replacementRefusals: Readonly<Record<ReplacementPolicy["whileWorking"], (session: PiAgentSession) => boolean>> = {
    refuses: (session) => this.hasActiveWork(session),
    stops: (session) => this.isTreeExclusiveOperationActive(session),
  };

  private static readonly replacementRefusalMessages: Readonly<Record<ReplacementPolicy["whileWorking"], string>> = {
    refuses: "Stop current session activity before replacing the session",
    stops: "Another session replacement is in progress",
  };

  private isTreeExclusiveSessionIdentityActive(sessionId: string): boolean {
    return (this.treeExclusiveSessionOperationCounts.get(sessionId) ?? 0) > 0;
  }

  private isTreeExclusiveOperationActive(session: PiAgentSession): boolean {
    if (this.isTreeExclusiveSessionIdentityActive(session.sessionId)) return true;
    const runtime = this.activeRuntimeForSession(session);
    return runtime !== undefined && (this.treeExclusiveRuntimeOperationCounts.get(runtime) ?? 0) > 0;
  }

  private activeRuntimeForSession(session: PiAgentSession): PiSessionRuntime | undefined {
    for (const active of new Set(this.active.values())) {
      if (active.runtime.session === session) return active.runtime;
    }
    return undefined;
  }

  private assertTreeNavigationInactive(session: PiAgentSession, action: string): void {
    if (this.treeNavigations.has(session)) throw new Error(`Cannot ${action} while session tree navigation is active`);
  }

  private async runSessionEntryMutation<T>(session: PiAgentSession, action: string, operation: () => Promise<T>): Promise<T> {
    this.beginSessionEntryMutation(session, action);
    try {
      return await operation();
    } finally {
      this.endSessionEntryMutation(session);
    }
  }

  private beginSessionEntryMutation(session: PiAgentSession, action: string): void {
    this.assertTreeNavigationInactive(session, action);
    this.sessionEntryMutationCounts.set(session, (this.sessionEntryMutationCounts.get(session) ?? 0) + 1);
    this.observeUnreadActivityState(session);
  }

  private endSessionEntryMutation(session: PiAgentSession): void {
    const remaining = (this.sessionEntryMutationCounts.get(session) ?? 1) - 1;
    if (remaining <= 0) this.sessionEntryMutationCounts.delete(session);
    else this.sessionEntryMutationCounts.set(session, remaining);
    this.observeUnreadActivityState(session);
  }

  private isSessionEntryMutationActive(session: PiAgentSession): boolean {
    return (this.sessionEntryMutationCounts.get(session) ?? 0) > 0;
  }

  /**
   * Move the session's step on pi's event (B25 and B15, `sessionStep.ts`) and publish it when it
   * changed. The turn boundaries also publish the status, and the run's end does once more a
   * moment later, after pi has settled.
   */
  private publishActivityForEvent(session: PiAgentSession, event: unknown): void {
    const eventType = getString(event, "type");
    if (eventType === undefined) return;
    const current = this.steps.get(session.sessionId) ?? { step: IDLE_STEP, since: new Date().toISOString() };
    const step = nextSessionStep(current.step, event, { running: session.agent.state?.isStreaming === true, describeArgs: summarizeToolArgs });
    if (step !== current.step) {
      this.steps.set(session.sessionId, { step, since: step.kind === current.step.kind ? current.since : new Date().toISOString() });
      const words = stepWords(step);
      this.publishActivity(session, words.label, stepPhase(step), words.detail);
    }
    if (eventType === "turn_start" || eventType === "turn_end") this.publishStatus(session);
    if (eventType === "agent_end") setTimeout(() => { this.publishStatus(session); }, 250);
  }

  /**
   * Build the reporter for one session construction.
   *
   * The session id is known before any await — a `SessionManager` has its id
   * from construction — so the daemon can name what it is starting even though
   * the `PiAgentSession` that {@link publishActivity} needs does not exist yet.
   * Without an id there is nothing to report against, so the reporter stays
   * silent and the browser keeps its own generic wording.
   */
  private startupProgress(sessionManager: PiSessionManager, intent: "create" | "open", startupToken: string | undefined): SessionStartupProgressReporter {
    const sessionId = sessionManager.getSessionId();
    if (sessionId === "") return { report: noop, end: noop };
    const label = intent === "create" ? STARTUP_LABEL_CREATE : "Opening session";
    return {
      report: (phase) => { this.publishStartupProgress(sessionId, startupToken, label, "active", this.startupDetail(phase)); },
      end: () => {
        this.lastStartupProgress.delete(sessionId);
        // A real activity published during the window (an extension error, say)
        // is the truth about this session and must survive the clear.
        if (this.activities.has(sessionId)) return;
        this.publishStartupProgress(sessionId, startupToken, "idle", "idle", undefined);
      },
    };
  }

  private startupDetail(phase: string): string {
    return this.catalogRefreshStatus?.isRefreshInFlight() === true
      ? `${phase} · ${STARTUP_CONCURRENT_CATALOG_REFRESH}`
      : phase;
  }

  /**
   * Report startup progress on the global channel only, echoing the caller's
   * correlation token so a waiting browser row recognises its own construction.
   *
   * Unlike {@link publishActivity} this deliberately records nothing: no
   * `activities` entry, no workspace activity, no unread observation. There is
   * no session to own that state, and a failed creation would leave it stranded.
   *
   * Every report is marked `startup`, which is what keeps a session that is
   * merely opening from counting as one doing work. Because it writes no
   * `activities` entry, no later heartbeat re-publishes these reports; a reload
   * or a fork of an open session carries the marker through `publishActivity`'s
   * `opening` kind, which the heartbeat keeps.
   */
  private publishStartupProgress(sessionId: string, startupToken: string | undefined, label: string, phase: "active" | "idle", detail: string | undefined): void {
    if (phase === "active") this.lastStartupProgress.set(sessionId, { label, detail });
    else this.lastStartupProgress.delete(sessionId);
    const at = new Date().toISOString();
    const activity = detail === undefined ? { sessionId, phase, label, at, startup: true } : { sessionId, phase, label, detail, at, startup: true };
    this.events.publishGlobal(startupToken === undefined ? { type: "session.startup", activity } : { type: "session.startup", startupToken, activity });
  }

  private readonly lastActivityKeyBySession = new Map<string, string>();

  /**
   * Publish what a session is doing, with the step it is in. `opening` is a runtime starting its
   * extensions again (a reload, a fork): it travels as an active activity with the startup flag, which
   * the browser reads as opening, not as the agent working (owner, 2026-10-12: "click a session and it
   * reads as running while it is only being opened"), as the startup window's own frames already did.
   * Deduped on what a reader sees, so a repeat (the heartbeat's, or a producer re-stating its words)
   * sends nothing.
   */
  private publishActivity(session: PiAgentSession, label: string, kind: "active" | "opening" | "idle" | "error", detail?: string): void {
    const phase = kind === "opening" ? "active" : kind;
    const startup = kind === "opening" ? { startup: true as const } : {};
    const current = this.steps.get(session.sessionId);
    const key = `${kind}\u0000${label}\u0000${detail ?? ""}\u0000${current === undefined ? "" : `${JSON.stringify(current.step)}@${current.since}`}`;
    if (this.lastActivityKeyBySession.get(session.sessionId) === key) return;
    this.lastActivityKeyBySession.set(session.sessionId, key);
    const at = new Date().toISOString();
    const stored = detail === undefined ? { phase, label, at, ...startup } : { phase, label, detail, at, ...startup };
    this.activities.set(session.sessionId, stored);
    const step = current === undefined ? {} : { step: current.step, stepSince: current.since };
    const activity = detail === undefined ? { sessionId: session.sessionId, phase, label, at, ...startup, ...step } : { sessionId: session.sessionId, phase, label, detail, at, ...startup, ...step };
    this.workspaceActivity?.applySessionActivity(session.sessionManager.getCwd(), activity);
    this.events.publish(session.sessionId, { type: "activity.update", activity });
    this.events.publishGlobal({ type: "activity.update", activity });
    this.observeUnreadActivityState(session);
  }

  /**
   * Bring everything that follows a session's status up to date and broadcast the status. The 2 s
   * heartbeat and pi's own events ask `if-changed`: they broadcast only a status that differs from
   * the last one broadcast for the session, while their other work runs either way. Measured on
   * 8505 (B28), 9 of every 10 heartbeat frames of a working session were identical, 1.7 KB each, on
   * the session's socket and again on every machine socket; one bash call whose arguments streamed
   * in 176 deltas sent 218 status frames on each socket, 207 the same as the one before. A frame
   * lost meanwhile is a gap the seq checks find.
   */
  private publishStatus(session: PiAgentSession, when: StatusBroadcast = "always"): void {
    const status = this.statusFromSession(session);
    this.recordRunLifecycle(session);
    this.clearStaleActiveActivity(session);
    this.workspaceActivity?.applySessionStatus(session.sessionManager.getCwd(), status);
    if (this.statusBroadcastDue(session, status, when)) {
      this.events.publish(session.sessionId, { type: "status.update", status });
      this.events.publishGlobal({ type: "status.update", status: { ...status, streamPosition: this.streamPosition(session.sessionId) } });
      this.extensionStanding.get(session)?.noteSent(status.extensionUi);
    }
    this.observeUnreadActivityState(session);
  }

  private statusBroadcastDue(session: PiAgentSession, status: ClientSessionStatus, when: StatusBroadcast): boolean {
    const shown = JSON.stringify(status);
    if (!STATUS_BROADCAST[when](this.lastBroadcastStatus.get(session), shown)) return false;
    this.lastBroadcastStatus.set(session, shown);
    return true;
  }

  /**
   * Keep the on-disk in-flight record in step with this session's work.
   *
   * Written while the run is alive rather than at shutdown, because the daemon
   * is killed as a control group: its agent subprocesses receive SIGTERM at the
   * same instant it does, so by the time a shutdown hook runs there is no work
   * left to notice. Only transitions are written, so an idle daemon does no
   * disk I/O.
   */
  private recordRunLifecycle(session: PiAgentSession): void {
    const active = this.hasRunWork(session);
    if (active === this.runInFlight.has(session.sessionId)) return;
    if (active) {
      this.runInFlight.add(session.sessionId);
      void markRunInFlight({
        sessionId: session.sessionId,
        cwd: canonicalizeStoredCwd(session.sessionManager.getCwd()),
      });
    } else {
      this.runInFlight.delete(session.sessionId);
      void clearRunInFlight(session.sessionId);
    }
  }

  /**
   * The runtime under this id is gone (closed, or replaced by another id), so a run it had ended
   * there and not at a restart. Also drops an entry an older daemon left for a deleted session.
   */
  private async forgetRunInFlight(sessionId: string): Promise<void> {
    this.runInFlight.delete(sessionId);
    await clearRunInFlight(sessionId);
  }

  private clearStaleActiveActivity(session: PiAgentSession): void {
    const step = this.steps.get(session.sessionId)?.step;
    const stale = this.activities.get(session.sessionId)?.phase === "active" || (step !== undefined && step.kind !== "idle");
    if (!stale || this.hasActiveWork(session)) return;
    // Same edge, second path: this runs off the heartbeat, so it also covers a
    // session that fell idle without emitting a terminal event (an aborted run,
    // a bash command that ended between beats).
    this.commandService.runQueuedReload(session);
    this.steps.set(session.sessionId, { step: IDLE_STEP, since: new Date().toISOString() });
    this.publishActivity(session, "idle", "idle");
  }

  private statusFromSession(session: PiAgentSession): ClientSessionStatus {
    const model = session.model === undefined ? undefined : modelToClientModel(session.model);
    const facts = this.branchFacts.read(session, branchStateKey(session), () => branchFactsOf(session, this.retryRecoveries.pending(session)));
    const warnings = this.warningsForSession(session);
    this.fileWarningNotifications(session, warnings);
    const pendingDialogs = this.pendingExtensionDialogStore.pendingDialogs(session.sessionId);
    const visibleQueued = this.queuedMessages(session);
    const activity = this.currentActivity(session.sessionId);
    const backgroundRunCount = this.backgroundRunCounts.get(session.sessionId) ?? 0;
    const declaredStates = this.declaredStatesOf(session);
    const turnStartedAt = { turn: facts.turnStartedAt, shell: this.shellStartedAt.get(session.sessionId), none: undefined }[workingClock(session)];
    const lastActivityAt = branchActivityAt(session.sessionManager);
    const surfaces = pluginSurfacePresence(session.resourceLoader);
    const extensionUi = this.extensionStanding.get(session)?.snapshot();
    const extensionShortcuts = this.extensionShortcuts.list(session.extensionRunner, (path) => this.extensionOrigins.titleOf(path, loadedExtensionFiles(session)));
    return {
      sessionId: session.sessionId,
      persisted: sessionFileExists(session.sessionFile),
      // Omitted when the runtime cannot answer, so a browser reads it as
      // unknown. Hiding a surface on no evidence is the fault this replaces.
      ...(surfaces === undefined ? {} : { pluginSurfaces: surfaces }),
      ...(model === undefined ? {} : { model }),
      thinkingLevel: session.thinkingLevel,
      isStreaming: session.isStreaming,
      isCompacting: session.isCompacting,
      isBashRunning: session.isBashRunning,
      ...(session.isStreaming && this.openRuns.get(session.sessionId)?.cutByReader === true ? { isStopping: true } : {}),
      // The start of what is working, the agent turn's read off the transcript or a
      // shell run's: a browser that joins mid-run anchors its elapsed readout here
      // instead of re-clocking from the moment it happened to look.
      ...(turnStartedAt === undefined ? {} : { turnStartedAt }),
      ...(lastActivityAt === undefined ? {} : { lastActivityAt }),
      pendingMessageCount: visibleQueued.length,
      queuedMessages: visibleQueued,
      ...(activity === undefined ? {} : { activity }),
      messageCount: facts.messageCount,
      tokens: facts.tokens,
      cost: facts.cost,
      ...(facts.contextUsage === undefined ? {} : { contextUsage: facts.contextUsage }),
      ...(warnings.length === 0 ? {} : { warnings }),
      ...(pendingDialogs.length === 0 ? {} : { pendingDialogs }),
      // The dialog surface's revision and the process that stamped it: a client
      // comparing frame revisions must know when the revision space was
      // replaced (daemon restart) and must be able to detect a lost frame
      // against the authoritative open list.
      pendingDialogsRevision: this.currentDialogRevision(session.sessionId),
      daemonInstanceId: this.notificationStore.daemonInstanceId,
      ...(backgroundRunCount === 0 ? {} : { backgroundRunCount }),
      ...(declaredStates.length === 0 ? {} : { declaredStates }),
      ...(extensionUi === undefined ? {} : { extensionUi }),
      ...(extensionShortcuts.length === 0 ? {} : { extensionShortcuts: [...extensionShortcuts] }),
    };
  }

  private readonly extensionShortcuts = new ExtensionShortcuts();

  /**
   * A key from the page through the session's terminal input listeners (pi-insertion-points.md
   * slice 8; owner 2026-10-10: Esc only). Only a running runtime has listeners; asking never starts
   * one.
   */
  deliverTerminalInput(ref: PiSessionRef, key: ExtensionTerminalKey): { consumed: boolean } {
    const session = this.activeForRef(ref)?.runtime.session;
    const consumed = session === undefined ? false : this.extensionStanding.get(session)?.deliverTerminalInput(TERMINAL_KEY_BYTES[key]) === true;
    return { consumed };
  }

  /**
   * What the session's extension autocomplete providers suggest (pi-insertion-points.md slice 6).
   * Only a running runtime has providers; asking never starts one, and a session without one
   * suggests nothing, so the composer shows its own completions.
   */
  async extensionCompletions(ref: PiSessionRef, text: string, cursor: number, force: boolean): Promise<ExtensionCompletionSuggestions> {
    return this.completionStackFor(ref).suggest(text, cursor, force);
  }

  /** The providers' `applyCompletion`; without a stack, pi's plain-token replacement. */
  applyExtensionCompletion(ref: PiSessionRef, text: string, cursor: number, prefix: string, item: ExtensionCompletionItem): ExtensionCompletionApplied {
    return this.completionStackFor(ref).apply(text, cursor, item, prefix);
  }

  private completionStackFor(ref: PiSessionRef): ExtensionCompletionStack {
    const session = this.activeForRef(ref)?.runtime.session;
    return session === undefined ? new ExtensionCompletionStack() : this.standingFor(session).completions;
  }

  /**
   * Run one of the session's extension shortcuts (slice 4). The handler runs as pi's editor runs
   * it, in the background; a failure is published to the session as an error notification, as pi reports a shortcut handler error.
   */
  async runExtensionShortcut(ref: PiSessionRef, key: string): Promise<"started" | "unknown-shortcut"> {
    const session = await this.getOrOpen(ref);
    const started = this.extensionShortcuts.run(session.extensionRunner, key, (message) => {
      this.events.publish(session.sessionId, { type: "extension.ui", kind: "notify", level: "error", message });
    });
    return started ?? "unknown-shortcut";
  }

  /**
   * Count every open session's background runs again on the next pass: something they are counted
   * from changed. A file the watcher saw, a session opened, or the plugins that count turned on or
   * off (B20), since no file changes when a plugin's share starts or stops counting.
   */
  recountBackgroundRuns(): void {
    this.backgroundRunRefreshRequested = true;
    void this.refreshBackgroundRunCounts();
  }

  /**
   * Recount work that outlives each open session's turn, and publish the
   * sessions whose count moved.
   *
   * Triggered by recountBackgroundRuns when a watched file changes, a session
   * opens, or counting plugins toggle, and by the heartbeat as a fallback when
   * a watcher is unhealthy or work is known to be running, because detached
   * background work reports only by writing files. The
   * counting itself is written to be cheap when the answer is zero, which is the normal case, and
   * only one scan is ever in flight so a slow disk cannot pile them up.
   */
  private async refreshBackgroundRunCounts(): Promise<void> {
    if (this.backgroundRunScanInFlight) return;
    const open = [...this.active.values()].map((active) => active.runtime.session);
    for (const session of open) this.watchBackgroundWork(session);
    const needsFallback = open.some((session) => !this.backgroundWorkWatcher.isHealthy(this.backgroundWorkTarget(session)));
    const hasKnownRunningWork = open.some((session) => (this.backgroundRunCounts.get(session.sessionId) ?? 0) > 0);
    if (!this.backgroundRunRefreshRequested && !needsFallback && !hasKnownRunningWork) return;
    this.backgroundRunScanInFlight = true;
    this.backgroundRunRefreshRequested = false;
    try {
      const openIds = new Set(open.map((session) => session.sessionId));
      for (const sessionId of [...this.backgroundRunCounts.keys()]) {
        if (!openIds.has(sessionId)) this.backgroundRunCounts.delete(sessionId);
      }
      for (const session of open) {
        const count = await countBackgroundRuns({
          sessionId: session.sessionId,
          cwd: session.sessionManager.getCwd(),
          sessionFile: session.sessionManager.getSessionFile(),
          parentActive: session.isStreaming,
          workingSubsessionCount: this.workingSubsessionIds(session.sessionId).length,
        }, { pluginBackgroundWork: this.pluginBackgroundWork }).catch(() => this.backgroundRunCounts.get(session.sessionId) ?? 0);
        if (count === (this.backgroundRunCounts.get(session.sessionId) ?? 0)) continue;
        this.backgroundRunCounts.set(session.sessionId, count);
        // The session may have been closed while the scan was reading disk.
        if (this.active.has(session.sessionId)) this.publishStatus(session);
      }
    } finally {
      this.backgroundRunScanInFlight = false;
    }
  }

  /**
   * The watch is keyed by the canonical working directory, the form every
   * listing row carries and the browser compares against: a session header
   * can record `~/repo` or an unresolved form, and a raw key would either
   * fail to watch or publish a directory no client recognizes.
   */
  private holdWorkspaceWatch(session: PiAgentSession): void {
    this.workspaceWatcher.hold(session.sessionId, canonicalizeStoredCwd(session.sessionManager.getCwd()));
  }

  private releaseWorkspaceWatch(session: PiAgentSession): void {
    this.workspaceWatcher.release(session.sessionId, canonicalizeStoredCwd(session.sessionManager.getCwd()));
  }

  /** What the session's extensions publish reaches the page as it changes, and what cannot be carried is logged once. */
  private watchExtensionBus(session: PiAgentSession): void {
    session.extensionBus?.watch(
      () => { if (this.active.has(session.sessionId)) this.publishStatus(session); },
      (message) => { this.logger.warn({ sessionId: session.sessionId }, message); },
      (frame) => { this.events.publish(session.sessionId, { type: "pi.event", eventType: BUS_FRAME_EVENT_TYPE, bus: frame }); },
    );
    this.declareBusChannels(session);
  }

  /** The channels the loaded extensions declare, read again whenever the set of extensions may have changed. */
  private declareBusChannels(session: PiAgentSession): void {
    const bus = session.extensionBus;
    if (bus === undefined) return;
    const declarations = busDeclarationsOf((session.resourceLoader.getExtensions?.().extensions ?? []).map((extension) => extension.path));
    for (const problem of declarations.problems) this.logger.warn({ sessionId: session.sessionId }, problem);
    bus.declare(declarations.channels);
  }

  /**
   * Every state declared for a session: what its extensions published, the daemon's own (the
   * subsessions it spawned that are still working), and the runs the plugins count, which is the
   * older `backgroundWork` form of the same thing.
   */
  private declaredStatesOf(session: PiAgentSession): DeclaredSessionState[] {
    const subsessions = this.workingSubsessionIds(session.sessionId).length;
    const counted = Math.max(0, (this.backgroundRunCounts.get(session.sessionId) ?? 0) - subsessions);
    return [
      ...(session.extensionBus?.declaredStates() ?? []),
      ...countedState("core", "subsessions", "subsession working", "subsessions working", subsessions),
      ...countedState("plugins", "background", "background run", "background runs", counted),
    ];
  }

  private watchBackgroundWork(session: PiAgentSession): void {
    this.backgroundWorkWatcher.update(this.backgroundWorkTarget(session));
  }

  private backgroundWorkTarget(session: PiAgentSession) {
    return {
      sessionId: session.sessionId,
      cwd: session.sessionManager.getCwd(),
      sessionFile: session.sessionManager.getSessionFile(),
      workPaths: declaredAgentFacts().workPaths,
    };
  }

  /**
   * Compute the live warning set for a session: runtime/resource diagnostics from
   * the active runtime (if any) plus the Anthropic subscription-auth notice. Read
   * fresh on each status publish so a rebuilt runtime or an auth/model change is
   * reflected without caching a stale snapshot.
   */
  /**
   * File each warning occurrence in the session's drawer, once. Warnings used
   * to be cards over the transcript - five of them filled the owner's phone
   * and moved the layout as they came and went; the drawer already owns
   * information that arrives on its own. Skipping (no generation bound yet)
   * must not memoize: the next bound publish files what this pass could not.
   */
  private fileWarningNotifications(session: PiAgentSession, warnings: readonly SessionWarning[]): void {
    if (warnings.length === 0) return;
    const generation = this.notificationGenerationBySession.get(session);
    if (generation === undefined) return;
    let memo = this.filedWarningsBySession.get(session);
    if (memo === undefined) {
      memo = new Set<string>();
      this.filedWarningsBySession.set(session, memo);
    }
    for (const warning of takeUnfiledWarnings(memo, warnings)) {
      const added = this.notificationStore.addNotification(generation, warning.message, warning.severity, warning.dismiss === undefined ? undefined : { warningDismiss: warning.dismiss });
      this.publishNotificationMutations(added.mutations);
    }
  }

  private warningsForSession(session: PiAgentSession): SessionWarning[] {
    const runtime = this.active.get(session.sessionId)?.runtime;
    const warnings = runtime === undefined ? [] : collectRuntimeWarnings(runtime);
    const anthropic = anthropicSubscriptionWarning(session, join(this.agentDir, "auth.json"));
    if (anthropic !== undefined) warnings.push(anthropic);
    return warnings;
  }

  /**
   * Everything this session is holding, as the browser sees it: both queues
   * merged and stamped with the correlation ids their senders minted. One
   * reader for both callers that have to hand the queue back - the status
   * projection and abort - so a message can never be reported by one and
   * dropped by the other.
   */
  /**
   * Serialize the operations that rewrite the whole queue.
   *
   * Recall has to empty the queue and put the survivors back, because the
   * runtime only offers "clear all and return them". While that is in flight
   * the queue is empty, so a prompt landing in the middle is either overtaken
   * by messages queued minutes earlier or lost behind them - the browser sees
   * its newest message read first.
   *
   * This is a real serializer, unlike runSessionEntryMutation, which is a
   * reference count feeding the activity label and waits on nothing. It is
   * deliberately narrow: it may never be held across `session.prompt()` for a
   * fresh submission, because that promise resolves when the *turn* ends, so a
   * lock around it would block every later queue operation for minutes. What
   * it protects is the rewrite window, and the enqueue call itself - not the
   * turn that follows.
   */
  private async withQueueLock<T>(session: PiAgentSession, operation: () => Promise<T> | T): Promise<T> {
    const previous = this.queueLocks.get(session.sessionId) ?? Promise.resolve();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    this.queueLocks.set(session.sessionId, previous.then(() => held));
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private pendingMessageCount(session: PiAgentSession): number {
    return this.queuedMessages(session).length;
  }

  private hasQueuedMessageText(session: PiAgentSession, text: string): boolean {
    return this.queuedMessages(session).some((message) => message.text === text);
  }
}

/**
 * The level a notify is drawn at. pi draws any type other than a warning or an error as a status
 * line, and a plain-JS extension can pass any string; an unknown level used to fail the frame and
 * lose the line (review triage, extension UI steps 2-3).
 */
function noticeLevel(type: unknown): ExtensionNoticeLevel {
  return type === "warning" || type === "error" ? type : "info";
}

function previewResponseFromPlan(plan: SessionCleanupPlan): ClientSessionCleanupPreviewResponse {
  return {
    generatedAt: plan.generatedAt,
    thresholds: plan.thresholds,
    projects: plan.projects,
    totals: plan.totals,
    ...(plan.skippedBusySessionIds.length === 0 ? {} : { skippedBusySessionIds: plan.skippedBusySessionIds }),
  };
}

function uniqueBulkSessionRefs(refs: readonly SessionBulkMutationRef[]): SessionBulkMutationRef[] {
  const seen = new Set<string>();
  const unique: SessionBulkMutationRef[] = [];
  for (const ref of refs) {
    const key = `${ref.cwd}\0${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(ref);
  }
  return unique;
}

function bulkRefToSessionRef(ref: SessionBulkMutationRef): PiSessionRef {
  return { id: ref.id, cwd: ref.cwd };
}

function findArchivedRecordForBulkRef(records: readonly ArchivedSessionRecord[], ref: SessionBulkMutationRef): ArchivedSessionRecord | undefined {
  return records.find((record) => record.cwd === ref.cwd && (record.sessionId === ref.id || record.sessionId.startsWith(ref.id)));
}

function findListedSessionForBulkRef(context: BulkSessionRefContext, ref: SessionBulkMutationRef): PiSessionListEntry | undefined {
  return findSessionByIdOrPrefix(context.sessionsByCwd.get(ref.cwd) ?? [], ref.id);
}

function findSessionByIdOrPrefix(sessions: readonly PiSessionListEntry[], sessionId: string): PiSessionListEntry | undefined {
  return sessions.find((session) => session.id === sessionId) ?? sessions.find((session) => session.id.startsWith(sessionId));
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function modelToClientModel(model: PiAgentSession["model"]): ClientSessionModel {
  if (model === undefined) return {};
  const name = getString(model, "name");
  const reasoning = getProperty(model, "reasoning");
  const label = getString(model, "label");
  return {
    provider: model.provider,
    id: model.id,
    ...(name === undefined ? {} : { name }),
    contextWindow: model.contextWindow,
    ...(reasoning === undefined ? {} : { reasoning }),
    ...(label === undefined || label === "" ? {} : { label }),
  };
}

/** The scope source pi's enabled-id precedence reads from: live scope, settings patterns, runtime catalog. */
function sessionScopeSource(session: PiAgentSession): { settingsManager: PiAgentSession["settingsManager"]; modelRuntime: PiAgentSession["modelRuntime"]; scopedModels: PiAgentSession["scopedModels"] } {
  return { settingsManager: session.settingsManager, modelRuntime: session.modelRuntime, scopedModels: session.scopedModels };
}

function catalogEntryToClientModel(entry: EnabledModelCatalogEntry<AgentModel>): ClientSessionModelCatalogEntry {
  const rank = getProperty(entry.model, "rank");
  const boundedRank = typeof rank === "number" && !Number.isNaN(rank) ? Math.max(-Number.MAX_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, rank)) : undefined;
  return { ...modelToClientModel(entry.model), ...(boundedRank === undefined ? {} : { rank: boundedRank }), provider: entry.model.provider, id: entry.model.id, enabled: entry.enabled };
}
function notificationIdentityForSession(session: PiAgentSession): { sessionId: string; cwd: string } {
  return {
    sessionId: session.sessionId,
    cwd: canonicalizeStoredCwd(session.sessionManager.getCwd()),
  };
}

/** Where a fact this service reports happened; the fact feed adds the project and workspace. */
function factScope(sessionId: string, cwd: string): SessionScope {
  return { machineId: "local", sessionId, cwd };
}

/** A session the daemon holds open, as a listing row, before its file says more about it. */
/** A busy state that is a count of something, said in the singular or the plural; none when the count is zero. */
function countedState(owner: string, id: string, one: string, many: string, count: number): DeclaredSessionState[] {
  return count === 0 ? [] : [{ owner, id, label: `${String(count)} ${count === 1 ? one : many}`, tone: "accent", busy: true, count }];
}

function freshClientSession(session: PiAgentSession, cwd: string): ClientSession {
  const created = session.sessionManager.getHeader?.()?.timestamp ?? new Date().toISOString();
  return {
    id: session.sessionId,
    path: session.sessionFile ?? "",
    cwd,
    persisted: sessionFileExists(session.sessionFile),
    created,
    modified: created,
    messageCount: readableMessageCount(session.sessionManager.getBranch()),
    firstMessage: firstUserMessageOf(session.sessionManager.getEntries?.() ?? session.sessionManager.getBranch()) ?? "",
    ...(session.sessionName === undefined ? {} : { name: session.sessionName }),
  };
}

function clientSessionFromListEntry(session: PiSessionListEntry): ClientSession {
  return {
    id: session.id,
    path: session.path,
    cwd: session.cwd,
    persisted: true,
    ...(session.cwdMissing === true ? { cwdMissing: true } : {}),
    ...(session.name === undefined ? {} : { name: session.name }),
    created: session.created.toISOString(),
    modified: session.modified.toISOString(),
    messageCount: session.messageCount,
    firstMessage: session.firstMessage,
    ...(session.parentSessionPath === undefined ? {} : { parentSessionPath: session.parentSessionPath }),
  };
}

function archiveInputFromActiveSession(session: PiAgentSession): ArchiveSessionInput {
  const sessionFile = session.sessionFile;
  if (sessionFile === undefined || sessionFile === "") throw new Error("Session is not persisted");
  const parentSessionPath = session.sessionManager.getHeader?.()?.parentSession;
  return {
    sessionId: session.sessionId,
    cwd: session.sessionManager.getCwd(),
    path: sessionFile,
    created: new Date().toISOString(),
    modified: new Date().toISOString(),
    messageCount: readableMessageCount(session.sessionManager.getBranch()),
    firstMessage: "",
    ...(session.sessionName === undefined ? {} : { name: session.sessionName }),
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
  };
}

function archiveCandidateFromListEntry(session: PiSessionListEntry): WorkspaceArchiveCandidate {
  return {
    id: session.id,
    path: session.path,
    cwd: session.cwd,
    archived: false,
    listEntry: session,
    ...(session.parentSessionPath === undefined ? {} : { parentSessionPath: session.parentSessionPath }),
  };
}

function archiveCandidateFromArchivedRecord(record: ArchivedSessionRecord, fallback: PiSessionListEntry | undefined): WorkspaceArchiveCandidate | undefined {
  const path = record.originalPath ?? fallback?.path;
  if (path === undefined) return undefined;
  const parentSessionPath = record.parentSessionPath ?? fallback?.parentSessionPath;
  return {
    id: record.sessionId,
    path,
    cwd: record.cwd,
    archived: true,
    ...(fallback === undefined ? {} : { listEntry: fallback }),
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
  };
}

function archiveCandidateFromActiveSession(session: PiAgentSession, archived: boolean): WorkspaceArchiveCandidate {
  const sessionFile = session.sessionFile;
  if (sessionFile === undefined || sessionFile === "") throw new Error("Session is not persisted");
  const parentSessionPath = session.sessionManager.getHeader?.()?.parentSession;
  return {
    id: session.sessionId,
    path: sessionFile,
    cwd: session.sessionManager.getCwd(),
    archived,
    activeSession: session,
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
  };
}

function archiveInputFromCandidate(candidate: WorkspaceArchiveCandidate): ArchiveSessionInput {
  if (candidate.listEntry !== undefined) return archiveInputFromListEntry(candidate.listEntry);
  if (candidate.activeSession !== undefined) return archiveInputFromActiveSession(candidate.activeSession);
  throw new Error(`Session is not available for archiving: ${candidate.id}`);
}

/**
 * Whose start the working clock shows. A `!` or `!!` shell run is not the agent's turn: anchored on the
 * last user message it read the previous turn's age (3h 1m for a 12 s sleep, 2026-10-05).
 */
type WorkingClock = "turn" | "shell" | "none";

function workingClock(session: PiAgentSession): WorkingClock {
  if (session.isStreaming || session.isCompacting) return "turn";
  return session.isBashRunning ? "shell" : "none";
}

function sessionDisplayName(session: PiAgentSession): string {
  return session.sessionName ?? session.sessionId;
}

const FOLDER_SESSION_LABEL_MAX_LENGTH = 60;

function firstUserText(branch: readonly unknown[]): string | undefined {
  for (const entry of branch) {
    if (!isRecord(entry) || entry["type"] !== "message") continue;
    const message = entry["message"];
    if (!isRecord(message) || message["role"] !== "user") continue;
    const content = message["content"];
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return undefined;
    for (const part of content) {
      if (isRecord(part) && part["type"] === "text" && typeof part["text"] === "string") return part["text"];
    }
    return undefined;
  }
  return undefined;
}

/** How a session open in a folder is named to the reader: its name, else how it began. */
function folderSessionLabel(session: PiAgentSession): string {
  if (session.sessionName !== undefined && session.sessionName !== "") return session.sessionName;
  const line = firstUserText(session.sessionManager.getBranch())?.replace(/\s+/g, " ").trim() ?? "";
  if (line === "") return session.sessionId;
  return line.length > FOLDER_SESSION_LABEL_MAX_LENGTH ? `${line.slice(0, FOLDER_SESSION_LABEL_MAX_LENGTH - 1)}…` : line;
}

/**
 * An archived session's row: what the archive recorded, filled in from its file's listing. The
 * count is the listed file's while the file is listed: a record keeps the count taken when it was
 * archived, and one taken from a listing before Q19 counted every message entry rather than what
 * the conversation shows (owner, Q19 2026-10-10).
 */
function clientSessionFromArchivedRecord(record: ArchivedSessionRecord, listed: PiSessionListEntry | undefined): ClientSession | undefined {
  const path = record.originalPath ?? listed?.path;
  const created = record.created ?? listed?.created.toISOString();
  const modified = record.modified ?? listed?.modified.toISOString();
  const messageCount = listed?.messageCount ?? record.messageCount;
  const firstMessage = record.firstMessage ?? listed?.firstMessage;
  if (path === undefined || created === undefined || modified === undefined || messageCount === undefined || firstMessage === undefined) return undefined;
  const name = record.name ?? listed?.name;
  const parentSessionPath = record.parentSessionPath ?? listed?.parentSessionPath;
  return {
    id: record.sessionId,
    path,
    cwd: record.cwd,
    ...(name === undefined ? {} : { name }),
    created,
    modified,
    messageCount,
    firstMessage,
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
    archived: true,
    archivedAt: record.archivedAt,
  };
}

function addSessionName(names: Set<string>, name: string | undefined): void {
  const trimmed = name?.replace(/\s+/g, " ").trim();
  if (trimmed !== undefined && trimmed !== "") names.add(trimmed);
}

function compareArchivedRecords(a: ArchivedSessionRecord, b: ArchivedSessionRecord): number {
  return archivedTimestamp(b) - archivedTimestamp(a);
}

function archivedTimestamp(record: ArchivedSessionRecord): number {
  const time = Date.parse(record.archivedAt);
  return Number.isNaN(time) ? 0 : time;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

interface TrackedSubsessionSessionIdentity {
  sessionId: string;
  sessionFile: string | undefined;
  sessionManager: PiSessionManager;
  cwd: string;
}

async function verifiedTrackedSubsessionLink(
  managers: Pick<PiSessionManagerGateway, "open">,
  session: TrackedSubsessionSessionIdentity,
): Promise<TrackedSubsessionLink | undefined> {
  // Child markers are only hints; the current child header and reciprocal
  // parent custom link must agree on the exact ids and files before relinking.
  const entries = session.sessionManager.getEntries?.() ?? session.sessionManager.getBranch();
  let marker: PersistedChildSubsessionLink | undefined;
  for (const entry of entries) {
    const parsed = parsePersistedChildSubsessionLink(entry);
    if (parsed?.spawnedSessionId === session.sessionId) marker = parsed;
  }
  if (marker === undefined) return undefined;

  const childSessionFile = nonEmptyString(session.sessionFile);
  if (childSessionFile === undefined) return undefined;
  const childHeader = await readSessionHeaderSummary(childSessionFile);
  if (childHeader?.id !== session.sessionId) return undefined;
  const parentSessionFile = nonEmptyString(childHeader.parentSession);
  if (parentSessionFile === undefined) return undefined;
  const parentHeader = await readSessionHeaderSummary(parentSessionFile);
  if (parentHeader?.id !== marker.spawnedBySessionId) return undefined;

  const parentLink = findReciprocalParentSubsessionLink(
    managers,
    parentSessionFile,
    marker.spawnedBySessionId,
    session.sessionId,
    childSessionFile,
  );
  if (parentLink === undefined) return undefined;
  return {
    parentSessionId: marker.spawnedBySessionId,
    childSessionId: session.sessionId,
    childSessionFile,
    parentSessionFile,
    cwd: parentLink.cwd ?? session.cwd,
  };
}

function findReciprocalParentSubsessionLink(
  managers: Pick<PiSessionManagerGateway, "open">,
  parentSessionFile: string,
  parentSessionId: string,
  childSessionId: string,
  childSessionFile: string,
): PersistedParentSubsessionLink | undefined {
  let parentManager: PiSessionManager;
  try {
    parentManager = managers.open(parentSessionFile);
  } catch {
    return undefined;
  }
  const entries = parentManager.getEntries?.() ?? parentManager.getBranch();
  for (const entry of entries) {
    const link = parsePersistedParentSubsessionLink(entry);
    if (link === undefined) continue;
    if (link.spawnedBySessionId !== parentSessionId || link.spawnedSessionId !== childSessionId) continue;
    if (link.spawnedSessionFile === undefined || !sessionPathsEqual(link.spawnedSessionFile, childSessionFile)) continue;
    return link;
  }
  return undefined;
}

function trackedSubsessionLinkFromParentLink(parentSessionId: string, link: PersistedParentSubsessionLink, parentSessionFile: string): TrackedSubsessionLink {
  return {
    parentSessionId,
    childSessionId: link.spawnedSessionId,
    ...(link.spawnedSessionFile === undefined ? {} : { childSessionFile: link.spawnedSessionFile }),
    parentSessionFile,
    ...(link.cwd === undefined ? {} : { cwd: link.cwd }),
  };
}

function persistedParentSubsessionLinkData(link: TrackedSubsessionLink): Record<string, unknown> {
  return {
    version: 1,
    spawnedBySessionId: link.parentSessionId,
    spawnedSessionId: link.childSessionId,
    ...(link.childSessionFile === undefined ? {} : { spawnedSessionFile: link.childSessionFile }),
    ...(link.cwd === undefined ? {} : { cwd: link.cwd }),
  };
}

function persistedChildSubsessionLinkData(parentSessionId: string, childSessionId: string): Record<string, unknown> {
  return {
    version: 1,
    spawnedBySessionId: parentSessionId,
    spawnedSessionId: childSessionId,
  };
}

function parsePersistedParentSubsessionLink(entry: unknown): PersistedParentSubsessionLink | undefined {
  if (!isRecord(entry) || entry["type"] !== "custom" || entry["customType"] !== SUBSESSION_LINK_CUSTOM_TYPE) return undefined;
  const data = entry["data"];
  if (!isRecord(data)) return undefined;
  const spawnedBySessionId = getString(data, "spawnedBySessionId");
  const spawnedSessionId = getString(data, "spawnedSessionId");
  if (spawnedBySessionId === undefined || spawnedBySessionId === "" || spawnedSessionId === undefined || spawnedSessionId === "") return undefined;
  const spawnedSessionFile = getString(data, "spawnedSessionFile");
  const cwd = getString(data, "cwd");
  return {
    spawnedBySessionId,
    spawnedSessionId,
    ...(spawnedSessionFile === undefined || spawnedSessionFile === "" ? {} : { spawnedSessionFile }),
    ...(cwd === undefined || cwd === "" ? {} : { cwd }),
  };
}

function parsePersistedChildSubsessionLink(entry: unknown): PersistedChildSubsessionLink | undefined {
  if (!isRecord(entry) || entry["type"] !== "custom" || entry["customType"] !== SUBSESSION_CHILD_LINK_CUSTOM_TYPE) return undefined;
  const data = entry["data"];
  if (!isRecord(data)) return undefined;
  const spawnedBySessionId = getString(data, "spawnedBySessionId");
  const spawnedSessionId = getString(data, "spawnedSessionId");
  if (spawnedBySessionId === undefined || spawnedBySessionId === "" || spawnedSessionId === undefined || spawnedSessionId === "") return undefined;
  return { spawnedBySessionId, spawnedSessionId };
}

function nonEmptyString(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

function subsessionHydratedParentKey(parentSessionId: string, parentSessionFile: string | undefined): string {
  return `${parentSessionId}\0${parentSessionFile ?? ""}`;
}

function sessionPathsEqual(a: string, b: string): boolean {
  return cwdPathsEqual(a, b);
}

function sessionFileExists(sessionFile: string | undefined): sessionFile is string {
  if (sessionFile === undefined || sessionFile === "") return false;
  try {
    return statSync(sessionFile).isFile();
  } catch {
    return false;
  }
}

function sessionFileMatches(session: PiAgentSession, expectedSessionFile: string | undefined): boolean {
  const sessionFile = nonEmptyString(session.sessionFile);
  return sessionFile !== undefined && expectedSessionFile !== undefined && sessionPathsEqual(sessionFile, expectedSessionFile);
}

function activeSessionFileMatches(active: ActiveSession<PiSessionRuntime>, expectedSessionFile: string | undefined): boolean {
  return sessionFileMatches(active.runtime.session, expectedSessionFile);
}

function trackedLinkParentFileMatches(link: TrackedSubsessionLink, parentSessionFile: string): boolean {
  return link.parentSessionFile !== undefined && sessionPathsEqual(link.parentSessionFile, parentSessionFile);
}

async function sessionFileHeaderMatches(sessionFile: string, expected: { sessionId: string; parentSessionFile?: string | undefined }): Promise<boolean> {
  const header = await readSessionHeaderSummary(sessionFile);
  if (header?.id !== expected.sessionId) return false;
  if (expected.parentSessionFile === undefined) return true;
  return header.parentSession !== undefined && sessionPathsEqual(header.parentSession, expected.parentSessionFile);
}

async function clearParentSession(sessionFile: string): Promise<void> {
  const content = await readFile(sessionFile, "utf8");
  const newlineIndex = content.indexOf("\n");
  const firstLine = newlineIndex === -1 ? content : content.slice(0, newlineIndex);
  const rest = newlineIndex === -1 ? "" : content.slice(newlineIndex);
  const header: unknown = JSON.parse(firstLine);
  if (!isRecord(header) || header["type"] !== "session") throw new Error("Invalid session file header");
  if (header["parentSession"] === undefined) return;
  delete header["parentSession"];
  await writeFile(sessionFile, `${JSON.stringify(header)}${rest}`, "utf8");
}

function clearParentSessionHeader(sessionManager: PiSessionManager): void {
  const header = sessionManager.getHeader?.();
  if (header !== undefined && header !== null) delete header.parentSession;
}

/**
 * When the session last changed on its current branch, excluding cache-warming bookkeeping.
 * After tree navigation this can be older than the listing's file time; consumers keep the newer
 * of the two, so an older branch never moves the board (B28).
 */
function branchActivityAt(manager: PiSessionManager): string | undefined {
  return lastSessionActivityAt(manager.getLeafEntry?.(), (id) => manager.getEntry?.(id));
}

function branchFactsOf(session: PiAgentSession, retrying: ReadonlySet<string>): BranchFacts {
  const branch = session.sessionManager.getBranch();
  const stats = session.getSessionStats();
  return {
    messageCount: readableMessageCount(branch, retrying),
    tokens: stats.tokens,
    cost: stats.cost,
    contextUsage: stats.contextUsage,
    turnStartedAt: turnStartedAtFromBranch(branch),
  };
}

/**
 * When the working turn began, read from the transcript itself.
 *
 * The turn's start is its last input boundary: the newest user message (a
 * submitted prompt, a steer, an answered question) or the newest custom entry
 * that triggered a turn. Scanning from the tail skips assistant and tool
 * entries so mid-turn activity cannot move the anchor; a branch with no input
 * at all yields undefined, and the client then clocks from when it first saw
 * the session working, which is at least an honest lower bound.
 */
export function turnStartedAtFromBranch(branch: readonly unknown[]): string | undefined {
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (!isRecord(entry)) continue;
    if (entry["type"] === "custom_message") {
      const details = entry["details"];
      if (isRecord(details) && typeof details["timestamp"] === "number") return new Date(details["timestamp"]).toISOString();
      continue;
    }
    if (entry["type"] !== "message") continue;
    const message = entry["message"];
    if (!isRecord(message) || message["role"] !== "user") continue;
    if (typeof entry["timestamp"] === "string") return entry["timestamp"];
    if (typeof message["timestamp"] === "string") return message["timestamp"];
    return undefined;
  }
  return undefined;
}

/** Work a teardown or a Stop waits for, bounded so a handoff that never lands cannot hold it. */
async function withinHandoffBound(work: Promise<unknown>): Promise<"done" | "timed out"> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<"timed out">((resolve) => { timer = setTimeout(() => { resolve("timed out"); }, TEARDOWN_TAKE_BACK_MS); });
  try {
    return await Promise.race([work.then(() => "done" as const), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What waits for the agent: the messages pi holds, then the inbox, each message once.
 *
 * pi's holdings are its queued message objects (`SdkPromptQueue.shown`), never its shown text
 * lists: those drop the first equal text at each commit, so a repeat ("continue", an empty photo
 * caption) used to vanish from the queue, or stay after it was read. An object carries the id of
 * the handoff proven to own it; one an extension queued carries none. Ids leave as their senders
 * know them; a local hold id stays here. A message the daemon holds says how many images it
 * carries. A queued command a device sent names its command row, which that device draws instead.
 */
function queuedMessagesFromSession(session: PiAgentSession, inbox: readonly OwnedQueueEntry[], records: readonly HeldSteerRecord[], queue: SdkPromptQueue): QueuedSessionMessage[] {
  const lanes = queue.shown(sdkQueueSnapshot(session.agent)).map(sdkLaneEntry);
  const joined: { kind: QueuedPromptKind; text: string; clientMessageId?: string; imageCount?: number; commandClientMessageId?: string }[] = [
    ...lanes.map((entry) => {
      const held = records.find((record) => record.clientMessageId === entry.clientMessageId)?.entry;
      const commandClientMessageId = held?.command?.clientMessageId;
      return { ...entry, ...(held === undefined ? {} : { imageCount: held.images.length }), ...(commandClientMessageId === undefined ? {} : { commandClientMessageId }) };
    }),
    ...inbox.map((entry) => ({ kind: entry.lane, text: entry.text, ...(entry.clientMessageId === undefined ? {} : { clientMessageId: entry.clientMessageId }), imageCount: entry.images.length, ...(entry.command?.clientMessageId === undefined ? {} : { commandClientMessageId: entry.command.clientMessageId }) })),
  ];
  const seen = new Set<string>();
  return joined.flatMap((message): QueuedSessionMessage[] => {
    const key = message.clientMessageId;
    if (key !== undefined && seen.has(key)) return [];
    if (key !== undefined) seen.add(key);
    const id = publishedId(key);
    return [{ kind: message.kind, text: message.text, ...(id === undefined ? {} : { clientMessageId: id }), ...(message.imageCount === undefined ? {} : { imageCount: message.imageCount }), ...(message.commandClientMessageId === undefined ? {} : { commandClientMessageId: message.commandClientMessageId }) }];
  });
}

/**
 * Correlation ids come from a browser, so they are untrusted input: accept a
 * short opaque string and ignore anything else rather than letting an oversized
 * value into per-session state.
 */
function parseClientMessageId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 200) return undefined;
  return trimmed;
}

function userTextMessage(text: string): { role: "user"; content: string } {
  return { role: "user", content: text };
}

/**
 * Build the optimistic user message echoed to clients. When images are present
 * we mirror pi's content-array shape (`[{type:"text"}, {type:"image"}, ...]`) so
 * the local echo matches what pi persists in the session branch.
 */
function userMessage(text: string, images: ImageContent[]): { role: "user"; content: string | (ImageContent | { type: "text"; text: string })[] } {
  if (images.length === 0) return userTextMessage(text);
  const content: (ImageContent | { type: "text"; text: string })[] = [];
  if (text !== "") content.push({ type: "text", text });
  content.push(...images);
  return { role: "user", content };
}

/**
 * The transcript, as the browser receives it. What this pushes is what the
 * reader can see, so `readableMessageCount` counts exactly this set - the two
 * disagreed for as long as they were written from separate rules.
 */
function historyMessages(session: PiAgentSession): unknown[] {
  return historyMessagesFromEntries(session.sessionManager.getBranch());
}

/**
 * Bound a tool result on its way into a transcript page.
 *
 * The live path bounds each event as it is emitted, but a page is assembled
 * straight from the stored branch, and that is the path that answered a
 * hundred-message request with 15.6 MB - five results being two thirds of it.
 * Bounding only the live event left the page exactly as heavy as before.
 */
function historyMessagesFromEntries(entries: readonly unknown[]): unknown[] {
  return branchMessages(entries).map(boundToolResultMessage);
}

/**
 * A transcript page with the head it was read at, each message naming its entry.
 *
 * Ids are attached to the page's slice only: a 69k-message branch is not copied a second time
 * to label messages nobody asked for.
 */
/** A session file's entries as the SDK parses them, or undefined when it cannot be read. */
async function readSessionFileEntries(path: string): Promise<FileEntry[] | undefined> {
  try {
    return parseSessionEntries(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

/** What a session's extensions draw with, when its runtime is open: their renderers and its directory. */
interface TranscriptDrawing {
  readonly renderers: ExtensionRenderers;
  readonly cwd: string;
  /** pi's `setToolsExpanded` for the session: rows drawn while it holds are drawn expanded; rows drawn before the change are not redrawn, unlike pi. */
  readonly expanded: boolean;
  /** pi's `outputPad` setting, handed to tool renderers as pi does. */
  readonly outputPad: number;
}

/** pi's `outputPad` when its settings do not say (pi 1.1.0 `SettingsManager.getOutputPad`). */
const PI_DEFAULT_OUTPUT_PAD = 1;

/**
 * `drawing` is the session's when its runtime is open: the custom entries its extensions draw
 * become rows, and the page's custom rows and extension tool rows carry what the extensions draw
 * for them. Only the page's slice is drawn. A session read without its runtime has none
 * (pi-insertion-points.md).
 */
function transcriptPage(entries: readonly unknown[], page?: { before?: number; limit?: number }, drawing?: TranscriptDrawing, retrying?: ReadonlySet<string>): ClientMessagePage {
  const rows = branchTranscript(entries, shownEntriesOf(drawing?.renderers), retrying);
  const paged = pageMessagesAtSafeBoundary(rows.map((row) => boundToolResultMessage(row.message)), page);
  const argsByCall = drawing === undefined ? new Map<string, unknown>() : toolCallArgsOf(paged.messages);
  const messages = paged.messages.map((sent, index) => {
    const entryId = rows[paged.start + index]?.entryId;
    const message = withDeferredUserImages(sent, entryId);
    return withEntryId(drawing === undefined ? message : withDisplayText(withToolDrawing(withDrawing(message, drawing, entryId), drawing, argsByCall), drawing.renderers), entryId);
  });
  return { ...paged, messages, head: transcriptHead(rows), ...(drawing === undefined ? { undrawn: true as const } : {}) };
}

/** A live message with its transformed markdown, as the same message read from history carries it. */
function withMarkdownDisplay(event: SessionUiEvent, renderers: ExtensionRenderers): SessionUiEvent {
  if (event.type !== "message.end" || event.message === undefined) return event;
  const displayed = withDisplayText(event.message, renderers);
  return displayed === event.message ? event : { ...event, message: displayed };
}

const MARKDOWN_KIND_OF_ROLE: Readonly<Record<string, MarkdownKind>> = { user: "user", assistant: "assistant" };

/**
 * A user or assistant message with `displayText` beside each text the session's markdown
 * transformers change (slice 3): on a string content, the message; otherwise the text or thinking
 * part. The text itself is kept: copying, quoting and history read what was said, and the page
 * draws `displayText`.
 */
function withDisplayText(message: unknown, renderers: ExtensionRenderers): unknown {
  if (!isRecord(message)) return message;
  const kind = MARKDOWN_KIND_OF_ROLE[getString(message, "role") ?? ""];
  if (kind === undefined) return message;
  const content = message["content"];
  if (typeof content === "string") {
    const displayText = transformedMarkdown(renderers, content, kind);
    return displayText === undefined ? message : { ...message, displayText };
  }
  if (!isUnknownArray(content)) return message;
  const displayed = content.map((part) => {
    if (!isRecord(part)) return part;
    const thinking = getString(part, "type") === "thinking";
    const text = thinking ? getString(part, "thinking") : getString(part, "type") === "text" ? getString(part, "text") : undefined;
    if (text === undefined) return part;
    const displayText = transformedMarkdown(renderers, text, thinking ? "assistant-thinking" : kind);
    return displayText === undefined ? part : { ...part, displayText };
  });
  return displayed.some((part, index) => part !== content[index]) ? { ...message, content: displayed } : message;
}

/** Each tool call's arguments on a page, so its result can be drawn with them; a call on an earlier page is not known. */
function toolCallArgsOf(messages: readonly unknown[]): Map<string, unknown> {
  const args = new Map<string, unknown>();
  for (const message of messages) {
    if (!isRecord(message) || message["role"] !== "assistant") continue;
    const content = message["content"];
    if (!isUnknownArray(content)) continue;
    for (const part of content) {
      const id = getString(part, "id");
      if (getString(part, "type") === "toolCall" && id !== undefined) args.set(id, getProperty(part, "arguments"));
    }
  }
  return args;
}

/**
 * An assistant message's tool calls with `drawnCall` where an extension draws them, and a tool
 * result with `drawnResult` (slice 2). A call or result without its tool name or call id is left
 * to PI WEB's card: a renderer is told the call it draws, and an invented id is not one.
 */
function withToolDrawing(message: unknown, drawing: TranscriptDrawing, argsByCall: ReadonlyMap<string, unknown>): unknown {
  if (!isRecord(message)) return message;
  if (message["role"] === "toolResult") {
    const toolName = getString(message, "toolName");
    const toolCallId = getString(message, "toolCallId");
    if (toolName === undefined || toolCallId === undefined) return message;
    const drawnResult = drawToolResult(drawing.renderers, { toolName, toolCallId, args: argsByCall.get(toolCallId), cwd: drawing.cwd, expanded: drawing.expanded, outputPad: drawing.outputPad }, { result: message, isError: message["isError"] === true, isPartial: false, durationMs: recordedDurationMs(message) });
    return drawnResult === undefined ? message : { ...message, drawnResult };
  }
  const content = message["content"];
  if (message["role"] !== "assistant" || !isUnknownArray(content)) return message;
  const drawnContent = content.map((part) => {
    const toolName = getString(part, "name");
    const toolCallId = getString(part, "id");
    if (getString(part, "type") !== "toolCall" || toolName === undefined || toolCallId === undefined || !isRecord(part)) return part;
    const drawnCall = drawToolCall(drawing.renderers, { toolName, toolCallId, args: part["arguments"], cwd: drawing.cwd, expanded: drawing.expanded, outputPad: drawing.outputPad });
    return drawnCall === undefined ? part : { ...part, drawnCall };
  });
  return drawnContent.some((part, index) => part !== content[index]) ? { ...message, content: drawnContent } : message;
}

function shownEntriesOf(renderers: ExtensionRenderers | undefined): ((customType: string) => boolean) | undefined {
  return renderers === undefined ? undefined : (customType) => showsCustomEntry(renderers, customType);
}

/**
 * A custom row with the extension's drawing beside it (`drawn`). The renderer gets the custom
 * message as pi hands it; a custom entry is rebuilt from its row (`type`, `customType`, `data`,
 * `id`, `timestamp`), which is what an entry renderer reads, without the tree fields the
 * projection does not carry.
 */
function withDrawing(message: unknown, drawing: TranscriptDrawing, entryId: string | undefined): unknown {
  if (!isRecord(message) || message["role"] !== "custom") return message;
  const customType = getString(message, "customType");
  if (customType === undefined) return message;
  const fromEntry = message["source"] === "entry";
  const value = fromEntry
    ? { type: "custom", customType, data: message["details"], ...(entryId === undefined ? {} : { id: entryId }), ...(getString(message, "timestamp") === undefined ? {} : { timestamp: getString(message, "timestamp") }) }
    : { display: true, ...message };
  const drawn = drawCustomRow(drawing.renderers, fromEntry ? "entry" : "message", customType, value, drawing.expanded);
  return drawn === undefined ? message : { ...message, drawn };
}

/** A live custom message carries the extension's drawing, as the same row read from history does. */
function withCustomDrawing(event: SessionUiEvent, drawing: TranscriptDrawing): SessionUiEvent {
  if (event.type !== "message.end" || event.message === undefined) return event;
  const drawn = withDrawing(event.message, drawing, undefined);
  return drawn === event.message ? event : { ...event, message: drawn };
}

/**
 * A tool execution event of a call another tool made through `ctx.executeTool()` (a codemode
 * script's reads and commands). It makes no transcript row, as in pi's terminal: the calling tool
 * is the one row the model issued, and its own drawing lists the calls it made, live and after a
 * reload alike. A row per nested call appeared only live and vanished on reload (owner,
 * 2026-10-12: "A, follow pi"). The session step still reads these events.
 */
function isNestedToolEvent(event: unknown): boolean {
  return getString(event, "type")?.startsWith("tool_execution_") === true && getString(event, "parentToolCallId") !== undefined;
}

/** How full the session's context is by pi's own measure, when pi can tell; a measure that throws tells nothing. */
function measuredContext(session: PiAgentSession): Pick<CompactionFailure, "context"> {
  try {
    const usage = session.getContextUsage();
    return usage?.tokens == null ? {} : { context: { tokens: usage.tokens, contextWindow: usage.contextWindow } };
  } catch {
    return {};
  }
}

/**
 * The row a custom entry appended during the run makes, when the session shows it: pi's terminal
 * draws it on `entry_appended`, and the page learns it the same way rather than at the next read.
 */
function shownAppendedEntry(event: unknown, drawing: TranscriptDrawing): unknown {
  if (getString(event, "type") !== "entry_appended") return undefined;
  const entry = getProperty(event, "entry");
  if (getString(entry, "type") !== "custom") return undefined;
  const customType = getString(entry, "customType");
  if (customType === undefined || !showsCustomEntry(drawing.renderers, customType)) return undefined;
  const entryId = getString(entry, "id");
  const row = customEntryRow(entry, customType);
  return withEntryId(withDrawing(row, drawing, entryId), entryId);
}

/** A message the reader sent, its images addressed by the entry the page read it from (deferredImages.ts, r158). */
function withDeferredUserImages(message: unknown, entryId: string | undefined): unknown {
  if (!isRecord(message) || message["role"] !== "user" || entryId === undefined) return message;
  const content = message["content"];
  const deferred = deferImages(content, { entryId });
  return deferred === content ? message : { ...message, content: deferred };
}

function withEntryId(message: unknown, entryId: string | undefined): unknown {
  return entryId === undefined || !isRecord(message) ? message : { ...message, entryId };
}

function boundToolResultMessage(message: unknown): unknown {
  if (!isRecord(message) || message["role"] !== "toolResult") return message;
  const content = message["content"];
  if (typeof content === "string") {
    const limited = boundToolResultText(content);
    return limited.truncated ? { ...message, content: [{ type: "text", text: limited.text, truncatedBytes: limited.totalBytes }] } : message;
  }
  if (!isUnknownArray(content)) return message;
  const bounded = deferImages(boundToolResultContent(content), toolCallOwner(getString(message, "toolCallId")));
  return bounded === content ? message : { ...message, content: bounded };
}

/** custom entry type used to persist parent -> child subsession links outside LLM context. */
const SUBSESSION_LINK_CUSTOM_TYPE = "pi-web.subsession.link";

/** custom entry type used to mark a child as created by the subsession route. */
const SUBSESSION_CHILD_LINK_CUSTOM_TYPE = "pi-web.subsession.spawned";

/** customType marking a parent-facing subsession-completion notice. */
const SUBSESSION_NOTIFICATION_CUSTOM_TYPE = "subsession.completion";

const SUBSESSION_NOTIFICATION_MAX_OUTPUT_CHARS = 2000;

/** Avoid duplicating a partial result in context when deliberate inspection can return the full output. */
function formatSubsessionNotificationOutput(childSessionId: string, text: string): string {
  if (text.length > SUBSESSION_NOTIFICATION_MAX_OUTPUT_CHARS) {
    return `Output from subsession ${childSessionId} was too long for this completion notice (${String(text.length)} characters) and was omitted. It is the child session's last reply.`;
  }
  return `--- SUBSESSION OUTPUT: ${childSessionId} ---\n${text === "" ? "(no output)" : text}`;
}

/** Most recent assistant text from a history message list, or "" if none. */
function finalAssistantText(messages: readonly unknown[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!isRecord(message) || message["role"] !== "assistant") continue;
    const content = message["content"];
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) continue;
    const texts: string[] = [];
    for (const part of content) {
      if (isRecord(part) && part["type"] === "text" && typeof part["text"] === "string") texts.push(part["text"]);
    }
    if (texts.length > 0) return texts.join("\n").trim();
  }
  return "";
}

/**
 * Streaming text/thinking deltas that never change session status on their
 * own. Other `message_update` shapes (usage updates, completed parts) can
 * still affect status, so only the token-stream hotspots are skipped.
 */
function isStreamingDeltaEvent(event: unknown): boolean {
  if (getString(event, "type") !== "message_update") return false;
  const assistantMessageEvent = getProperty(event, "assistantMessageEvent");
  const deltaType = getString(assistantMessageEvent, "type");
  return deltaType === "text_delta" || deltaType === "thinking_delta" || deltaType === "toolcall_delta";
}

/** The events that end work a reader's Stop can land in without a reply to carry it. */
/** Above this a transcript is not opened at start to add the interrupted-run row: opening parses the whole file. */
const RUN_INTERRUPTED_ROW_MAX_FILE_BYTES = 64 * 1024 * 1024;

const STOP_SETTLING_EVENTS: ReadonlySet<string> = new Set(["agent_end", "auto_retry_end", "compaction_end"]);

/**
 * Whether a runtime event is the end of a unit of work a Stop could have been for: a run once it
 * has settled (not each attempt of it: a Stop pressed during a failed attempt is for the retry
 * too), and a compaction with no run open. A compaction inside a run ends nothing a reader stops.
 */
function runtimeEventEndsWork(eventType: string | undefined, runOpen: boolean): boolean {
  return eventType === "agent_settled" || (eventType === "compaction_end" && !runOpen);
}

function toClientEvent(event: unknown, thinkingLevel?: string): SessionUiEvent {
  const eventType = getString(event, "type");
  const assistantMessageEvent = getProperty(event, "assistantMessageEvent");
  if (eventType === "message_update" && getString(assistantMessageEvent, "type") === "text_delta") {
    return { type: "assistant.delta", text: getString(assistantMessageEvent, "delta") ?? "" };
  }
  if (eventType === "message_update" && getString(assistantMessageEvent, "type") === "thinking_delta") {
    const contentIndex = getProperty(assistantMessageEvent, "contentIndex");
    return { type: "assistant.thinking.delta", text: getString(assistantMessageEvent, "delta") ?? "", ...(typeof contentIndex === "number" ? { contentIndex } : {}) };
  }
  if (eventType === "tool_execution_start") {
    const args = getProperty(event, "args");
    return { type: "tool.start", toolName: getString(event, "toolName") ?? "", toolCallId: getString(event, "toolCallId") ?? "", summary: summarizeToolArgs(args), args };
  }
  if (eventType === "tool_execution_update") {
    const partialResult = getProperty(event, "partialResult");
    return { type: "tool.update", toolName: getString(event, "toolName") ?? "", toolCallId: getString(event, "toolCallId") ?? "", text: boundToolResultText(stringifyToolResult(partialResult)).text, content: deferImages(toolResultContent(partialResult), toolCallOwner(getString(event, "toolCallId"))), details: toolResultDetails(partialResult) };
  }
  if (eventType === "tool_execution_end") {
    const result = getProperty(event, "result");
    const durationMs = recordedDurationMs(event);
    return { type: "tool.end", toolName: getString(event, "toolName") ?? "", toolCallId: getString(event, "toolCallId") ?? "", text: boundToolResultText(stringifyToolResult(result)).text, content: deferImages(toolResultContent(result), toolCallOwner(getString(event, "toolCallId"))), details: toolResultDetails(result), isError: getBoolean(event, "isError") === true, ...(durationMs === undefined ? {} : { durationMs }) };
  }
  if (eventType === "agent_start") return { type: "agent.start" };
  if (eventType === "agent_end") return { type: "agent.end" };
  if (eventType === "message_end") {
    const message = getProperty(event, "message");
    if (message === undefined) return { type: "message.end" };
    return { type: "message.end", message: annotateAssistantThinkingLevel(message, thinkingLevel) };
  }
  return { type: "pi.event", eventType: eventType ?? "unknown" };
}

function summarizeToolArgs(args: unknown): string {
  if (!isRecord(args)) return stringifyPrimitive(args);
  const command = getString(args, "command");
  if (command !== undefined) return command;
  const path = getString(args, "path");
  if (path !== undefined) return path;
  if (typeof args["oldText"] === "string" && typeof args["newText"] === "string") return "edit text replacement";
  const edits = args["edits"];
  if (Array.isArray(edits)) return `${String(edits.length)} edit${edits.length === 1 ? "" : "s"}`;
  const entries = Object.entries(args).filter(([, value]) => value != null).slice(0, 3);
  return entries.map(([key, value]) => `${key}: ${shortToolValue(value)}`).join(" · ");
}

function shortToolValue(value: unknown): string {
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `${String(value.length)} item${value.length === 1 ? "" : "s"}`;
  if (typeof value === "object" && value !== null) return "object";
  return "";
}

/**
 * A tool result on its way to a browser, bounded.
 *
 * The session file keeps every byte; this is the wire. One page of a live
 * session answered a 100-message request with 15.6 MB because five results
 * were megabytes each, and a phone spends that on parsing before it can draw
 * anything. A cut result says how much it had, so its tail reads as missing
 * rather than as the end of the output.
 */
function boundToolResultContent(content: unknown): unknown {
  if (!isUnknownArray(content)) return content;
  const bounded: unknown[] = [];
  let changed = false;
  for (const part of content) {
    if (!isRecord(part) || part["type"] !== "text") { bounded.push(part); continue; }
    const text = part["text"];
    if (typeof text !== "string") { bounded.push(part); continue; }
    const limited = boundToolResultText(text);
    if (!limited.truncated) { bounded.push(part); continue; }
    changed = true;
    bounded.push({ ...part, text: limited.text, truncatedBytes: limited.totalBytes });
  }
  return changed ? bounded : content;
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function toolResultContent(result: unknown): unknown {
  if (isRecord(result)) {
    const content = getProperty(result, "content");
    if (content !== undefined) return boundToolResultContent(content);
    const text = getString(result, "text") ?? getString(result, "output");
    if (text !== undefined) return boundToolResultContent([{ type: "text", text }]);
  }
  if (typeof result === "string") return boundToolResultContent([{ type: "text", text: result }]);
  return result;
}

function toolResultDetails(result: unknown): unknown {
  return isRecord(result) ? getProperty(result, "details") : undefined;
}

function stringifyToolResult(result: unknown): string {
  if (typeof result === "string") return result;
  if (Array.isArray(result)) return result.map(stringifyToolResult).filter((text) => text !== "").join("\n");
  if (isRecord(result)) {
    if (getString(result, "type") === "image") return "[image]";
    const text = getString(result, "text") ?? getString(result, "content") ?? getString(result, "output");
    if (text !== undefined) return text;
    const content = getProperty(result, "content");
    if (Array.isArray(content)) return stringifyToolResult(content);
    return JSON.stringify(result);
  }
  return stringifyPrimitive(result);
}

function stringifyPrimitive(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return "";
}

/**
 * A closed session's branch read from its file the way the SDK reads it, or undefined when the
 * file is unreadable or not a current-version file: an older one takes the runtime path, which
 * migrates it on disk (P2 slice c).
 */
async function closedBranch(path: string): Promise<ReturnType<typeof branchFromFileEntries> | undefined> {
  const entries = await closedEntries(path);
  return entries === undefined ? undefined : branchFromFileEntries(entries);
}

/** A closed session's entries, off-branch ones included, when its file is a current-version file the SDK reads as it is. */
async function closedEntries(path: string): Promise<FileEntry[] | undefined> {
  const entries = await readSessionFileEntries(path);
  return entries !== undefined && isCurrentVersionFile(entries, CURRENT_SESSION_VERSION) ? entries : undefined;
}

/** Every entry a held session has, off-branch ones included, so an image on a branch left behind still answers. */
function allEntriesOf(session: PiAgentSession): readonly unknown[] {
  return session.sessionManager.getEntries?.() ?? session.sessionManager.getBranch();
}

/** Each key as pi's terminal delivers it to input listeners. */
const TERMINAL_KEY_BYTES: Readonly<Record<ExtensionTerminalKey, string>> = { escape: "\u001b" };

/**
 * pi's `setTheme` answer under PI WEB (pi-insertion-points.md slice 7): PI WEB draws with its own
 * themes, chosen in its Settings, so an extension's theme does not apply. pi's headless default
 * says only "UI not available", which reads as if the session had no UI.
 */
const THEME_DOES_NOT_APPLY = { success: false, error: "PI WEB draws with its own themes, chosen in its Settings; an extension's theme does not apply" } as const;

/** As pi's footer counts them: the providers of the session's scoped models, else of every available model. */
function availableProviderCount(session: PiAgentSession): number {
  const models = session.scopedModels.length > 0 ? session.scopedModels.map((scoped) => scoped.model) : session.modelRuntime.getAvailableSnapshot();
  return new Set(models.map((model) => model.provider)).size;
}

/** The runtime's loaded extensions as attribution reads them; none when it cannot list them. */
function loadedExtensionFiles(session: PiAgentSession): LoadedExtensionFile[] {
  const listed = session.resourceLoader.getExtensions?.();
  return (listed?.extensions ?? []).map((extension) => ({
    path: extension.path,
    ...(extension.resolvedPath === undefined ? {} : { resolvedPath: extension.resolvedPath }),
    ...(extension.sourceInfo === undefined ? {} : { sourceInfo: extension.sourceInfo }),
    tools: extension.tools === undefined ? [] : [...extension.tools.keys()],
  }));
}

/**
 * Known runtime commands queue as SDK prompts; matching interactive builtins run here. Ordinary
 * user input already uses the message channel, including `/new` with words as in Pi.
 */
type CommandAdmission = "runsHere" | "queues";

function commandAdmission(text: string): CommandAdmission {
  return builtinCommandOf(text) === undefined ? "queues" : "runsHere";
}

/**
 * Whether the device's next operation waits for the command's run: one that queues reaches the
 * inbox only after the run's own awaits, and the next operation must not overtake it.
 */
const ADMISSION_AWAITS_RUN: Readonly<Record<CommandAdmission, boolean>> = {
  runsHere: false,
  queues: true,
};

/**
 * Archive an empty session as a normal one (owner, 2026-10-14: treat it as a normal session). Pi writes a
 * session's file only at its first message, so an empty one has a path and no file, and archiving
 * it kept only a record: Restore then brought back nothing. Its header and setup entries are
 * written first, after the runtime is closed so pi never writes the same file, and Restore returns
 * the empty session.
 */
async function writeIfUnwritten(session: PiAgentSession): Promise<void> {
  const file = session.sessionFile;
  const header = session.sessionManager.getHeader?.();
  if (file === undefined || file === "" || header === undefined || header === null || existsSync(file)) return;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, [header, ...(session.sessionManager.getEntries?.() ?? session.sessionManager.getBranch())].map((entry) => `${JSON.stringify(entry)}\n`).join(""), { flag: "wx" });
}
