import { REQUEST_TIMEOUT_MS } from "../../shared/requestTiming.js";
import { SessionDaemonClient, type SessionDaemonRequestOptions } from "./sessiondClient/sessionDaemonClient.js";

/**
 * What a restart of the session daemon would cut off, as its `/runtime` says: the sessions running
 * (by name) and the terminal shells open. Its own module so the CLI can ask (a Windows update checks
 * again right before it stops PI WEB) without loading the status and what it imports.
 */

interface RuntimeDaemon {
  request(method: string, path: string, body?: unknown, options?: SessionDaemonRequestOptions): Promise<{ statusCode: number; body: string }>;
}

/** Each part absent when the daemon does not answer or is older than its report. */
export interface DaemonActivity {
  readonly runningSessions?: readonly string[];
  readonly openTerminals?: number;
}

/** The names in a `/runtime` answer; absent from a daemon older than the report. */
export function runningSessionsOf(answer: unknown): string[] | undefined {
  const names: unknown = typeof answer === "object" && answer !== null ? Reflect.get(answer, "runningSessions") : undefined;
  return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : undefined;
}

/** The open terminal shells in a `/runtime` answer; absent from a daemon older than the report. */
export function openTerminalsOf(answer: unknown): number | undefined {
  const count: unknown = typeof answer === "object" && answer !== null ? Reflect.get(answer, "openTerminals") : undefined;
  return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : undefined;
}

export async function readDaemonActivity(daemon: RuntimeDaemon = new SessionDaemonClient()): Promise<DaemonActivity> {
  try {
    const answer = await daemon.request("GET", "/runtime", undefined, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (answer.statusCode < 200 || answer.statusCode >= 300 || answer.body === "") return {};
    const parsed: unknown = JSON.parse(answer.body);
    const runningSessions = runningSessionsOf(parsed);
    const openTerminals = openTerminalsOf(parsed);
    return { ...(runningSessions === undefined ? {} : { runningSessions }), ...(openTerminals === undefined ? {} : { openTerminals }) };
  } catch {
    return {};
  }
}

/**
 * What would stop, as words: the running sessions' names, then the open terminals; undefined when the
 * daemon does not say both, which is not idle.
 */
export function activityNames(activity: DaemonActivity): readonly string[] | undefined {
  const { runningSessions, openTerminals } = activity;
  if (runningSessions === undefined || openTerminals === undefined) return undefined;
  return openTerminals === 0 ? runningSessions : [...runningSessions, `${String(openTerminals)} open terminal${openTerminals === 1 ? "" : "s"}`];
}
