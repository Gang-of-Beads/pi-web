import type { ConversationAttachment, ConversationDraft } from "../../../core.js";
import { MAX_PROMPT_ATTACHMENTS, parsePromptAttachments } from "../../../shared/promptAttachments";
import { isRecord } from "../../../shared/unknownValues";
import { holdComposerAttachments, restoreHeldComposerAttachments, takeHeldComposerAttachments } from "../composerAttachmentHold";
import { promptAttachmentOf, type OutgoingOperation } from "../composerWrites";

/** Validate the complete batch at admission. Inline must never silently authorize workspace writes. */
export function submissionFiles(value: unknown): OutgoingOperation["files"] {
  if (value === undefined) return undefined;
  const delivery = isRecord(value) ? value["delivery"] : undefined;
  if (delivery !== "inline" && delivery !== "folder") throw new Error("Choose inline or folder delivery for attachments.");
  const batch = isRecord(value) ? value["attachments"] : undefined;
  if (!Array.isArray(batch) || batch.length === 0 || batch.length > MAX_PROMPT_ATTACHMENTS) {
    throw new Error(`Supply 1 to ${String(MAX_PROMPT_ATTACHMENTS)} attachments or omit files.`);
  }
  const items = Array.from<unknown>(batch);
  const attachments = delivery === "inline"
    ? parsePromptAttachments(items, { enforceInlineSizeLimit: true })
    : parsePromptAttachments(items, { allowFileAttachments: true });
  for (const { data } of attachments) {
    const remainder = data.length % 4;
    if (remainder === 1 || (remainder !== 0 && data.endsWith("="))) throw new Error("Invalid base64 attachment length or padding.");
  }
  return { delivery, attachments };
}

export function frozenAttachments(files: readonly ConversationAttachment[]): readonly ConversationAttachment[] {
  return Object.freeze(files.map(file => Object.freeze({ ...file })));
}

/** The visit can end or its pending session can get a permanent id during the IndexedDB read. */
export async function takeDraftAttachments(currentKey: () => string | undefined, inUse: () => boolean): ReturnType<ConversationDraft["takeAttachments"]> {
  const key = currentKey();
  if (key === undefined) return { kind: "left" };
  if (inUse()) return { kind: "inUse" };
  const stored = await restoreHeldComposerAttachments(key).catch(() => undefined);
  const current = currentKey();
  if (current === undefined) return { kind: "left" };
  if (inUse()) return { kind: "inUse" };
  if (stored === undefined) return { kind: "unreadable" };
  const attachments = takeHeldComposerAttachments(current);
  if (attachments.length > 0) holdComposerAttachments(current, []);
  return { kind: "taken", attachments: frozenAttachments(attachments.map(promptAttachmentOf)) };
}
