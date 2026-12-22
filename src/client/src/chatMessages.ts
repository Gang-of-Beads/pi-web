import { drawnLines } from "./drawnLines";
import { getBoolean, getNumber, getProperty, getString, isRecord } from "../../shared/unknownValues";
import { recordedDurationMs } from "../../shared/toolDuration";
import { deliveryTaken } from "./messageDelivery";
import type { ChatLine, ChatPart, SkillReadResult, ToolExecutionPart, ToolPreview } from "./components/shared";
import type { DeferredImageRef } from "../../shared/apiTypes";
import { MODEL_FAILURE_SENTENCE, modelFailure } from "./modelFailure";

export function normalizeMessages(messages: unknown[]): ChatLine[] {
  return coalesceToolExecutions(messages.flatMap(normalizeMessage)).filter((message) => message.parts.length > 0);
}

export function textMessage(role: ChatLine["role"], text: string): ChatLine {
  return { role, parts: [{ type: "text", text }] };
}

export function withMessageMeta(line: ChatLine, rawMessage: unknown): ChatLine {
  const meta = normalizeMeta(rawMessage);
  return meta === undefined ? line : { ...line, meta };
}

/** The text of the last assistant reply with words in it, joined as a message's copy button joins its text parts; `/copy` copies it. */
export function lastReplyText(messages: readonly ChatLine[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const line = messages[index];
    if (line?.role !== "assistant" || line.meta?.failedAttempt === true) continue;
    const text = messageCopyText(line);
    if (text !== "") return text;
  }
  return undefined;
}

/** A message's words as its copy button copies them: its text parts, trimmed, empty ones dropped, a blank line between. */
export function messageCopyText(line: ChatLine): string {
  return line.parts.flatMap((part) => (part.type === "text" && part.text.trim() !== "" ? [part.text.trim()] : [])).join("\n\n");
}

/** Messages sent while a reply is in flight sit after it without ending it. */
export function unansweredTail(messages: readonly ChatLine[]): number {
  let index = messages.length;
  while (index > 0) {
    const line = messages[index - 1];
    if (line?.role !== "user") break;
    const state = line.meta?.delivery?.state;
    const unsettledDelivery = state !== undefined && !deliveryTaken(state);
    // The sender's own echo has no delivery record yet; it is just as
    // unanswered as a queued send with one.
    if (line.meta?.echo !== true && !unsettledDelivery) break;
    index -= 1;
  }
  return index;
}

export function appendText(messages: ChatLine[], role: ChatLine["role"], text: string): ChatLine[] {
  if (text === "") return messages;
  const at = role === "assistant" ? unansweredTail(messages) : messages.length;
  const head = messages.slice(0, at);
  const tail = messages.slice(at);
  const last = head.at(-1);
  const lastPart = last?.parts.at(-1);
  if (last?.role === role && lastPart?.type === "text") {
    return [
      ...head.slice(0, -1),
      { ...last, parts: [...last.parts.slice(0, -1), { ...lastPart, text: lastPart.text + text }] },
      ...tail,
    ];
  }
  if (role === "assistant" && saysNothing(text)) return messages;
  if (last?.role === role) return [...head.slice(0, -1), { ...last, parts: [...last.parts, { type: "text", text }] }, ...tail];
  return [...head, textMessage(role, text), ...tail];
}

/**
 * Whitespace-only assistant text is not something the assistant said. Qwen's reasoning parser
 * leaves the "\n\n" between `</think>` and a tool call as a text part, and each one drew an empty
 * assistant bubble between the tool groups (owner report, 2026-10-17). Assistant rows drop a part
 * whose shown text (a transformer's `display`, else its text) is whitespace, and a live delta of
 * whitespace starts no part; whitespace inside a part the assistant is writing stays. User and
 * tool text keep their whitespace: a user may send it on purpose, and tool output whitespace is
 * output.
 */
function saysNothing(text: string): boolean {
  return text.trim() === "";
}

/**
 * A run of adjacent thinking blocks is one section, its blocks a blank line apart, as pi's terminal
 * draws them (owner, 2026-10-19). A Responses model sends several reasoning items in one reply and
 * pi keeps each as a block: the page drew one section per block once the reply ended, and glued
 * their texts together while it streamed. This adds `block` to the `run` drawn so far: the edges
 * at the join are trimmed and a whitespace-only block adds nothing. A committed message folds its
 * blocks through it and a live delta opening the next block goes through it, so the two agree.
 */
export function joinThinking(run: string, block: string): string {
  const opened = block.trimStart();
  if (opened === "") return run;
  return run === "" ? opened : `${run.trimEnd()}\n\n${opened}`;
}

/**
 * Where a live thinking delta goes. A delta continues the open part's block unless both carry pi's
 * content index and they differ; a daemon or part without one appends every delta to the block.
 */
type ThinkingDeltaPlacement = { kind: "new-part" } | { kind: "same-block" | "next-block"; part: ThinkingPart };

type ThinkingDeltaKind = ThinkingDeltaPlacement["kind"];

type ThinkingPart = Extract<ChatPart, { type: "thinking" }>;

function thinkingDeltaPlacement(lastPart: ChatPart | undefined, contentIndex: number | undefined): ThinkingDeltaPlacement {
  if (lastPart?.type !== "thinking") return { kind: "new-part" };
  if (contentIndex === undefined || lastPart.contentIndex === undefined || lastPart.contentIndex === contentIndex) return { kind: "same-block", part: lastPart };
  return { kind: "next-block", part: lastPart };
}

const CONTINUED_THINKING_PART: Record<Exclude<ThinkingDeltaKind, "new-part">, (part: ThinkingPart, text: string, contentIndex: number | undefined) => ThinkingPart | undefined> = {
  "same-block": (part, text) => ({ ...part, text: part.text + text }),
  "next-block": (part, text, contentIndex) => withThinkingBlock(part, text, contentIndex),
};

function placeThinkingDelta(placement: ThinkingDeltaPlacement, text: string, contentIndex: number | undefined): ThinkingPart | undefined {
  return placement.kind === "new-part" ? withThinkingBlock({ type: "thinking", text: "" }, text, contentIndex) : CONTINUED_THINKING_PART[placement.kind](placement.part, text, contentIndex);
}

/** The part with a new block's opening text joined on; undefined while the block has shown nothing, so its index is not taken yet. */
function withThinkingBlock(part: ThinkingPart, text: string, contentIndex: number | undefined): ThinkingPart | undefined {
  const joined = joinThinking(part.text, text);
  if (joined === part.text) return undefined;
  return { ...part, text: joined, ...(contentIndex === undefined ? {} : { contentIndex }) };
}

export function appendThinking(messages: ChatLine[], text: string, contentIndex?: number): ChatLine[] {
  if (text === "") return messages;
  const at = unansweredTail(messages);
  const head = messages.slice(0, at);
  const tail = messages.slice(at);
  const last = head.at(-1);
  const lastPart = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  const placement = thinkingDeltaPlacement(lastPart, contentIndex);
  const part = placeThinkingDelta(placement, text, contentIndex);
  if (part === undefined) return messages;
  if (last?.role !== "assistant") return [...head, { role: "assistant", parts: [part] }, ...tail];
  const kept = placement.kind === "new-part" ? last.parts : last.parts.slice(0, -1);
  return [...head.slice(0, -1), { ...last, parts: [...kept, part] }, ...tail];
}

export function normalizeMessage(message: unknown): ChatLine[] {
  if (isChatLine(message)) return [message];
  if (getString(message, "role") === "bashExecution") return [withMessageMeta(normalizeBashExecution(message), message)];
  const rawRole = getString(message, "role");
  const role = normalizeRole(rawRole);
  const parts = normalizeContent(getProperty(message, "content"), message);
  const skillLines = role === "user" ? normalizeSkillInvocation(parts) : undefined;
  if (skillLines !== undefined) return skillLines.map((line) => withMessageMeta(line, message));
  const source = normalizeSource(message);
  if (role === "tool") return [withMessageMeta({ role, parts, ...(source === undefined ? {} : { source }) }, message)];

  const visible = withThinkingRuns(parts.filter((part) => part.type !== "empty" && !(role === "assistant" && part.type === "text" && saysNothing(part.display ?? part.text))));
  const displayRole = role === "assistant" && visible.length > 0 && visible.every((part) => part.type === "skillRead") ? "skill" : role;
  const lines = visible.length > 0 ? [withMessageMeta({ role: displayRole, parts: visible, ...(source === undefined ? {} : { source }) }, message)] : [];
  const failure = assistantFailure(message);
  if (failure === undefined) return lines;
  const errorLine = withMessageMeta(textMessage("system", failure.text), message);
  const settled = [...lines, failure.detail === undefined ? errorLine : { ...errorLine, meta: { ...errorLine.meta, failureDetail: failure.detail } }];
  return failureKind(message) === "failed" ? settled.map(asFailedAttempt) : settled;
}

/** Rows of an assistant reply that ended in an error: pi may retry it, and then they go. A cut reply is never retried, so it stays. */
function asFailedAttempt(line: ChatLine): ChatLine {
  return { ...line, meta: { ...line.meta, failedAttempt: true } };
}

const UNFINISHED_STOP_REASONS: ReadonlySet<string> = new Set(["error", "aborted"]);

/** The row a reply that did not finish leaves: its sentence, and for a model error the provider's own text behind Details (B34). */
function assistantFailure(message: unknown): { text: string; detail?: string } | undefined {
  if (getString(message, "role") !== "assistant" || !UNFINISHED_STOP_REASONS.has(getString(message, "stopReason") ?? "")) return undefined;
  const errorMessage = getString(message, "errorMessage")?.trim();
  const stated = errorMessage === "" ? undefined : errorMessage;
  const text = describeAssistantFailure(stated, message);
  return failureKind(message) === "failed" && stated !== undefined ? { text, detail: stated } : { text };
}

/**
 * The Stop's row names nobody (owner, 2026-11-29): the daemon marks a Stop it was asked for, by this
 * page, another device or a switch to a new session alike, so "You stopped" could be untrue.
 *
 * What ended a reply that did not finish, read from fields only: the daemon's `stoppedBy: "you"`
 * marks a reply the reader's Stop ended (owner, 2026-09-30: only two aborted cases matter - you
 * stopped it, or it was interrupted), and otherwise pi's `stopReason` says error or aborted. The
 * mark can sit on an error: after a Stop during a tool pi begins one more request with the run
 * already aborted and records that abort as an error (r107); the daemon marks such an error only
 * when pi began it after the Stop (`stopEndedReply`), so a provider error stays an error. The error
 * text never decides the kind: an error whose provider text says "aborted" is an error, as pi's
 * own terminal shows it (owner, 2026-10-07: no state from text). Which error it was is pi's call
 * too (modelFailure.ts).
 */
export type FailureKind = "failed" | "stopped-by-you" | "compaction" | "interrupted";

export function failureKind(message: unknown): FailureKind {
  if (getString(message, "stoppedBy") === "you") return "stopped-by-you";
  if (getString(message, "stoppedBy") === "compaction") return "compaction";
  return getString(message, "stopReason") === "aborted" ? "interrupted" : "failed";
}

/** An error with no provider text is not classified: pi's classifiers read only provider text, never a stand-in. */
const FAILURE_TEXT: Record<FailureKind, (stated: string | undefined, tool: string | undefined, provider: string | undefined) => string> = {
  failed: (stated, _tool, provider) => MODEL_FAILURE_SENTENCE[stated === undefined ? "provider" : modelFailure(stated, provider)],
  compaction: () => "This turn was stopped.",
  "stopped-by-you": (_stated, tool) => (tool === undefined ? "This turn was stopped." : `This turn was stopped while it was running ${tool}.`),
  interrupted: (stated, tool) => `${tool === undefined ? "Interrupted before it finished" : `Interrupted while running ${tool}`}: ${stated ?? "Request was aborted"}`,
};

/** The failure row's sentence; the tool a cut reply was calling is named when it had one. */
export function describeAssistantFailure(stated: string | undefined, message: unknown): string {
  return FAILURE_TEXT[failureKind(message)](stated, lastToolCallName(message), getString(message, "provider"));
}

/** The last tool this message was calling, if any. */
function lastToolCallName(message: unknown): string | undefined {
  const content = getProperty(message, "content");
  if (!Array.isArray(content)) return undefined;
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const part: unknown = content[index];
    const type = getString(part, "type");
    if (type !== "toolCall" && type !== "toolExecution") continue;
    const name = getString(part, "name") ?? getString(part, "toolName");
    if (name !== undefined && name !== "") return name;
  }
  return undefined;
}

function isChatLine(message: unknown): message is ChatLine {
  const role = getString(message, "role");
  return (role === "user" || role === "assistant" || role === "tool" || role === "system" || role === "bash" || role === "skill")
    && Array.isArray(getProperty(message, "parts"));
}

function normalizeSkillInvocation(parts: ChatPart[]): ChatLine[] | undefined {
  if (parts[0]?.type !== "text") return undefined;
  const skill = parseSkillBlock(parts[0].text);
  if (skill === undefined) return undefined;
  return [{
    role: "user",
    parts: [
      { type: "skillInvocation", name: skill.name, location: skill.location, content: skill.content },
      ...(skill.userMessage === undefined ? [] : [{ type: "text" as const, text: skill.userMessage }]),
      ...parts.slice(1),
    ],
  }];
}

function parseSkillBlock(text: string): { name: string; location: string; content: string; userMessage?: string } | undefined {
  const match = /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]+))?$/.exec(text);
  if (match === null) return undefined;
  const userMessage = match[4]?.trim();
  return {
    name: match[1] ?? "skill",
    location: match[2] ?? "",
    content: match[3] ?? "",
    ...(userMessage === undefined || userMessage === "" ? {} : { userMessage }),
  };
}

function normalizeSource(message: unknown): ChatLine["source"] | undefined {
  const source = getString(message, "source");
  if (source === "compaction" || source === "branch_summary") return source;
  return undefined;
}

function normalizeMeta(message: unknown): ChatLine["meta"] | undefined {
  const timestamp = normalizeTimestamp(getProperty(message, "timestamp"));
  const responseId = getString(message, "responseId");
  const clientMessageId = getString(message, "clientMessageId");
  const entryId = getString(message, "entryId");
  const model = normalizeModel(message);
  const thinkingLevel = getString(message, "thinkingLevel");
  const sentVia = getString(message, "sentVia");
  const sentBy = getString(message, "sentBy");
  if (timestamp === undefined && model === undefined && [responseId, clientMessageId, entryId, thinkingLevel, sentVia, sentBy].every((value) => value === undefined || value === "")) return undefined;
  return {
    ...(timestamp === undefined ? {} : { timestamp }),
    ...(responseId === undefined || responseId === "" ? {} : { responseId }),
    ...(entryId === undefined || entryId === "" ? {} : { entryId }),
    ...(clientMessageId === undefined || clientMessageId === "" ? {} : { clientMessageId }),
    ...(model === undefined ? {} : { model }),
    ...(thinkingLevel === undefined || thinkingLevel === "" ? {} : { thinkingLevel }),
    ...(sentVia === undefined || sentVia === "" ? {} : { sentVia }),
    ...(sentBy === undefined || sentBy === "" ? {} : { sentBy }),
  };
}

function normalizeTimestamp(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value !== "string" || value === "") return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

function normalizeModel(message: unknown): NonNullable<ChatLine["meta"]>["model"] | undefined {
  if (getString(message, "role") !== "assistant") return undefined;
  const provider = getString(message, "provider");
  const id = getString(message, "model");
  const responseId = getString(message, "responseModel");
  if ((provider === undefined || provider === "") && (id === undefined || id === "") && (responseId === undefined || responseId === "")) return undefined;
  return {
    ...(provider === undefined || provider === "" ? {} : { provider }),
    ...(id === undefined || id === "" ? {} : { id }),
    ...(responseId === undefined || responseId === "" ? {} : { responseId }),
  };
}

function normalizeBashExecution(message: unknown): ChatLine {
  const command = getString(message, "command") ?? "";
  const lines = getBoolean(message, "excludeFromContext") === true ? ["excluded from context", "", `$ ${command}`] : [`$ ${command}`];
  const output = getProperty(message, "output");
  if (output != null) lines.push("", stringifyPrimitive(output));
  const exitCode = getProperty(message, "exitCode");
  if (exitCode != null) lines.push("", `exit ${stringifyPrimitive(exitCode)}`);
  if (getBoolean(message, "cancelled") === true) lines.push("", "cancelled");
  if (getBoolean(message, "truncated") === true) lines.push("", "output truncated");
  const fullOutputPath = getString(message, "fullOutputPath");
  if (fullOutputPath !== undefined && fullOutputPath !== "") lines.push("", `full output: ${fullOutputPath}`);
  const fullOutputError = getString(message, "fullOutputError");
  if (fullOutputError !== undefined && fullOutputError !== "") lines.push("", `full output not saved: ${fullOutputError}`);
  return { role: "bash", parts: [{ type: "text", text: lines.join("\n") }] };
}

function normalizeRole(role: unknown): ChatLine["role"] {
  if (role === "assistant") return "assistant";
  if (role === "user") return "user";
  if (role === "toolResult") return "tool";
  return "system";
}

function normalizeContent(content: unknown, message: unknown): ChatPart[] {
  if (isHiddenCustomMessage(message)) return [];
  const custom = customPart(message);
  if (custom !== undefined) return [custom];
  if (typeof content === "string") return content !== "" ? [withDisplay({ type: "text", text: content }, getString(message, "displayText"))] : [];
  if (!Array.isArray(content)) return objectFallback(content);

  const parts = content.flatMap((part, index): ChatPart[] => {
    const type = getString(part, "type");
    const text = getString(part, "text");
    if (type === "text") {
      if (text === undefined || text === "") return [];
      // The server bounds what a tool result may weigh on the wire. Saying so
      // is the whole point: a stump the reader mistakes for the end of the
      // output is worse than a large one they can choose to open.
      const truncatedBytes = getNumber(part, "truncatedBytes");
      return [withDisplay({ type: "text", text: truncatedBytes === undefined ? text : `${text}\n\n[output truncated \u2014 ${formatByteSize(truncatedBytes)} in total]` }, getString(part, "displayText"))];
    }
    if (type === "thinking") {
      const thinking = joinThinking("", getString(part, "thinking") ?? text ?? "");
      return thinking !== "" ? [withDisplay({ type: "thinking", text: thinking, contentIndex: index }, getString(part, "displayText"))] : [];
    }
    if (type === "toolCall") {
      const toolName = getString(part, "name") ?? "tool";
      const args = getProperty(part, "arguments");
      const toolCallId = getString(part, "id");
      const skillRead = toolName === "read" ? parseSkillReadPath(getString(args, "path")) : undefined;
      if (skillRead !== undefined) return [{ type: "skillRead", ...skillRead, ...(toolCallId === undefined ? {} : { toolCallId }) }];
      const drawnCall = drawnLines(getProperty(part, "drawnCall"));
      return [{ type: "toolCall", ...(toolCallId === undefined ? {} : { toolCallId }), toolName, summary: summarizeArgs(args), ...(args === undefined ? {} : { args }), ...(drawnCall === undefined ? {} : { drawnCall }) }];
    }
    if (type === "image") {
      const data = getString(part, "data");
      const mimeType = getString(part, "mimeType");
      if (data !== undefined && data !== "" && mimeType !== undefined && mimeType !== "") return [{ type: "image", mimeType, data }];
      const ref = deferredImageRef(getProperty(part, "ref"));
      if (ref !== undefined && mimeType !== undefined && mimeType !== "") return [{ type: "image", mimeType, ref }];
      return [{ type: "text", text: "[image]" }];
    }
    return objectFallback(part);
  });
  return getString(message, "role") === "toolResult" ? withOneToolResultPart(parts, message) : parts;
}

/**
 * A tool result's text parts as the one result its row shows, joined as the live event joins them.
 * Each text part became its own result before, so a result of two (a codemode run: its summary and
 * the script's output) filled the card with the first and left the second as a stray "codemode
 * result" row that only a reload showed.
 */
function withOneToolResultPart(parts: ChatPart[], message: unknown): ChatPart[] {
  const texts = parts.flatMap((part) => (part.type === "text" ? [part.text] : []));
  if (texts.length === 0) return parts;
  const first = parts.findIndex((part) => part.type === "text");
  const rest = parts.filter((part) => part.type !== "text");
  return [...rest.slice(0, first), toolResultPartFromText(texts.filter((text) => text !== "").join("\n"), message), ...rest.slice(first)];
}

/**
 * A custom entry whose author set `display: false` is addressed to the model,
 * not to the reader - an extension's continuation prompt is the standing example. Rendering
 * it told the reader that something was broken about a message they were
 * never meant to see.
 */
function isHiddenCustomMessage(message: unknown): boolean {
  return getString(message, "role") === "custom" && getProperty(message, "display") === false;
}

/**
 * Each run of adjacent thinking parts as one (`joinThinking`). Only shown parts are adjacent or
 * apart: whitespace-only text between two blocks is not drawn, so it splits neither here nor live.
 * A transformer's `display` joins the same way, with the text of a block it left alone.
 */
function withThinkingRuns(parts: ChatPart[]): ChatPart[] {
  const runs: ChatPart[] = [];
  for (const part of parts) {
    const previous = runs.at(-1);
    if (part.type !== "thinking" || previous?.type !== "thinking") {
      runs.push(part);
      continue;
    }
    const display = previous.display === undefined && part.display === undefined ? undefined : joinThinking(previous.display ?? previous.text, part.display ?? part.text);
    runs[runs.length - 1] = withDisplay({ type: "thinking", text: joinThinking(previous.text, part.text), ...(part.contentIndex === undefined ? {} : { contentIndex: part.contentIndex }) }, display);
  }
  return runs;
}

/** A text or thinking part with how an extension's markdown transformer has it drawn, when one changed it. */
function withDisplay<Part extends Extract<ChatPart, { type: "text" | "thinking" }>>(part: Part, display: string | undefined): Part {
  return display === undefined || display === "" ? part : { ...part, display };
}

/**
 * A custom message or a drawn custom entry becomes a tagged part, so the transcript can offer it
 * to a plugin renderer and otherwise draw what the extension drew or pi's default (the type and
 * the content). Before parts, an unrecognized custom entry fell through to its model-facing text,
 * which read as ordinary prose.
 */
function customPart(message: unknown): Extract<ChatPart, { type: "custom" }> | undefined {
  if (getString(message, "role") !== "custom") return undefined;
  const tag = getString(message, "customType");
  if (tag === undefined || tag === "") return undefined;
  const lines = drawnLines(getProperty(message, "drawn"));
  const text = customContentText(getProperty(message, "content"));
  return {
    type: "custom",
    tag,
    payload: getProperty(message, "details"),
    kind: getString(message, "source") === "entry" ? "entry" : "message",
    ...(lines === undefined ? {} : { drawn: lines }),
    ...(text === "" ? {} : { text }),
  };
}

/** A custom message's text content, as pi's default rendering joins its text parts. */
function customContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => (getString(part, "type") === "text" ? [getString(part, "text") ?? ""] : [])).join("\n");
}

function toolResultPartFromText(text: string, message: unknown): Extract<ChatPart, { type: "toolResult" }> {
  const toolCallId = getString(message, "toolCallId");
  const content = getProperty(message, "content");
  const details = getProperty(message, "details");
  const drawnResult = drawnLines(getProperty(message, "drawnResult"));
  const durationMs = recordedDurationMs(message);
  return {
    type: "toolResult",
    ...(toolCallId === undefined ? {} : { toolCallId }),
    toolName: getString(message, "toolName") ?? "tool",
    text,
    ...(content === undefined ? {} : { content }),
    ...(details === undefined ? {} : { details }),
    ...(drawnResult === undefined ? {} : { drawnResult }),
    ...(durationMs === undefined ? {} : { durationMs }),
    isError: getBoolean(message, "isError") === true,
  };
}

export function parseSkillReadPath(path: string | undefined): { name: string; path: string } | undefined {
  if (path === undefined || path === "") return undefined;
  const normalized = path.replace(/\\/g, "/");
  if (!normalized.endsWith("/SKILL.md") && normalized !== "SKILL.md") return undefined;
  const name = normalized.split("/").at(-2);
  if (name === undefined || name === "") return undefined;
  return { name, path };
}

/**
 * One row per call (owner report, 2026-12-22): a tool's result joins the row that stands for its
 * call. That row is the tool card, or the "Loaded ..." row a read of a skill file is drawn as; a
 * result whose call is not among these lines stays a row of its own.
 */
function coalesceToolExecutions(lines: ChatLine[]): ChatLine[] {
  const result: ChatLine[] = [];
  const pendingTools = new Map<string, PartPlace>();
  const pendingSkillReads = new Map<string, PartPlace>();

  for (const line of lines) {
    let passthroughParts: ChatPart[] = [];
    const metadata = { ...(line.source === undefined ? {} : { source: line.source }), ...(line.meta === undefined ? {} : { meta: line.meta }) };
    const flushPassthrough = () => {
      if (passthroughParts.length === 0) return;
      const lineIndex = result.length;
      passthroughParts.forEach((part, partIndex) => {
        if (part.type === "skillRead" && part.toolCallId !== undefined) pendingSkillReads.set(part.toolCallId, { lineIndex, partIndex });
      });
      result.push({ role: line.role, parts: passthroughParts, ...metadata });
      passthroughParts = [];
    };

    for (const part of line.parts) {
      if (part.type === "toolCall") {
        flushPassthrough();
        const execution = toolExecutionFromCall(part);
        const lineIndex = result.length;
        result.push({ role: "tool", parts: [execution], ...metadata });
        if (execution.toolCallId !== undefined) pendingTools.set(execution.toolCallId, { lineIndex, partIndex: 0 });
        continue;
      }

      if (part.type === "toolResult") {
        const target = part.toolCallId === undefined ? undefined : pendingTools.get(part.toolCallId);
        if (target !== undefined && mergeToolResultInto(result, target, part)) {
          pendingTools.delete(part.toolCallId ?? "");
          continue;
        }
        const skillRead = part.toolCallId === undefined ? undefined : pendingSkillReads.get(part.toolCallId);
        if (skillRead !== undefined && mergeSkillReadResultInto(result, skillRead, part)) {
          pendingSkillReads.delete(part.toolCallId ?? "");
          continue;
        }
      }

      passthroughParts.push(part);
    }

    flushPassthrough();
  }

  return result;
}

interface PartPlace {
  lineIndex: number;
  partIndex: number;
}

function mergeSkillReadResultInto(lines: ChatLine[], target: PartPlace, result: Extract<ChatPart, { type: "toolResult" }>): boolean {
  const line = lines[target.lineIndex];
  const current = line?.parts[target.partIndex];
  if (line === undefined || current?.type !== "skillRead") return false;
  const next: ChatPart = { ...current, result: { text: result.text, isError: result.isError } };
  lines[target.lineIndex] = { ...line, parts: [...line.parts.slice(0, target.partIndex), next, ...line.parts.slice(target.partIndex + 1)] };
  return true;
}

/**
 * The lines with a read's result joined to the skill row that stands for that read, live;
 * undefined when no such row is among them. The newest row wins, as the tool card's does.
 */
export function joinSkillReadResult(lines: readonly ChatLine[], toolCallId: string | undefined, result: SkillReadResult): ChatLine[] | undefined {
  if (toolCallId === undefined || toolCallId === "") return undefined;
  for (let lineIndex = lines.length - 1; lineIndex >= 0; lineIndex--) {
    const line = lines[lineIndex];
    const partIndex = line?.parts.findIndex((part) => part.type === "skillRead" && part.toolCallId === toolCallId) ?? -1;
    const part = line?.parts[partIndex];
    if (line === undefined || part?.type !== "skillRead") continue;
    const joined: ChatLine = { ...line, parts: [...line.parts.slice(0, partIndex), { ...part, result }, ...line.parts.slice(partIndex + 1)] };
    return [...lines.slice(0, lineIndex), joined, ...lines.slice(lineIndex + 1)];
  }
  return undefined;
}

function toolExecutionFromCall(part: Extract<ChatPart, { type: "toolCall" }>): ToolExecutionPart {
  return {
    type: "toolExecution",
    ...(part.toolCallId === undefined ? {} : { toolCallId: part.toolCallId }),
    toolName: part.toolName,
    summary: part.summary,
    ...(part.args === undefined ? {} : { args: part.args }),
    ...(part.drawnCall === undefined ? {} : { drawnCall: part.drawnCall }),
    status: "pending",
  };
}

function mergeToolResultInto(lines: ChatLine[], target: PartPlace, result: Extract<ChatPart, { type: "toolResult" }>): boolean {
  const line = lines[target.lineIndex];
  const current = line?.parts[target.partIndex];
  if (line === undefined || current?.type !== "toolExecution") return false;
  const preview = previewFromDetails(result.details) ?? current.preview;
  const next: ToolExecutionPart = {
    ...current,
    status: result.isError ? "error" : "success",
    resultText: result.text,
    ...(result.content === undefined ? {} : { content: result.content }),
    ...(result.details === undefined ? {} : { details: result.details }),
    ...(preview === undefined ? {} : { preview }),
    ...(result.drawnResult === undefined ? {} : { drawnResult: result.drawnResult }),
    ...(result.durationMs === undefined ? {} : { durationMs: result.durationMs }),
  };
  lines[target.lineIndex] = { ...line, parts: [...line.parts.slice(0, target.partIndex), next, ...line.parts.slice(target.partIndex + 1)] };
  return true;
}

export function previewFromDetails(details: unknown): ToolPreview | undefined {
  const preview = getProperty(details, "preview");
  if (!isRecord(preview)) return undefined;
  const diff = getString(preview, "diff");
  const error = getString(preview, "error");
  const firstChangedLine = getNumber(preview, "firstChangedLine");
  if (diff === undefined && error === undefined && firstChangedLine === undefined) return undefined;
  return {
    ...(diff === undefined ? {} : { diff }),
    ...(error === undefined ? {} : { error }),
    ...(firstChangedLine === undefined ? {} : { firstChangedLine }),
  };
}

function objectFallback(value: unknown): ChatPart[] {
  if (value == null) return [];
  if (typeof value === "object") return [{ type: "text", text: summarizeArgs(value) }];
  return [{ type: "text", text: stringifyPrimitive(value) }];
}

export function summarizeArgs(args: unknown): string {
  if (!isRecord(args)) return stringifyPrimitive(args);
  const command = getString(args, "command");
  if (command !== undefined) return command;
  const path = getString(args, "path");
  if (path !== undefined) return path;
  if (typeof args["oldText"] === "string" && typeof args["newText"] === "string") return "edit text replacement";
  const edits = args["edits"];
  if (Array.isArray(edits)) return `${String(edits.length)} edit${edits.length === 1 ? "" : "s"}`;
  const entries = Object.entries(args).filter(([, value]) => value != null).slice(0, 3);
  return entries.map(([key, value]) => `${key}: ${shortValue(value)}`).join(" · ");
}

function shortValue(value: unknown): string {
  if (typeof value === "string") return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `${String(value.length)} item${value.length === 1 ? "" : "s"}`;
  if (typeof value === "object" && value !== null) return "object";
  return "";
}

function stringifyPrimitive(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return "";
}

/** Bytes as a person reads them, for a truncation notice. */
function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${String(bytes)} bytes`;
}

function deferredImageRef(value: unknown): DeferredImageRef | undefined {
  const index = getProperty(value, "index");
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) return undefined;
  const toolCallId = getString(value, "toolCallId");
  if (toolCallId !== undefined && toolCallId !== "") return { toolCallId, index };
  const entryId = getString(value, "entryId");
  return entryId !== undefined && entryId !== "" ? { entryId, index } : undefined;
}
