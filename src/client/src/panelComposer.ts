import type { ComposerSendResult, PluginPanelComposer, PluginPanelDraftWrite, PluginPanelSendResult } from "../../shared/pluginApiTypes";
import { holdComposerAttachments, restoreHeldComposerAttachments, takeHeldComposerAttachments } from "./composerAttachmentHold";
import { currentComposerScope, sameComposerScope, type ComposerScope } from "./composerScope";
import { joinTakenBack } from "./composerTakeBack";
import { composerSendsSettled, pageMaySend, promptAttachmentOf, withDictatedText } from "./composerWrites";
import { machineSessionKey } from "./machineKeys";
import type { ConversationDelivery } from "./runtime/conversationDelivery";
import { effectivePromptAttachmentDelivery, type CapturedAttachment } from "./promptAttachmentCapture";
import { clearDraft, loadDraft, saveDraft } from "./promptDraftStorage";
import { rememberPromptHistory } from "./promptHistory";

/** The composer as a page reaches it while it is drawn (PromptEditor). */
export interface MountedComposer {
  showsScope(scope: ComposerScope): boolean;
  draftText(): string;
  writeScopedDraft(bound: ComposerScope, nextDraft: (current: string) => string): void;
  sendBoundDraft<Refusal extends string = never>(bound: ComposerScope, via: string, refusal?: (words: string) => Refusal | undefined): Promise<ComposerSendResult | Refusal>;
  giveBackUnsent(bound: ComposerScope, unsent: { readonly draft: string; readonly attachments: readonly CapturedAttachment[] }): boolean;
}

export interface PanelComposerHost {
  /** The session on screen when the page's context was made. */
  readonly bound: { readonly machineId: string; readonly sessionId: string };
  /** The plugin the page belongs to, recorded on what it sends. */
  readonly via: string;
  /** The session on screen now, if any. */
  shownScope(): ComposerScope | undefined;
  /** The composer, while it is drawn. */
  mountedComposer(): MountedComposer | undefined;
  /** The folder the session on screen runs in, as the composer reads it. */
  sessionCwd(): string | undefined;
  /** Whether a turn runs or a compaction holds the session on screen, as its composer reads them. */
  sessionActivity(): { readonly isStreaming?: boolean | undefined; readonly isCompacting?: boolean | undefined } | undefined;
  readonly send: ConversationDelivery["send"];
}

/**
 * The draft and Send of the session on screen for a workspace page (`WorkspacePanelContext.composer`).
 * While the composer is drawn on that session, every member goes through it exactly as a composer
 * control's would; while it is not (a phone, where the page replaces the chat), the session's stored
 * draft and held attachments go through the same visit as a mounted composer's send.
 */
export function createPanelComposer(host: PanelComposerHost): PluginPanelComposer {
  const bound: ComposerScope = host.bound;
  const onScreen = (): boolean => {
    const shown = host.shownScope();
    return shown !== undefined && sameComposerScope(currentComposerScope(bound), shown);
  };
  const shownComposer = (): MountedComposer | undefined => {
    const composer = host.mountedComposer();
    return composer?.showsScope(bound) === true ? composer : undefined;
  };
  const writeDraft = (nextDraft: (current: string) => string): PluginPanelDraftWrite => {
    if (!onScreen()) return "left";
    const composer = shownComposer();
    if (composer !== undefined) {
      composer.writeScopedDraft(bound, nextDraft);
      return "written";
    }
    const key = boundKey(bound);
    return saveDraft(key, nextDraft(loadDraft(key))) ? "written" : "not-stored";
  };
  return {
    draft: () => shownComposer()?.draftText() ?? loadDraft(boundKey(bound)),
    setDraft: (text) => writeDraft(() => text),
    insertText: (text) => writeDraft((current) => withDictatedText(current, text)),
    send: (text) => {
      if (!onScreen()) return Promise.resolve("left");
      if (text !== undefined) return sendWords(host, text);
      const composer = shownComposer();
      if (composer !== undefined) return composer.sendBoundDraft(bound, host.via, commandRefusal);
      return oneStoredSendAtATime(boundKey(bound), () => sendStoredDraft(host, onScreen, shownComposer));
    },
  };
}

function boundKey(bound: ComposerScope): string {
  const current = currentComposerScope(bound);
  return machineSessionKey(current.machineId, current.sessionId ?? "");
}

function commandRefusal(words: string): "command" | undefined {
  return pageMaySend(words) ? undefined : "command";
}

/** As the composer's Send goes: a steer while a turn runs, a follow-up while a compaction holds the session, else neither. */
export function sendBehavior(activity: ReturnType<PanelComposerHost["sessionActivity"]>): "steer" | "followUp" | undefined {
  if (activity?.isStreaming === true) return "steer";
  return activity?.isCompacting === true ? "followUp" : undefined;
}

function canWrite(host: PanelComposerHost): boolean {
  const { sessionId } = currentComposerScope(host.bound);
  const cwd = host.sessionCwd();
  return sessionId !== undefined && sessionId !== "" && cwd !== undefined && cwd !== "";
}

/** Words the page gives, sent as a message of their own; the draft is left alone. */
async function sendWords(host: PanelComposerHost, text: string): Promise<PluginPanelSendResult> {
  const words = text.trim();
  if (words === "") return "empty";
  const refused = commandRefusal(words);
  if (refused !== undefined) return refused;
  if (!canWrite(host)) return "not-stored";
  const receipt = await host.send({ messageOnly: true, text: words, behavior: sendBehavior(host.sessionActivity()), via: host.via }).catch(() => undefined);
  return receipt?.kind === "written" ? "sent" : "not-stored";
}

/**
 * Send the stored draft and held attachments of a session whose composer is not drawn, and clear
 * them as Send clears the composer. Two of these for one session run one after the other, so a
 * draft goes at most once. A composer drawn on the session before the send holds the draft and
 * sends it instead. A composer's own Send still in flight (it unmounted during a large write)
 * still has its message in the stored draft and the held files until it clears them, so it is
 * waited for first. Held files that could not be read from this browser's store just now answer
 * "not-stored", words and files untouched: absent is not none, and the words must not go without
 * the reader's files. The draft leaves storage before the outbox write, as the files do: a
 * composer drawn during the write (the reader went back to the chat) restores nothing, so its
 * Send cannot write the same words again. A failed write gives the words and files back where the
 * reader sees them.
 */
async function sendStoredDraft(host: PanelComposerHost, onScreen: () => boolean, shownComposer: () => MountedComposer | undefined): Promise<PluginPanelSendResult> {
  const initialKey = boundKey(host.bound);
  const stored = await restoreHeldComposerAttachments(initialKey);
  await composerSendsSettled(initialKey);
  if (!onScreen()) return "left";
  const composer = shownComposer();
  if (composer !== undefined) return composer.sendBoundDraft(host.bound, host.via, commandRefusal);
  if (stored === undefined) return "not-stored";
  const key = boundKey(host.bound);
  const draft = loadDraft(key);
  const text = draft.trim();
  const files = takeHeldComposerAttachments(key);
  const settle = (target: string, unsent: readonly CapturedAttachment[]): void => { holdComposerAttachments(target, [...unsent, ...takeHeldComposerAttachments(target)]); };
  if (text === "" && files.length === 0) return "empty";
  const refused = commandRefusal(text);
  if (refused !== undefined || !canWrite(host)) {
    settle(key, files);
    return refused ?? "not-stored";
  }
  const attachments = files.map((file) => promptAttachmentOf(file));
  clearDraft(key);
  const receipt = await host.send({
    text,
    behavior: sendBehavior(host.sessionActivity()),
    files: files.length === 0 ? undefined : { attachments, delivery: effectivePromptAttachmentDelivery("inline", files) },
    via: host.via,
  }).catch(() => undefined);
  const settledKey = boundKey(host.bound);
  if (receipt?.kind !== "written") {
    if (shownComposer()?.giveBackUnsent(host.bound, { draft, attachments: files }) !== true) {
      saveDraft(settledKey, joinTakenBack(loadDraft(settledKey), draft));
      settle(settledKey, files);
    }
    return "not-stored";
  }
  settle(settledKey, []);
  rememberPromptHistory(settledKey, text, files);
  return "sent";
}

const storedDraftSends = new Map<string, Promise<unknown>>();

function oneStoredSendAtATime<T>(key: string, send: () => Promise<T>): Promise<T> {
  const next = (storedDraftSends.get(key) ?? Promise.resolve()).then(send, send);
  storedDraftSends.set(key, next);
  const forget = (): void => { if (storedDraftSends.get(key) === next) storedDraftSends.delete(key); };
  void next.then(forget, forget);
  return next;
}
