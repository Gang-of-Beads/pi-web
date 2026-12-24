import type { PromptAttachment, QueuedSessionMessage } from "../../../shared/apiTypes";
import type { ChatLine } from "../../../transcript.js";
import { renamedSessionId } from "../composerScope";
import { operationKindOf, writeOutgoingOperation, type OutgoingOperation } from "../composerWrites";
import type { SessionController } from "../controllers/sessionController";
import { machineSessionKey } from "../machineKeys";
import { appendTakeBack, heldWords, loadPayload, withdrawLocally, type OperationScope, type PendingPrompt } from "../pendingOutbox";
import { recoverPromptFromLine } from "../resendMessage";
import { combinedShortfall, returnedAttachments, type AttachmentShortfall } from "../returnedAttachments";

export type DeliveryActions = Pick<SessionController, "showOutgoing" | "withdrawRow" | "markTakingBack" | "stopActiveWork" | "clearServerQueue" | "isPluginCommand">;
type Destination = Pick<OperationScope, "machineId" | "sessionId">;
interface ReturnedWords {
  text: string;
  attachments: PromptAttachment[];
  shortfall?: AttachmentShortfall;
}
export type RestoreWords = (scope: Destination, words: ReturnedWords) => void;

interface ConversationSource {
  scope: OperationScope;
  uploadWorkspace?: OperationScope["uploadWorkspace"];
  messages: readonly ChatLine[];
}

interface Submission {
  readonly text: string;
  readonly behavior?: "steer" | "followUp" | undefined;
  readonly files?: OutgoingOperation["files"];
  readonly via?: string | undefined;
  /** A renderer's own Send writes a message, never an interactive command. */
  readonly messageOnly?: true;
}

type Receipt = { kind: "written"; clientMessageId: string } | { kind: "empty" | "left" | "notStored" };
interface RecallCopy {
  readonly text: string;
  readonly kind?: "steer" | "followUp" | undefined;
  readonly imageCount?: number | undefined;
  readonly attachments?: PromptAttachment[] | undefined;
}

type Recall = "withdrawnHere" | "sentToMachine" | "notWritten" | "left";

function destination(scope: OperationScope): { scope: OperationScope; key: string } {
  const sessionId = renamedSessionId(scope.machineId, scope.sessionId);
  return { scope: { ...scope, sessionId }, key: machineSessionKey(scope.machineId, sessionId) };
}

/** A receipt acknowledges local persistence, not acceptance by the machine. */
export async function submit(scope: OperationScope, input: Submission, onWritten: (record: PendingPrompt) => void): Promise<Receipt> {
  const text = input.text.trim();
  const withFiles = (input.files?.attachments.length ?? 0) > 0;
  if (text === "" && !withFiles) return { kind: "empty" };
  const kind = input.messageOnly === true ? "message" : operationKindOf(text, withFiles);
  const target = destination(scope);
  const written = await writeOutgoingOperation(target.key, { scope: target.scope, kind, text, behavior: input.behavior, files: input.files, via: input.via });
  if (written === undefined) return { kind: "notStored" };
  onWritten(written);
  return { kind: "written", clientMessageId: written.clientMessageId };
}

/** A local reserve wins over the rendered row. Neither one means the attachment count is unknown, not zero. */
async function recover(key: string, id: string | undefined, lines: readonly ChatLine[]) {
  if (id === undefined) return undefined;
  const held = heldWords(key, id);
  const line = lines.find((candidate) => (candidate.meta?.delivery?.clientMessageId ?? candidate.meta?.clientMessageId ?? candidate.meta?.echoClientMessageId) === id);
  const row = line === undefined ? undefined : recoverPromptFromLine(line);
  const payload = held === undefined ? undefined : await loadPayload(held);
  const attachments = payload?.kind === "ready" ? payload.record.attachments ?? [] : row?.attachments;
  return {
    text: held?.text ?? row?.text,
    behavior: line?.meta?.delivery?.kind ?? held?.behavior,
    attachments,
    count: attachments === undefined ? held?.attachmentRef?.count : undefined,
  };
}

/** Stop, /new and Clear queue restore the captured visit, not the selection at the end of the attachment read. */
export async function recoverQueue(scope: Destination, messages: readonly QueuedSessionMessage[], lines: readonly ChatLine[], actions: Pick<DeliveryActions, "isPluginCommand">): Promise<ReturnedWords | undefined> {
  const seen = new Set<string>();
  const unique = messages.filter((message) => {
    if (actions.isPluginCommand(message.commandClientMessageId)) return false;
    const key = message.clientMessageId ?? `text:${message.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const key = machineSessionKey(scope.machineId, renamedSessionId(scope.machineId, scope.sessionId));
  const returned = (await Promise.all(unique.map(async (message) => {
    const known = await recover(key, message.clientMessageId, lines);
    return { text: message.text, ...returnedAttachments(known?.attachments, message.imageCount) };
  }))).filter((message) => message.text.trim() !== "" || message.attachments.length > 0 || message.shortfall !== undefined);
  if (returned.length === 0) return undefined;
  const shortfall = combinedShortfall(returned.map((message) => message.shortfall));
  return {
    text: returned.map((message) => message.text).filter((text) => text.trim() !== "").join("\n\n"),
    attachments: returned.flatMap((message) => message.attachments),
    ...(shortfall === undefined ? {} : { shortfall }),
  };
}

/** Bind writes once per visit. A read of the binding is admission; a later selection does not redirect admitted work. */
export function conversationDelivery(current: () => ConversationSource | undefined, actions: DeliveryActions, restore: RestoreWords) {
  /** Capture the visit before waiting. A text write must not overtake an earlier attachment save. */
  let writing: Promise<Receipt> | undefined;
  const send = async (input: Submission): Promise<Receipt> => {
    const target = current();
    if (target === undefined) return { kind: "left" };
    const scope = input.files?.delivery === "folder" ? { ...target.scope, uploadWorkspace: target.uploadWorkspace ?? null } : target.scope;
    const write = () => submit(scope, input, (record) => { actions.showOutgoing(record); });
    if (writing === undefined && input.files === undefined) return write();
    const admitted = writing === undefined ? write() : writing.then(write, write);
    writing = admitted;
    try {
      return await admitted;
    } finally {
      if (writing === admitted) writing = undefined;
    }
  };

  const takeBack = async (clientMessageId: string, copy?: RecallCopy): Promise<Recall> => {
    const target = current();
    if (target === undefined) return "left";
    const known = await recover(destination(target.scope).key, clientMessageId, target.messages);
    const { scope, key } = destination(target.scope);
    const { attachments, shortfall } = returnedAttachments(known?.attachments ?? copy?.attachments, copy?.imageCount ?? known?.count);
    const withdrawn = withdrawLocally(key, clientMessageId);
    if (withdrawn !== undefined) {
      restore(scope, { text: withdrawn.text, attachments, ...(shortfall === undefined ? {} : { shortfall }) });
      if (current() !== undefined) actions.withdrawRow(clientMessageId);
      return "withdrawnHere";
    }
    const behavior = copy?.kind ?? known?.behavior;
    const written = await appendTakeBack(key, {
      clientMessageId, scope, text: known?.text ?? copy?.text ?? "", attachments,
      ...(shortfall === undefined ? {} : { shortfall }),
      ...(behavior === undefined ? {} : { behavior }),
    });
    if (!written) return "notWritten";
    if (current() !== undefined) actions.markTakingBack(clientMessageId);
    return "sentToMachine";
  };

  const returnQueue = async (target: ConversationSource, queued: readonly QueuedSessionMessage[]) => {
    const words = await recoverQueue(target.scope, queued, target.messages, actions);
    if (words !== undefined) restore(target.scope, words);
  };

  const stop = async () => {
    const target = current();
    if (target !== undefined) await returnQueue(target, await actions.stopActiveWork());
  };

  const clearQueue = async (queued: readonly QueuedSessionMessage[]) => {
    const target = current();
    if (target !== undefined) await Promise.all([returnQueue(target, queued), actions.clearServerQueue()]);
  };

  return Object.freeze({ send, takeBack, stop, clearQueue });
}

export type ConversationDelivery = ReturnType<typeof conversationDelivery>;
