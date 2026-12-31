import { browserLocalStorage } from "./browserLocalStorage";
import { writeEssentialBrowserRecord } from "./browserStoragePressure";
import { notifyAll } from "./runtime/notifyAll";

const draftStoragePrefix = "pi-web:prompt-draft:";

function draftStorageKey(sessionId: string): string {
  return `${draftStoragePrefix}${sessionId}`;
}

const watchers = new Set<(sessionId: string) => void>();

/**
 * Hear of every draft written or cleared on this page, by the key it is stored under. The composer
 * of PI WEB's own frontend holds the draft it shows and needs no telling; an independent client
 * can follow the stored one, which pages and plugins write while it is on screen. Returns the unsubscribe.
 */
export function watchDrafts(listener: (sessionId: string) => void): () => void {
  watchers.add(listener);
  return () => { watchers.delete(listener); };
}

export function loadDraft(sessionId: string, storage = browserLocalStorage()): string {
  try {
    return storage?.getItem(draftStorageKey(sessionId)) ?? "";
  } catch {
    return "";
  }
}

/** Whether the draft is stored; an empty draft removes the stored one. */
export function saveDraft(sessionId: string, draft: string, storage = browserLocalStorage()): boolean {
  try {
    if (draft === "") storage?.removeItem(draftStorageKey(sessionId));
    else if (!writeEssentialBrowserRecord(storage, draftStorageKey(sessionId), draft)) return false;
  } catch {
    return false;
  }
  notifyAll(watchers, sessionId, "draft watcher");
  return true;
}

export function clearDraft(sessionId: string, storage = browserLocalStorage()): void {
  try {
    storage?.removeItem(draftStorageKey(sessionId));
  } catch {
    // Ignore localStorage quota/privacy errors.
    return;
  }
  notifyAll(watchers, sessionId, "draft watcher");
}

export function moveDraft(fromSessionId: string, toSessionId: string, storage = browserLocalStorage()): void {
  const draft = loadDraft(fromSessionId, storage);
  if (draft === "") return;
  saveDraft(toSessionId, draft, storage);
  clearDraft(fromSessionId, storage);
}

/**
 * Whether this render should read a stored draft back into the editor.
 *
 * Every keystroke is saved, but the draft used to be read back only when the
 * session or machine changed. A refresh builds the editor fresh, so those
 * arrive as initial values rather than changes: the guard returned before the
 * load and the typed text was gone, though it was sitting in storage.
 *
 * The first render is exactly when a draft has to be restored - that is the
 * moment the reader comes back to. Later renders must not, or the load would
 * overwrite what they are typing.
 */
export function restoresDraftOnFirstRender(state: {
  hasRendered: boolean;
  sessionChanged: boolean;
  machineChanged: boolean;
}): boolean {
  return !state.hasRendered || state.sessionChanged || state.machineChanged;
}

/**
 * Whether the editor should hand its current text back to storage first.
 *
 * Restoring reuses the path that saves the outgoing draft when the reader
 * switches session. On the first render there is nothing in the editor yet,
 * and the key it would save under is the same one it is about to read - so
 * that save would clear the draft a moment before restoring it.
 */
export function savesOutgoingDraft(state: { hasRendered: boolean }): boolean {
  return state.hasRendered;
}
