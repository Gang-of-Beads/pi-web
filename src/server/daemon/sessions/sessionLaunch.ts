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
 * as it was asked to; nothing else has to remember it. It is never changed afterwards. Only the
 * first entry is read, so an entry an extension appends later neither widens nor narrows a session.
 *
 * `/new` makes a session with a file of its own, which pi builds before PI WEB can write to it. As
 * `pi --tools read` keeps its flags across `/new`, the new session takes the launch of the one it
 * replaces (`LaunchCarry`), or a restricted session would shed its restrictions with one command
 * (review r35-r38).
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

const LIST_FIELDS = ["extensions", "tools", "excludeTools"] as const;
const FIELDS: readonly string[] = [...LIST_FIELDS, "appendSystemPrompt"];

const LIST_MAX_ENTRIES = 200;
/** An absolute path (`/x`, `~/x`, `C:\\x`) or a package source (`npm:x`, `git:x`, `https://x`): a relative path would mean another file once the session is continued in another folder. */
const EXTENSION_SOURCE = /^(?:[/~]|[A-Za-z][A-Za-z0-9+.-]*:)/u;
/** pi reads `+name` and `-name` as changes to its default selection, which restrict nothing; a launch names what the session may use. */
const TOOL_MODIFIER = /^[+-]/u;
const TOOL_NAME_RULE = { refuses: (entry: string): boolean => TOOL_MODIFIER.test(entry), says: "must be tool names, without + or -" };
const ENTRY_RULES: Readonly<Record<(typeof LIST_FIELDS)[number], { readonly refuses: (entry: string) => boolean; readonly says: string }>> = {
  extensions: { refuses: (entry) => !EXTENSION_SOURCE.test(entry), says: "must be absolute paths or package sources such as npm:name@1.2.3" },
  tools: TOOL_NAME_RULE,
  excludeTools: TOOL_NAME_RULE,
};
const ENTRY_MAX_LENGTH = 4_096;
const APPEND_SYSTEM_PROMPT_MAX_LENGTH = 100_000;

function stringList(record: Record<string, unknown>, field: (typeof LIST_FIELDS)[number]): readonly string[] | undefined {
  const value = record[field];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > LIST_MAX_ENTRIES) throw new Error(`launch.${field} must be a list of at most ${String(LIST_MAX_ENTRIES)} strings`);
  return value.map((entry: unknown) => {
    if (typeof entry !== "string" || entry.trim() === "" || entry.length > ENTRY_MAX_LENGTH) throw new Error(`launch.${field} entries must be non-empty strings of at most ${String(ENTRY_MAX_LENGTH)} characters`);
    const trimmed = entry.trim();
    if (ENTRY_RULES[field].refuses(trimmed)) throw new Error(`launch.${field} entries ${ENTRY_RULES[field].says}`);
    return trimmed;
  });
}

function appendedPrompt(record: Record<string, unknown>): string | undefined {
  const value = record["appendSystemPrompt"];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "" || value.length > APPEND_SYSTEM_PROMPT_MAX_LENGTH) throw new Error(`launch.appendSystemPrompt must be a non-empty string of at most ${String(APPEND_SYSTEM_PROMPT_MAX_LENGTH)} characters`);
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
  const first = entries[0];
  return isRecord(first) && first["type"] === "custom" && first["customType"] === SESSION_LAUNCH_CUSTOM_TYPE ? parseSessionLaunch(first["data"]) : undefined;
}

/** The part of pi's session-start event that names the session a `/new` replaces. */
interface SessionStart {
  readonly reason?: string;
  readonly previousSessionFile?: string | undefined;
}

/** The session manager a runtime is built for, as far as a launch needs it. */
interface LaunchedSessionManager {
  getEntries(): readonly unknown[];
  getSessionFile(): string | undefined;
  appendCustomEntry(customType: string, data?: unknown): string;
}

/**
 * The launch of the session a runtime is being built for. It remembers each launched session it
 * built by its file, and gives a session that `/new` starts the launch of the one it replaces,
 * writing it into the new session as its first entry. One per runtime factory: the replaced session
 * was built by the same factory in the same process.
 */
export class LaunchCarry {
  private readonly launchByFile = new Map<string, SessionLaunch>();

  launchFor(sessionManager: LaunchedSessionManager, start: SessionStart | undefined): SessionLaunch | undefined {
    const launch = sessionLaunchOf(sessionManager.getEntries()) ?? this.carried(sessionManager, start);
    const file = sessionManager.getSessionFile();
    if (launch !== undefined && file !== undefined) this.launchByFile.set(file, launch);
    return launch;
  }

  private carried(sessionManager: LaunchedSessionManager, start: SessionStart | undefined): SessionLaunch | undefined {
    if (start?.reason !== "new" || start.previousSessionFile === undefined || sessionManager.getEntries().length > 0) return undefined;
    const launch = this.launchByFile.get(start.previousSessionFile);
    if (launch !== undefined) sessionManager.appendCustomEntry(SESSION_LAUNCH_CUSTOM_TYPE, launch);
    return launch;
  }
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
