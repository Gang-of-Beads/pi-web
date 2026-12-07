import type { PiWebStatusResponse } from "../../shared/apiTypes.js";

const DEFAULT_PI_WEB_STATUS_CACHE_TTL_MS = 60_000;

export interface PiWebStatusCacheOptions {
  ttlMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
  /** A status that must be read live is answered but not kept (an update under way); readers at the same moment still share its load. */
  cacheable?: (status: PiWebStatusResponse) => boolean;
}

export interface PiWebStatusCacheLoadOptions {
  force: boolean;
}

export interface PiWebStatusCacheRefreshOptions {
  force?: boolean;
}

export interface PiWebStatusCache {
  get(): Promise<PiWebStatusResponse>;
  refresh(options?: PiWebStatusCacheRefreshOptions): Promise<PiWebStatusResponse>;
  invalidate(): void;
}

/**
 * A status that says something about to change is answered live, not kept for the cache's minute:
 * an update under way ends, a silent session daemon comes back, plugins that wait for the daemon
 * stop waiting once it restarted, and a due daemon restart names the sessions running now. Kept, the strip asked again for the restart it had just
 * asked for (owner, 2026-12-01).
 */
export function livePiWebStatus(status: PiWebStatusResponse): boolean {
  return status.update?.kind === "updating" || !status.components.sessiond.available || (status.waitingForDaemonRestart?.length ?? 0) > 0 || restartDue(status);
}

/** A daemon restart the reader is asked for (required, or behind for a day) names the sessions it would stop, which start and end by the minute; a web restart stops none. */
function restartDue(status: PiWebStatusResponse): boolean {
  const update = status.update;
  return update?.kind === "restart-daemon" && (update.required || update.overdue === true);
}

export function createPiWebStatusCache(load: (options: PiWebStatusCacheLoadOptions) => Promise<PiWebStatusResponse>, options: PiWebStatusCacheOptions = {}): PiWebStatusCache {
  const ttlMs = options.ttlMs ?? DEFAULT_PI_WEB_STATUS_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  let cached: { status: PiWebStatusResponse; expiresAt: number } | undefined;
  let pending: { promise: Promise<PiWebStatusResponse>; force: boolean; sequence: number } | undefined;
  let loadSequence = 0;

  const refresh = (refreshOptions: PiWebStatusCacheRefreshOptions = {}): Promise<PiWebStatusResponse> => {
    const force = refreshOptions.force === true;
    if (pending !== undefined && (!force || pending.force)) return pending.promise;

    const sequence = ++loadSequence;
    const promise = Promise.resolve()
      .then(() => load({ force }))
      .then((status) => {
        if (sequence === loadSequence) cached = options.cacheable?.(status) === false ? undefined : { status, expiresAt: now() + ttlMs };
        return status;
      })
      .finally(() => {
        if (pending?.sequence === sequence) pending = undefined;
      });
    pending = { promise, force, sequence };
    return promise;
  };

  return {
    async get(): Promise<PiWebStatusResponse> {
      if (cached !== undefined) {
        if (cached.expiresAt > now()) return cached.status;
        void refresh().catch((error: unknown) => { options.onError?.(error); });
        return cached.status;
      }
      return refresh();
    },
    refresh,
    invalidate(): void {
      cached = undefined;
      loadSequence += 1;
      pending = undefined;
    },
  };
}
