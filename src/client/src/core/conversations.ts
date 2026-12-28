import type { DeferredImageRef, ExtensionDialogAnswer, PromptAttachment, QueuedSessionMessage } from "../../../shared/apiTypes";
import { isRecord } from "../../../shared/unknownValues";
import { pageCommandOf } from "../../../shared/builtinSlashCommands";
import type { Conversation, ConversationDraft, ConversationMessage, ConversationSendResult, ConversationSnapshot, ConversationVisit, ConversationWords, HistoryReader } from "../../../core.js";
import type { ChatLine } from "../../../transcript.js";
import { deferredImagePath } from "../api/urls";
import { resolveAppUrl } from "../appUrl";
import type { ReadingFence, TrimSide } from "../chatTranscriptStore";
import { restoreHeldComposerAttachments } from "../composerAttachmentHold";
import { frozenAttachments, submissionFiles, takeDraftAttachments } from "./attachments";
import { conversationChoices } from "./models";
import { commandTree } from "./commandTree";
import { publicSessionBus } from "./sessionBus";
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

function validImageRef(value: unknown): value is DeferredImageRef {
  if (!isRecord(value)) return false;
  const index = value["index"];
  if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) return false;
  if (("toolCallId" in value) === ("entryId" in value)) return false;
  const id = "toolCallId" in value ? value["toolCallId"] : value["entryId"];
  return typeof id === "string" && id.trim() !== "" && id !== "." && id !== ".." && !/[\uD800-\uDFFF]/u.test(id);
}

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
 * The conversation an application reads (`Conversation`): the client's one selected
 * conversation, a visit at a time. The public visit forwards to the client's own handle, so
 * delivery, paging and the answers to an extension's questions keep the rules of the default
 * frontend: bound to the visit, written to this browser's outbox first, never redirected to the
 * conversation that came on screen later.
 *
 * A listener owns placing the returned words and files. Without one they belong to their
 * session's saved draft and attachment hold, never to a later visit's current selection.
 *
 * That saved draft is the visit's `draft`: the one pages and plugins write through a page's
 * composer. A frontend that follows the draft of the conversation on screen hears of every write
 * but its own, so its field and the plugins have one draft, and text offered to the reader lands
 * there when nobody listens for words.
 */
export class ClientConversations {
  private readonly visits = new WeakMap<Handle, ConversationVisit>();
  private readonly readers = new WeakMap<Handle, Set<HistoryReader>>();
  private readonly wordListeners = new Set<(words: ConversationWords) => void>();
  private readonly editors = new WeakMap<Handle, (words: ConversationWords) => boolean>();
  /** Who follows the draft of each visit; only the visit on screen is ever told. */
  private readonly draftFollowers = new WeakMap<Handle, Set<() => void>>();
  /** True while this frontend's own `draft.write` is being stored: its followers know those words already. */
  private writingDraft = false;
  private disposed = false;
  private stopWatching: (() => void) | undefined;

  constructor(private readonly client: Pick<ClientRuntime, "state" | "setState" | "conversations" | "sessions" | "sessionBus">) {}

  dispose(): void {
    this.disposed = true;
    this.stopWatching?.();
    this.stopWatching = undefined;
    this.wordListeners.clear();
  }

  readonly api: Conversation = Object.freeze({
    current: () => {
      const handle = this.client.conversations.current();
      return handle === undefined ? undefined : this.visit(handle);
    },
    onDidChange: (listener: () => void) => this.client.conversations.subscribe(listener),
    start: () => {
      if (this.disposed) throw new Error("This client has been disposed.");
      const workspace = this.client.state.selectedWorkspace;
      if (workspace === undefined) return "noFolder";
      if (workspace.cwdMissing === true) return "folderMissing";
      this.client.sessions.startSession();
      return "started";
    },
    close: () => { if (!this.disposed) this.client.sessions.clearActiveSession(); },
    onDidReceiveWords: (listener: (words: ConversationWords) => void) => {
      if (this.disposed) return () => undefined;
      const told = (words: ConversationWords): void => { listener(words); };
      this.wordListeners.add(told);
      return () => { this.wordListeners.delete(told); };
    },
  });

  /** Text a card or an extension offers the writer: a listener's to place, else written into the draft of the conversation on screen while the frontend follows it, else dropped. A draft this browser cannot store loses the text, and the reader is told. */
  offer(scope: Scope, text: string, reason: "insert" | "replace"): void {
    if (this.wordListeners.size > 0) {
      notifyAll(this.wordListeners, Object.freeze({ machineId: scope.machineId, sessionId: scope.sessionId, reason, text }), "conversation words");
      return;
    }
    const editor = this.editorFor(scope);
    if (editor !== undefined && this.handTo(editor, Object.freeze({ ...scope, reason, text }))) return;
    const key = machineSessionKey(scope.machineId, renamedSessionId(scope.machineId, scope.sessionId));
    if (editor === undefined && key !== this.followedDraft()) return;
    if (saveDraft(key, reason === "replace" ? text : withDictatedText(loadDraft(key), text))) return;
    this.client.setState(noticePatch(noticeForReader("This browser could not store the draft, so the text offered to it was not kept.")));
  }

  /** The reader's own words came back. A session that got its real id meanwhile is the same session. */
  returned(returnScope: Scope, words: ReturnedWords): void {
    const scope = { machineId: returnScope.machineId, sessionId: renamedSessionId(returnScope.machineId, returnScope.sessionId) };
    const note = words.notice ?? attachmentShortfallNote(words.shortfall);
    const editor = this.editorFor(scope);
    if (this.wordListeners.size > 0 || editor !== undefined) {
      const result: ConversationWords = Object.freeze({
        ...scope, reason: "returned", text: words.text,
        ...(words.notice === undefined ? {} : { notice: words.notice }),
        ...(words.attachments.length > 0 ? { attachments: frozenAttachments(words.attachments) } : {}),
        ...(words.shortfall === undefined ? {} : { shortfall: Object.freeze({ ...words.shortfall }) }),
      });
      const application = this.wordListeners.size > 0;
      if (application) notifyAll(this.wordListeners, result, "conversation words");
      if (application || (editor !== undefined && this.handTo(editor, result))) {
        if (note !== undefined) this.client.setState(noticePatch(noticeForReader(note)));
        return;
      }
    }
    const key = machineSessionKey(scope.machineId, scope.sessionId);
    if (words.attachments.length > 0) void restoreHeldComposerAttachments(key).catch(() => undefined);
    const stored = returnWordsToSavedDraft(key, words);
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

  private editorFor(scope: Scope) {
    const handle = this.client.conversations.current();
    if (handle === undefined || this.draftKey(handle) !== machineSessionKey(scope.machineId, renamedSessionId(scope.machineId, scope.sessionId))) return undefined;
    return this.editors.get(handle);
  }

  private handTo(receive: (words: ConversationWords) => boolean, words: ConversationWords): boolean {
    try {
      const accepted: unknown = receive(words);
      return accepted === true;
    } catch (error) {
      console.error("A draft editor refused the words", error);
      return false;
    }
  }

  private draft(handle: Handle): ConversationDraft {
    return Object.freeze({
      read: () => {
        const key = this.draftKey(handle);
        return key === undefined ? "" : loadDraft(key);
      },
      attach: (receive: (words: ConversationWords) => boolean) => {
        if (typeof receive !== "function" || this.editors.has(handle) || handle.snapshot()?.archived !== false) return undefined;
        const sink = (words: ConversationWords) => receive(words);
        this.editors.set(handle, sink);
        return () => { if (this.editors.get(handle) === sink) this.editors.delete(handle); };
      },
      takeAttachments: () => takeDraftAttachments(() => this.draftKey(handle), () => this.editors.has(handle)),
      write: (text: string) => {
        const key = this.draftKey(handle);
        if (key === undefined) return "left" as const;
        this.writingDraft = true;
        try {
          if (!saveDraft(key, text)) return "notStored" as const;
          const editor = this.editors.get(handle);
          const view = handle.snapshot();
          if (editor !== undefined && view !== undefined) this.handTo(editor, Object.freeze({ machineId: view.machineId, sessionId: view.sessionId, reason: "replace", text }));
          return "written" as const;
        } finally {
          this.writingDraft = false;
        }
      },
      onDidChange: (listener: () => void) => {
        if (this.disposed || this.draftKey(handle) === undefined) return () => undefined;
        this.stopWatching ??= watchDrafts(key => { this.draftStored(key); });
        const told = (): void => { listener(); };
        const followers = this.draftFollowers.get(handle) ?? new Set<() => void>();
        this.draftFollowers.set(handle, followers);
        followers.add(told);
        return () => { followers.delete(told); };
      },
    });
  }

  /** One visit can have several readers. If they disagree, keep the whole edge rather than displacing either reader. */
  readFence(key: string, side: TrimSide): ReadingFence | undefined {
    const handle = this.client.conversations.current();
    const readers = handle === undefined ? undefined : this.readers.get(handle);
    if (readers === undefined || readers.size === 0) return undefined;
    const view = handle?.snapshot();
    if (view === undefined || key !== machineSessionKey(view.machineId, view.sessionId) || view.end <= view.start) return undefined;
    const edge = side === "top" ? view.start : view.end - 1;
    let entryId: string | null | undefined;
    for (const read of [...readers]) {
      if (!readers.has(read)) continue;
      try {
        const id = read(side);
        if (id !== undefined) entryId = typeof id === "string" && id !== "" && (entryId === undefined || id === entryId) ? id : null;
      } catch (error) {
        console.error("A history reader failed", error);
      }
      if (this.client.conversations.current() !== handle) return undefined;
    }
    return entryId === undefined ? undefined : { edge, entryId: entryId ?? undefined };
  }

  private visit(handle: Handle): ConversationVisit {
    const known = this.visits.get(handle);
    if (known !== undefined) return known;
    const seen = new WeakSet<ConversationSnapshot>();
    const snapshot = (): ConversationSnapshot | undefined => {
      const view = handle.snapshot();
      if (view !== undefined) seen.add(view);
      return view;
    };
    const queued = (view: ConversationSnapshot | undefined, id: string) => view?.status?.queuedMessages.find(row => row.clientMessageId === id);
    const visit: ConversationVisit = Object.freeze({
      snapshot,
      bus: () => publicSessionBus(this.client.sessionBus, snapshot()),
      onDidChange: (listener: () => void) => {
        if (this.client.conversations.current() !== handle) return () => undefined;
        const release = this.client.conversations.subscribe(() => {
          if (this.client.conversations.current() !== handle) release();
          listener();
        });
        return release;
      },
      protectHistory: (read: HistoryReader) => {
        if (this.client.conversations.current() !== handle) return () => undefined;
        const readers = this.readers.get(handle) ?? new Set<HistoryReader>();
        this.readers.set(handle, readers);
        const measure: HistoryReader = side => read(side);
        readers.add(measure);
        return () => { readers.delete(measure); };
      },
      imageUrl: (ref: DeferredImageRef) => {
        const view = snapshot();
        if (view === undefined || !validImageRef(ref)) return undefined;
        return resolveAppUrl(deferredImagePath({ id: view.sessionId, cwd: view.cwd }, ref, view.machineId));
      },
      ...conversationChoices(this.client.sessions, snapshot),
      answerCommand: async (id: string, value: string) => this.client.conversations.current() === handle
        ? this.client.sessions.respondToCommand(id, value) : { kind: "left" } as const,
      cancelCommand: (id: string) => this.client.conversations.current() === handle ? this.client.sessions.cancelCommand(id) : "left",
      tree: commandTree(this.client, handle, (scope, queued, lines) => this.returnQueued(scope, queued, lines)),
      send: async (message: ConversationMessage): Promise<ConversationSendResult> => {
        if (this.client.conversations.current() !== handle) return { kind: "left" };
        let files: ReturnType<typeof submissionFiles>;
        try {
          files = submissionFiles(message.files);
        } catch (error) {
          return { kind: "invalidFiles", reason: error instanceof Error ? error.message : "Invalid attachments." };
        }
        const command = files === undefined ? pageCommandOf(message.text) : undefined;
        if (command !== undefined) return { kind: "pageCommand", command: command.name, argument: command.argument };
        return handle.delivery.send({ text: message.text, files, ...joining(handle.snapshot()?.status, message.behavior) });
      },
      takeBack: (id: string, displayed?: ConversationSnapshot) => {
        const previous = displayed !== undefined && seen.has(displayed) ? displayed : undefined;
        return handle.delivery.takeBack(id, queued(handle.snapshot(), id) ?? queued(previous, id));
      },
      clearQueue: () => handle.delivery.clearQueue(handle.snapshot()?.status?.queuedMessages ?? []),
      stop: () => handle.delivery.stop(),
      earlier: () => handle.earlier(),
      newer: () => handle.newer(),
      newest: () => handle.newest(),
      answerDialog: (dialogId: string, answer: ExtensionDialogAnswer) => handle.answer(dialogId, answer),
      sendDialogKey: handle.key,
      selectDialogLine: handle.line,
      resizeDialogScreen: handle.resize,
      cancelDialog: (dialogId: string) => handle.cancel(dialogId),
      draft: this.draft(handle),
    });
    this.visits.set(handle, visit);
    return visit;
  }
}
