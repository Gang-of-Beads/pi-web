import { historyBuffer } from "../chatHistoryLoading";
import type { TrimSide } from "../chatTranscriptStore";

/**
 * Keep through the first readable row beyond the buffer. Cutting inside an event group can
 * change its disclosure key. Search the ordered top-level rows only when a page would trim.
 */
export function bufferedEntry(chat: HTMLElement, side: TrimSide, entryAt: (index: number) => string | undefined): string | undefined {
  if (chat.clientHeight === 0) return undefined;
  const rows = chat.querySelectorAll<HTMLElement>(":scope > article[data-index], :scope > .msg-notice[data-index]");
  const box = chat.getBoundingClientRect();
  const margin = historyBuffer(side, chat.clientHeight);
  const top = side === "top";
  const boundary = top ? box.top - margin : box.bottom + margin;
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const row = rows.item(mid).getBoundingClientRect();
    if ((top ? row.bottom : row.top) < boundary) low = mid + 1;
    else high = mid;
  }
  for (let i = top ? low - 1 : low; i >= 0 && i < rows.length; i += top ? -1 : 1) {
    const id = entryAt(Number(rows.item(i).dataset["index"]));
    if (id !== undefined) return id;
  }
  return undefined;
}
