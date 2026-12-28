import { getBoolean, getProperty, getString } from "../../shared/unknownValues";
import { recordedDurationMs } from "../../shared/toolDuration";
import { appendText, appendThinking, joinSkillReadResult, normalizeMessage, normalizeMessages, parseSkillReadPath, previewFromDetails, summarizeArgs, textMessage } from "./chatMessages";
import { deliveryTaken } from "./messageDelivery";
import { deferredImageKey } from "./deferredImageLoad";
import { resolveArrival } from "./transcriptArrival";
import { placeByTimestamp } from "./transcriptOrder";
import { attemptStamps, isAttemptRow, withoutAttempts, withoutRetriedAttempt } from "./retriedAttempt";
import { withExtensionNotice } from "./extensionNotices";
import type { ChatLine, ToolExecutionPart } from "./components/shared";
import { carryDeliveryForward, findTrackedUserLineIndex, isEchoOfTrackedMessage } from "./messageDelivery";
import { appendShellChunk, finalizeShellMessage, shellStartMessage } from "./shellMessages";
import { isCutAssistant } from "../../shared/branchMessages";
import type { SessionUiEvent } from "./sessionSocket";

type ToolResultImage = Extract<ChatLine["parts"][number], { type: "image" }>;

interface ToolResultPresentation {
  images: ToolResultImage[];
  meta?: ChatLine["meta"];
}

interface ToolResultUpdate {
  toolCallId?: string;
  toolName: string;
  text: string;
  isError: boolean;
  content: unknown;
  details: unknown;
  drawnResult?: readonly string[];
  durationMs?: number;
  presentation: ToolResultPresentation;
}

/** A hidden extension turn can put two finished replies next to each other. Only a live row is writable. */
const partialReplies = new WeakSet<ChatLine>();

function partialLines(lines: ChatLine[]): ChatLine[] {
  for (const line of lines) if (line.role === "assistant") partialReplies.add(line);
  return lines;
}

type ReplyDelta = Extract<SessionUiEvent, { type: "assistant.delta" | "assistant.thinking.delta" }>;

function appendReplyDelta(messages: ChatLine[], event: ReplyDelta): ChatLine[] {
  const { start, end } = replyRange(messages);
  const draft = messages.slice(start, end);
  const next = event.type === "assistant.delta" ? appendText(draft, "assistant", event.text) : appendThinking(draft, event.text, event.contentIndex);
  if (next === draft) return messages;
  return [...messages.slice(0, start), ...partialLines(next), ...messages.slice(end)];
}

/**
 * Seed the in-flight partial assistant message on top of committed history at
 * join time. `partial` is the browser-projected `AssistantMessage` from the
 * stream snapshot (or `null`/`undefined` when the session is not mid
 * assistant-message stream). The partial is normalized the same way a streamed
 * message is (text/thinking parts plus any in-progress tool call parts kept on
 * the assistant line), so live `assistant.delta`/`assistant.thinking.delta`
 * events append onto it and `message.end` reconciles it into the finalized shape.
 * This returns a new in-memory message list only; it never writes to the raw
 * history cache.
 */
export function seedStreamingPartial(messages: ChatLine[], partial: unknown): ChatLine[] {
  if (partial === null || partial === undefined) return messages;
  // Normalize the same way committed history is (coalescing an in-progress tool
  // call into a `toolExecution` line) so the seeded partial renders identically
  // to its finalized form and live `tool.*` events can target it by call id.
  const lines = partialLines(normalizeMessages([partial]));
  return lines.length === 0 ? messages : [...messages, ...lines];
}

export function applyTranscriptEvent(messages: ChatLine[], event: SessionUiEvent, now: number = Date.now()): ChatLine[] | undefined {
  if (event.type === "message.append") return appendNewMessage(messages, event.message, event.clientMessageId, event.echo === true);
  if (event.type === "assistant.delta" || event.type === "assistant.thinking.delta") return appendReplyDelta(messages, event);
  if (event.type === "tool.start") return appendToolExecutionStart(messages, event);
  if (event.type === "tool.update") return updateToolExecution(messages, event.toolCallId, (part) => mergeToolExecutionUpdate(part, event));
  if (event.type === "tool.end") {
    return finalizeToolExecution(messages, {
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      text: event.text,
      isError: event.isError,
      content: event.content,
      details: event.details,
      ...(event.drawnResult === undefined ? {} : { drawnResult: event.drawnResult }),
      ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
      presentation: toolResultPresentation({ role: "toolResult", content: event.content }),
    });
  }
  if (event.type === "shell.start") return [...messages, shellStartMessage(event.command, event.excludeFromContext)];
  if (event.type === "shell.chunk") return appendShellChunk(messages, event.chunk);
  if (event.type === "shell.end") return finalizeShellMessage(messages, event);
  // A command's answer is the point of running it, so it is its own visible
  // row rather than a tool line folded into a collapsed event group.
  if (event.type === "command.output") return [...messages, textMessage("system", event.message)];
  if (event.type === "extension.ui" && event.kind === "notify") return withExtensionNotice(messages, event.level, event.message, now);
  if (event.type === "session.error") return [...messages, textMessage("system", event.message)];
  if (event.type === "message.end") return event.message === undefined ? undefined : applyFinalMessage(messages, event.message);
  if (event.type === "pi.event" && event.eventType === "auto_retry_start") return withoutRetriedAttempt(messages);
  if (event.type === "attempt.retry") return event.state === "pending" ? withoutAttempts(messages, event.messages) : withUnreplacedAttempts(messages, event.messages);
  return undefined;
}

/**
 * Attempts no retry replaced, shown again, then the row saying why (D11). The attempts a frame
 * names are hidden and shown together, by the daemon and here alike. Rows this page still shows
 * (it read them from history after a restart) stay where they are, the row joining them; hidden
 * ones come back in front of the reader's queued messages only, where history draws them, since
 * no newer reply can have arrived. A frame applied twice adds nothing the second time.
 */
function withUnreplacedAttempts(messages: ChatLine[], shown: readonly unknown[]): ChatLine[] | undefined {
  const stamps = attemptStamps(shown);
  const rows = shown.flatMap(normalizeMessage).map((line) => (line.role === "assistant" ? withoutToolCalls(line) : line)).filter((line) => line.parts.length > 0);
  let lastShown = -1;
  messages.forEach((line, index) => { if (isAttemptRow(line, stamps)) lastShown = index; });
  const alreadyShown = (row: ChatLine): boolean => (isAttemptRow(row, stamps) ? lastShown >= 0 : messages.some((line) => line.role === row.role && line.meta?.timestamp === row.meta?.timestamp && sameMessageContent(line, row)));
  const fresh = rows.filter((row) => !alreadyShown(row));
  if (fresh.length === 0) return undefined;
  const at = lastShown >= 0 ? lastShown + 1 : queuedTail(messages);
  return [...messages.slice(0, at), ...fresh, ...messages.slice(at)];
}

function applyFinalMessage(messages: ChatLine[], rawMessage: unknown): ChatLine[] | undefined {
  const rawToolResult = toolResultFromRawMessage(rawMessage);
  if (rawToolResult !== undefined) return finalizeToolExecution(messages, rawToolResult);

  const ended = normalizeMessage(rawMessage);
  if (ended.length === 0) return undefined;
  const committedId = committedClientMessageId(rawMessage);
  const displayEnded = ended
    .map((line) => line.role === "assistant" ? withoutToolCalls(line) : line)
    .filter((line) => line.parts.length > 0);
  if (displayEnded.length === 0) return messages;
  if (isCutAssistant(rawMessage)) {
    const settled = displayEnded.filter((line) => line.role === "system");
    if (settled.length > 0) return settleCutReply(messages, displayEnded.find((line) => line.role === "assistant"), settled);
  }
  return displayEnded.reduce((next, line) => applyFinalLine(next, line, committedId), messages);
}

/**
 * A reply that ended cut (an error, or a Stop) settles as one group: the reply, if pi kept any
 * of it, and directly after it the row saying how it ended - where history puts them, so a
 * message still queued behind the half-done line stays behind both. A copy of the same group
 * applied earlier (a frame replayed across a rebuild) is replaced, never stood twice.
 */
function settleCutReply(messages: ChatLine[], reply: ChatLine | undefined, settled: ChatLine[]): ChatLine[] {
  const stamp = settled[0]?.meta?.timestamp;
  const earlierCopy = (line: ChatLine): boolean => stamp !== undefined && line.role === "system" && line.meta?.timestamp === stamp && settled.some((row) => sameMessageContent(row, line));
  const rest = messages.filter((line) => !earlierCopy(line));
  return settleReply(rest, reply, settled);
}

/** The sender-minted id the daemon stamped onto the committed copy. */
function committedClientMessageId(rawMessage: unknown): string | undefined {
  if (typeof rawMessage !== "object" || rawMessage === null) return undefined;
  const value: unknown = Reflect.get(rawMessage, "clientMessageId");
  return typeof value === "string" && value !== "" ? value : undefined;
}

function applyFinalLine(messages: ChatLine[], displayEnded: ChatLine, committedId?: string): ChatLine[] {
  const skillReadIndexes = findMatchingSkillReadIndexes(messages, displayEnded);
  if (skillReadIndexes.length > 0) return replaceSkillReadLines(messages, skillReadIndexes, displayEnded);
  // A user message the sender is watching keeps its delivery mark when the
  // agent's committed copy replaces it - and the committed copy is what proves
  // the message was taken into the turn.
  if (displayEnded.role === "user") {
    // Identity first: the daemon stamps the sender's id onto the committed
    // copy, so the bubble is claimed even when the runtime resized the photo
    // and no byte of content matches. Text and content-key matching remain as
    // fallbacks for unstamped copies.
    const byId = committedId === undefined ? -1 : messages.findIndex((line) => line.role === "user" && (line.meta?.delivery?.clientMessageId === committedId || line.meta?.echoClientMessageId === committedId));
    const byText = byId !== -1 ? byId : findTrackedUserLineIndex(messages, messageText(displayEnded));
    const tracked = byText !== -1 ? byText : findTrackedUserLineIndexByContent(messages, displayEnded);
    const target = tracked === -1 ? findEchoLineIndex(messages, displayEnded) : tracked;
    const previous = target === -1 ? undefined : messages[target];
    if (previous !== undefined && isUnansweredUser(previous)) return [...messages.slice(0, target), ...messages.slice(target + 1), carryDeliveryForward(previous, displayEnded)];
    if (previous !== undefined) return [...messages.slice(0, target), carryDeliveryForward(previous, displayEnded), ...messages.slice(target + 1)];
  }
  if (displayEnded.role === "assistant") return settleReply(messages, displayEnded);
  const last = messages.at(-1);
  if (last?.role !== displayEnded.role) return [...messages, displayEnded];
  if (isReplayOf(last, displayEnded)) return [...messages.slice(0, -1), displayEnded];
  return [...messages, displayEnded];
}

function settleReply(messages: ChatLine[], reply: ChatLine | undefined, following: ChatLine[] = []): ChatLine[] {
  const { start, end } = replyRange(messages, reply);
  const rows = reply === undefined ? following : [reply, ...following];
  return [...messages.slice(0, start), ...rows, ...messages.slice(end)];
}

/** Only the unfinished reply or an identifiable replay owns the slot before its tools. */
function replyRange(messages: ChatLine[], final?: ChatLine): { start: number; end: number } {
  const at = turnTail(messages);
  const previous = messages[at - 1];
  if (previous?.role === "assistant" && (partialReplies.has(previous) || (final !== undefined && sameStampedReply(previous, final)))) {
    return { start: at - 1, end: at };
  }
  const end = queuedTail(messages);
  return { start: end, end };
}

function sameStampedReply(previous: ChatLine, reply: ChatLine): boolean {
  const a = previous.meta;
  const b = reply.meta;
  if (a === undefined || b === undefined) return false;
  if (a.entryId !== undefined && b.entryId !== undefined) return a.entryId === b.entryId;
  if (a.timestamp !== b.timestamp) return false;
  if (a.responseId !== undefined && b.responseId !== undefined) return a.responseId === b.responseId;
  return a.timestamp !== undefined && JSON.stringify(previous.parts) === JSON.stringify(reply.parts);
}

/**
 * Where a finalized assistant line belongs: past the queued messages and the
 * reply's own tool rows, both of which land behind the half-done streaming
 * line without ending the turn that produced them.
 */
function turnTail(messages: ChatLine[], before = messages.length): number {
  let index = before;
  while (index > 0) {
    const line = messages[index - 1];
    if (line?.role !== "tool" && !isUnansweredUser(line)) break;
    index -= 1;
  }
  return index;
}

/** Where a row with no reply line of its own belongs: in front of the reader's unanswered messages only. */
function queuedTail(messages: ChatLine[]): number {
  let index = messages.length;
  while (index > 0 && isUnansweredUser(messages[index - 1])) index -= 1;
  return index;
}

/** The sender's own echo has no delivery record yet; it is just as unanswered as a queued send with one. */
function isUnansweredUser(line: ChatLine | undefined): boolean {
  if (line?.role !== "user") return false;
  const state = line.meta?.delivery?.state;
  return line.meta?.echo === true || (state !== undefined && !deliveryTaken(state));
}

function withoutToolCalls(message: ChatLine): ChatLine {
  return { ...message, parts: message.parts.filter((part) => part.type !== "toolCall") };
}

function appendToolExecutionStart(messages: ChatLine[], event: Extract<SessionUiEvent, { type: "tool.start" }>): ChatLine[] {
  const skillRead = event.toolName === "read" ? parseSkillReadPath(getString(event.args, "path")) : undefined;
  if (skillRead !== undefined) {
    return appendLine(messages, { role: "skill", parts: [{ type: "skillRead", ...skillRead, ...(event.toolCallId === "" ? {} : { toolCallId: event.toolCallId }) }] });
  }

  const part: ToolExecutionPart = {
    type: "toolExecution",
    ...(event.toolCallId === "" ? {} : { toolCallId: event.toolCallId }),
    toolName: event.toolName,
    summary: event.summary || summarizeArgs(event.args),
    ...(event.args === undefined ? {} : { args: event.args }),
    ...(event.drawnCall === undefined ? {} : { drawnCall: event.drawnCall }),
    status: "running",
  };
  return [...messages, { role: "tool", parts: [part] }];
}

function mergeToolExecutionUpdate(part: ToolExecutionPart, event: Extract<SessionUiEvent, { type: "tool.update" }>): ToolExecutionPart {
  const preview = previewFromDetails(event.details) ?? part.preview;
  return {
    ...part,
    status: part.status === "pending" ? "running" : part.status,
    ...(event.text === "" ? {} : { resultText: event.text }),
    ...(event.content === undefined ? {} : { content: event.content }),
    ...(event.details === undefined ? {} : { details: event.details }),
    ...(preview === undefined ? {} : { preview }),
    ...(event.drawnResult === undefined ? {} : { drawnResult: event.drawnResult }),
  };
}

function finalizeToolExecution(messages: ChatLine[], result: ToolResultUpdate): ChatLine[] {
  const { toolCallId, toolName, text, isError, content, details, drawnResult, durationMs, presentation } = result;
  const updated = updateToolExecution(messages, toolCallId, (part) => {
    const preview = previewFromDetails(details) ?? part.preview;
    return {
      ...part,
      status: isError ? "error" : "success",
      resultText: text,
      ...(content === undefined ? {} : { content }),
      ...(details === undefined ? {} : { details }),
      ...(preview === undefined ? {} : { preview }),
      ...(drawnResult === undefined ? {} : { drawnResult }),
      ...(durationMs === undefined ? {} : { durationMs }),
    };
  }, (line) => reconcileToolResultPresentation(line, presentation));

  if (updated !== messages) return updated;
  const joined = joinSkillReadResult(messages, toolCallId, { text, isError });
  if (joined !== undefined) return joined;
  const preview = previewFromDetails(details);
  const part: ToolExecutionPart = {
    type: "toolExecution",
    ...(toolCallId === undefined || toolCallId === "" ? {} : { toolCallId }),
    toolName,
    summary: summarizeArgs(content),
    status: isError ? "error" : "success",
    resultText: text,
    ...(content === undefined ? {} : { content }),
    ...(details === undefined ? {} : { details }),
    ...(preview === undefined ? {} : { preview }),
    ...(drawnResult === undefined ? {} : { drawnResult }),
    ...(durationMs === undefined ? {} : { durationMs }),
  };
  return [...messages, reconcileToolResultPresentation({ role: "tool", parts: [part] }, presentation)];
}

function updateToolExecution(
  messages: ChatLine[],
  toolCallId: string | undefined,
  update: (part: ToolExecutionPart) => ToolExecutionPart,
  reconcileLine: (line: ChatLine) => ChatLine = (line) => line,
): ChatLine[] {
  if (toolCallId === undefined || toolCallId === "") return messages;
  for (let lineIndex = messages.length - 1; lineIndex >= 0; lineIndex--) {
    const line = messages[lineIndex];
    if (line === undefined) continue;
    const partIndex = line.parts.findIndex((part) => part.type === "toolExecution" && part.toolCallId === toolCallId);
    if (partIndex < 0) continue;
    const part = line.parts[partIndex];
    if (part?.type !== "toolExecution") continue;
    const updatedLine = { ...line, parts: [...line.parts.slice(0, partIndex), update(part), ...line.parts.slice(partIndex + 1)] };
    const nextLine = reconcileLine(updatedLine);
    return [...messages.slice(0, lineIndex), nextLine, ...messages.slice(lineIndex + 1)];
  }
  return messages;
}

function reconcileToolResultPresentation(line: ChatLine, presentation: ToolResultPresentation): ChatLine {
  const next = { ...line, parts: [...line.parts.filter((part) => part.type !== "image"), ...presentation.images] };
  return presentation.meta === undefined ? next : { ...next, meta: presentation.meta };
}

function toolResultPresentation(message: unknown): ToolResultPresentation {
  const normalized = normalizeMessage(message);
  const images = normalized.flatMap((line) => line.parts.filter((part): part is ToolResultImage => part.type === "image"));
  const meta = normalized.find((line) => line.meta !== undefined)?.meta;
  return { images, ...(meta === undefined ? {} : { meta }) };
}

function toolResultFromRawMessage(message: unknown): ToolResultUpdate | undefined {
  if (getString(message, "role") !== "toolResult") return undefined;
  const toolCallId = getString(message, "toolCallId");
  const content = getProperty(message, "content");
  const durationMs = recordedDurationMs(message);
  return {
    ...(toolCallId === undefined ? {} : { toolCallId }),
    toolName: getString(message, "toolName") ?? "tool",
    text: stringifyToolContent(content),
    isError: getBoolean(message, "isError") === true,
    content,
    details: getProperty(message, "details"),
    ...(durationMs === undefined ? {} : { durationMs }),
    presentation: toolResultPresentation(message),
  };
}

function stringifyToolContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(stringifyToolContent).filter((text) => text !== "").join("\n");
  if (typeof content === "object" && content !== null) {
    const text = getString(content, "text") ?? getString(content, "content") ?? getString(content, "output");
    if (text !== undefined) return text;
  }
  return "";
}

function findMatchingSkillReadIndexes(messages: ChatLine[], ended: ChatLine): number[] {
  const endedReads = skillReads(ended);
  if (endedReads.length === 0) return [];

  const matchedIndexes: number[] = [];
  let readEnd = endedReads.length;
  const lowerBound = lastUserBoundaryIndex(messages) + 1;

  for (let index = messages.length - 1; index >= lowerBound; index--) {
    const reads = skillReads(messages[index]);
    if (reads.length === 0) continue;
    const readStart = readEnd - reads.length;
    if (readStart < 0) continue;
    if (!sameSkillReads(reads, endedReads.slice(readStart, readEnd))) continue;
    matchedIndexes.unshift(index);
    readEnd = readStart;
    if (readEnd === 0) return matchedIndexes;
  }

  return [];
}

function replaceSkillReadLines(messages: ChatLine[], indexes: number[], replacement: ChatLine): ChatLine[] {
  const replacementIndexes = indexesWithAdjacentAssistantFragment(messages, indexes, replacement);
  const insertIndex = replacementIndexes[0];
  if (insertIndex === undefined) return messages;
  const replaced = new Set(replacementIndexes);
  const settled = withReadResultsOf(replacement, replacementIndexes.flatMap((index) => skillReads(messages[index])));
  const next: ChatLine[] = [];
  for (let index = 0; index < messages.length; index++) {
    if (index === insertIndex) next.push(settled);
    const message = messages[index];
    if (message !== undefined && !replaced.has(index)) next.push(message);
  }
  return next;
}

/**
 * The line with what the rows it replaces already knew of its reads: the call's id and what the
 * read returned. A reply applied after its read came back names the call only, and one that names
 * no id is matched to its row as the replacement was (`sameSkillRead`). Each replaced read gives
 * to one part only, so two reads of skills of one name keep their own.
 */
function withReadResultsOf(line: ChatLine, replaced: readonly SkillRead[]): ChatLine {
  const left = [...replaced];
  return {
    ...line,
    parts: line.parts.map((part) => {
      if (part.type !== "skillRead") return part;
      const at = left.findIndex((read) => sameSkillRead(read, part));
      const earlier = at < 0 ? undefined : left.splice(at, 1)[0];
      const toolCallId = part.toolCallId ?? earlier?.toolCallId;
      const result = part.result ?? earlier?.result;
      return { ...part, ...(toolCallId === undefined ? {} : { toolCallId }), ...(result === undefined ? {} : { result }) };
    }),
  };
}

function indexesWithAdjacentAssistantFragment(messages: ChatLine[], indexes: number[], replacement: ChatLine): number[] {
  const firstIndex = indexes[0];
  if (replacement.role !== "assistant" || firstIndex === undefined) return indexes;
  const previousIndex = turnTail(messages, firstIndex) - 1;
  return isStreamedAssistantFragment(messages[previousIndex]) ? [previousIndex, ...indexes] : indexes;
}

function isStreamedAssistantFragment(message: ChatLine | undefined): boolean {
  return message !== undefined && partialReplies.has(message) && message.parts.every((part) => part.type === "text" || part.type === "thinking");
}

function skillReads(message: ChatLine | undefined): SkillRead[] {
  if (message === undefined) return [];
  return message.parts.filter((part): part is SkillRead => part.type === "skillRead");
}

type SkillRead = Extract<ChatLine["parts"][number], { type: "skillRead" }>;

function sameSkillReads(left: SkillRead[], right: SkillRead[]): boolean {
  return left.length === right.length && left.every((read, index) => sameSkillRead(read, right[index]));
}

function sameSkillRead(left: SkillRead, right: SkillRead | undefined): boolean {
  if (right === undefined) return false;
  if (left.toolCallId !== undefined && right.toolCallId !== undefined) return left.toolCallId === right.toolCallId;
  return normalizeSkillPath(left.path) === normalizeSkillPath(right.path) || left.name === right.name;
}

function normalizeSkillPath(path: string): string {
  return path.replace(/\\/g, "/");
}

function findTrackedUserLineIndexByContent(messages: ChatLine[], committed: ChatLine): number {
  const key = messageContentKey(committed);
  if (key === undefined) return -1;
  return messages.findIndex((line) => line.role === "user" && line.meta?.delivery !== undefined && messageContentKey(line) === key);
}

/**
 * The same row arriving again: same words, and the same moment when both rows know theirs (a frame
 * replayed across a rebuild). A row without its moment, such as the page's own copy of a sent
 * message, is settled by the stamped one with its words. Two stamped rows that only say the same
 * thing, such as two compactions that failed alike, are two rows, as history has them.
 */
function isReplayOf(earlier: ChatLine, later: ChatLine): boolean {
  const earlierAt = earlier.meta?.timestamp;
  const laterAt = later.meta?.timestamp;
  const sameMoment = earlierAt === undefined || laterAt === undefined || earlierAt === laterAt;
  return sameMoment && sameMessageContent(earlier, later);
}

/**
 * Same words and same images. Text equality alone read two different
 * captionless photos as one message and replaced the first with the second.
 */
function sameMessageContent(left: ChatLine, right: ChatLine): boolean {
  const key = messageContentKey(left);
  return key !== undefined && key === messageContentKey(right);
}

export function messageText(message: ChatLine): string {
  return message.parts
    .filter((part): part is Extract<ChatLine["parts"][number], { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("\n\n");
}

/**
 * What a message says, words and images both.
 *
 * Every supersession rule used to compare words alone and give up on a
 * message that had none - so a photo sent without a caption could never
 * replace its own echo, and two different photos sharing a caption read as
 * one message. The image component is mime, size and the payload's two ends:
 * enough to tell photographs apart without hashing megabytes per comparison.
 * Undefined means the message says nothing at all, and nothing is not an
 * identity.
 */
export function messageContentKey(message: ChatLine): string | undefined {
  const text = messageText(message);
  const images = message.parts
    .filter((part): part is Extract<ChatLine["parts"][number], { type: "image" }> => part.type === "image")
    .map((part) => "data" in part
      ? `${part.mimeType}:${String(part.data.length)}:${part.data.slice(0, 24)}:${part.data.slice(-24)}`
      : `${part.mimeType}:ref:${deferredImageKey(part.ref)}`);
  if (text === "" && images.length === 0) return undefined;
  return `${text}\u0000${images.join("|")}`;
}

function appendNewMessage(messages: ChatLine[], rawMessage: unknown, clientMessageId?: string, isEcho = false): ChatLine[] {
  const lines = normalizeMessage(rawMessage);
  if (lines.length === 0) return messages;
  if (isEcho) return appendEchoedMessage(messages, lines, clientMessageId);

  const outcome = resolveArrival({ transcript: messages, lines, clientMessageId });
  if (outcome.kind === "ignore") return messages;
  if (outcome.kind === "replace") {
    return [...messages.slice(0, outcome.at), outcome.line, ...messages.slice(outcome.at + 1), ...outcome.rest];
  }
  return lines.reduce<ChatLine[]>((transcript, line) => placeByTimestamp(transcript, line), messages);
}

function appendEchoedMessage(messages: ChatLine[], lines: ChatLine[], clientMessageId: string | undefined): ChatLine[] {
  if (isEchoOfTrackedMessage(messages, clientMessageId)) return messages;
  const first = lines[0];
  if (first === undefined) return messages;
  const marked: ChatLine = { ...first, meta: { ...first.meta, echo: true, ...(clientMessageId === undefined ? {} : { echoClientMessageId: clientMessageId }) } };
  return [...messages, marked, ...lines.slice(1)];
}

/** The pending echo a committed user message supersedes, or -1. */
function findEchoLineIndex(messages: ChatLine[], committed: ChatLine | undefined): number {
  if (committed?.role !== "user") return -1;
  const key = messageContentKey(committed);
  if (key === undefined) return -1;
  return messages.findIndex((line) => line.role === "user" && line.meta?.echo === true && messageContentKey(line) === key);
}

function appendLine(messages: ChatLine[], line: ChatLine): ChatLine[] {
  const last = messages.at(-1);
  if (isDuplicateSkillLine(messages, line)) return messages;
  if (last?.role === line.role && line.role !== "skill") return [...messages.slice(0, -1), { ...last, parts: [...last.parts, ...line.parts] }];
  return [...messages, line];
}

function isDuplicateSkillLine(messages: ChatLine[], line: ChatLine): boolean {
  const reads = skillReads(line);
  if (line.role !== "skill" || reads.length === 0) return false;
  const lowerBound = lastUserBoundaryIndex(messages) + 1;
  return reads.every((read) => hasMatchingSkillRead(messages, read, lowerBound));
}

function hasMatchingSkillRead(messages: ChatLine[], read: SkillRead, lowerBound: number): boolean {
  for (let index = messages.length - 1; index >= lowerBound; index--) {
    if (skillReads(messages[index]).some((candidate) => sameSkillRead(candidate, read))) return true;
  }
  return false;
}

function lastUserBoundaryIndex(messages: ChatLine[]): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    const line = messages[index];
    if (line?.role === "user" && !isUnansweredUser(line)) return index;
  }
  return -1;
}
