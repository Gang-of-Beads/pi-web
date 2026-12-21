import type { PromptAttachment, QueuedSessionMessage } from "../../../shared/apiTypes";
import { pageCommandOf } from "../../../shared/builtinSlashCommands";
import type { ConversationDraft, ConversationSnapshot, ConversationVisit, ConversationWords, FrontendConversation, PluginPromptEditor } from "../../../plugin-api";
import type { ChatLine } from "../components/shared";
import { renamedSessionId } from "../composerScope";
import { withDictatedText } from "../composerWrites";
import { noticePatch } from "../errorNotice";
import { machineSessionKey } from "../machineKeys";
import { noticeForReader } from "../notice";
import { sendBehavior } from "../panelComposer";
import { loadDraft, saveDraft, watchDrafts } from "../promptDraftStorage";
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
 * How a message joins what the session is doing: the rule a page's Send follows (`sendBehavior`),
 * with the one choice a frontend has. While a turn streams the message steers unless follow-up was
 * asked for; while the session only compacts, follow-up is the one mode that can wait; with
 * neither there is nothing to say.
 */
function joining(status: { readonly isStreaming: boolean; readonly isCompacting: boolean } | undefined, asked: Joining | undefined): { readonly behavior?: Joining } {
  const behavior = sendBehavior(status);
  if (behavior === undefined) return {};
  return { behavior: behavior === "steer" ? asked ?? behavior : behavior };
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
 *
 * That saved draft is the visit's `draft`: the one pages and plugins write through a page's
 * composer. A frontend that follows the draft of the conversation on screen hears of every write
 * but its own, so its field and the plugins have one draft, and text offered to the reader lands
 * there when nobody listens for words.
 */
export class FrontendConversations {
  private readonly visits = new WeakMap<Handle, ConversationVisit>();
  private readonly wordListeners = new Set<(words: ConversationWords) => void>();
  /** Who follows the draft of each visit; only the visit on screen is ever told. */
  private readonly draftFollowers = new WeakMap<Handle, Set<() => void>>();
  /** True while this frontend's own `draft.write` is being stored: its followers know those words already. */
  private writingDraft = false;

  constructor(private readonly client: Pick<ClientRuntime, "state" | "setState" | "conversations" | "sessions">) {
    watchDrafts((key) => { this.draftStored(key); });
  }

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

  /**
   * The reader's writing place as a page knows it (`PluginPromptEditor`, a page's `prompt`): what a
   * page inserts is offered to the reader as a card's text is, and what it reads is the saved draft
   * of the conversation on screen. There is no selection to report: the field is the frontend's.
   */
  readonly prompt: PluginPromptEditor = Object.freeze({
    insertText: (text: string) => {
      const snapshot = this.client.conversations.current()?.snapshot();
      if (snapshot !== undefined) this.offer({ machineId: snapshot.machineId, sessionId: snapshot.sessionId }, text, "insert");
    },
    getText: () => {
      const handle = this.client.conversations.current();
      const key = handle === undefined ? undefined : this.draftKey(handle);
      return key === undefined ? "" : loadDraft(key);
    },
    getSelection: () => null,
  });

  /** Whether offered text has somewhere to go now, a listener or a followed draft: a renderer is offered `insertIntoComposer` only then. */
  takesWords(): boolean {
    return this.wordListeners.size > 0 || this.followedDraft() !== undefined;
  }

  /** A card's own Send: a message, never a command, joining what the session does as it is pressed. A browser that cannot store it says so. */
  async sendFromRenderer(handle: Handle, text: string): Promise<void> {
    const receipt = await handle.delivery.send({ text, messageOnly: true, ...joining(handle.snapshot()?.status, undefined) });
    if (receipt.kind === "notStored" && this.client.conversations.current() === handle) {
      this.client.setState(noticePatch(noticeForReader("This browser could not store the message, so it was not sent.")));
    }
  }

  /** Text a card or an extension offers the writer: a listener's to place, else written into the draft of the conversation on screen while the frontend follows it, else dropped. A draft this browser cannot store loses the text, and the reader is told. */
  offer(scope: Scope, text: string, reason: "insert" | "replace"): void {
    if (this.wordListeners.size > 0) {
      notifyAll(this.wordListeners, Object.freeze({ machineId: scope.machineId, sessionId: scope.sessionId, reason, text }), "conversation words");
      return;
    }
    const key = this.followedDraft();
    if (key === undefined || key !== machineSessionKey(scope.machineId, renamedSessionId(scope.machineId, scope.sessionId))) return;
    if (saveDraft(key, reason === "replace" ? text : withDictatedText(loadDraft(key), text))) return;
    this.client.setState(noticePatch(noticeForReader("This browser could not store the draft, so the text offered to it was not kept.")));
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

  /**
   * The key the draft of this visit's session is stored under now; none once the visit is over. A
   * session that just got its id has its draft under that id before the visit's snapshot names it.
   */
  private draftKey(handle: Handle): string | undefined {
    const snapshot = this.client.conversations.current() === handle ? handle.snapshot() : undefined;
    return snapshot === undefined ? undefined : machineSessionKey(snapshot.machineId, renamedSessionId(snapshot.machineId, snapshot.sessionId));
  }

  /** The draft key of the conversation on screen while the frontend follows that draft. */
  private followedDraft(): string | undefined {
    const handle = this.client.conversations.current();
    return handle !== undefined && (this.draftFollowers.get(handle)?.size ?? 0) > 0 ? this.draftKey(handle) : undefined;
  }

  private draftStored(key: string): void {
    const handle = this.client.conversations.current();
    if (this.writingDraft || handle === undefined || this.draftKey(handle) !== key) return;
    const followers = this.draftFollowers.get(handle);
    if (followers !== undefined) notifyAll(followers, undefined, "conversation draft");
  }

  private draft(handle: Handle): ConversationDraft {
    return Object.freeze({
      read: () => {
        const key = this.draftKey(handle);
        return key === undefined ? "" : loadDraft(key);
      },
      write: (text: string) => {
        const key = this.draftKey(handle);
        if (key === undefined) return "left" as const;
        this.writingDraft = true;
        try {
          return saveDraft(key, text) ? "written" as const : "notStored" as const;
        } finally {
          this.writingDraft = false;
        }
      },
      onDidChange: (listener: () => void) => {
        const told = (): void => { listener(); };
        const followers = this.draftFollowers.get(handle) ?? new Set<() => void>();
        this.draftFollowers.set(handle, followers);
        followers.add(told);
        return () => { followers.delete(told); };
      },
    });
  }

  private visit(handle: Handle): ConversationVisit {
    const known = this.visits.get(handle);
    if (known !== undefined) return known;
    const snapshot = (): ConversationSnapshot | undefined => handle.snapshot();
    const visit: ConversationVisit = Object.freeze({
      snapshot,
      send: async (message: { readonly text: string; readonly behavior?: Joining }) => {
        const command = this.client.conversations.current() === handle ? pageCommandOf(message.text) : undefined;
        if (command !== undefined) return { kind: "pageCommand" as const, command: command.name, argument: command.argument };
        return handle.delivery.send({ text: message.text, ...joining(handle.snapshot()?.status, message.behavior) });
      },
      takeBack: (clientMessageId: string) => handle.delivery.takeBack(clientMessageId),
      stop: () => handle.delivery.stop(),
      earlier: () => handle.earlier(),
      newer: () => handle.newer(),
      newest: () => handle.newest(),
      answerDialog: (dialogId: string, answer: boolean | string) => handle.answer(dialogId, answer),
      cancelDialog: (dialogId: string) => handle.cancel(dialogId),
      draft: this.draft(handle),
    });
    this.visits.set(handle, visit);
    return visit;
  }
}
