import { notifyAll } from "./runtime/notifyAll";
import { loadComposerAttachments, saveComposerAttachments } from "./composerAttachmentStore";
import type { CapturedAttachment } from "./promptAttachmentCapture";

/**
 * Attachments captured in a composer and not yet sent: this page's copy of every session's,
 * the session on screen included (the composer holds them on every change), written through
 * to this browser so a reload keeps them.
 *
 * A session's text draft survived switching away and back; its images did not. The composer
 * emptied them on every switch so that session A's image could not go out with session B's
 * send, and the reader who came back to A found the image gone. They are held under the same
 * machine + session key as the text draft and handed back on return.
 *
 * The write-through goes to composerAttachmentStore (owner D2). A session's record is written
 * only once this page has read it, so a fresh page never writes over attachments it has not
 * seen yet; what the read finds goes before anything attached meanwhile. A record that cannot
 * be read is never written, so the session stays in memory for this page and a later page can
 * still read it.
 */
const held = new Map<string, readonly CapturedAttachment[]>();
const reads = new Map<string, Promise<readonly CapturedAttachment[] | undefined>>();
const readable = new Set<string>();
const movedTo = new Map<string, string>();

/** A history image can resolve after a later return. Its place is fixed at
 * the tap, not the fetch, and is carried in memory only, never on the wire. */
const returnOrder = Symbol("returnOrder");
let latestReturn = 0;
export function nextReturnOrder(): number {
  return ++latestReturn;
}

export function insertAttachments<T extends CapturedAttachment>(current: readonly T[], files: readonly T[], order?: number): T[] {
  if (order === undefined) return [...current, ...files];
  const earlier = current.findIndex((file: T & { [returnOrder]?: number }) => (file[returnOrder] ?? -1) < order);
  const at = earlier < 0 ? current.length : earlier;
  return [...current.slice(0, at), ...files.map(file => ({ ...file, [returnOrder]: order })), ...current.slice(at)];
}

interface Arrival {
  key: string;
  files: readonly CapturedAttachment[];
  order: number | undefined;
}
const listeners = new Set<(arrival: Arrival) => void>();

/** Only additions from outside the mounted editor are announced. Its own mirrored hold must never echo back as a new attachment. */
export function onComposerFiles(listener: (arrival: Arrival) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Hold a session's unsent attachments, replacing what was held for it; none clears the hold. */
export function holdComposerAttachments(key: string, attachments: readonly CapturedAttachment[]): void {
  const target = forwarded(key);
  if (attachments.length === 0) held.delete(target);
  else held.set(target, [...attachments]);
  if (readable.has(target)) saveComposerAttachments(target, attachments);
}

/** Returned messages precede the draft; files freshly picked while leaving follow it. */
export function addToHeldComposerAttachments(key: string, attachments: readonly CapturedAttachment[], order?: number): void {
  if (attachments.length === 0) return;
  const target = forwarded(key);
  const current = held.get(target) ?? [];
  holdComposerAttachments(target, insertAttachments(current, attachments, order));
  notifyAll<Arrival>(listeners, { key: target, files: attachments, order }, "composer files");
}

/** Hand a session's held attachments to the composer switching to it and clear the entry; the composer's next update holds them again. */
export function takeHeldComposerAttachments(key: string): CapturedAttachment[] {
  const attachments = held.get(key) ?? [];
  held.delete(key);
  return [...attachments];
}

/**
 * Read this browser's record of a session, once per page. What it finds is held before
 * anything attached meanwhile, and answered (once) so the composer showing the session can put
 * it back on screen; a session read before answers none. Undefined when the record could not be
 * read, to this call and any made while it was pending; a later call reads again. The hold may
 * lack files the reader attached, so a send of it would go without them.
 */
export function restoreHeldComposerAttachments(key: string): Promise<readonly CapturedAttachment[] | undefined> {
  const earlier = reads.get(key);
  if (earlier !== undefined) return earlier.then((stored) => (stored === undefined ? undefined : []));
  const read = loadComposerAttachments(key).then((stored) => {
    if (stored === undefined) {
      if (reads.get(key) === read) reads.delete(key);
      return undefined;
    }
    readable.add(key);
    const target = forwarded(key);
    if (target !== key) saveComposerAttachments(key, []);
    holdComposerAttachments(target, insertAttachments(held.get(target) ?? [], stored, 0));
    if (stored.length > 0) notifyAll<Arrival>(listeners, { key: target, files: stored, order: 0 }, "composer files");
    return stored;
  });
  reads.set(key, read);
  return read;
}

/** A session that was still starting got its id: its attachments go with it, as its text does (moveDraft). */
export function moveHeldComposerAttachments(fromKey: string, toKey: string): void {
  const attachments = held.get(fromKey) ?? [];
  held.delete(fromKey);
  if (readable.has(fromKey)) saveComposerAttachments(fromKey, []);
  movedTo.delete(toKey);
  movedTo.set(fromKey, toKey);
  reads.set(toKey, Promise.resolve([]));
  readable.add(toKey);
  holdComposerAttachments(toKey, attachments);
}

/** Where a session's attachments live now: a session that was starting moved to its real id, perhaps more than once. */
function forwarded(key: string): string {
  const next = movedTo.get(key);
  return next === undefined ? key : forwarded(next);
}
