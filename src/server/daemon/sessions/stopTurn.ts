/**
 * Which turn a Stop is for (owner, 2026-11-28: a Stop is idempotent per turn).
 *
 * A Stop can arrive long after it was pressed: the machine was loaded, the link stalled. The daemon
 * used to stop whatever ran when it arrived, so a Stop pressed for a turn that had since ended cut
 * the next one, which the transcript then recorded as "You stopped this turn" (issue #111).
 *
 * The page says where it stood in the session's stream when Stop was pressed. If a unit of work (a
 * run, a `!` command, a compaction outside a run) has ended after that position, the Stop was for
 * work that is over, and it stops nothing. Positions are compared, not clocks: the page's clock and
 * the machine's need not agree.
 */

/** A place in a session's stream: a seq and the epoch of the seq space it belongs to. */
export interface StreamPosition {
  readonly seq: number;
  readonly epoch: string;
}

export type StopVerdict = "stop" | "stale";

/**
 * `seen` is where the page stood; absent from a caller that follows no stream (an older page, a
 * plugin), whose Stop is taken as it comes. A position in another seq space predates a restart of
 * the session's stream, and with it whatever ran then. `workEndedAt` is the first frame at or after
 * the end of the last unit of work: a page that had not reached it pressed Stop before that work ended.
 */
export function stopVerdict(seen: StreamPosition | undefined, epochNow: string, workEndedAt: StreamPosition | undefined): StopVerdict {
  if (seen === undefined) return "stop";
  if (seen.epoch !== epochNow) return "stale";
  return workEndedAt?.epoch === epochNow && seen.seq < workEndedAt.seq ? "stale" : "stop";
}

/** The position a Stop request carries, or undefined when it carries none it can be read as. */
export function seenPositionFrom(value: unknown): StreamPosition | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const seq: unknown = Reflect.get(value, "seq");
  const epoch: unknown = Reflect.get(value, "epoch");
  return typeof seq === "number" && Number.isSafeInteger(seq) && seq >= 0 && typeof epoch === "string" && epoch !== "" ? { seq, epoch } : undefined;
}
