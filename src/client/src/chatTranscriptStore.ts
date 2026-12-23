import { getString } from "../../shared/unknownValues";
import { normalizeMessages } from "./chatMessages";
import { applyTranscriptEvent, seedStreamingPartial } from "./chatTranscript";
import {
  mergeChatHistory,
  readChatHistoryCache,
  removeChatHistoryCache,
  writeChatHistoryCache,
  type HistoryMergeIntent,
  type RawMessagePage,
} from "./chatHistoryCache";
import type { ChatLine } from "./components/shared";
import type { SessionUiEvent } from "./sessionSocket";

export interface ChatTranscriptView {
  messages: ChatLine[];
  messagePageStart: number;
  // End offset in the raw transcript. Normalization may coalesce multiple raw
  // entries into one displayed chat message, especially tool calls/results.
  messagePageEnd: number;
  messagePageTotal: number;
}

export const MAX_IN_MEMORY_TRANSCRIPTS = 12;

/** The normal raw-entry budget. Hundreds of tool calls can occupy just one folded row. */
export const TRANSCRIPT_SPAN_CAP = 1000;

export type TrimSide = "top" | "bottom";

/** An entry to keep on the side being trimmed. Without a usable id, keep the edge the reader already has. */
export interface ReadingFence {
  readonly entryId: string | undefined;
  readonly edge: number;
}

export type ReadFence = (sessionKey: string, side: TrimSide) => ReadingFence | undefined;

export interface ChatHistoryCacheAdapter {
  read(sessionId: string): RawMessagePage | undefined;
  write(sessionId: string, page: RawMessagePage): void;
  remove?(sessionId: string): void;
}

const browserChatHistoryCache: ChatHistoryCacheAdapter = {
  read: readChatHistoryCache,
  write: writeChatHistoryCache,
  remove: removeChatHistoryCache,
};

export class ChatTranscriptStore {
  private readonly rawHistoryPages = new Map<string, RawMessagePage>();
  private readonly maxInMemoryTranscripts: number;
  private readonly readFence: ReadFence | undefined;

  constructor(
    private readonly cache: ChatHistoryCacheAdapter = browserChatHistoryCache,
    options: { maxInMemoryTranscripts?: number; readFence?: ReadFence | undefined } = {},
  ) {
    this.readFence = options.readFence;
    this.maxInMemoryTranscripts = Math.max(1, options.maxInMemoryTranscripts ?? MAX_IN_MEMORY_TRANSCRIPTS);
  }

  cachedView(sessionId: string): ChatTranscriptView {
    return transcriptViewFromHistory(this.rawHistoryPage(sessionId));
  }

  mergeHistory(sessionId: string, page: RawMessagePage, intent: HistoryMergeIntent = "newest"): ChatTranscriptView {
    const existing = this.rawHistoryPage(sessionId);
    const history = mergeChatHistory(existing, page, intent);
    // When the incoming page reaches the existing bottom the reader is at the
    // live tail or reading forward, so the far side is the oldest rows; a page
    // above the span means the reader is walking back, and the bottom (newest,
    // live-appended) side is the one to let go.
    const incomingReachesBottom = existing === undefined
      || page.start + page.messages.length >= existing.start + existing.messages.length;
    const side = incomingReachesBottom ? "top" : "bottom";
    const fence = history.messages.length > TRANSCRIPT_SPAN_CAP && existing !== undefined ? this.readFence?.(sessionId, side) : undefined;
    const bounded = capTranscriptSpan(history, side, fence);
    this.cache.write(sessionId, history);
    this.remember(sessionId, bounded);
    return transcriptViewFromHistory(bounded);
  }

  applyLiveEvent(messages: ChatLine[], event: SessionUiEvent): ChatLine[] | undefined {
    return applyTranscriptEvent(messages, event);
  }

  /**
   * The tail grew behind a reader parked in history: the span they are reading
   * still ends where it ended (its length is theirs), but the total above it is
   * the daemon's, so the newer boundary keeps counting what they have not read.
   * The persisted span keeps every row it had below the total; only the number moves. A total
   * below the in-memory span's end is not written onto it: the cache refuses that span, and the
   * caller takes the newest page instead. The longer persisted span can still reach past a total the
   * window does not, and the rows past it are gone from the session, so it lets them go: kept, a
   * reload rebuilt a window ending below the daemon's total.
   */
  noteTotal(sessionId: string, total: number): void {
    const inMemory = this.rawHistoryPages.get(sessionId);
    if (inMemory !== undefined && inMemory.total !== total && inMemory.start + inMemory.messages.length <= total) this.remember(sessionId, { ...inMemory, total });
    const persisted = this.cache.read(sessionId);
    if (persisted !== undefined && persisted.total !== total) this.cache.write(sessionId, { ...persisted, total, messages: persisted.messages.slice(0, Math.max(0, total - persisted.start)) });
  }

  /**
   * Seed the join-time in-flight partial assistant message on top of the
   * committed history view. Returns a new in-memory message list; the raw
   * history cache is deliberately untouched so the partial never persists.
   */
  seedStreamingPartial(messages: ChatLine[], partial: unknown): ChatLine[] {
    return seedStreamingPartial(messages, partial);
  }

  discard(sessionId: string): void {
    this.rawHistoryPages.delete(sessionId);
    this.cache.remove?.(sessionId);
  }

  rawHistoryPage(sessionId: string): RawMessagePage | undefined {
    const inMemory = this.rawHistoryPages.get(sessionId);
    if (inMemory !== undefined) {
      this.remember(sessionId, inMemory);
      return inMemory;
    }
    const persisted = this.cache.read(sessionId);
    if (persisted !== undefined) this.remember(sessionId, persisted);
    return persisted;
  }

  /** Keep recently selected transcripts hot without retaining every visit forever. */
  private remember(sessionId: string, page: RawMessagePage): void {
    this.rawHistoryPages.delete(sessionId);
    this.rawHistoryPages.set(sessionId, page);
    while (this.rawHistoryPages.size > this.maxInMemoryTranscripts) {
      const oldest = this.rawHistoryPages.keys().next().value;
      if (oldest === undefined) return;
      this.rawHistoryPages.delete(oldest);
    }
  }
}

/**
 * Measure the protected span in raw entries, not display rows: one entry can split into several
 * rows, or absorb the tool results that immediately follow it. A later page can reclaim the
 * excess once the reader moves.
 */
function protectedSpan(history: RawMessagePage, side: TrimSide, fence: ReadingFence | undefined): number {
  if (fence === undefined) return 0;
  const edge = fence.edge - history.start;
  if (edge < 0 || edge >= history.messages.length) return 0;
  const found = fence.entryId === undefined ? -1 : history.messages.findIndex(message => getString(message, "entryId") === fence.entryId);
  const index = found < 0 ? edge : found;
  if (side === "top") return history.messages.length - index;
  let end = index + 1;
  while (end < history.messages.length && getString(history.messages[end], "role") === "toolResult") end++;
  return end;
}

export function capTranscriptSpan(history: RawMessagePage, trimSide: TrimSide, fence?: ReadingFence): RawMessagePage {
  const limit = Math.max(TRANSCRIPT_SPAN_CAP, protectedSpan(history, trimSide, fence));
  if (history.messages.length <= limit) return history;
  const dropped = history.messages.length - limit;
  return trimSide === "top"
    ? { start: history.start + dropped, total: history.total, messages: history.messages.slice(dropped) }
    : { start: history.start, total: history.total, messages: history.messages.slice(0, limit) };
}

export function transcriptViewFromHistory(history: RawMessagePage | undefined): ChatTranscriptView {
  const start = history?.start ?? 0;
  return {
    messages: normalizeMessages(history?.messages ?? []),
    messagePageStart: start,
    messagePageEnd: start + (history?.messages.length ?? 0),
    messagePageTotal: history?.total ?? 0,
  };
}
