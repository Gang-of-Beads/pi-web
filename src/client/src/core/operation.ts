import type { ChangeFailure, ChangeResult } from "../../../core.js";
import { ROUTE_MISSING_CODE } from "../../../shared/apiTypes";
import { HttpError } from "../api/http";
import { instantFailure } from "../instantActions";
import { describeError } from "../notice";

/** A missing route is not a missing resource. Silence is not permission to repeat a mutation. */
export function changeFailure(error: unknown): ChangeFailure {
  if (error instanceof HttpError && error.code === ROUTE_MISSING_CODE) return { kind: "unsupported" };
  return { kind: instantFailure(error) === "refused" ? "refused" : "unconfirmed", reason: describeError(error) };
}

export function nonblank(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** Operation results distinguish a refusal from a request whose outcome is not yet known. */
export async function perform<T>(signal: AbortSignal, wanted: boolean, run: () => Promise<T>): Promise<ChangeResult<T>> {
  if (signal.aborted) return { kind: "left" };
  if (!wanted) return { kind: "unavailable" };
  try {
    return { kind: "done", value: await run() };
  } catch (error) {
    return changeFailure(error);
  }
}
