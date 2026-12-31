import { unansweredTail } from "./chatMessages";
import type { ChatLine, ChatPart } from "./components/shared";

export type ChatGroup =
  | { kind: "message"; message: ChatLine; index: number }
  | { kind: "tool-image"; message: ChatLine; index: number; toolName?: string }
  | { kind: "group"; messages: ChatLine[]; startIndex: number; endIndex: number };

/** The first group a historical page cannot reproduce. An all-anonymous page may be an older server, not a live suffix. */
export function unpagedTailIndex(groups: readonly ChatGroup[]): number | undefined {
  let start: number | undefined;
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    if (group === undefined) continue;
    const last = group.kind === "group" ? group.messages.at(-1) : group.message;
    if (last?.meta?.entryId !== undefined) return start;
    start = group.kind === "group" ? group.startIndex : group.index;
    if (group.kind === "group" && group.messages.some(row => row.meta?.entryId !== undefined)) return start;
  }
  return undefined;
}

export function groupChatMessages(messages: ChatLine[], indexOffset = 0): ChatGroup[] {
  const groups: ChatGroup[] = [];
  let eventMessages: ChatLine[] = [];
  let eventStartIndex = 0;

  const pushEvent = (message: ChatLine, index: number) => {
    if (!eventMessages.length) eventStartIndex = index;
    eventMessages.push(message);
  };
  const flushEvents = () => {
    if (!eventMessages.length) return;
    groups.push({ kind: "group", messages: eventMessages, startIndex: eventStartIndex, endIndex: eventStartIndex + eventMessages.length - 1 });
    eventMessages = [];
  };

  messages.forEach((message, index) => {
    const readableParts = message.parts.filter((part) => isReadablePart(message, part));
    const technicalParts = message.parts.filter((part) => !isReadablePart(message, part));

    const absoluteIndex = indexOffset + index;
    const metadata = { ...(message.source === undefined ? {} : { source: message.source }), ...(message.meta === undefined ? {} : { meta: message.meta }) };
    if (technicalParts.length) pushEvent({ role: message.role, parts: technicalParts, ...metadata }, absoluteIndex);
    if (readableParts.length) {
      flushEvents();
      const role = readableParts.every((part) => part.type === "skillRead") ? "skill" : message.role;
      const readableMessage = { role, parts: readableParts, ...metadata };
      if (isToolImageMessage(readableMessage)) {
        const toolName = toolNameFromParts(technicalParts);
        groups.push({ kind: "tool-image", message: readableMessage, index: absoluteIndex, ...(toolName === undefined ? {} : { toolName }) });
      } else {
        groups.push({ kind: "message", message: readableMessage, index: absoluteIndex });
      }
    }
  });
  flushEvents();
  return groups;
}

/**
 * The row drawn for the reply still being written: the readable copy grouping made of the last line
 * before the unanswered messages, when that line is the assistant's and has words. Only that line
 * can grow; once a tool, a skill read or a taken message follows a reply, new text starts a new
 * line, so the reply is settled while its tools run (issue #60). Grouping copies every line it
 * draws, so the row cannot be found by comparing rows with the lines of the transcript.
 */
export function replyBeingWrittenRow(groups: readonly ChatGroup[], lines: readonly ChatLine[], indexOffset = 0): ChatLine | undefined {
  const index = unansweredTail(lines) - 1;
  if (lines[index]?.role !== "assistant") return undefined;
  const row = groups.find((group) => group.kind === "message" && group.index === indexOffset + index);
  return row?.kind === "message" ? row.message : undefined;
}

export function summarizeChatGroup(messages: ChatLine[]): string {
  if (messages.every((message) => message.source === "compaction")) return `${String(messages.length)} history compaction ${messages.length === 1 ? "summary" : "summaries"}`;
  if (messages.every((message) => message.source === "branch_summary")) return `${String(messages.length)} branch ${messages.length === 1 ? "summary" : "summaries"}`;
  const counts = messages.reduce<Record<string, number>>((acc, message) => {
    acc[message.role] = (acc[message.role] ?? 0) + 1;
    return acc;
  }, {});
  const details = Object.entries(counts).map(([role, count]) => `${String(count)} ${role}`).join(" · ");
  return `${String(messages.length)} ${messages.length === 1 ? "event" : "events"}${details !== "" ? ` · ${details}` : ""}`;
}

function isToolImageMessage(message: ChatLine): boolean {
  return message.role === "tool" && message.parts.length > 0 && message.parts.every((part) => part.type === "image");
}

function toolNameFromParts(parts: ChatPart[]): string | undefined {
  for (const part of parts) {
    if ((part.type === "toolCall" || part.type === "toolExecution" || part.type === "toolResult") && part.toolName !== "") return part.toolName;
  }
  return undefined;
}

function isReadablePart(message: ChatLine, part: ChatPart): boolean {
  if (message.source === "compaction" || message.source === "branch_summary") return false;
  if (part.type === "skillInvocation" || part.type === "skillRead" || part.type === "image" || part.type === "custom" || part.type === "extensionNotice") return true;
  return part.type === "text" && (message.role === "user" || message.role === "assistant" || message.role === "system" || message.role === "bash");
}

/**
 * Incremental grouping for the streaming fast path.
 *
 * Live transcript updates are append-only: `appendText`/`appendThinking`
 * keep every prior message object reference stable and add exactly one new
 * tail message. In that case the previous groups are still correct for the
 * whole prefix — reusing those same group objects lets Lit skip re-rendering
 * them and keeps the per-message metadata cache hitting — and only the tail
 * needs re-grouping (an appended event may merge into a trailing event group).
 *
 * Returns undefined when the change is not a pure append (prepended history,
 * edited middle, or a fresh list); callers fall back to a full grouping.
 */
export function tryAppendGroupChatMessage(
  previousMessages: readonly ChatLine[],
  previousGroups: readonly ChatGroup[],
  messages: readonly ChatLine[],
): ChatGroup[] | undefined {
  const prevLength = previousMessages.length;
  if (prevLength === 0 || previousGroups.length === 0) return undefined;
  if (messages.length !== prevLength + 1) return undefined;
  // The whole prior list must be untouched; only the new tail may differ.
  if (messages[prevLength - 1] !== previousMessages[prevLength - 1]) return undefined;
  const appended = messages[prevLength];
  const previousTail = previousMessages[prevLength - 1];
  if (appended === undefined || previousTail === undefined) return undefined;

  const lastGroup = previousGroups.at(-1);
  if (lastGroup === undefined) return undefined;

  const prefix = previousGroups.slice(0, -1);
  let tailStartIndex: number;
  let tailMessages: ChatLine[];
  if (lastGroup.kind === "group") {
    // Appended technical parts merge into the trailing event group.
    tailStartIndex = lastGroup.startIndex;
    tailMessages = [...lastGroup.messages, appended];
  } else {
    // A readable/tool-image tail never merges with a new message, but the
    // old tail message was dropped from the prefix, so re-group it together
    // with the appended one.
    tailStartIndex = lastGroup.index;
    tailMessages = [previousTail, appended];
  }
  const tailGroups = groupChatMessages(tailMessages, tailStartIndex);
  return [...prefix, ...tailGroups];
}
