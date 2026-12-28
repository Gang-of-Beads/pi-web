import { createHash, randomUUID } from "node:crypto";
import { open, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { hasImagePayload } from "../../../shared/promptAttachments.js";
import { isPiWebPluginId } from "../../../shared/pluginIds.js";
import { removeFile, renamePath, replaceFile } from "../../shared/storage/stateFiles.js";

/**
 * A command a device sent that waits in the inbox in its place among the messages: one pi expands
 * (a skill, an extension command, a prompt template), handed to pi as its words. The boundary is
 * kept even when no device supplied a receipt ID. `clientMessageId`, when present, is the command row's id, which the daemon names when Stop or Clear returns the
 * command to the composer, so that row leaves rather than reading as done (owner, 2026-10-18). Not
 * the entry's own `clientMessageId`: the command's acceptance is already recorded under it.
 */
export interface QueuedCommand {
  clientMessageId?: string;
  extensionOnly?: true;
}

export interface OwnedQueueEntry {
  clientMessageId?: string;
  command?: QueuedCommand;
  /** Recovered from pi's runtime queue, not fresh input to dispatch as a slash command. */
  prepared?: true;
  /** The daemon's own key for a message sent without a client id, minted when it is accepted. */
  inboxId?: string;
  lane: "steer" | "followUp";
  text: string;
  images: { type: "image"; data: string; mimeType: string }[];
  acceptedAt: string;
  /** The time the message is shown with (B5): its sender's send time, never after acceptance. */
  sentAt?: string;
  /** The plugin whose composer control pressed Send; absent for the reader's own press. */
  sentVia?: string;
  /** The device whose batch carried the message; absent for a message no device sent. */
  sentBy?: string;
  echoUserMessage: boolean;
}

/**
 * How a message is known to the inbox and to the held-steer records while pi holds it: its sender's
 * id, or a local id built from the daemon's own key. A local id starts with a space, which no
 * accepted client id can (`parseClientMessageId` trims), so it never leaves the daemon.
 */
export const LOCAL_HOLD_ID_PREFIX = " local-hold:";

export function entryKey(entry: OwnedQueueEntry): string {
  return entry.clientMessageId ?? `${LOCAL_HOLD_ID_PREFIX}${entry.inboxId ?? ""}`;
}

function keyed(entry: OwnedQueueEntry): OwnedQueueEntry {
  return entry.clientMessageId !== undefined || entry.inboxId !== undefined ? entry : { ...entry, inboxId: randomUUID() };
}

/** Where daemons before the inbox kept a session's parked prompts: inside the workspace. */
export function queueFilePath(cwd: string, sessionId: string): string {
  return join(cwd, ".pi", "queued-prompts", `${sessionId}.json`);
}

/**
 * Where a session's inbox file lives, or undefined to keep it in memory only.
 *
 * The inbox belongs to the daemon, not the workspace: every prompt passes through it, so a
 * read-only or missing workspace must not refuse prompts, and a startup scan must find every
 * waiting session without knowing its project first (ordering F8, F9).
 */
export type InboxLocation = (sessionId: string, cwd: string) => string | undefined;

export const legacyInboxLocation: InboxLocation = (sessionId, cwd) => queueFilePath(cwd, sessionId);
export const memoryInboxLocation: InboxLocation = () => undefined;

export function inboxDirectory(dataDir: string): string {
  return join(dataDir, "inbox");
}

export function dataDirInboxLocation(dataDir: string): InboxLocation {
  return (sessionId) => join(inboxDirectory(dataDir), `${sessionId}.json`);
}

export interface WaitingInbox {
  sessionId: string;
  cwd: string;
}

/** Sessions whose inbox file still holds prompts, for the daemon's startup drain. */
export async function listWaitingInboxes(dataDir: string): Promise<WaitingInbox[]> {
  const directory = inboxDirectory(dataDir);
  let names: string[];
  try { names = await readdir(directory); } catch { return []; }
  const waiting: WaitingInbox[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const stored = await readInboxFile(join(directory, name)).catch(() => undefined);
    if (stored?.cwd !== undefined && stored.entries.length + stored.handed.length > 0) waiting.push({ sessionId: name.slice(0, -".json".length), cwd: stored.cwd });
  }
  return waiting;
}

/** `refused`: entries left out because their provenance or prepared payload cannot be read; `bytes`, the file as read, must outlive the next write. */
interface InboxFile { cwd?: string; entries: OwnedQueueEntry[]; handed: OwnedQueueEntry[]; refused: number; bytes: Buffer }

/** A file that is there but cannot be parsed, carrying the bytes read so they can be kept (`setCorruptAside`). */
class UnparsableInbox extends Error {
  readonly bytes: Buffer;
  constructor(bytes: Buffer) {
    super("queue file cannot be parsed");
    this.bytes = bytes;
  }
}

async function readInboxFile(path: string): Promise<InboxFile | undefined> {
  let bytes: Buffer;
  try { bytes = await readFile(path); } catch { return undefined; }
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString("utf8")); } catch { throw new UnparsableInbox(bytes); }
  const refused = { count: 0 };
  if (Array.isArray(parsed)) {
    const entries = parseEntries(parsed, refused);
    return { entries, handed: [], refused: refused.count, bytes };
  }
  if (typeof parsed !== "object" || parsed === null) return { entries: [], handed: [], refused: 0, bytes };
  const cwd = field(parsed, "cwd");
  const entries = parseEntries(field(parsed, "entries"), refused);
  const handed = parseEntries(field(parsed, "handed"), refused);
  return { ...(typeof cwd === "string" ? { cwd } : {}), entries, handed, refused: refused.count, bytes };
}

/**
 * The daemon's own durable inbox: every prompt it accepted and pi has not read yet.
 *
 * Two lists, one record per message (state-diagram D1). `waiting` is what pi has not been given;
 * every existing reader (take, recall, clear, the handoff count, hasWaiting, resume) means that.
 * `handed` is what was given to pi and is not yet known read, refused or withdrawn: a message in
 * pi's steering lane waits there for the whole reply that pi will next poll at (B33), and a crash
 * meanwhile used to lose it. Only settle, take-back and restart touch `handed`.
 *
 * Every mutating operation is serialized per session on a promise chain: the reviewers
 * demonstrated that an open() racing a push() could persist before reading and destroy the
 * previously parked entries on disk, and that two concurrent persists sharing one staged filename
 * could commit torn bytes. One writer at a time makes both impossible by construction, and every
 * write is staged under a name of its own (`replaceFile`).
 */
export class OwnedPromptQueue {
  private readonly perSession = new Map<string, OwnedQueueEntry[]>();
  private readonly handedPerSession = new Map<string, OwnedQueueEntry[]>();
  private readonly handedFromDisk = new Set<string>();
  private readonly filePaths = new Map<string, string>();
  private readonly cwds = new Map<string, string>();
  private readonly chains = new Map<string, Promise<unknown>>();

  constructor(private readonly location: InboxLocation = legacyInboxLocation) {}

  private serialize<T>(sessionId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(sessionId) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    this.chains.set(sessionId, next.catch(() => undefined));
    return next;
  }

  async open(sessionId: string, cwd: string): Promise<OwnedQueueEntry[]> {
    return this.serialize(sessionId, async () => {
      const path = this.location(sessionId, cwd);
      this.cwds.set(sessionId, cwd);
      if (path !== undefined) this.filePaths.set(sessionId, path);
      const legacyPath = queueFilePath(cwd, sessionId);
      const loaded = path === undefined ? { entries: [], handed: [] } : await loadQuarantiningCorruption(path, sessionId);
      const migrated = path === undefined || path === legacyPath ? [] : (await loadQuarantiningCorruption(legacyPath, sessionId)).entries;
      const remembered = this.perSession.get(sessionId);
      const current = remembered ?? loaded.entries;
      const keptHanded = this.handedPerSession.get(sessionId);
      const handed = keptHanded ?? loaded.handed;
      if (keptHanded === undefined && handed.length > 0) this.handedFromDisk.add(sessionId);
      const knownIds = new Set(current.map((entry) => entry.clientMessageId).filter((id) => id !== undefined));
      const moved = migrated.filter((entry) => entry.clientMessageId === undefined || !knownIds.has(entry.clientMessageId));
      const merged = [...moved, ...current];
      if (moved.length > 0 || (remembered !== undefined && remembered.length !== loaded.entries.length)) await this.persist(sessionId, merged, handed);
      if (migrated.length > 0) await removeFile(legacyPath).catch(() => undefined);
      this.perSession.set(sessionId, merged);
      this.handedPerSession.set(sessionId, handed);
      return [...merged];
    });
  }

  /**
   * After a restart, once the session's runtime is bound: a handed message that ended before it -
   * pi wrote it, or it was withdrawn or refused - is done, and every other one goes back to the
   * head of `waiting`, in the order it was handed. They were accepted before anything still
   * waiting. `ended` says which; only a message with its sender's id can be recognised, so one
   * without returns.
   *
   * Only a handed list read from the file at `open` is reconciled. One this process kept itself
   * belongs to a runtime whose settle paths are live, and handing it back on a rebind would run a
   * message that runtime is still reading - found over the real SDK, where a reopen of the live
   * session returned the message being answered and pi read it twice.
   */
  async returnHanded(sessionId: string, ended: (entry: OwnedQueueEntry) => boolean): Promise<{ ended: OwnedQueueEntry[]; returned: OwnedQueueEntry[] }> {
    return this.serialize(sessionId, async () => {
      if (!this.handedFromDisk.delete(sessionId)) return { ended: [], returned: [] };
      const handed = this.handedPerSession.get(sessionId) ?? [];
      if (handed.length === 0) return { ended: [], returned: [] };
      const done = handed.filter((entry) => ended(entry));
      const returned = handed.filter((entry) => !ended(entry));
      const waitingKeys = new Set((this.perSession.get(sessionId) ?? []).map(entryKey));
      const next = [...returned.filter((entry) => !waitingKeys.has(entryKey(entry))), ...(this.perSession.get(sessionId) ?? [])];
      await this.persist(sessionId, next, []);
      this.perSession.set(sessionId, next);
      this.handedPerSession.set(sessionId, []);
      return { ended: done, returned };
    });
  }

  handed(sessionId: string): OwnedQueueEntry[] {
    return [...(this.handedPerSession.get(sessionId) ?? [])];
  }

  /** A handed message pi read, refused or gave back to its sender: it is no longer the inbox's. */
  async settleHanded(sessionId: string, key: string): Promise<void> {
    return this.serialize(sessionId, async () => {
      const handed = this.handedPerSession.get(sessionId) ?? [];
      const next = handed.filter((entry) => entryKey(entry) !== key);
      if (next.length === handed.length) return;
      await this.persist(sessionId, this.perSession.get(sessionId) ?? [], next);
      this.handedPerSession.set(sessionId, next);
    });
  }

  /**
   * Whether messages wait for a session, open or not: its entries once this process opened it,
   * else its inbox file or legacy file. A file that cannot be parsed counts as waiting - absence
   * is not negation.
   */
  async hasWaiting(sessionId: string, cwd: string): Promise<boolean> {
    return this.serialize(sessionId, async () => {
      const remembered = this.perSession.get(sessionId);
      if (remembered !== undefined) return remembered.length + (this.handedPerSession.get(sessionId)?.length ?? 0) > 0;
      for (const path of new Set([this.location(sessionId, cwd), queueFilePath(cwd, sessionId)])) {
        if (path === undefined) continue;
        const waiting = await readInboxFile(path).then((file) => (file?.entries.length ?? 0) + (file?.handed.length ?? 0) > 0, () => true);
        if (waiting) return true;
      }
      return false;
    });
  }

  entries(sessionId: string): OwnedQueueEntry[] {
    return [...(this.perSession.get(sessionId) ?? [])];
  }

  /**
   * A session's inbox follows the folder it runs in (a project rename moved it): the file names the
   * folder the startup drain reopens the session in, and the queue's memory the folder its next
   * write records. Only what still names `from` changes; an unreadable file is left for `open`.
   */
  async relocate(sessionId: string, from: string, to: string): Promise<void> {
    return this.serialize(sessionId, async () => {
      if (this.cwds.get(sessionId) === from) this.cwds.set(sessionId, to);
      if (this.filePaths.get(sessionId) === queueFilePath(from, sessionId)) this.filePaths.set(sessionId, queueFilePath(to, sessionId));
      const path = this.filePaths.get(sessionId) ?? this.location(sessionId, to);
      if (path === undefined || path === queueFilePath(to, sessionId)) return;
      const stored = await readInboxFile(path).catch(() => undefined);
      if (stored?.cwd !== from) return;
      if (stored.refused > 0) await keepRefusedEntries(path, sessionId, stored.refused, stored.bytes);
      await replaceFile(path, JSON.stringify({ cwd: to, entries: stored.entries, ...(stored.handed.length === 0 ? {} : { handed: stored.handed }) }));
    });
  }

  async push(sessionId: string, cwd: string, entry: OwnedQueueEntry): Promise<void> {
    return this.serialize(sessionId, async () => {
      this.cwds.set(sessionId, cwd);
      const path = this.filePaths.get(sessionId) ?? this.location(sessionId, cwd);
      if (path !== undefined) this.filePaths.set(sessionId, path);
      const list = this.perSession.get(sessionId) ?? [];
      const handed = this.handedPerSession.get(sessionId) ?? [];
      if (entry.clientMessageId !== undefined && [...list, ...handed].some((held) => held.clientMessageId === entry.clientMessageId)) return;
      const next = [...list, keyed(entry)];
      await this.persist(sessionId, next, handed);
      this.perSession.set(sessionId, next);
    });
  }

  /** Take the oldest `count` entries, in acceptance order, into `handed`: the caller gives them to pi. */
  async take(sessionId: string, count: number): Promise<OwnedQueueEntry[]> {
    return this.serialize(sessionId, async () => {
      const list = this.perSession.get(sessionId) ?? [];
      const taken = list.slice(0, count);
      if (taken.length === 0) return [];
      const next = list.slice(taken.length);
      const handed = [...(this.handedPerSession.get(sessionId) ?? []), ...taken];
      await this.persist(sessionId, next, handed);
      this.perSession.set(sessionId, next);
      this.handedPerSession.set(sessionId, handed);
      return taken;
    });
  }

  /**
   * Put entries back ahead of everything waiting: the runtime was momentarily busy, or they
   * were taken back out of the runtime's own queue. They were accepted before anything still
   * here, so the head is where acceptance order puts them. They and any recalled runtime
   * entry leave `handed` in the same write.
   */
  async restoreFront(sessionId: string, entries: readonly OwnedQueueEntry[], recalledKey?: string): Promise<void> {
    if (entries.length === 0 && recalledKey === undefined) return;
    return this.serialize(sessionId, async () => {
      const restored = entries.map(keyed);
      const keys = new Set(restored.map(entryKey));
      if (recalledKey !== undefined) keys.add(recalledKey);
      const list = (this.perSession.get(sessionId) ?? []).filter((entry) => !keys.has(entryKey(entry)));
      const handed = (this.handedPerSession.get(sessionId) ?? []).filter((entry) => !keys.has(entryKey(entry)));
      const next = [...restored, ...list];
      await this.persist(sessionId, next, handed);
      this.perSession.set(sessionId, next);
      this.handedPerSession.set(sessionId, handed);
    });
  }

  async recall(sessionId: string, match: { clientMessageId?: string; lane?: string; text?: string }): Promise<OwnedQueueEntry | undefined> {
    return this.serialize(sessionId, async () => {
      const list = this.perSession.get(sessionId) ?? [];
      const at = list.findIndex((entry) =>
        match.clientMessageId !== undefined
          ? entry.clientMessageId === match.clientMessageId
          : (match.lane === undefined || entry.lane === match.lane) && entry.text === match.text);
      if (at === -1) return undefined;
      const taken = list[at];
      const next = [...list.slice(0, at), ...list.slice(at + 1)];
      await this.persist(sessionId, next, this.handedPerSession.get(sessionId) ?? []);
      this.perSession.set(sessionId, next);
      return taken;
    });
  }

  async clear(sessionId: string): Promise<OwnedQueueEntry[]> {
    return this.serialize(sessionId, async () => {
      const list = this.perSession.get(sessionId) ?? [];
      if (list.length > 0) await this.persist(sessionId, [], this.handedPerSession.get(sessionId) ?? []);
      this.perSession.set(sessionId, []);
      return list;
    });
  }


  private async persist(sessionId: string, entries: readonly OwnedQueueEntry[], handed: readonly OwnedQueueEntry[]): Promise<void> {
    const path = this.filePaths.get(sessionId);
    if (path === undefined) return;
    if (entries.length === 0 && handed.length === 0) {
      await removeFile(path);
      return;
    }
    await replaceFile(path, JSON.stringify({ cwd: this.cwds.get(sessionId), entries, ...(handed.length === 0 ? {} : { handed }) }));
  }
}

/**
 * A file that exists but cannot be parsed is evidence of parked prompts, not an empty queue;
 * absence is not negation. Its bytes are kept for the operator before anything can write the inbox
 * again (`setCorruptAside`).
 */
async function loadQuarantiningCorruption(path: string, sessionId: string): Promise<{ entries: OwnedQueueEntry[]; handed: OwnedQueueEntry[] }> {
  try {
    const file = await readInboxFile(path);
    if (file !== undefined && file.refused > 0) await keepRefusedEntries(path, sessionId, file.refused, file.bytes);
    return { entries: file?.entries ?? [], handed: file?.handed ?? [] };
  } catch (error) {
    if (error instanceof UnparsableInbox) await setCorruptAside(path, sessionId, error.bytes);
    return { entries: [], handed: [] };
  }
}

/**
 * A copy named by its content (`<path>.corrupt-<tag>`, `keepCopy`), then the file removed. A move
 * aside that a Windows hold refused left the file to the next write, which replaced it while the log
 * said it stayed, and a move onto an earlier `.corrupt` replaced that copy (review of r208 R12, P3).
 * Every set-aside is logged, in words true for the session's inbox and for a legacy workspace file,
 * which nothing rewrites; one whose bytes match an earlier copy says so rather than passing in
 * silence (R13, P3).
 */
async function setCorruptAside(path: string, sessionId: string, bytes: Buffer): Promise<void> {
  const kept = `${path}.corrupt-${contentTag(bytes)}`;
  const said = await CORRUPT_SET_ASIDE[await keepCopy(bytes, kept)](path, kept);
  console.warn(`[ownedPromptQueue] corrupt queue file ${path} (session ${sessionId}): ${said}`);
}

/** What became of a corrupt file's bytes, by what keeping a copy did: the file goes only once a copy holds them. */
const CORRUPT_SET_ASIDE: Readonly<Record<KeepOutcome, (path: string, kept: string) => Promise<string>>> = {
  copied: async (path, kept) => `its bytes are kept at ${kept}${await removedBesideCopy(path)}`,
  "already kept": async (path, kept) => `its bytes match the copy already kept at ${kept}${await removedBesideCopy(path)}`,
  failed: () => Promise.resolve("it could not be copied aside; its bytes are lost when that file is next rewritten or removed"),
};

/** Removes a file whose bytes a copy holds, saying so when it cannot. */
async function removedBesideCopy(path: string): Promise<string> {
  return removeFile(path).then(() => "", () => "; the file could not be removed and stays beside its copy");
}

/** The first 16 hex digits of the bytes' SHA-256: a kept copy's name, so the same bytes are kept once. */
function contentTag(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

/**
 * An entry whose command provenance or prepared payload cannot be read is never run, neither as the command nor as a
 * message to the model; the next write of the inbox would drop it for good, so the file as read is
 * kept beside it for the operator, as a corrupt file is (review of r208, P2). The copy is named by
 * its content and appears under that name only complete: the bytes parsed are written to a staged
 * file, synced and renamed onto the name. No hard link is needed, which Termux's app storage refuses
 * (review of r208 R9, P2). A file already under the name with the same bytes is that copy, so a
 * session opened again adds no second copy and no second warning; one with other bytes, a copy a power
 * loss cut short, is replaced.
 */
async function keepRefusedEntries(path: string, sessionId: string, count: number, bytes: Buffer): Promise<void> {
  const kept = `${path}.refused-${contentTag(bytes)}`;
  const outcome = await keepCopy(bytes, kept);
  if (outcome === "already kept") return;
  const where = outcome === "copied" ? `the file as read is kept at ${kept}` : `keeping a copy of ${path} failed; they are dropped when that file is next rewritten or removed`;
  console.warn(`[ownedPromptQueue] ${String(count)} queued entr${count === 1 ? "y" : "ies"} with unreadable command provenance or prepared payload refused for session ${sessionId}; ${where}`);
}

type KeepOutcome = "copied" | "already kept" | "failed";

async function keepCopy(bytes: Buffer, kept: string): Promise<KeepOutcome> {
  if (await readFile(kept).then((existing) => existing.equals(bytes), () => false)) return "already kept";
  const staged = `${kept}.${randomUUID()}.staged`;
  try {
    const handle = await open(staged, "wx", 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renamePath(staged, kept);
    return "copied";
  } catch {
    return "failed";
  } finally {
    await removeFile(staged).catch(() => undefined);
  }
}

function field(value: object, name: string): unknown {
  return Reflect.get(value, name);
}

function parseQueuedCommand(value: unknown): QueuedCommand | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const clientMessageId = field(value, "clientMessageId");
  const extensionOnly = field(value, "extensionOnly");
  if (extensionOnly !== undefined && extensionOnly !== true) return undefined;
  if (clientMessageId !== undefined && (typeof clientMessageId !== "string" || clientMessageId.trim() === "")) return undefined;
  return { ...(clientMessageId === undefined ? {} : { clientMessageId }), ...(extensionOnly === undefined ? {} : { extensionOnly }) };
}

function parseEntries(value: unknown, refused: { count: number }): OwnedQueueEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: OwnedQueueEntry[] = [];
  for (const item of value) {
    const raw: unknown = item;
    if (typeof raw !== "object" || raw === null) continue;
    const lane = field(raw, "lane");
    const text = field(raw, "text");
    if ((lane !== "steer" && lane !== "followUp") || typeof text !== "string") continue;
    const rawId = field(raw, "clientMessageId");
    const clientMessageId = typeof rawId === "string" ? rawId : undefined;
    const rawInboxId = field(raw, "inboxId");
    const inboxId = typeof rawInboxId === "string" ? rawInboxId : clientMessageId === undefined ? randomUUID() : undefined;
    const rawAccepted = field(raw, "acceptedAt");
    const acceptedAt = typeof rawAccepted === "string" ? rawAccepted : "";
    const rawSentAt = field(raw, "sentAt");
    const sentAt = typeof rawSentAt === "string" && Number.isFinite(Date.parse(rawSentAt)) ? rawSentAt : acceptedAt === "" ? undefined : acceptedAt;
    const rawImages = field(raw, "images");
    const images: OwnedQueueEntry["images"] = [];
    if (Array.isArray(rawImages)) {
      for (const rawImage of rawImages) {
        const image: unknown = rawImage;
        if (typeof image !== "object" || image === null) continue;
        const data = field(image, "data");
        const mimeType = field(image, "mimeType");
        if (field(image, "type") === "image" && typeof data === "string" && typeof mimeType === "string") images.push({ type: "image", data, mimeType });
      }
    }
    const rawSentVia = field(raw, "sentVia");
    const sentVia = typeof rawSentVia === "string" && isPiWebPluginId(rawSentVia) ? rawSentVia : undefined;
    const rawSentBy = field(raw, "sentBy");
    const sentBy = typeof rawSentBy === "string" && rawSentBy !== "" ? rawSentBy : undefined;
    const echoUserMessage = field(raw, "echoUserMessage") !== false;
    const rawCommand = field(raw, "command");
    if (typeof rawCommand === "object" && rawCommand !== null && field(rawCommand, "kind") === "new") {
      console.warn(`[ownedPromptQueue] dropped legacy queued /new entry`);
      continue;
    }
    const command = parseQueuedCommand(rawCommand);
    const prepared = field(raw, "prepared");
    const invalidPrepared = prepared !== undefined && (prepared !== true || rawCommand !== undefined
      || !Array.isArray(rawImages) || images.length !== rawImages.length || images.some((image) => !hasImagePayload(image.data, image.mimeType)));
    if (invalidPrepared || (rawCommand !== undefined && command === undefined)) {
      refused.count += 1;
      continue;
    }
    entries.push({ ...(prepared === true ? { prepared } : {}), ...(clientMessageId === undefined ? {} : { clientMessageId }), ...(command === undefined ? {} : { command }), ...(inboxId === undefined ? {} : { inboxId }), lane, text, images, acceptedAt, ...(sentAt === undefined ? {} : { sentAt }), ...(sentVia === undefined ? {} : { sentVia }), ...(sentBy === undefined ? {} : { sentBy }), echoUserMessage });
  }
  return entries;
}
