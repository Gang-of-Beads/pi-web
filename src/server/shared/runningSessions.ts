import { REQUEST_TIMEOUT_MS } from "../../shared/requestTiming.js";
import { SessionDaemonClient, type SessionDaemonRequestOptions } from "./sessiondClient/sessionDaemonClient.js";

/**
 * The sessions a restart of the session daemon would cut off, as its `/runtime` names them. Its own
 * module so the CLI can ask (a Windows update checks again right before it stops PI WEB) without
 * loading the status and what it imports.
 */

interface RuntimeDaemon {
  request(method: string, path: string, body?: unknown, options?: SessionDaemonRequestOptions): Promise<{ statusCode: number; body: string }>;
}

/** The names in a `/runtime` answer; absent from a daemon older than the report. */
export function runningSessionsOf(answer: unknown): string[] | undefined {
  const names: unknown = typeof answer === "object" && answer !== null ? Reflect.get(answer, "runningSessions") : undefined;
  return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : undefined;
}

/** The sessions running now; undefined when the daemon does not answer or does not say. */
export async function readRunningSessions(daemon: RuntimeDaemon = new SessionDaemonClient()): Promise<string[] | undefined> {
  try {
    const answer = await daemon.request("GET", "/runtime", undefined, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (answer.statusCode < 200 || answer.statusCode >= 300 || answer.body === "") return undefined;
    return runningSessionsOf(JSON.parse(answer.body));
  } catch {
    return undefined;
  }
}
