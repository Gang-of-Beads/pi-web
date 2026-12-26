import { QUIET_WINDOW_MS, retryDelayMs } from "../sync/readPhase.js";
import type { ViewportState } from "./viewportDecision.js";

/**
 * When a failed page read may be asked again (state-diagram D4, review ca45d6ed).
 *
 * The update that follows a failed read re-evaluated the reader's last scroll and asked again at
 * once, so a failing older read repeated about 47 times a second against the daemon while the
 * reader rested at the top (`probe-failed-page.mjs` leg B). A failure holds both ends on the read
 * ladder every "never gives up" read uses; the hold's own timer releases it, and a page that
 * lands opens the ends again. The hold is a state, not a time compared with the wall clock: a
 * clock that stepped back left a hold whose timer had run standing (review 754821b2).
 */
export type PageRetry = { readonly kind: "open" } | HeldPageRetry | { readonly kind: "released"; readonly failures: number };

/**
 * What the hold's end asks for: the newest page a jump the reader still owns was waiting on, or
 * a re-evaluation from where the reader is (review 9f8186d0: re-applying the scroll rules after a
 * failed jump asked nothing for a reader far from the end, who had to press again).
 */
export type PageOwed = "newest" | "newer-edge" | "reevaluate";

export interface HeldPageRetry {
  readonly kind: "held";
  readonly failures: number;
  readonly waitMs: number;
  readonly owes: PageOwed;
}

export const PAGE_RETRY_OPEN: PageRetry = { kind: "open" };

export function holdAfterFailure(retry: PageRetry, owes: PageOwed): HeldPageRetry {
  const failures = retry.kind === "open" ? 1 : retry.failures + 1;
  return { kind: "held", failures, waitMs: retryDelayMs(failures - 1, QUIET_WINDOW_MS), owes };
}

/** A reader may own a jump or an explicit push beyond a visible answer card. Ordinary prefetch always remeasures. */
export function owedAfter(state: ViewportState): PageOwed {
  if (state.kind !== "awaitingPage") return "reevaluate";
  if (state.resume.kind === "following") return "newest";
  return state.pushed === true ? "newer-edge" : "reevaluate";
}

/** Leaving the edge revokes the push even if the page fails after the reader returns there. */
export function releasePush(state: ViewportState): ViewportState {
  if (state.kind !== "awaitingPage" || state.pushed !== true) return state;
  return { kind: state.kind, want: state.want, resume: state.resume };
}

/** The reader scrolled during the hold: a jump they made before it is no longer theirs to finish. */
export function readerMoved(retry: PageRetry): PageRetry {
  return retry.kind === "held" ? { ...retry, owes: "reevaluate" } : retry;
}

/** The hold's timer ran: the ends may be asked again, and the next failure waits longer. */
export function releaseHold(retry: PageRetry): PageRetry {
  return retry.kind === "held" ? { kind: "released", failures: retry.failures } : retry;
}

export function isHeld(retry: PageRetry): boolean {
  return retry.kind === "held";
}
