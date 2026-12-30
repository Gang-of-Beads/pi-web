import { errorMessage, isRecord } from "../../../shared/unknownValues.js";
import crypto from "node:crypto";
import { basename, join, resolve } from "node:path";
import type { SessionUiEvent } from "../../../shared/apiTypes.js";
import type { ReloadPhase } from "../../../shared/resourceSessions.js";
import { builtinCommandOf, isDaemonCommandName, isPageCommandName, type DaemonCommandName, type UnavailableCommandName } from "../../../shared/builtinSlashCommands.js";
import type { ClientCommandResult, ClientSession, ClientSessionTreeSnapshot } from "../../shared/types.js";
import { expandHomePath } from "../workingDirectory.js";
import { piChangelogAnswer } from "./piChangelog.js";
import { sessionHasActiveWork } from "./sessionActiveWork.js";
import { sessionTreeLeafMatches } from "./sessionEntryActivity.js";
import type { ReplacementKind } from "./sessionReplacement.js";
import { runtimeCommandOf, sessionCommandKind } from "./sessionCommandKind.js";

export interface CommandSession {
  sessionId: string;
  sessionFile: string | undefined;
  sessionName: string | undefined;
  messages: readonly unknown[];
  isStreaming: boolean;
  isBashRunning: boolean;
  isCompacting: boolean;
  pendingMessageCount: number;
  promptTemplates: readonly { name: string }[];
  extensionRunner: { getRegisteredCommands(): readonly { invocationName: string }[] };
  resourceLoader: { getSkills(): { skills: readonly { name: string }[] } };
  sessionManager: { getLeafId(): string | null; getEntry?(id: string): unknown; getHeader?: () => { parentSession?: string } | null | undefined };
  setSessionName: (name: string) => void;
  compact: (instructions?: string) => Promise<{ summary: string; tokensBefore: number }>;
  getSessionStats: () => {
    sessionId: string;
    totalMessages: number;
    userMessages: number;
    assistantMessages: number;
    toolCalls: number;
    tokens: { input: number; output: number; total: number };
    cost: number;
  };
  getUserMessagesForForking: () => readonly { entryId: string; text: string }[];
  exportToHtml: (outputPath?: string) => Promise<string>;
  exportToJsonl: (outputPath?: string) => string;
}

export interface CommandRuntime<TSession extends CommandSession = CommandSession> {
  cwd: string;
  session: TSession;
  fork: (entryId: string, options?: { position?: "before" | "at" }) => Promise<{ cancelled: boolean; selectedText?: string }>;
}

export interface CommandActiveSession<TSession extends CommandSession = CommandSession> {
  runtime: CommandRuntime<TSession>;
}

export type GetCommandActiveSession<TSession extends CommandSession = CommandSession> = (sessionId: string) => Promise<CommandActiveSession<TSession>>;

export interface CommandEventPublisher {
  publish(sessionId: string, event: SessionUiEvent): void;
  publishGlobal?(event: Extract<SessionUiEvent, { type: "session.name" | "session.created" }>): void;
}

/** Reported both by an immediate /reload and by one that ran off the queue. */
const RELOAD_DONE_MESSAGE = "Session runtime resources reloaded. Extensions, skills, prompt templates, themes, and context/system prompt files are refreshed for this session. PI WEB checks this workspace’s plugins separately.";

export interface SessionCommandLifecycle<TSession extends CommandSession = CommandSession> {
  onCompactionStart?: (session: TSession) => void;
  onCompactionEnd?: (session: TSession, result: "success" | "error", detail?: string) => void;
  reloadSession?: (session: TSession) => Promise<void>;
  reloadBlocked?: (session: TSession) => boolean;
  onReload?: (session: TSession, phase: ReloadPhase, detail?: string) => void;
  getSessionTree?: (session: TSession) => ClientSessionTreeSnapshot | undefined;
  hasActiveWork?: (session: TSession) => boolean;
  isTreeNavigationActive?: (session: TSession) => boolean;
  runSessionReplacement?: <T>(session: TSession, kind: ReplacementKind, operation: () => Promise<T>) => Promise<T>;
  /**
   * Start a new session in place of this one at once, stopping what it is doing as Stop does.
   * `clientMessageId`: the device's id for the command, whose device gets back what was queued.
   */
  startNewSession?: (session: TSession, clientMessageId: string | undefined) => Promise<ClientCommandResult>;
  /** A forwarded command's turn ended with nothing a reader could see. */
  onSilentCommand?: (sessionId: string, command: string) => void;
  /** Ask the reader to choose one option through the session's extension dialogs; undefined when the dialog closed unanswered. */
  askSelect?: (session: TSession, title: string, options: readonly string[]) => Promise<string | undefined>;
  /** The machine's saved project-trust decisions (pi's `ProjectTrustStore`): null when none is saved for the folder. */
  projectTrust?: { saved: (cwd: string) => boolean | null; save: (cwd: string, trusted: boolean) => void };
  /** The text of pi's CHANGELOG.md, from the pi-coding-agent package the daemon runs. */
  readPiChangelog?: () => Promise<string>;
}

/** What a daemon built-in runs with: the session it was typed in, the whole text and what follows the name. */
interface DaemonCommandInput<TSession extends CommandSession> {
  active: CommandActiveSession<TSession>;
  text: string;
  rest: string;
  clientMessageId: string | undefined;
}

/** The answers of the built-ins PI WEB does not offer (owner, 2026-10-18). */
const UNAVAILABLE_COMMAND_MESSAGES: Readonly<Record<UnavailableCommandName, string>> = {
  import: "/import is not available in PI WEB.",
  share: "/share is not available in PI WEB.",
  bug: "/bug is not available in PI WEB.",
  quit: "There is nothing to quit here: close the tab. PI WEB keeps the session running.",
  debug: "/debug is only available in Pi's terminal interface.",
  arminsayshi: "/arminsayshi is only available in Pi's terminal interface.",
  dementedelves: "/dementedelves is only available in Pi's terminal interface.",
};

/** `/trust`'s choices, in the order the dialog offers them, and the decision each one saves. */
const TRUST_CHOICES: ReadonlyMap<string, boolean> = new Map([
  ["Trust this project", true],
  ["Do not trust this project", false],
]);

export interface SessionCommandNaming {
  listSessionNames?: (cwd: string) => Promise<readonly string[]>;
}

export interface ForkEntryOptions {
  /** Rechecked inside the serialized replacement boundary when supplied by /tree. */
  expectedLeafId: string | null;
}

type RelatedSessionKind = "fork" | "copy";

interface PendingCommandSelect {
  sessionId: string;
  command: "fork";
}

export class SessionCommandService<TSession extends CommandSession = CommandSession> {
  private readonly pendingSelects = new Map<string, PendingCommandSelect>();
  /**
   * Sessions with a /reload waiting for the session to go quiet.
   *
   * Reload replaces the session's runtime resources, so it genuinely cannot run
   * mid-turn - but "come back and type it again later" put the cost of that on
   * the person, who then had to watch the session and remember. Holding the
   * intent is the same answer the queue gives a message sent while busy.
   */
  private readonly pendingReloads = new Map<string, TSession>();
  private readonly reloading = new WeakSet<TSession>();
  /** Forwarded commands whose turns have shown the reader nothing yet. */
  private readonly silentCommandWatches = new Map<string, string>();

  constructor(
    private readonly getActive: GetCommandActiveSession<TSession>,
    /** Forward a command to the agent as a prompt; `commandClientMessageId`: the device's id for the command's row, if it sent one. */
    private readonly prompt: (sessionId: string, text: string, commandClientMessageId: string | undefined, extensionOnly?: true) => Promise<void>,
    private readonly events: CommandEventPublisher,
    private readonly lifecycle: SessionCommandLifecycle<TSession> = {},
    private readonly naming: SessionCommandNaming = {},
  ) {}

  /**
   * Execute an explicit command request: matching interactive builtins run here, and registered
   * runtime commands are forwarded trimmed as Pi receives them from its editor. Unknown requests
   * are refused; human text outside the builtins enters the separate normal message channel.
   * The optional receipt ID does not determine whether command-only provenance is retained.
   */
  async run(sessionId: string, text: string, clientMessageId?: string, extensionOnly?: true): Promise<ClientCommandResult> {
    const active = await this.getActive(sessionId);
    const session = active.runtime.session;

    if (this.lifecycle.isTreeNavigationActive?.(session) === true) return treeNavigationActiveUnsupported();

    const builtin = builtinCommandOf(text);
    if (extensionOnly === true && sessionCommandKind(session, text.trim()) !== "extension") return { type: "unsupported", message: "The requested extension command is no longer available in this session." };
    if (builtin === undefined) return this.forward(sessionId, session, text, clientMessageId, extensionOnly);
    const { name, rest } = builtin;
    if (isDaemonCommandName(name)) return this.daemonCommands[name]({ active, text, rest, clientMessageId });
    if (isPageCommandName(name)) return { type: "unsupported", message: `/${name} is handled by the PI WEB page, not the session. Reload the page and type it again.` };
    return { type: "unsupported", message: UNAVAILABLE_COMMAND_MESSAGES[name] };
  }

  /**
   * Hand the text to the session as a prompt. The agent expands a command (a /skill:* into a skill
   * block) and streams the canonical message back; that is the authoritative feedback, so no extra
   * "Accepted" line is drawn that would only vanish on reload. A command of the session's own is
   * watched for a turn that ends showing nothing at all. Ordinary user text uses the normal prompt
   * channel from the composer; an explicit command request is never an unknown-text fallback.
   */
  private async forward(sessionId: string, session: TSession, text: string, clientMessageId: string | undefined, extensionOnly: true | undefined): Promise<ClientCommandResult> {
    const command = runtimeCommandOf(session, text.trim());
    if (command === undefined) return { type: "unsupported", message: `Unknown command: ${text.trim()}` };
    this.silentCommandWatches.set(session.sessionId, `/${command.name}`);
    const answer = FORWARDED_COMMAND_ANSWER[forwardedCommandAnswer({ extension: command.kind === "extension", identified: clientMessageId !== undefined, busy: this.hasActiveWork(session) })];
    await this.prompt(sessionId, text.trim(), clientMessageId, command.kind === "extension" ? true : extensionOnly);
    return answer;
  }

  private readonly daemonCommands: Readonly<Record<DaemonCommandName, (input: DaemonCommandInput<TSession>) => ClientCommandResult | Promise<ClientCommandResult>>> = {
    new: ({ active, clientMessageId }) => this.newSession(active.runtime.session, clientMessageId),
    session: ({ active }) => ({ type: "done", message: formatSessionStats(active.runtime.session) }),
    name: ({ active, rest }) => this.nameSession(active, rest),
    compact: ({ active, rest }) => this.compact(active.runtime.session, rest),
    reload: ({ active }) => this.reload(active.runtime.session),
    clone: ({ active }) => this.clone(active),
    fork: ({ active }) => this.fork(active),
    tree: ({ active }) => this.tree(active.runtime.session),
    export: ({ active, text }) => exportSession(active.runtime, exportPathArgument(text)),
    changelog: () => this.changelog(),
    trust: ({ active }) => this.trust(active),
  };

  async respond(sessionId: string, requestId: string, value: string): Promise<ClientCommandResult> {
    const pending = this.pendingSelects.get(requestId);
    if (pending?.sessionId !== sessionId) return { type: "unsupported", message: "Command request expired" };
    this.pendingSelects.delete(requestId);
    return this.forkEntry(sessionId, value);
  }

  /**
   * Forks the session from a specific tree entry into a new session file, leaving
   * the original session untouched. Shared by the `/fork` select response and the
   * session-tree fork-from-entry path. User entries fork from "before" so their
   * text returns as a prompt draft; every other entry forks "at" so the forked
   * file includes it.
   */
  async forkEntry(sessionId: string, entryId: string, options?: ForkEntryOptions): Promise<ClientCommandResult> {
    const active = await this.getActive(sessionId);
    if (this.lifecycle.isTreeNavigationActive?.(active.runtime.session) === true) return treeNavigationActiveUnsupported();
    if (this.hasActiveWork(active.runtime.session)) return forkActiveUnsupported("fork");
    const relatedName = await this.nextRelatedSessionName(active, "fork");
    if (this.lifecycle.isTreeNavigationActive?.(active.runtime.session) === true) return treeNavigationActiveUnsupported();
    if (this.hasActiveWork(active.runtime.session)) return forkActiveUnsupported("fork");
    const result = await this.runSessionReplacement(active.runtime, "fork", async () => {
      const session = active.runtime.session;
      if (options !== undefined && !sessionTreeLeafMatches(session.sessionManager.getLeafId(), options.expectedLeafId, (id) => session.sessionManager.getEntry?.(id))) {
        throw new Error("The session changed since /tree was opened. Reopen /tree and try again.");
      }
      // Resolve the entry kind from the session state protected by the same
      // replacement boundary as the fork, not Pi's text-only /fork selector.
      const position = this.forkPosition(session, entryId);
      const forkResult = await active.runtime.fork(entryId, { position });
      if (!forkResult.cancelled) this.tryNameRelatedSession(active.runtime.session, relatedName);
      return forkResult;
    });
    if (result.cancelled) return { type: "done", message: "Fork cancelled" };
    this.announceCreated(active.runtime);
    return { type: "done", message: "Session forked", session: clientSessionFromRuntime(active.runtime), ...promptDraft(result.selectedText) };
  }

  /**
   * `/new` runs at once, busy or idle, as in pi's terminal (owner, 2026-10-18), and every page
   * showing the session moves when the new one exists. Only the bare command is `/new`: `/new` with
   * words after it is text for the model, and waits in the queue as a message does.
   */
  private async newSession(session: TSession, clientMessageId: string | undefined): Promise<ClientCommandResult> {
    if (this.lifecycle.startNewSession === undefined) return { type: "unsupported", message: "/new is not available for this session runtime." };
    return this.lifecycle.startNewSession(session, clientMessageId);
  }

  private async changelog(): Promise<ClientCommandResult> {
    if (this.lifecycle.readPiChangelog === undefined) return { type: "unsupported", message: "/changelog is not available for this session runtime." };
    try {
      return { type: "done", ...piChangelogAnswer(await this.lifecycle.readPiChangelog()), format: "markdown" };
    } catch (error: unknown) {
      return { type: "unsupported", message: `Could not read pi's changelog: ${errorMessage(error)}` };
    }
  }

  /**
   * `/trust` saves the decision pi's own `/trust` saves (interactive-mode `showTrustSelector`), for the session's
   * folder. The select dialog has no preselection, so its title names the saved decision (owner, 2026-10-18).
   */
  private async trust(active: CommandActiveSession<TSession>): Promise<ClientCommandResult> {
    const { askSelect, projectTrust } = this.lifecycle;
    if (askSelect === undefined || projectTrust === undefined) return { type: "unsupported", message: "/trust is not available for this session runtime." };
    const cwd = active.runtime.cwd;
    const answer = await askSelect(active.runtime.session, `Project trust for ${cwd} (saved: ${trustDecisionLabel(projectTrust.saved(cwd))})`, [...TRUST_CHOICES.keys()]);
    const trusted = answer === undefined ? undefined : TRUST_CHOICES.get(answer);
    if (trusted === undefined) return { type: "done", message: "Trust decision unchanged." };
    try {
      projectTrust.save(cwd, trusted);
    } catch (error: unknown) {
      return { type: "unsupported", message: `Failed to save the trust decision: ${errorMessage(error)}` };
    }
    return { type: "done", message: `Saved trust decision: ${trustDecisionLabel(trusted)}. It applies to sessions started from now on.` };
  }

  private nameSession(active: CommandActiveSession<TSession>, name: string): ClientCommandResult {
    if (name === "") return { type: "unsupported", message: "Usage: /name <session name>" };
    active.runtime.session.setSessionName(name);
    this.publishSessionName(active.runtime.session);
    return { type: "done", message: `Session named: ${name}`, session: clientSessionFromRuntime(active.runtime) };
  }

  /**
   * Start pi's compaction and answer at once. A failure's row is the daemon's record of pi's own
   * `compaction_end` (state-diagram D13), kept in the conversation, so the failure here only ends
   * the compaction's activity, which the strip above the composer shows.
   */
  private compact(session: TSession, instructions: string): ClientCommandResult {
    this.lifecycle.onCompactionStart?.(session);
    void session.compact(instructions === "" ? undefined : instructions)
      .then((result) => {
        this.events.publish(session.sessionId, {
          type: "command.output",
          level: "success",
          message: formatCompactionResult(result),
        });
        this.lifecycle.onCompactionEnd?.(session, "success");
      })
      .catch((error: unknown) => {
        this.lifecycle.onCompactionEnd?.(session, "error", errorMessage(error));
      });
    return { type: "done", message: "Compaction started…" };
  }

  private reloadBlocked(session: TSession): boolean {
    return this.hasActiveWork(session) || this.lifecycle.reloadBlocked?.(session) === true;
  }

  async reload(session: TSession): Promise<ClientCommandResult> {
    if (this.lifecycle.reloadSession === undefined) return { type: "unsupported", message: "/reload is not available for this session runtime." };
    if (this.reloading.has(session)) return { type: "done", deferred: true, message: "Reload already in progress." };
    if (this.reloadBlocked(session)) {
      // Asking twice is not an error and must not queue twice: the second
      // /reload wants the same thing the first one is already waiting for.
      const alreadyQueued = this.pendingReloads.get(session.sessionId) === session;
      this.pendingReloads.set(session.sessionId, session);
      this.lifecycle.onReload?.(session, "waiting");
      return {
        type: "done",
        deferred: true,
        message: alreadyQueued
          ? "Reload is already queued and will run when the session goes idle."
          : "Session is busy - reload queued. It will run automatically once the session goes idle.",
      };
    }

    this.pendingReloads.delete(session.sessionId);
    this.reloading.add(session);
    this.lifecycle.onReload?.(session, "reloading");
    try {
      await this.lifecycle.reloadSession(session);
      this.lifecycle.onReload?.(session, "applied");
      return { type: "done", message: RELOAD_DONE_MESSAGE };
    } catch (error: unknown) {
      this.lifecycle.onReload?.(session, "failed", errorMessage(error));
      return { type: "unsupported", message: `Reload failed: ${errorMessage(error)}` };
    } finally {
      this.reloading.delete(session);
    }
  }

  /**
   * Called on the session's idle edge. Runs a queued /reload if there is one
   * and the session really is quiet - the caller's idea of idle can be a
   * moment early (an agent_end still inside a turn), and reloadSession throws
   * in that case, so the check is repeated here rather than trusted.
   */
  runQueuedReload(session: TSession): void {
    const { sessionId } = session;
    const queued = this.pendingReloads.get(sessionId);
    if (queued === undefined) return;
    if (queued !== session) return;
    if (this.reloadBlocked(session)) return;
    void this.reload(session).then((result) => {
      if (result.type === "done" || result.type === "unsupported") {
        this.events.publish(sessionId, { type: "command.output", level: result.type === "done" ? "success" : "error", message: result.message ?? RELOAD_DONE_MESSAGE });
      }
    });
  }

  /** Forget a queued reload for a session that is going away or being replaced. */
  cancelQueuedReload(sessionId: string): void {
    const session = this.pendingReloads.get(sessionId);
    if (!session) return;
    this.pendingReloads.delete(sessionId);
    this.lifecycle.onReload?.(session, "cancelled");
    this.events.publish(sessionId, { type: "command.output", level: "info", message: "Queued reload cancelled." });
  }

  private async clone(active: CommandActiveSession<TSession>): Promise<ClientCommandResult> {
    if (this.hasActiveWork(active.runtime.session)) return forkActiveUnsupported("clone");
    const initialLeafId = active.runtime.session.sessionManager.getLeafId();
    if (initialLeafId === null || initialLeafId === "") return { type: "unsupported", message: "Cannot clone: no current session entry" };
    const relatedName = await this.nextRelatedSessionName(active, "copy");
    if (this.lifecycle.isTreeNavigationActive?.(active.runtime.session) === true) return treeNavigationActiveUnsupported();
    if (this.hasActiveWork(active.runtime.session)) return forkActiveUnsupported("clone");
    // The active leaf may have changed while related-session names were loaded.
    // Clone the position that is current when the serialized replacement begins.
    const leafId = active.runtime.session.sessionManager.getLeafId();
    if (leafId === null || leafId === "") return { type: "unsupported", message: "Cannot clone: no current session entry" };
    const result = await this.runSessionReplacement(active.runtime, "clone", async () => {
      const cloneResult = await active.runtime.fork(leafId, { position: "at" });
      if (!cloneResult.cancelled) this.tryNameRelatedSession(active.runtime.session, relatedName);
      return cloneResult;
    });
    if (result.cancelled) return { type: "done", message: "Clone cancelled" };
    this.announceCreated(active.runtime);
    return { type: "done", message: "Session cloned", session: clientSessionFromRuntime(active.runtime) };
  }

  private fork(active: CommandActiveSession<TSession>): ClientCommandResult {
    if (this.hasActiveWork(active.runtime.session)) return forkActiveUnsupported("fork");
    const messages = active.runtime.session.getUserMessagesForForking();
    if (!messages.length) return { type: "unsupported", message: "No user messages to fork from" };
    const requestId = crypto.randomUUID();
    this.pendingSelects.set(requestId, { sessionId: active.runtime.session.sessionId, command: "fork" });
    return {
      type: "select",
      requestId,
      title: "Fork from message",
      options: [...messages].reverse().map((message) => ({ value: message.entryId, label: truncate(message.text, 140) })),
    };
  }

  private tree(session: TSession): ClientCommandResult {
    if (this.hasActiveWork(session)) {
      return { type: "unsupported", message: "Cannot open the session tree while the session is active. Stop current activity and try /tree again." };
    }
    if (this.lifecycle.getSessionTree === undefined) return treeUnavailableUnsupported();

    try {
      const tree = this.lifecycle.getSessionTree(session);
      if (tree === undefined) return treeUnavailableUnsupported();
      if (tree.nodes.length === 0) return { type: "unsupported", message: "Cannot navigate an empty session tree." };
      return { type: "tree", tree };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return { type: "unsupported", message: `Unable to open the session tree: ${message}` };
    }
  }

  private hasActiveWork(session: TSession): boolean {
    return sessionHasActiveWork(session) || this.lifecycle.hasActiveWork?.(session) === true;
  }

  private forkPosition(session: TSession, entryId: string): "before" | "at" {
    const treeNode = this.lifecycle.getSessionTree?.(session)?.nodes.find((node) => node.id === entryId);
    if (treeNode !== undefined) return treeNode.kind === "user" ? "before" : "at";
    return session.getUserMessagesForForking().some((message) => message.entryId === entryId) ? "before" : "at";
  }

  private runSessionReplacement<T>(runtime: CommandRuntime<TSession>, kind: ReplacementKind, operation: () => Promise<T>): Promise<T> {
    const runReplacement = this.lifecycle.runSessionReplacement;
    return runReplacement === undefined ? operation() : runReplacement(runtime.session, kind, operation);
  }

  private async nextRelatedSessionName(active: CommandActiveSession<TSession>, kind: RelatedSessionKind): Promise<string> {
    const sourceTitle = relatedSessionSourceTitle(active.runtime.session);
    const sourceName = normalizedName(active.runtime.session.sessionName);
    let existingNames: readonly string[];
    try {
      existingNames = await this.naming.listSessionNames?.(active.runtime.cwd) ?? [];
    } catch {
      existingNames = [];
    }
    return uniqueRelatedSessionName(sourceTitle, kind, sourceName === undefined ? existingNames : [...existingNames, sourceName]);
  }

  private tryNameRelatedSession(session: TSession, name: string): void {
    try {
      session.setSessionName(name);
      this.publishSessionName(session);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.events.publish(session.sessionId, { type: "command.output", level: "error", message: `Session created, but naming failed: ${message}` });
    }
  }

  /**
   * A fork or a clone is a new session under a new id, made without the start
   * path that announces one. Every browser's board learns of it here, as it
   * learns of a started session (O-P9); before, another device's board missed
   * it until its next whole read.
   */
  private announceCreated(runtime: CommandRuntime<TSession>): void {
    this.events.publishGlobal?.({ type: "session.created", session: clientSessionFromRuntime(runtime) });
  }

  private publishSessionName(session: TSession): void {
    const event = session.sessionName === undefined
      ? { type: "session.name", sessionId: session.sessionId } as const
      : { type: "session.name", sessionId: session.sessionId, name: session.sessionName } as const;
    this.events.publish(session.sessionId, event);
    this.events.publishGlobal?.(event);
  }

  /**
   * Fed from the session's event stream. A watched command is cleared by the
   * first thing a reader could see; a turn that ends still-watched gets said
   * out loud, in the transcript and through the persistence hook.
   */
  observeSessionEvent(sessionId: string, event: unknown): void {
    const command = this.silentCommandWatches.get(sessionId);
    if (command === undefined) return;
    if (rendersInTranscript(event)) {
      this.silentCommandWatches.delete(sessionId);
      return;
    }
    if (eventField(event, "type") !== "agent_end") return;
    this.silentCommandWatches.delete(sessionId);
    this.events.publish(sessionId, {
      type: "command.output",
      level: "info",
      message: `${command} finished without any output.`,
    });
    this.lifecycle.onSilentCommand?.(sessionId, command);
  }
}

/** Read one string field from an unknown event without asserting its shape. */
function eventField(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const record: Record<string, unknown> = { ...value };
  const field = record[key];
  return typeof field === "string" ? field : undefined;
}

/**
 * Whether this event puts something on the reader's screen. A user message is
 * the command's own echo; an assistant message counts only when it carries
 * text or ended cut (an error, or a Stop), because the transcript settles a cut
 * reply as a row and renders empty content as nothing at all.
 */
function rendersInTranscript(event: unknown): boolean {
  const type = eventField(event, "type");
  if (type === "tool_execution_start") return true;
  if (type !== "message_end") return false;
  if (typeof event !== "object" || event === null) return false;
  const record: Record<string, unknown> = { ...event };
  const message = record["message"];
  if (eventField(message, "role") !== "assistant") return false;
  const stopReason = eventField(message, "stopReason");
  if (stopReason === "error" || stopReason === "aborted") return true;
  if (typeof message !== "object" || message === null) return false;
  const messageRecord: Record<string, unknown> = { ...message };
  const content = messageRecord["content"];
  if (typeof content === "string") return content.trim() !== "";
  return Array.isArray(content) && content.length > 0;
}

function clientSessionFromRuntime(runtime: CommandRuntime): ClientSession {
  const session = runtime.session;
  const parentSessionPath = typeof session.sessionManager.getHeader === "function" ? session.sessionManager.getHeader()?.parentSession : undefined;
  return {
    id: session.sessionId,
    path: session.sessionFile ?? "",
    cwd: runtime.cwd,
    ...(session.sessionName === undefined ? {} : { name: session.sessionName }),
    created: new Date().toISOString(),
    modified: new Date().toISOString(),
    messageCount: session.messages.length,
    firstMessage: "",
    ...(parentSessionPath === undefined ? {} : { parentSessionPath }),
  };
}

function relatedSessionSourceTitle(session: CommandSession): string {
  const name = normalizedName(session.sessionName);
  if (name !== undefined) return name;
  for (const message of session.messages) {
    const text = normalizedName(extractUserMessageText(message));
    if (text !== undefined) return truncate(text, 80);
  }
  return "Untitled session";
}

function uniqueRelatedSessionName(sourceTitle: string, kind: RelatedSessionKind, existingNames: readonly string[]): string {
  const baseName = stripRelatedSessionSuffix(sourceTitle) || "Untitled session";
  const label = kind === "fork" ? "Fork" : "Copy";
  const usedNames = new Set(existingNames.map(normalizedName).filter(isDefined));
  for (let counter = 1; ; counter += 1) {
    const candidate = `${baseName} — ${label} ${String(counter)}`;
    if (!usedNames.has(candidate)) return candidate;
  }
}

function stripRelatedSessionSuffix(name: string): string {
  return name.replace(/\s+(?:—|-)\s+(?:Fork|Copy|Clone)\s+\d+$/u, "").trim();
}

function extractUserMessageText(message: unknown): string | undefined {
  if (!isRecord(message) || message["role"] !== "user") return undefined;
  const content = message["content"];
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content.map((part) => {
    if (!isRecord(part) || part["type"] !== "text") return "";
    return typeof part["text"] === "string" ? part["text"] : "";
  }).join("");
}

/** How a forwarded command's row settles: on `command.settled` (an extension command the daemon can name), on the session going idle, or at once. */
type ForwardedCommandAnswer = "settlesLater" | "deferred" | "done";

const FORWARDED_COMMAND_ANSWER: Readonly<Record<ForwardedCommandAnswer, Extract<ClientCommandResult, { type: "done" }>>> = {
  settlesLater: { type: "done", settlesLater: true },
  deferred: { type: "done", deferred: true },
  done: { type: "done" },
};

function forwardedCommandAnswer(facts: { extension: boolean; identified: boolean; busy: boolean }): ForwardedCommandAnswer {
  if (facts.extension && facts.identified) return "settlesLater";
  return facts.busy ? "deferred" : "done";
}

function normalizedName(name: string | undefined): string | undefined {
  const trimmed = name?.replace(/\s+/g, " ").trim();
  return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function trustDecisionLabel(decision: boolean | null): string {
  if (decision === null) return "none";
  return decision ? "trusted" : "untrusted";
}

/**
 * `/export [path]`'s path, read as pi reads it (interactive-mode `getPathCommandArgument`): the first word after the
 * name, or a quoted path; undefined for none, or an unclosed quote.
 */
function exportPathArgument(text: string): string | undefined {
  const argument = text.trim().replace(/^\/\S*/u, "").trimStart();
  const quote = argument[0];
  if (quote === "\"" || quote === "'") {
    const closing = argument.indexOf(quote, 1);
    return closing <= 1 ? undefined : argument.slice(1, closing);
  }
  const word = argument.split(/\s/u)[0] ?? "";
  return word === "" ? undefined : word;
}

/**
 * Write the session as pi's `/export` does: JSONL for a path ending in `.jsonl`, HTML otherwise, under pi's default
 * name when there is no path. The SDK resolves a relative path against the process's folder, which in the daemon is
 * not the session's, so the path is made absolute against the session's folder first.
 */
async function exportSession(runtime: CommandRuntime, path: string | undefined): Promise<ClientCommandResult> {
  const session = runtime.session;
  const target = path === undefined ? undefined : resolve(runtime.cwd, expandHomePath(path));
  const htmlTarget = target ?? (session.sessionFile === undefined ? undefined : join(runtime.cwd, `pi-session-${basename(session.sessionFile, ".jsonl")}.html`));
  try {
    const file = target?.endsWith(".jsonl") === true ? session.exportToJsonl(target) : await session.exportToHtml(htmlTarget);
    return { type: "done", message: `Session exported to: ${file}` };
  } catch (error: unknown) {
    return { type: "unsupported", message: `Failed to export session: ${errorMessage(error)}` };
  }
}

function forkActiveUnsupported(command: "fork" | "clone"): ClientCommandResult {
  return { type: "unsupported", message: `Cannot ${command} while the session is active. Stop current activity before ${command === "fork" ? "forking" : "cloning"}.` };
}

function treeUnavailableUnsupported(): ClientCommandResult {
  return { type: "unsupported", message: "Session tree navigation is not available with this Pi runtime." };
}

function treeNavigationActiveUnsupported(): ClientCommandResult {
  return { type: "unsupported", message: "Cannot run commands while session tree navigation is active. Stop or finish the navigation first." };
}

function promptDraft(text: string | undefined): Partial<Pick<Extract<ClientCommandResult, { type: "done" }>, "promptDraft">> {
  return text === undefined ? {} : { promptDraft: text };
}

function formatSessionStats(session: CommandSession): string {
  const stats = session.getSessionStats();
  return [
    `Session: ${stats.sessionId}`,
    `Messages: ${String(stats.totalMessages)} (${String(stats.userMessages)} user, ${String(stats.assistantMessages)} assistant)`,
    `Tool calls: ${String(stats.toolCalls)}`,
    `Tokens: ↑${String(stats.tokens.input)} ↓${String(stats.tokens.output)} total ${String(stats.tokens.total)}`,
    `Cost: $${stats.cost.toFixed(4)}`,
  ].join("\n");
}

function formatCompactionResult(result: { summary: string; tokensBefore: number }): string {
  return [
    "Compaction complete.",
    `Tokens before: ${String(result.tokensBefore)}`,
    "",
    result.summary,
  ].join("\n");
}

function truncate(text: string, maxLength: number): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  return singleLine.length <= maxLength ? singleLine : `${singleLine.slice(0, maxLength - 1)}…`;
}
