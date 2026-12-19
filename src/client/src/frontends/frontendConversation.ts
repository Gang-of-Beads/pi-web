import type { PromptAttachment, QueuedSessionMessage } from "../../../shared/apiTypes";
import type { ConversationSnapshot, ConversationVisit, ConversationWords, FrontendConversation } from "../../../plugin-api";
import type { ChatLine } from "../components/shared";
import { renamedSessionId } from "../composerScope";
import { noticePatch } from "../errorNotice";
import { machineSessionKey } from "../machineKeys";
import { noticeForReader } from "../notice";
import { attachmentShortfallNote, type AttachmentShortfall } from "../returnedAttachments";
import { returnedWordsNotice, returnWordsToSavedDraft } from "../returnedWords";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { recoverQueue } from "../runtime/conversationDelivery";
import { notifyAll } from "../runtime/notifyAll";

type Handle = NonNullable<ReturnType<ClientRuntime["conversations"]["current"]>>;

interface Scope {
  readonly machineId: string;
  readonly sessionId: string;
}

type Joining = "steer" | "followUp";

/**
 * How a message joins what the session is doing, decided as PI WEB's own composer decides it:
 * while a turn streams it steers unless follow-up was asked for, while the session only compacts
 * the one mode that can wait is follow-up, and with neither there is nothing to say.
 */
function joining(status: { readonly isStreaming: boolean; readonly isCompacting: boolean } | undefined, asked: Joining | undefined): { readonly behavior?: Joining } {
  if (status?.isStreaming === true) return { behavior: asked ?? "steer" };
  return status?.isCompacting === true ? { behavior: "followUp" } : {};
}

interface ReturnedWords {
  readonly text: string;
  readonly attachments: readonly PromptAttachment[];
  readonly shortfall?: AttachmentShortfall;
  /** Why the words came back, when the machine or this browser said. */
  readonly notice?: string;
}

/**
 * The conversation a frontend is handed (`FrontendConversation`): the client's one selected
 * conversation, a visit at a time. The public visit forwards to the client's own handle, so
 * delivery, paging and the answers to an extension's questions keep the rules of the default
 * frontend: bound to the visit, written to this browser's outbox first, never redirected to the
 * conversation that came on screen later.
 *
 * Words that come back to the writer are the frontend's to place while it listens. With nobody
 * listening, or when they carry attachments this contract cannot hand over, they go where the
 * default frontend keeps them for a session that is not on screen: its saved draft.
 */
export class FrontendConversations {
  private readonly visits = new WeakMap<Handle, ConversationVisit>();
  private readonly wordListeners = new Set<(words: ConversationWords) => void>();

  constructor(private readonly client: Pick<ClientRuntime, "state" | "setState" | "conversations" | "sessions">) {}

  readonly api: FrontendConversation = Object.freeze({
    current: () => {
      const handle = this.client.conversations.current();
      return handle === undefined ? undefined : this.visit(handle);
    },
    onDidChange: (listener: () => void) => this.client.conversations.subscribe(listener),
    start: () => {
      const workspace = this.client.state.selectedWorkspace;
      if (workspace === undefined) return "noFolder";
      if (workspace.cwdMissing === true) return "folderMissing";
      this.client.sessions.startSession();
      return "started";
    },
    close: () => { this.client.sessions.clearActiveSession(); },
    onDidReceiveWords: (listener: (words: ConversationWords) => void) => {
      const told = (words: ConversationWords): void => { listener(words); };
      this.wordListeners.add(told);
      return () => { this.wordListeners.delete(told); };
    },
  });

  /** Whether a frontend takes words now: a renderer is offered `insertIntoComposer` only then. */
  takesWords(): boolean {
    return this.wordListeners.size > 0;
  }

  /** A card's own Send: a message, never a command, joining what the session does as it is pressed. A browser that cannot store it says so. */
  async sendFromRenderer(handle: Handle, text: string): Promise<void> {
    const receipt = await handle.delivery.send({ text, messageOnly: true, ...joining(handle.snapshot()?.status, undefined) });
    if (receipt.kind === "notStored" && this.client.conversations.current() === handle) {
      this.client.setState(noticePatch(noticeForReader("This browser could not store the message, so it was not sent.")));
    }
  }

  /** Text a card or an extension offers the writer; dropped while no frontend listens. */
  offer(scope: Scope, text: string, reason: "insert" | "replace"): void {
    notifyAll(this.wordListeners, Object.freeze({ machineId: scope.machineId, sessionId: scope.sessionId, reason, text }), "conversation words");
  }

  /** The reader's own words came back. A session that got its real id meanwhile is the same session. */
  returned(returnScope: Scope, words: ReturnedWords): void {
    const scope = { machineId: returnScope.machineId, sessionId: renamedSessionId(returnScope.machineId, returnScope.sessionId) };
    const note = words.notice ?? attachmentShortfallNote(words.shortfall);
    if (this.wordListeners.size > 0 && words.attachments.length === 0) {
      notifyAll(this.wordListeners, Object.freeze({ ...scope, reason: "returned" as const, text: words.text }), "conversation words");
      if (note !== undefined) this.client.setState(noticePatch(noticeForReader(note)));
      return;
    }
    const stored = returnWordsToSavedDraft(machineSessionKey(scope.machineId, scope.sessionId), words);
    const said = returnedWordsNotice(stored, note);
    if (said !== undefined) this.client.setState(noticePatch(noticeForReader(said)));
  }

  /** Messages that left the queue (Stop, a cleared queue) come back as one return of words. */
  async returnQueued(scope: Scope, messages: readonly QueuedSessionMessage[], lines: readonly ChatLine[]): Promise<void> {
    const target = { machineId: scope.machineId, sessionId: renamedSessionId(scope.machineId, scope.sessionId) };
    const words = await recoverQueue(target, messages, lines, this.client.sessions);
    if (words !== undefined) this.returned(target, words);
  }

  private visit(handle: Handle): ConversationVisit {
    const known = this.visits.get(handle);
    if (known !== undefined) return known;
    const snapshot = (): ConversationSnapshot | undefined => handle.snapshot();
    const visit: ConversationVisit = Object.freeze({
      snapshot,
      send: (message: { readonly text: string; readonly behavior?: Joining }) => handle.delivery.send({ text: message.text, ...joining(handle.snapshot()?.status, message.behavior) }),
      takeBack: (clientMessageId: string) => handle.delivery.takeBack(clientMessageId),
      stop: () => handle.delivery.stop(),
      earlier: () => handle.earlier(),
      newer: () => handle.newer(),
      newest: () => handle.newest(),
      answerDialog: (dialogId: string, answer: boolean | string) => handle.answer(dialogId, answer),
      cancelDialog: (dialogId: string) => handle.cancel(dialogId),
    });
    this.visits.set(handle, visit);
    return visit;
  }
}
