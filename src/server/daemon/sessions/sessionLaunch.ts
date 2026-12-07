/**
 * How one session was asked to start: which extensions it loads, which tools it may use, and what is
 * added to its system prompt. A program that starts many sessions for one job (owner, 2026-12-07)
 * had only the working directory to give, so each of them loaded every installed extension (a chat
 * bridge, a scheduler) and they got in each other's way.
 *
 * The fields mean what the same flags mean to `pi`: `extensions` is `--no-extensions` plus one `-e`
 * per entry (an empty list loads none), `tools` and `excludeTools` are `--tools` and
 * `--exclude-tools`, `appendSystemPrompt` is `--append-system-prompt`. PI WEB's own extensions and
 * its own system prompt sections are kept: a session without them cannot be shown or driven.
 *
 * The launch is written into the session's own file as its first entry, and read from there every
 * time the session's runtime is built. A session reopened after a daemon restart, or forked, starts
 * as it was asked to; nothing else has to remember it. It is never changed afterwards.
 */
import type { CreateAgentSessionFromServicesOptions, CreateAgentSessionServicesOptions } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../../shared/unknownValues.js";

export interface SessionLaunch {
  readonly extensions?: readonly string[];
  readonly tools?: readonly string[];
  readonly excludeTools?: readonly string[];
  readonly appendSystemPrompt?: string;
}

export const SESSION_LAUNCH_CUSTOM_TYPE = "pi-web.session-launch";

const LIST_MAX_ENTRIES = 200;
const ENTRY_MAX_LENGTH = 4_096;
const APPEND_SYSTEM_PROMPT_MAX_LENGTH = 100_000;
const LIST_FIELDS = ["extensions", "tools", "excludeTools"] as const;
const FIELDS: readonly string[] = [...LIST_FIELDS, "appendSystemPrompt"];

function stringList(record: Record<string, unknown>, field: string): readonly string[] | undefined {
  const value = record[field];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > LIST_MAX_ENTRIES) throw new Error(`launch.${field} must be a list of at most ${String(LIST_MAX_ENTRIES)} strings`);
  return value.map((entry: unknown) => {
    if (typeof entry !== "string" || entry.trim() === "" || entry.length > ENTRY_MAX_LENGTH) throw new Error(`launch.${field} entries must be non-empty strings`);
    return entry;
  });
}

function appendedPrompt(record: Record<string, unknown>): string | undefined {
  const value = record["appendSystemPrompt"];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "" || value.length > APPEND_SYSTEM_PROMPT_MAX_LENGTH) throw new Error("launch.appendSystemPrompt must be a non-empty string");
  return value;
}

/**
 * The launch a create request asks for; undefined when it asks for none. A field this build does not
 * know is refused rather than dropped: a session started without a restriction its caller asked for
 * would look exactly like one started with it.
 */
export function parseSessionLaunch(value: unknown): SessionLaunch | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error("launch must be an object");
  const unknownField = Object.keys(value).find((key) => !FIELDS.includes(key));
  if (unknownField !== undefined) throw new Error(`launch.${unknownField} is not a launch field`);
  const prompt = appendedPrompt(value);
  const launch: SessionLaunch = {
    ...Object.fromEntries(LIST_FIELDS.flatMap((field) => {
      const list = stringList(value, field);
      return list === undefined ? [] : [[field, list]];
    })),
    ...(prompt === undefined ? {} : { appendSystemPrompt: prompt }),
  };
  return Object.keys(launch).length === 0 ? undefined : launch;
}

/**
 * The launch a session's file records, or undefined for a session started without one. Read with
 * the same checks as a request: a record this build cannot honour throws, and the session does not
 * open with more than it was given.
 */
export function sessionLaunchOf(entries: readonly unknown[]): SessionLaunch | undefined {
  const entry = entries.find((candidate) => isRecord(candidate) && candidate["type"] === "custom" && candidate["customType"] === SESSION_LAUNCH_CUSTOM_TYPE);
  return isRecord(entry) ? parseSessionLaunch(entry["data"]) : undefined;
}

type ResourceLoaderOptions = NonNullable<CreateAgentSessionServicesOptions["resourceLoaderOptions"]>;

/** PI WEB's resource loader options with the launch applied on top; PI WEB's own extension paths and prompt sections stay. */
export function launchResourceLoaderOptions(base: ResourceLoaderOptions | undefined, launch: SessionLaunch | undefined): ResourceLoaderOptions | undefined {
  if (launch === undefined) return base;
  const appended = launch.appendSystemPrompt;
  const baseSections = base?.appendSystemPromptOverride;
  return {
    ...base,
    ...(launch.extensions === undefined ? {} : { noExtensions: true, additionalExtensionPaths: [...(base?.additionalExtensionPaths ?? []), ...launch.extensions] }),
    ...(appended === undefined ? {} : { appendSystemPromptOverride: (sections: string[]) => [...(baseSections?.(sections) ?? sections), appended] }),
  };
}

/** The tool selection the launch gives the session; nothing for a session that keeps pi's defaults. */
export function launchToolOptions(launch: SessionLaunch | undefined): Pick<CreateAgentSessionFromServicesOptions, "tools" | "excludeTools"> {
  return {
    ...(launch?.tools === undefined ? {} : { tools: [...launch.tools] }),
    ...(launch?.excludeTools === undefined ? {} : { excludeTools: [...launch.excludeTools] }),
  };
}
