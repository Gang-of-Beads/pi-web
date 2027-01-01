import { isRetryableAssistantError, type AssistantMessage } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";

/**
 * OpenAI ends a Responses stream 15 minutes after it starts, finished or not, with an error that
 * reads like a dropped connection (openai/codex#51886). pi tries a failed summary again, up to three
 * times by default, so one that needs longer sent the whole history four times and took an hour to
 * fail (owner report, 2026-12-31).
 *
 * pi decides whether to try again from the error's words alone. A summary that fails at that mark
 * gets words pi does not retry, and its failure goes on as any other: the row, the hold, the
 * returned messages (state-diagram D13). Every other failure, and every ordinary reply, reaches pi
 * unchanged. The wrap is on the runtime, not on a session's stream function: pi recognises that
 * function by identity and would resolve credentials another way for a replaced one.
 */

const RESPONSE_LIMIT_MS = 15 * 60_000;

/** The daemon also counts the sign-in and the upload of the history, and its clock is not the provider's. */
const MARK = { from: RESPONSE_LIMIT_MS - 5_000, until: RESPONSE_LIMIT_MS + 30_000 };

const ENDED_AT_LIMIT = "the provider ended the response after 15 minutes, before the summary was complete. Another model, or asking for a shorter summary, may finish in time";

/** pi's summaries, of a history or of a branch, are the requests it asks the provider not to cache. */
function isSummaryRequest(options: Parameters<ModelRuntime["streamSimple"]>[2]): boolean {
  return options?.cacheRetention === "none";
}

/** A request no provider answered has no response id, however long its timeouts and retries took together. */
function endedAtLimit(message: AssistantMessage, elapsedMs: number): boolean {
  return message.responseId !== undefined && elapsedMs >= MARK.from && elapsedMs < MARK.until && message.api.endsWith("responses") && isRetryableAssistantError(message);
}

function withoutRetryAtLimit(message: AssistantMessage, elapsedMs: number): AssistantMessage {
  if (!endedAtLimit(message, elapsedMs)) return message;
  console.warn(`[compaction] a summary by ${message.provider}/${message.model} ended at the provider's 15-minute limit and is not tried again: ${message.errorMessage ?? "no reason given"}`);
  return { ...message, errorMessage: ENDED_AT_LIMIT };
}

/**
 * The sessions PI WEB opens share one runtime, so this is set up once. A child session an extension
 * starts with a runtime of its own keeps pi's retries.
 */
export function endSummariesAtResponseLimit(runtime: Pick<ModelRuntime, "streamSimple">, clock: () => number = () => performance.now()): void {
  const streamSimple = runtime.streamSimple.bind(runtime);
  runtime.streamSimple = (model, context, options) => {
    const startedAt = clock();
    const stream = streamSimple(model, context, options);
    if (!isSummaryRequest(options)) return stream;
    const result = stream.result.bind(stream);
    stream.result = async () => withoutRetryAtLimit(await result(), clock() - startedAt);
    return stream;
  };
}
