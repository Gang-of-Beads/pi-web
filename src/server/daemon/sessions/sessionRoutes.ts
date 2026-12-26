import { APPLICATION_BUS_READER } from "../../../shared/extensionBusFrames.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { EXTENSION_DIALOG_ID_MAX_LENGTH,
  EXTENSION_DIALOG_INPUT_MAX_LENGTH, SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH, SESSION_UNREAD_CATALOG_ID_MAX_LENGTH, SESSION_UNREAD_CWD_MAX_LENGTH, SESSION_UNREAD_SESSION_ID_MAX_LENGTH, type ExtensionDialogAnswerRequest, type ExtensionDialogCancelRequest, type SessionBulkMutationRequest, type SessionSubsessionsSnapshot, type SessionBulkMutationRef, type SessionCleanupRequest, type SessionTreeForkRequest, type SessionTreeNavigateRequest, type SessionTreeSummaryChoice, type SessionUnreadAcknowledgeRequest } from "../../../shared/apiTypes.js";
import { CARD_FIELD_LIMIT, CARD_ID_MAX_LENGTH, CARD_OPTION_LIMIT, CARD_TYPED_TEXT_MAX_LENGTH, type CardSubmission, type CardValue } from "../../../shared/interactiveCard.js";
import { projectBrowserMessageResponse } from "../browserMessageProjection.js";
import { normalizeRequestCwd } from "../workingDirectory.js";
import { readCompletionItem } from "./extensionCompletions.js";
import { performScreenRequest, screenRequest, type ScreenRequestExecutors } from "./screenRequest.js";
import type { SessionEventHub } from "../realtime/sessionEventHub.js";
import type { SessionRouteRef, SessionRouteService } from "./sessionService.js";
import type { DeferredImageRef } from "../../../shared/apiTypes.js";
import { clearInterruptedRuns, readInterruptedRuns } from "./interruptedRunStore.js";
import { seenPositionFrom } from "./stopTurn.js";
import { normalizeSessionCleanupRequest } from "./sessionCleanup.js";
import { payloadRevision } from "./payloadRevision.js";
import { STATUS_DELTA_QUERY } from "../../../shared/statusChanges.js";
import { errorText, sessionErrorReply, type SessionErrorReply } from "./sessionErrors.js";
import { parseSessionLaunch } from "./sessionLaunch.js";
import { delegationRequestFromBody, spawnCwdFromBody, subsessionReadQuery, type SubsessionTranscriptQuery } from "./delegationRequests.js";
import { isRecord } from "../../../shared/unknownValues.js";
import { parseOperationBatch } from "./operationBatch.js";
import type { ExtensionTerminalKey } from "../../../shared/apiTypes.js";

const TERMINAL_KEYS: Readonly<Record<ExtensionTerminalKey, true>> = { escape: true };

function isTerminalKey(value: string): value is ExtensionTerminalKey {
  return Object.hasOwn(TERMINAL_KEYS, value);
}

interface SessionQuery {
  cwd?: string;
}

interface EventsQuery extends SessionQuery {
  /** The page's quiet window in seconds: how long it waits with nothing received before it asks. */
  quiet?: string;
  /** `delta`: the page takes a status as what changed (shared/statusChanges.ts). */
  status?: string;
}

interface SessionsListQuery extends SessionQuery {
  /** A revision the client stored from a previous listing: matching answers unchanged. */
  revision?: string;
}

interface StreamSnapshotQuery extends SessionQuery {
  /** Present: the client wants gap repair from this seq, not a seed. */
  sinceSeq?: string;
  /** The seq space `sinceSeq` belongs to; any other, or none, is answered with resync. */
  epoch?: string;
}

interface MessageQuery extends SessionQuery {
  before?: string;
  limit?: string;
}

interface AttachmentsRequestBody {
  cwd?: unknown;
  attachments?: unknown;
  folder?: unknown;
}

const MAX_NOTIFICATION_SESSION_ID_LENGTH = 512;
const MAX_NOTIFICATION_CWD_LENGTH = 32 * 1024;
const MAX_NOTIFICATION_DAEMON_ID_LENGTH = 512;
const MAX_NOTIFICATION_ID_LENGTH = 1024;

export function registerSessionRoutes(app: FastifyInstance, sessions: SessionRouteService, eventHub: SessionEventHub, prefix = ""): void {
  app.get<{ Querystring: SessionsListQuery }>(`${prefix}/sessions`, async (request, reply) => {
    if (request.query.cwd === undefined || request.query.cwd === "") return reply.code(400).send({ error: "cwd query parameter is required" });
    try {
      const list = await sessions.list(normalizeRequestCwd(request.query.cwd));
      // The envelope only exists when the client opted in with a revision;
      // consumers reading the bare array keep today's shape.
      if (request.query.revision !== undefined && request.query.revision !== "") {
        const revision = payloadRevision(list);
        if (request.query.revision === revision) return await reply.send({ revision, unchanged: true });
        return await reply.send({ revision, sessions: list });
      }
      return await reply.send(list);
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
  });

  app.post<{ Body: { cwd?: unknown; startupToken?: unknown; joinOnly?: unknown; launch?: unknown } | undefined }>(`${prefix}/sessions`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      // The caller's creation identity: it recognises its own construction's
      // startup reports, and a repeat under it joins that construction.
      // Optional: only a browser row waiting for a session id carries one.
      const startupToken = body["startupToken"] === undefined ? undefined : requireNonEmptyString(body, "startupToken");
      const joinOnly = body["joinOnly"] === undefined ? undefined : requireBoolean(body, "joinOnly");
      const launch = parseSessionLaunch(body["launch"]);
      return await sessions.start(normalizeRequestCwd(requireString(body, "cwd")), { ...(startupToken === undefined ? {} : { startupToken }), ...(joinOnly === undefined ? {} : { joinOnly }), ...(launch === undefined ? {} : { launch }) });
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get(`${prefix}/sessions/notifications`, async (_request, reply) => {
    try {
      return await sessions.notificationCatalog();
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
  });

  app.get(`${prefix}/sessions/unread`, async (_request, reply) => {
    try {
      return await sessions.unreadCatalog();
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  // Declared with the other collection routes, ahead of `/sessions/:sessionId`,
  // so "statuses" is never captured as a session id.
  app.get(`${prefix}/sessions/statuses`, async (_request, reply) => {
    try {
      return await sessions.sessionStatusCatalog();
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  // Runs a restart had to cut off. Read-and-clear: the record answers "what did
  // the last restart interrupt", so once handed over it is spent -- leaving it
  // would report the same interruption again after every reconnect.
  app.get(`${prefix}/sessions/interrupted`, async (_request, reply) => {
    try {
      const record = await readInterruptedRuns();
      if (record.runs.length > 0) await clearInterruptedRuns();
      return record;
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/unread/acknowledge`, async (request, reply) => {
    let sessionId: string;
    let acknowledgement: SessionUnreadAcknowledgeRequest;
    try {
      const body = requireRecord(request.body);
      sessionId = requireNonEmptyBoundedString(request.params.sessionId, "sessionId", SESSION_UNREAD_SESSION_ID_MAX_LENGTH);
      acknowledgement = {
        cwd: normalizeRequestCwd(requireNonEmptyBoundedString(body["cwd"], "cwd", SESSION_UNREAD_CWD_MAX_LENGTH)),
        catalogId: requireNonEmptyBoundedString(body["catalogId"], "catalogId", SESSION_UNREAD_CATALOG_ID_MAX_LENGTH),
        throughCompletionOrder: requirePositiveSafeInteger(body["throughCompletionOrder"], "throughCompletionOrder"),
      };
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
    try {
      return await sessions.acknowledgeUnread(sessionId, acknowledgement);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  /**
   * Close operations whose answer the client lost. The client sends the
   * identities it is still holding open; the daemon answers only for the ones
   * it has rows for, so an absent id keeps meaning "unknown" rather than
   * quietly becoming a failure.
   */
  app.post<{ Params: { sessionId: string }; Body: { operationIds?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/operations`, async (request, reply) => {
    let sessionId: string;
    let operationIds: string[];
    try {
      const body = requireRecord(request.body);
      sessionId = requireNonEmptyBoundedString(request.params.sessionId, "sessionId", SESSION_UNREAD_SESSION_ID_MAX_LENGTH);
      const raw = body["operationIds"];
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) throw new Error("operationIds must be 1-200 identities");
      operationIds = raw.map((value, index) => requireNonEmptyBoundedString(value, `operationIds[${String(index)}]`, 128));
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
    try {
      return { outcomes: sessions.operationOutcomes(sessionId, operationIds) };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  app.post<{ Body: SessionCleanupRequest | undefined }>(`${prefix}/sessions/cleanup/preview`, async (request, reply) => {
    try {
      return await sessions.cleanupPreview(normalizeSessionCleanupRequest(optionalRecord(request.body)));
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
  });

  app.post<{ Body: SessionCleanupRequest | undefined }>(`${prefix}/sessions/cleanup`, async (request, reply) => {
    try {
      return await sessions.cleanup(normalizeSessionCleanupRequest(optionalRecord(request.body)));
    } catch (error) {
      return reply.code(400).send({ error: errorText(error) });
    }
  });

  app.post<{ Body: SessionBulkMutationRequest | undefined }>(`${prefix}/sessions/bulk/archive`, async (request, reply) => {
    try {
      return await sessions.archiveMany(bulkMutationRefsFromBody(request.body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Body: SessionBulkMutationRequest | undefined }>(`${prefix}/sessions/bulk/delete-archived`, async (request, reply) => {
    try {
      return await sessions.deleteArchivedMany(bulkMutationRefsFromBody(request.body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/notifications`, async (request, reply) => {
    try {
      return await sessions.notificationInbox(notificationRefFromQuery(request.params.sessionId, request.query));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/notifications/dismiss`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      const ref = notificationRefFromBody(request.params.sessionId, body);
      return await sessions.dismissNotification(ref, {
        daemonInstanceId: requireNonEmptyBoundedString(body["daemonInstanceId"], "daemonInstanceId", MAX_NOTIFICATION_DAEMON_ID_LENGTH),
        notificationId: requireNonEmptyBoundedString(body["notificationId"], "notificationId", MAX_NOTIFICATION_ID_LENGTH),
      });
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/notifications/dismiss-all`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      const ref = notificationRefFromBody(request.params.sessionId, body);
      return await sessions.dismissAllNotifications(ref, {
        daemonInstanceId: requireNonEmptyBoundedString(body["daemonInstanceId"], "daemonInstanceId", MAX_NOTIFICATION_DAEMON_ID_LENGTH),
        throughOrder: requireNonNegativeSafeInteger(body["throughOrder"], "throughOrder"),
        throughOverflowWatermark: requireNonNegativeSafeInteger(body["throughOverflowWatermark"], "throughOverflowWatermark"),
      });
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: MessageQuery }>(`${prefix}/sessions/:sessionId/messages`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      const page = { ...optionalField("before", optionalNumber(request.query.before)), ...optionalField("limit", optionalNumber(request.query.limit)) };
      const messages = await sessions.messages(ref, page);
      return projectBrowserMessageResponse(messages);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: MessageQuery }>(`${prefix}/sessions/:sessionId/transcript-tail`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      const tail = await sessions.transcriptTail(ref, optionalField("limit", optionalNumber(request.query.limit)));
      return { page: projectBrowserMessageResponse(tail.page), stream: tail.stream };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string; toolCallId: string; index: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/tool-results/:toolCallId/images/:index`, (request, reply) =>
    answerDeferredImage(sessions, { sessionId: request.params.sessionId, query: request.query, index: request.params.index }, (index) => ({ toolCallId: request.params.toolCallId, index }), "No such tool-result image", reply));

  app.get<{ Params: { sessionId: string; entryId: string; index: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/entries/:entryId/images/:index`, (request, reply) =>
    answerDeferredImage(sessions, { sessionId: request.params.sessionId, query: request.query, index: request.params.index }, (index) => ({ entryId: request.params.entryId, index }), "No such image in that message", reply));

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/status`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return await sessions.status(ref);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/locate`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return await sessions.locate(ref);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: StreamSnapshotQuery }>(`${prefix}/sessions/:sessionId/stream-snapshot`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    // A client that cites its last seen seq wants gap repair, not a seed:
    // the reply is the replay-or-resync verdict, not a snapshot. A malformed
    // citation is a 400, not a silent downgrade to a snapshot.
    const sinceSeqRaw = request.query.sinceSeq;
    let sinceSeq: number | undefined;
    if (sinceSeqRaw !== undefined) {
      sinceSeq = /^\d+$/.test(sinceSeqRaw) ? Number(sinceSeqRaw) : Number.NaN;
      if (!Number.isSafeInteger(sinceSeq)) return reply.code(400).send({ error: "Invalid sinceSeq" });
    }
    try {
      return sinceSeq === undefined ? await sessions.streamSnapshot(ref) : await sessions.streamSync(ref, sinceSeq, request.query.epoch);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/models`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return { models: await sessions.availableModels(ref) };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/models/catalog`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return { models: await sessions.modelCatalog(ref) };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; provider?: unknown; modelId?: unknown; enabled?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/models/enabled`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return { models: await sessions.setModelEnabled(sessionRefFromBody(request.params.sessionId, body), requireString(body, "provider"), requireString(body, "modelId"), requireBoolean(body, "enabled")) };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  /** Old daemons ignore new body fields. A separate route must fail closed instead of saving a session-only choice as a default. */
  for (const scope of ["remember", "session"] as const) {
    const suffix = scope === "session" ? "/session" : "";
    app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; provider?: unknown; modelId?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/model${suffix}`, async (request, reply) => {
      try {
        const body = optionalRecord(request.body);
        return await sessions.setModel(sessionRefFromBody(request.params.sessionId, body), requireString(body, "provider"), requireString(body, "modelId"), scope);
      } catch (error) {
        return sendError(reply, sessionErrorReply(error, 400));
      }
    });

    app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; level?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/thinking-level${suffix}`, async (request, reply) => {
      try {
        const body = optionalRecord(request.body);
        return await sessions.setThinkingLevel(sessionRefFromBody(request.params.sessionId, body), requireThinkingLevel(body["level"]), scope);
      } catch (error) {
        return sendError(reply, sessionErrorReply(error, 400));
      }
    });
  }

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; direction?: "forward" | "backward" } | undefined }>(`${prefix}/sessions/:sessionId/model/cycle`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      const direction = body["direction"];
      if (direction !== undefined && direction !== "forward" && direction !== "backward") throw new Error("direction must be forward or backward");
      return await sessions.cycleModel(sessionRefFromBody(request.params.sessionId, body), direction ?? "forward");
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/thinking-levels`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return { levels: await sessions.availableThinkingLevels(ref) };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/thinking-level/cycle`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.cycleThinkingLevel(sessionRefFromBody(request.params.sessionId, body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  // Child sessions this session spawned, for a parent conversation that keeps
  // living while its children run.
  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/subsessions`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      const snapshot: SessionSubsessionsSnapshot = { subsessions: await sessions.subsessions(ref) };
      return snapshot;
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 503));
    }
  });

  // Delegation is an interface, not agent tools (docs/design/no-builtin-agent-tools.md):
  // start an independent session, start a tracked child, check one, read one.
  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/spawn`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.spawnFromSession(sessionRefFromBody(request.params.sessionId, body), { ...delegationRequestFromBody(body), ...spawnCwdFromBody(body) });
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/subsessions`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.spawnSubsessionFromSession(sessionRefFromBody(request.params.sessionId, body), delegationRequestFromBody(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string; childId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/subsessions/:childId`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return await sessions.subsessionCheck(ref, request.params.childId);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string; childId: string }; Querystring: SessionQuery & SubsessionTranscriptQuery }>(`${prefix}/sessions/:sessionId/subsessions/:childId/transcript`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return await sessions.subsessionTranscript(ref, request.params.childId, subsessionReadQuery(request.query));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: SessionQuery }>(`${prefix}/sessions/:sessionId/commands`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    try {
      return await sessions.commands(ref);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 500));
    }
  });

  /**
   * The one way a device's operations reach a session - messages, take-backs, commands, `!`
   * commands: an ordered batch, applied in order and stopped at the first operation that is not
   * applied (docs/design/message-states.md, "The machine"). The answer names each operation's
   * result and where the device stands; a batch the machine cannot read is a 400.
   */
  app.post<{ Params: { sessionId: string }; Body: Record<string, unknown> | undefined }>(`${prefix}/sessions/:sessionId/operations/apply`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      const ref = sessionRefFromBody(request.params.sessionId, body);
      return await sessions.applyOperations(ref, parseOperationBatch(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: { clientMessageId?: string } }>(`${prefix}/sessions/:sessionId/commands/result`, async (request, reply) => {
    const clientMessageId = request.query.clientMessageId;
    if (clientMessageId === undefined || clientMessageId === "") return reply.code(400).send({ error: "clientMessageId is required" });
    return await sessions.commandResult(request.params.sessionId, clientMessageId, COMMAND_RESULT_WAIT_MS);
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/queue/clear`, async (request, reply) => {
    try {
      return await sessions.clearQueue(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: StreamSnapshotQuery }>(`${prefix}/sessions/:sessionId/bus`, async (request, reply) => {
    const ref = sessionRefFromQueryOr400(request.params.sessionId, request.query, reply);
    if (ref === undefined) return reply;
    return { bus: sessions.extensionBusSnapshot(ref) ?? null };
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; channel?: unknown; input?: unknown; pluginId?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/bus/request`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      return await sessions.extensionBusRequest(sessionRefFromBody(request.params.sessionId, body), requireString(body, "channel"), body["input"], busReader(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  // The web process's own question before it serves a `resource` channel's file; the page asks the web process.
  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; channel?: unknown; input?: unknown; pluginId?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/bus/resolve`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      return await sessions.extensionBusResolveResource(sessionRefFromBody(request.params.sessionId, body), requireString(body, "channel"), body["input"], busReader(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; dialogId?: unknown; value?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/dialogs/answer`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      const answer = extensionDialogAnswerFromBody(body);
      return await sessions.answerDialog(sessionRefFromBody(request.params.sessionId, body), answer.dialogId, answer.value);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; dialogId?: unknown; key?: unknown; line?: unknown; text?: unknown; width?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/dialog/key`, async (request) => {
    const body = request.body ?? {};
    const dialogId = requireNonEmptyBoundedString(body.dialogId, "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH);
    const ref = sessionRefFromBody(request.params.sessionId, body);
    const asked = screenRequest(body);
    const perform: ScreenRequestExecutors<Promise<boolean>> = {
      key: (request) => sessions.sendCustomScreenKey(ref, dialogId, request.key),
      line: (request) => sessions.selectCustomScreenLine(ref, dialogId, request.line, request.text),
      width: (request) => sessions.resizeCustomScreen(ref, dialogId, request.width),
    };
    return await performScreenRequest(perform, asked);
  });

app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; dialogId?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/dialogs/cancel`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      const cancel = extensionDialogCancelFromBody(body);
      return await sessions.cancelDialog(sessionRefFromBody(request.params.sessionId, body), cancel.dialogId);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; dismissId?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/warnings/dismiss`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.dismissWarning(sessionRefFromBody(request.params.sessionId, body), requireString(body, "dismissId"));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: AttachmentsRequestBody | undefined }>(`${prefix}/sessions/:sessionId/attachments`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      const folder = body["folder"];
      if (folder !== undefined && typeof folder !== "string") throw new Error("folder field must be a string");
      const attachments = await sessions.saveAttachments(sessionRefFromBody(request.params.sessionId, body), body["attachments"], folder);
      return { attachments };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; text?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/commands/run`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.runCommand(sessionRefFromBody(request.params.sessionId, body), requireString(body, "text"));
    } catch (error) {
      // The client reads the message; the daemon's log keeps the stack. A
      // swallowed stack once cost a mis-attribution of a whole crash class.
      app.log.error({ err: error }, "Command failed");
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; requestId?: unknown; value?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/commands/respond`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.respondToCommand(sessionRefFromBody(request.params.sessionId, body), requireString(body, "requestId"), requireString(body, "value"));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: unknown }>(`${prefix}/sessions/:sessionId/tree/navigate`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      return await sessions.navigateTree(sessionRefFromBody(request.params.sessionId, body), sessionTreeNavigateRequestFromBody(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: unknown }>(`${prefix}/sessions/:sessionId/tree/fork`, async (request, reply) => {
    try {
      const body = requireRecord(request.body);
      return await sessions.forkFromTree(sessionRefFromBody(request.params.sessionId, body), sessionTreeForkRequestFromBody(body));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/continue`, async (request, reply) => {
    try {
      return await sessions.continueInNewSession(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; targetCwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/continue-in-folder`, async (request, reply) => {
    try {
      const body = optionalRecord(request.body);
      return await sessions.continueInFolder(sessionRefFromBody(request.params.sessionId, body), normalizeRequestCwd(requireString(body, "targetCwd")));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/abort`, async (request, reply) => {
    try {
      // The queue the abort emptied comes back with the response: those
      // messages were typed for a turn that is being cancelled, and the client
      // puts them in the composer rather than letting stop delete work.
      const body = optionalRecord(request.body);
      const seen = seenPositionFrom(body["seen"]);
      const { discarded, stale } = await sessions.abort(sessionRefFromBody(request.params.sessionId, body), seen);
      // Every Stop leaves a line: which turn it was for cannot be asked afterwards (issue #111).
      request.log.info({ sessionId: request.params.sessionId, ...(seen === undefined ? {} : { seen }), stopped: stale !== true }, stale === true ? "stop ignored: the work it was for has ended" : "stop");
      return { aborted: stale !== true, discarded };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; text?: unknown; cursor?: unknown; force?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/extension-completions`, async (request, reply) => {
    const body = optionalRecord(request.body);
    const text = body["text"];
    const cursor = body["cursor"];
    if (typeof text !== "string" || !Number.isInteger(cursor) || typeof cursor !== "number") return reply.code(400).send({ error: "text and cursor are required" });
    try {
      return await sessions.extensionCompletions(sessionRefFromBody(request.params.sessionId, body), text, cursor, body["force"] === true);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; key?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/terminal-input`, (request, reply) => {
    const body = optionalRecord(request.body);
    const key = body["key"];
    if (typeof key !== "string" || !isTerminalKey(key)) return reply.code(400).send({ error: `key must be one of ${Object.keys(TERMINAL_KEYS).join(", ")}` });
    try {
      return sessions.deliverTerminalInput(sessionRefFromBody(request.params.sessionId, body), key);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; text?: unknown; cursor?: unknown; prefix?: unknown; item?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/extension-completions/apply`, async (request, reply) => {
    const body = optionalRecord(request.body);
    const text = body["text"];
    const cursor = body["cursor"];
    const completionPrefix = body["prefix"];
    const item = readCompletionItem(body["item"]);
    if (typeof text !== "string" || !Number.isInteger(cursor) || typeof cursor !== "number" || typeof completionPrefix !== "string" || item === undefined) {
      return reply.code(400).send({ error: "text, cursor, prefix and item are required" });
    }
    try {
      return sessions.applyExtensionCompletion(sessionRefFromBody(request.params.sessionId, body), text, cursor, completionPrefix, item);
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown; key?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/extension-shortcuts/run`, async (request, reply) => {
    const body = optionalRecord(request.body);
    const key = body["key"];
    if (typeof key !== "string" || key === "") return reply.code(400).send({ error: "key is required" });
    try {
      const outcome = await sessions.runExtensionShortcut(sessionRefFromBody(request.params.sessionId, body), key);
      if (outcome === "unknown-shortcut") return await reply.code(404).send({ error: `This session has no extension shortcut on ${key}`, code: "unknown-shortcut" });
      return { started: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/stop`, async (request, reply) => {
    try {
      await sessions.stop(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
      return { stopped: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/archive`, async (request, reply) => {
    try {
      await sessions.archive(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
      return { archived: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/archive-tree`, async (request, reply) => {
    try {
      return await sessions.archiveTree(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/restore`, async (request, reply) => {
    try {
      await sessions.restore(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
      return { restored: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/reload`, async (request, reply) => {
    try {
      await sessions.reload(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
      return { reloaded: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.post<{ Params: { sessionId: string }; Body: { cwd?: unknown } | undefined }>(`${prefix}/sessions/:sessionId/detach-parent`, async (request, reply) => {
    try {
      await sessions.detachParent(sessionRefFromBody(request.params.sessionId, optionalRecord(request.body)));
      return { detached: true };
    } catch (error) {
      return sendError(reply, sessionErrorReply(error, 400));
    }
  });

  app.get<{ Params: { sessionId: string }; Querystring: EventsQuery }>(`${prefix}/sessions/:sessionId/events`, { websocket: true }, (socket, request) => {
    // cwd is intentionally ignored so a malformed value cannot throw inside the websocket
    // handler; a malformed quiet window reads as none, which keeps the default heartbeat.
    eventHub.add(request.params.sessionId, socket, { ...quietOption(request.query.quiet), ...statusOption(request.query.status) });
  });

  app.get<{ Querystring: EventsQuery }>(`${prefix}/events`, { websocket: true }, (socket, request) => {
    eventHub.addGlobal(socket, { ...quietOption(request.query.quiet), ...statusOption(request.query.status) });
  });
}

function bulkMutationRefsFromBody(body: SessionBulkMutationRequest | undefined): SessionBulkMutationRef[] {
  const record = requireRecord(body);
  const sessions = record["sessions"];
  if (!Array.isArray(sessions)) throw new Error("sessions field must be an array");
  return sessions.map(parseBulkMutationRef);
}

function parseBulkMutationRef(value: unknown): SessionBulkMutationRef {
  const record = requireRecord(value);
  const id = requireString(record, "id").trim();
  if (id === "") throw new Error("id field must not be empty");
  return { id, cwd: requireRefCwd(record["cwd"]) };
}

function notificationRefFromQuery(id: string, query: SessionQuery): { id: string; cwd: string } {
  const cwd = requireNonEmptyBoundedString(query.cwd, "cwd", MAX_NOTIFICATION_CWD_LENGTH);
  return notificationRef(id, cwd);
}

function notificationRefFromBody(id: string, body: Record<string, unknown>): { id: string; cwd: string } {
  const cwd = requireNonEmptyBoundedString(body["cwd"], "cwd", MAX_NOTIFICATION_CWD_LENGTH);
  return notificationRef(id, cwd);
}

function notificationRef(id: string, cwd: string): { id: string; cwd: string } {
  return {
    id: requireNonEmptyBoundedString(id, "sessionId", MAX_NOTIFICATION_SESSION_ID_LENGTH),
    cwd: normalizeRequestCwd(cwd),
  };
}

function sessionRefFromQuery(id: string, query: SessionQuery): SessionRouteRef {
  const cwd = query.cwd;
  if (cwd === undefined || cwd === "") throw new Error("cwd query parameter is required");
  return { id, cwd: normalizeRequestCwd(cwd) };
}

// Every read-only per-session GET route starts with this parse; a malformed
// query is a 400, sent here so the handlers stay flat.
function sessionRefFromQueryOr400(id: string, query: SessionQuery, reply: FastifyReply): SessionRouteRef | undefined {
  try {
    return sessionRefFromQuery(id, query);
  } catch (error) {
    reply.code(400).send({ error: errorText(error) });
    return undefined;
  }
}

function sessionRefFromBody(id: string, body: Record<string, unknown>): SessionRouteRef {
  return { id, cwd: requireRefCwd(body["cwd"]) };
}

// Every per-session ref is cwd-scoped: the workspace path picks the session
// store the id resolves in, and it is normalized here so everything past the
// route layer sees canonical paths.
function requireRefCwd(cwd: unknown): string {
  if (typeof cwd !== "string") throw new Error("cwd field must be a string");
  if (cwd === "") throw new Error("cwd field must not be empty");
  return normalizeRequestCwd(cwd);
}

function sessionTreeNavigateRequestFromBody(body: Record<string, unknown>): SessionTreeNavigateRequest {
  const targetId = requireNonEmptyString(body, "targetId");
  const expectedLeafId = requireNullableString(body, "expectedLeafId");
  return { targetId, expectedLeafId, summary: sessionTreeSummaryChoice(body["summary"]) };
}

function sessionTreeForkRequestFromBody(body: Record<string, unknown>): SessionTreeForkRequest {
  const entryId = requireNonEmptyString(body, "entryId");
  const expectedLeafId = requireNullableString(body, "expectedLeafId");
  return { entryId, expectedLeafId };
}

function sessionTreeSummaryChoice(value: unknown): SessionTreeSummaryChoice {
  const summary = requireRecord(value);
  const mode = requireString(summary, "mode");
  if (mode === "none" || mode === "default") {
    if (Object.hasOwn(summary, "instructions")) throw new Error(`instructions field is not valid for ${mode} summary mode`);
    requireExactFields(summary, ["mode"], "summary");
    return { mode };
  }
  if (mode === "custom") {
    requireExactFields(summary, ["mode", "instructions"], "summary");
    const instructions = requireString(summary, "instructions");
    if (instructions.trim() === "") throw new Error("instructions field must not be blank");
    if (instructions.length > SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH) {
      throw new Error(`instructions field must be at most ${String(SESSION_TREE_CUSTOM_INSTRUCTIONS_MAX_LENGTH)} characters`);
    }
    return { mode, instructions: instructions.trim() };
  }
  throw new Error("summary mode is invalid");
}

function requireExactFields(record: Record<string, unknown>, fields: readonly string[], label: string): void {
  const allowed = new Set(fields);
  const unexpected = Object.keys(record).find((field) => !allowed.has(field));
  if (unexpected !== undefined) throw new Error(`${label} field contains unsupported property: ${unexpected}`);
}

/**
 * Shape-check the values of a declared interactive card. Only transport-level checks belong
 * here: whether they fit the fields the extension declared is the pending dialog store's job,
 * since only it knows the open dialog.
 */
function cardSubmissionFromBody(body: Record<string, unknown>): CardSubmission {
  const values = body["values"];
  if (!isRecord(values)) throw new Error("values field must be an object");
  const entries = Object.entries(values);
  if (entries.length > CARD_FIELD_LIMIT) throw new Error("values field has too many entries");
  return { values: Object.fromEntries(entries.map(([id, value]) => [requireNonEmptyBoundedString(id, "field id", CARD_ID_MAX_LENGTH), cardValueFromBody(value)])) };
}

function cardValueFromBody(value: unknown): CardValue {
  const record = requireRecord(value);
  if (typeof record["confirmed"] === "boolean") return { confirmed: record["confirmed"] };
  if (typeof record["text"] === "string") return { text: boundedTyped(record["text"], "text") };
  const selected = record["selected"];
  if (!Array.isArray(selected)) throw new Error("a value must carry selected, text or confirmed");
  if (selected.length > CARD_OPTION_LIMIT) throw new Error("selected field has too many entries");
  const other = record["other"];
  if (other !== undefined && typeof other !== "string") throw new Error("other field must be a string");
  return {
    selected: selected.map((entry) => requireNonEmptyBoundedString(entry, "selected entry", CARD_ID_MAX_LENGTH)),
    ...(other === undefined ? {} : { other: boundedTyped(other, "other") }),
  };
}

function boundedTyped(value: string, field: string): string {
  if (value.length > CARD_TYPED_TEXT_MAX_LENGTH) throw new Error(`${field} field is too long`);
  return value;
}

/**
 * Shape-check one dialog answer. Only transport-level checks belong here:
 * whether the value fits the answered dialog's kind is the pending dialog
 * store's job, since only it knows the open dialog.
 */
function extensionDialogAnswerFromBody(body: Record<string, unknown>): ExtensionDialogAnswerRequest {
  const dialogId = requireNonEmptyBoundedString(body["dialogId"], "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH);
  const value = body["value"];
  if (typeof value === "boolean") return { dialogId, value };
  if (typeof value === "string") {
    if (value.length > EXTENSION_DIALOG_INPUT_MAX_LENGTH) throw new Error("value field is too long");
    return { dialogId, value };
  }
  if (isRecord(value)) return { dialogId, value: cardSubmissionFromBody(value) };
  throw new Error("value field must be a string, a boolean, or a card's values");
}

function extensionDialogCancelFromBody(body: Record<string, unknown>): ExtensionDialogCancelRequest {
  return { dialogId: requireNonEmptyBoundedString(body["dialogId"], "dialogId", EXTENSION_DIALOG_ID_MAX_LENGTH) };
}

function optionalRecord(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  return requireRecord(value);
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("request body must be an object");
  return value;
}

/** Null is deliberately not a plugin ID. An older daemon rejects it before dispatching an application request. */
function busReader(record: Record<string, unknown>): string {
  return record["pluginId"] === null ? APPLICATION_BUS_READER : requireString(record, "pluginId");
}

function requireString(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== "string") throw new Error(`${field} field must be a string`);
  return value;
}

function requireBoolean(record: Record<string, unknown>, field: string): boolean {
  const value = record[field];
  if (typeof value !== "boolean") throw new Error(`${field} field must be a boolean`);
  return value;
}

function requireNonEmptyString(record: Record<string, unknown>, field: string): string {
  const value = requireString(record, field);
  if (value.trim() === "") throw new Error(`${field} field must not be empty`);
  return value;
}

function requireNullableString(record: Record<string, unknown>, field: string): string | null {
  if (!Object.hasOwn(record, field)) throw new Error(`${field} field is required`);
  const value = record[field];
  if (value === null) return null;
  if (typeof value !== "string") throw new Error(`${field} field must be a string or null`);
  if (value.trim() === "") throw new Error(`${field} field must not be empty`);
  return value;
}

function requireNonEmptyBoundedString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string") throw new Error(`${field} field must be a string`);
  if (value === "") throw new Error(`${field} field must not be empty`);
  if (value.length > maxLength) throw new Error(`${field} field is too long`);
  return value;
}

function requireNonNegativeSafeInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} field must be a non-negative safe integer`);
  }
  return value;
}

function requirePositiveSafeInteger(value: unknown, field: string): number {
  const parsed = requireNonNegativeSafeInteger(value, field);
  if (parsed === 0) throw new Error(`${field} field must be positive`);
  return parsed;
}

function requireThinkingLevel(value: unknown): string {
  if (typeof value !== "string" || value === "") throw new Error("level field is invalid");
  return value;
}

function optionalField<T>(key: string, value: T | undefined): Record<string, T> | object {
  return value === undefined ? {} : { [key]: value };
}

function optionalNumber(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function quietOption(value: string | undefined): { quietMs?: number } {
  const quietMs = quietWindowMs(value);
  return quietMs === undefined ? {} : { quietMs };
}

function statusOption(value: string | undefined): { statusDeltas?: true } {
  return value === STATUS_DELTA_QUERY.value ? { statusDeltas: true } : {};
}

/** A quiet window in whole seconds, 1 to 600; anything else is no window. */
export function quietWindowMs(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d{1,3}$/.test(value)) return undefined;
  const seconds = Number(value);
  return seconds >= 1 && seconds <= 600 ? seconds * 1000 : undefined;
}

/** How long a read of a command's result waits for the command before answering that it still runs. */
const COMMAND_RESULT_WAIT_MS = 20_000;

/** The image block a deferred-image route names, as the session file holds it (deferredImages.ts). */
async function answerDeferredImage(sessions: SessionRouteService, request: { sessionId: string; query: SessionQuery; index: string }, image: (index: number) => DeferredImageRef, missing: string, reply: FastifyReply): Promise<unknown> {
  const ref = sessionRefFromQueryOr400(request.sessionId, request.query, reply);
  if (ref === undefined) return reply;
  const index = Number(request.index);
  if (!Number.isInteger(index) || index < 0) return reply.code(400).send({ error: "image index must be a non-negative integer" });
  try {
    const block = await sessions.deferredImage(ref, image(index));
    if (block === undefined) return await reply.code(404).send({ error: missing });
    return block;
  } catch (error) {
    return sendError(reply, sessionErrorReply(error, 500));
  }
}

function sendError(reply: FastifyReply, answer: SessionErrorReply): FastifyReply {
  return reply.code(answer.status).send(answer.body);
}
