const DEFAULT_TOP_THRESHOLD = 600;
/**
 * How many screens of earlier messages are kept loaded above the reader. One viewport was enough
 * to avoid an empty scroll only when the read was instant, and a screen and a half was not enough
 * on a weak link: scrolling up a 1018-message session on a phone (1.6 Mbps, 150 ms), each ordinary
 * page (213-322 KB) still left the reader waiting at the top about 1.3 s (r158). Three screens
 * start the read while there is still that much to read; the viewport policy asks for the next
 * page as soon as one lands within this distance, so the reader stays one page ahead. Six screens
 * on a phone-local read still felt like a stall between pages (owner, 2026-11-23).
 */
const EARLIER_PREFETCH_SCREENS = 6;
/** The newer end's distance stays a screen and a half: it was not measured short. */
const NEWER_PREFETCH_SCREENS = 1.5;
const VIEWPORT_FILL_TOLERANCE = 1;

/** A page at one end must not evict the other end's prefetch buffer. */
export function historyBuffer(side: "top" | "bottom", height: number): number {
  const screens = side === "top" ? EARLIER_PREFETCH_SCREENS : NEWER_PREFETCH_SCREENS;
  return Math.max(DEFAULT_TOP_THRESHOLD, height * screens);
}

interface HistoryPosition {
  scrollTop: number;
  clientHeight: number;
  /** First live row or waiting card after the loaded history, relative to the visible top. */
  unpagedTop?: number;
}

/** A history read can replace the live rows below the last saved entry, including the answer just received. */
function readingPastHistory(state: HistoryPosition): boolean {
  return state.unpagedTop !== undefined && state.unpagedTop < state.clientHeight;
}

export function isNearTop(state: HistoryPosition): boolean {
  if (readingPastHistory(state)) return state.scrollTop <= VIEWPORT_FILL_TOLERANCE;
  if (state.unpagedTop !== undefined && state.scrollTop >= state.clientHeight
    && state.unpagedTop - state.clientHeight < historyBuffer("bottom", state.clientHeight)) return false;
  return state.scrollTop < historyBuffer("top", state.clientHeight);
}

export interface ChatNewerLoadState extends HistoryPosition {
  hasNewer: boolean;
  loadingNewer: boolean;
  canRequest: boolean;
  scrollHeight: number;
}

/**
 * The same rule at the other end. Reading forward out of an anchored position
 * used to stop at a button; the reader asked for the list to load itself, so
 * approaching the last screen fetches the next one.
 */
export function shouldRequestNewerMessages(state: ChatNewerLoadState): boolean {
  if (!state.hasNewer || state.loadingNewer || !state.canRequest || state.clientHeight <= 0) return false;
  const edge = state.unpagedTop ?? state.scrollHeight - state.scrollTop;
  if (readingPastHistory(state)) return edge + state.scrollTop < state.clientHeight;
  return edge - state.clientHeight < historyBuffer("bottom", state.clientHeight);
}

export function doesNotFillViewport(state: { scrollHeight: number; clientHeight: number }): boolean {
  return state.scrollHeight <= state.clientHeight + VIEWPORT_FILL_TOLERANCE;
}
