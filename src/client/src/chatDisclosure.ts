import { isRecord } from "../../shared/unknownValues";
import { browserLocalStorage } from "./browserLocalStorage";

export interface ChatDisclosureSnapshot {
  open: string[];
  closedDefaultOpen: string[];
  /** How this session's reader last left a live events group: open or folded. Absent until they touch one. */
  liveOpen?: boolean;
}

export interface ChatDisclosureStorage {
  read(sessionId: string): ChatDisclosureSnapshot | undefined;
  write(sessionId: string, snapshot: ChatDisclosureSnapshot): void;
  /** How the reader last left a live events group in any session, for a session they have not touched one in. */
  readLiveOpen(): boolean | undefined;
  writeLiveOpen(open: boolean): void;
}

const GROUP_STORAGE_PREFIX = "pi-web:chat-groups:";
const LIVE_OPEN_STORAGE_KEY = "pi-web:chat-live-events-open";

const browserChatDisclosureStorage: ChatDisclosureStorage = {
  read(sessionId: string): ChatDisclosureSnapshot | undefined {
    try {
      if (typeof localStorage === "undefined") return undefined;
      const raw = localStorage.getItem(groupStorageKey(sessionId));
      if (raw === null || raw === "") return undefined;
      return parseDisclosureSnapshot(JSON.parse(raw));
    } catch {
      return undefined;
    }
  },

  write(sessionId: string, snapshot: ChatDisclosureSnapshot): void {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(groupStorageKey(sessionId), JSON.stringify(snapshot));
    } catch {
      // Ignore storage failures; group disclosure should still work for this render.
    }
  },

  readLiveOpen(): boolean | undefined {
    try {
      const raw = browserLocalStorage()?.getItem(LIVE_OPEN_STORAGE_KEY);
      return raw === "open" ? true : raw === "folded" ? false : undefined;
    } catch {
      return undefined;
    }
  },

  writeLiveOpen(open: boolean): void {
    try {
      browserLocalStorage()?.setItem(LIVE_OPEN_STORAGE_KEY, open ? "open" : "folded");
    } catch {
      // Ignore storage failures; the choice still holds for this page.
    }
  },
};

/**
 * Which event groups and parts the reader has opened or folded, per session.
 *
 * A live events group (the tail of a turn still running) opens the way the reader last left one
 * (owner, 2026-12-10): folding one keeps later live groups of that session folded, opening one keeps
 * them open, and a session where the reader has not touched one yet follows how they last left one in
 * any session. With no choice stored anywhere, live groups start open, as before. Only one live group
 * exists at a time, so the choice is kept per session, not per group, and nothing accumulates.
 */
export class ChatDisclosureController {
  private sessionId = "";
  private openGroupKeys = new Set<string>();
  private closedDefaultOpenGroupKeys = new Set<string>();
  private sessionLiveOpen: boolean | undefined;
  /** The browser-wide last choice, read once and kept in step with this page's own writes. */
  private lastLiveOpen: boolean | undefined | null = null;

  constructor(private readonly storage: ChatDisclosureStorage = browserChatDisclosureStorage) {}

  syncSession(sessionId: string): void {
    if (this.sessionId === sessionId) return;
    this.sessionId = sessionId;
    const snapshot = sessionId === "" ? undefined : this.storage.read(sessionId);
    this.openGroupKeys = new Set(snapshot?.open ?? []);
    this.closedDefaultOpenGroupKeys = new Set(snapshot?.closedDefaultOpen ?? []);
    this.sessionLiveOpen = snapshot?.liveOpen;
  }

  /** Whether a live events group is open: as the reader last left one in this session, else in any. */
  isLiveGroupOpen(): boolean {
    if (this.lastLiveOpen === null) this.lastLiveOpen = this.storage.readLiveOpen();
    return this.sessionLiveOpen ?? this.lastLiveOpen ?? true;
  }

  /**
   * A live events group of `groupKey` was opened or folded. Only a change from what it was drawn as is the
   * reader's choice: a `<details>` element also fires `toggle` when the page itself draws it open or folded,
   * and recording those would make the "last choice" follow the page instead of the reader. A toggle that
   * arrives for another session than the open one (queued across a session switch) is not this session's.
   */
  applyLiveGroupToggle(groupKey: string, open: boolean): boolean {
    if (this.sessionId === "" || !groupKey.startsWith(`${this.sessionId}:`)) return false;
    if (open === this.isLiveGroupOpen()) return false;
    this.sessionLiveOpen = open;
    this.lastLiveOpen = open;
    this.storage.writeLiveOpen(open);
    this.persist();
    return true;
  }

  isOpen(groupKey: string, defaultOpen: boolean): boolean {
    if (defaultOpen) return !this.closedDefaultOpenGroupKeys.has(groupKey);
    return this.openGroupKeys.has(groupKey);
  }

  applyToggle(groupKey: string, open: boolean, defaultOpen: boolean): boolean {
    const wasOpen = this.isOpen(groupKey, defaultOpen);
    const nextOpenKeys = new Set(this.openGroupKeys);
    const nextClosedDefaultOpenKeys = new Set(this.closedDefaultOpenGroupKeys);

    if (defaultOpen) {
      nextOpenKeys.delete(groupKey);
      if (open) nextClosedDefaultOpenKeys.delete(groupKey);
      else nextClosedDefaultOpenKeys.add(groupKey);
    } else {
      nextClosedDefaultOpenKeys.delete(groupKey);
      if (open) nextOpenKeys.add(groupKey);
      else nextOpenKeys.delete(groupKey);
    }

    const nextOpen = defaultOpen ? !nextClosedDefaultOpenKeys.has(groupKey) : nextOpenKeys.has(groupKey);
    if (nextOpen === wasOpen && setsEqual(nextOpenKeys, this.openGroupKeys) && setsEqual(nextClosedDefaultOpenKeys, this.closedDefaultOpenGroupKeys)) return false;

    this.openGroupKeys = nextOpenKeys;
    this.closedDefaultOpenGroupKeys = nextClosedDefaultOpenKeys;
    this.persist();
    return true;
  }

  snapshot(): ChatDisclosureSnapshot {
    return {
      open: [...this.openGroupKeys],
      closedDefaultOpen: [...this.closedDefaultOpenGroupKeys],
      ...(this.sessionLiveOpen === undefined ? {} : { liveOpen: this.sessionLiveOpen }),
    };
  }

  private persist(): void {
    if (this.sessionId === "") return;
    this.storage.write(this.sessionId, this.snapshot());
  }
}

export function groupStorageKey(sessionId: string): string {
  return `${GROUP_STORAGE_PREFIX}${sessionId}`;
}

export function parseDisclosureSnapshot(value: unknown): ChatDisclosureSnapshot | undefined {
  if (Array.isArray(value)) {
    return { open: stringItems(value), closedDefaultOpen: [] };
  }
  if (!isRecord(value)) return undefined;
  const liveOpen = value["liveOpen"];
  return {
    open: Array.isArray(value["open"]) ? stringItems(value["open"]) : [],
    closedDefaultOpen: Array.isArray(value["closedDefaultOpen"]) ? stringItems(value["closedDefaultOpen"]) : [],
    ...(typeof liveOpen === "boolean" ? { liveOpen } : {}),
  };
}

function stringItems(items: unknown[]): string[] {
  return items.filter((item): item is string => typeof item === "string");
}

function setsEqual(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false;
  for (const item of left) {
    if (!right.has(item)) return false;
  }
  return true;
}

