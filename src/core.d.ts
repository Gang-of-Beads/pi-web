/** Browser-only client for an application that owns its page, routes and interaction. */
import type { CommandOption, FoldedMarkdownSection, ModelChoiceScope, PiWebConfigValues, PiWebSharedThemeConfig, PromptAttachment, SessionModel, SessionModelCatalogEntry, SessionStatus, SessionTreeNavigateResult, SessionTreeNode, SessionTreeSummaryChoice, SessionUnreadSummary, SlashCommand, WorkspaceTrustResponse } from "./shared/apiTypes.js";
export type { ModelChoiceScope } from "./shared/apiTypes.js";
import type { FleetMachinesSnapshot, FleetOpenResult, FleetSession, FleetSessionsSnapshot, ProjectFolderListing, ProjectFolderListingRequest, TerminalCommandRunStatus, WorkspaceProviderMetadata, WorkspaceRemovalPresentation } from "./shared/pluginApiTypes.js";
export type { FleetCoverage, FleetMachine, FleetMachinesSnapshot, FleetOpenResult, FleetReachability, FleetSession, FleetSessionsSnapshot, WorkspaceProviderMetadata, WorkspaceRemovalPresentation } from "./shared/pluginApiTypes.js";

/**
 * Start one client in this page. PI WEB is served at the document base on this origin.
 * The client never mounts a view or changes the address. Dispose it before creating another.
 */
export declare function createPiWebClient(): PiWebClient;

export interface PiWebClient {
  /** Initial machine and project reads have settled, or the client has closed. Check loaded state and notices, not array length. */
  readonly ready: Promise<void>;
  readonly fleet: Fleet;
  readonly sessions: Sessions;
  readonly settings: Settings;
  readonly place: Place;
  readonly projects: Projects;
  readonly conversation: Conversation;
  readonly notices: Notices;
  /** Release browser resources and end visits. Does not stop work running on a machine. */
  dispose(): void;
}

/** Read the current snapshot after subscribing. A session subscription keeps its machine's list live. */
export interface Fleet {
  machines(): FleetMachinesSnapshot;
  onDidChangeMachines(listener: (snapshot: FleetMachinesSnapshot) => void): () => void;
  sessions(machineId: string): FleetSessionsSnapshot;
  onDidChangeSessions(machineId: string, listener: (snapshot: FleetSessionsSnapshot) => void): () => void;
  refreshSessions(machineId: string): Promise<void>;
  /** Resolve the target on that machine. A superseded open never redirects a newer visit. */
  openSession(target: { readonly machineId: string; readonly sessionId: string }): Promise<FleetOpenResult>;
}

/** Actions require a live board row or open visit with the same machine, session and working directory. */
export type SessionTarget = Pick<FleetSession, "machineId" | "sessionId" | "cwd">;

export interface SessionMarks {
  readonly machineId: string;
  /** No snapshot is unknown, not an empty set. */
  readonly unread?: {
    readonly status: "loading" | "fresh" | "stale";
    readonly catalogId: string;
    readonly catalogRevision: number;
    readonly sessions: readonly Readonly<SessionUnreadSummary>[];
  };
  readonly pins?: {
    readonly fresh: boolean;
    readonly global: readonly string[];
    /** Absent when this machine does not keep pins per project. */
    readonly projects?: readonly { readonly projectId: string; readonly sessionIds: readonly string[] }[];
    readonly pinnedProjects?: readonly string[];
  };
}

export type ChangeFailure =
  | { readonly kind: "unavailable" | "unsupported" | "left" }
  | { readonly kind: "refused" | "unconfirmed"; readonly reason: string };

export type SessionChange = { readonly kind: "done" } | ChangeFailure;
export type ChangeResult<T> = { readonly kind: "done"; readonly value: T } | ChangeFailure;
export type SessionCopy = ChangeFailure | { readonly kind: "cancelled" } | { readonly kind: "done"; readonly sessionId: string };

export interface Sessions {
  marks(machineId: string): SessionMarks;
  onDidChangeMarks(machineId: string, listener: (marks: SessionMarks) => void): () => void;
  refreshMarks(machineId: string): Promise<void>;
  /** The application decides when the reader actually saw a conversation. */
  markRead(target: SessionTarget): Promise<SessionChange>;
  /** Omit projectId for machine-wide pins. This never falls back from a project pin to a global pin. */
  setPinned(target: SessionTarget, pinned: boolean, projectId?: string): Promise<SessionChange>;
  rename(target: SessionTarget, name: string): Promise<SessionChange>;
  archive(target: SessionTarget): Promise<SessionChange>;
  restore(target: SessionTarget): Promise<SessionChange>;
  /** Permanent. Ask the reader before calling; Core supplies no confirmation or undo UI. */
  deleteArchived(target: SessionTarget): Promise<SessionChange>;
  /** Make a new session without changing the current selection. */
  continueInNewSession(target: SessionTarget): Promise<SessionCopy>;
  continueInFolder(target: SessionTarget, cwd: string): Promise<SessionCopy>;
}

/** The gateway and a machine, including the local machine, have different settings scopes. */
export type SettingsTarget = "gateway" | { readonly machineId: string };

/** Private server settings are never read or written by this interface. */
export type SettingsValues = Omit<PiWebConfigValues, "plugins"> & {
  plugins?: Record<string, { enabled?: boolean; settings?: Record<string, unknown>; models?: string[]; serverSettings?: never; [key: string]: unknown }>;
};

export interface SettingsSnapshot {
  readonly target: SettingsTarget;
  readonly config: Readonly<SettingsValues>;
  readonly effectiveConfig: Readonly<SettingsValues>;
  readonly exists: boolean;
  readonly writable: boolean;
  /** Save once against this snapshot. A successful save returns the new snapshot. */
  save(patch: Omit<SettingsValues, "theme" | "extensionDialogsTimeoutMs">): Promise<ChangeResult<SettingsSnapshot>>;
}

export interface Settings {
  read(target: SettingsTarget): Promise<ChangeResult<SettingsSnapshot>>;
  /** Applies to this gateway. Null stops sharing the theme across browsers. */
  shareTheme(theme: PiWebSharedThemeConfig | null): Promise<ChangeResult<SettingsSnapshot>>;
}

export interface Workspace {
  readonly id: string;
  readonly projectId: string;
  readonly path: string;
  readonly label: string;
  readonly isMain: boolean;
  readonly provider?: WorkspaceProviderMetadata;
  readonly removal?: WorkspaceRemovalPresentation;
  /** True when the workspace's folder is gone: sessions and terminals can
   * never start inside it, so the row renders inert with its badge. */
  readonly cwdMissing?: boolean;
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

/** A move of the project folder, not a change of display label. A preview is good for one submission. */
export interface ProjectMove {
  readonly parentPath: string;
  readonly folderName: string;
  readonly proposedName: string;
  readonly blockers: readonly { readonly label: string; readonly clears: boolean }[];
  readonly renaming: boolean;
  readonly nameProblem?: string;
  commit(): Promise<ChangeResult<Project>>;
}

export interface RemovalRun {
  readonly id: string;
  readonly machineId: string;
  readonly projectId: string;
  readonly workspaceId: string;
  readonly terminalId: string;
  readonly status: TerminalCommandRunStatus;
  readonly exitCode?: number;
}

/** Use project and workspace objects from the current place snapshot, not reconstructed ids. */
export interface Projects {
  browse(machineId: string, folder: ProjectFolderListingRequest): Promise<ChangeResult<ProjectFolderListing>>;
  add(machineId: string, path: string, mode: "existing" | "create"): Promise<ChangeResult<Project>>;
  /** Remove from the list without deleting the folder. */
  close(project: Project): Promise<ChangeResult<void>>;
  reorder(projects: readonly Project[]): Promise<ChangeResult<void>>;
  previewMove(project: Project, name: string): Promise<ChangeResult<ProjectMove>>;
  setPinned(project: Project, pinned: boolean): Promise<ChangeResult<void>>;
  trust(workspace: Workspace): Promise<ChangeResult<Readonly<WorkspaceTrustResponse>>>;
  setTrust(workspace: Workspace, trusted: boolean): Promise<ChangeResult<Readonly<WorkspaceTrustResponse>>>;
  /** Show removal.confirmation first. A run may still be queued. */
  removeWorkspace(workspace: Workspace): Promise<ChangeResult<RemovalRun>>;
  removals(project: Project): Promise<ChangeResult<readonly RemovalRun[]>>;
  refreshWorkspaces(project: Project): Promise<ChangeResult<void>>;
}

/**
 * Where the page is. A listing that has not answered is `undefined`, never an empty list: nothing
 * is known of it yet. Frozen, and replaced by a new object on every change.
 */
export interface PlaceSnapshot {
  readonly machineId: string;
  /** The machine's projects. */
  readonly projects: readonly Project[] | undefined;
  readonly projectId: string | undefined;
  /** The chosen project's folders; `undefined` too while no project is chosen. */
  readonly workspaces: readonly Workspace[] | undefined;
  readonly workspaceId: string | undefined;
}

/**
 * The one place the page is at, and the moves between places. Every machine and its sessions are
 * read from the client's `fleet`; `fleet.openSession` moves the place to the session's machine,
 * project and folder by itself. A move to where the place already is changes nothing and answers
 * true. Any other move leaves the conversation that was open and opens none, and answers false
 * when its target is not in the listing in hand or another move took over: nothing was decided by
 * it.
 */
export interface Place {
  read(): PlaceSnapshot;
  onDidChange(listener: (place: PlaceSnapshot) => void): () => void;
  /** Move to a machine of the machine list; its projects are read. */
  openMachine(machineId: string): Promise<boolean>;
  /** Move to a project of `projects`, and to the folder of it the reader used last. The project already open stays as it is, with its folder. */
  openProject(projectId: string): Promise<boolean>;
  /** Move to a folder of `workspaces`. */
  openWorkspace(workspaceId: string): Promise<boolean>;
}

/**
 * One part of a row. May gain members: for a `type` you do not know, draw the part's `text` when it
 * has one, and nothing otherwise. The members named only by their `type` carry fields this contract
 * does not describe yet, and any part may carry members it does not name, which may change: do not
 * read them.
 */
export type ConversationPart =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "thinking"; readonly text: string }
  | {
    readonly type: "toolExecution";
    readonly toolCallId?: string;
    readonly toolName: string;
    /** One line naming the call, as PI WEB's own frontend titles it. */
    readonly summary: string;
    readonly status: "pending" | "running" | "success" | "error";
    readonly args?: unknown;
    readonly resultText?: string;
    readonly details?: unknown;
  }
  | {
    /** An extension's custom message or entry. */
    readonly type: "custom";
    readonly tag: string;
    readonly kind: "message" | "entry";
    readonly payload: unknown;
    /** A message's content, pi's default when nothing draws it. */
    readonly text?: string;
    /** The lines the extension's own pi renderer draws, when the machine has them. */
    readonly drawn?: readonly string[];
  }
  /** Base64 when loaded inline. Deferred history images have no data in this version. */
  | { readonly type: "image"; readonly mimeType: string; readonly data?: string }
  | { readonly type: "skillInvocation" | "skillRead" | "toolCall" | "toolResult" | "extensionNotice" | "empty" };

/** One row of a conversation. It may carry members this contract does not name, which may change: do not read them. */
export interface ConversationRow {
  readonly role: "user" | "assistant" | "tool" | "system" | "bash" | "skill";
  readonly parts: readonly ConversationPart[];
  readonly meta?: {
    readonly timestamp?: string;
    /**
     * On a message this browser wrote, where it stands: `sending` and `takingBack` are this
     * device's until the machine answers; `received`, `queued` and `delivered` are the machine's.
     * `clientMessageId` names it to `takeBack`.
     */
    readonly delivery?: {
      readonly clientMessageId: string;
      readonly state: "sending" | "takingBack" | "received" | "queued" | "delivered";
      readonly kind?: "steer" | "followUp";
    };
  };
}

/**
 * A question one of the session's extensions waits on. An application that draws one itself answers `confirm` with true or
 * false, `select` with one of `options`, and `input` and `editor` with a string. A `custom` one is
 * a screen the extension draws or a card it declared. This client does not render it. May gain kinds: offer cancellation for any you cannot draw.
 */
export interface ConversationDialog {
  readonly dialogId: string;
  readonly kind: "confirm" | "select" | "input" | "editor" | "custom";
  readonly title: string;
  readonly message?: string;
  readonly options?: readonly string[];
  readonly placeholder?: string;
  /** The text an `editor` question opens with. */
  readonly prefill?: string;
}

/**
 * A conversation as the page holds it now. Frozen, and replaced by a new object on every change;
 * a row that did not change is the same object as before, so a frontend may key its drawing by it.
 * Members this contract does not name may be present and may change: do not read them.
 */
export interface ConversationSnapshot {
  readonly machineId: string;
  readonly sessionId: string;
  readonly cwd: string;
  /** The project and folder that hold it, when the place's folder does. */
  readonly projectId: string | undefined;
  readonly workspaceId: string | undefined;
  /** A new conversation the machine has not created yet: `sessionId` is this page's own until it has, and what the reader writes meanwhile waits and is sent then. */
  readonly pending: boolean;
  readonly archived: boolean;
  /** The transcript is being read for the first time: `messages` says nothing yet. */
  readonly opening: boolean;
  /** Why the transcript could not be read, in the machine's words. `messages` says nothing then: an empty list is not an empty conversation. */
  readonly transcriptFailed: string | undefined;
  /** The rows in hand, oldest first. */
  readonly messages: readonly ConversationRow[];
  /**
   * The window in hand, counted in the machine's entries and not in rows (several entries may draw
   * as one row): entries `start` to `end` of `total`. Earlier ones exist while `start > 0`, newer
   * ones while `end < total`.
   */
  readonly start: number;
  readonly end: number;
  readonly total: number;
  /** The machine's word on the session; `undefined` until it has been read, which is not "idle". */
  readonly status: ConversationStatus | undefined;
  /** Why `status` could not be read, when it could not. */
  readonly statusReadFailed: string | undefined;
  /** Built-in command receipts for this machine and session, separate from the transcript. */
  readonly commandReceipts: readonly CommandReceipt[];
  /** The first question waiting for a command answer. Read again after answering. */
  readonly commandChoice: CommandChoice | undefined;
  /** The questions its extensions wait on. */
  readonly pendingDialogs: readonly ConversationDialog[];
}

/** The machine's current choice and session totals. Context estimates can be unknown even when totals are known. */
export interface ConversationStatus {
  readonly isStreaming: boolean;
  readonly isCompacting: boolean;
  readonly model?: Readonly<SessionModel>;
  readonly thinkingLevel?: string;
  readonly tokens: Readonly<SessionStatus["tokens"]>;
  readonly cost: number;
  readonly contextUsage?: Readonly<NonNullable<SessionStatus["contextUsage"]>>;
}

export type ConversationModel = Readonly<SessionModelCatalogEntry>;

/** Only an answered listing can mean there are no choices. */
export type ChoiceList<T> =
  | { readonly kind: "answered"; readonly value: readonly T[] }
  | { readonly kind: "unavailable" | "unsupported" | "left" }
  | { readonly kind: "failed"; readonly reason: string };

export type ModelChoices<T> = ChoiceList<T>;

/** A receipt belongs to this browser page. Pending, accepted and running are not success. */
export interface CommandReceipt {
  readonly id: string;
  readonly text: string;
  readonly issuedAt: number;
  readonly state: "pending" | "accepted" | "running" | "ok" | "failed";
  readonly resultText?: string;
  readonly resultFormat?: "markdown";
  readonly resultFolded?: { readonly sections: readonly Readonly<FoldedMarkdownSection>[]; readonly footer?: string };
  readonly settledAt?: number;
}

export interface CommandChoice {
  readonly requestId: string;
  readonly title: string;
  readonly options: readonly Readonly<CommandOption>[];
}

export type CommandAnswer =
  | { readonly kind: "answered" | "left" | "gone" | "invalidOption" }
  | { readonly kind: "refused" | "unconfirmed"; readonly reason: string };

/** The particular tree opened by /tree. Mutations require this tree and this visit to still be current. */
export interface ConversationTree {
  readonly nodes: readonly Readonly<SessionTreeNode>[];
  readonly activeLeafId: string | null;
  readonly activePathIds: readonly string[];
  readonly defaultSelectionId?: string;
  navigate(targetId: string, summary: SessionTreeSummaryChoice): Promise<Readonly<SessionTreeNavigateResult>>;
  fork(entryId: string): Promise<{ readonly cancelled: true } | { readonly cancelled: false; readonly sessionId: string }>;
  /** False if the tree has already closed or the visit ended. */
  abort(): Promise<boolean>;
  close(): void;
}

/** Applied means the session answered, not proof a preference was saved. Never automatically replay an unconfirmed change. */
export type ModelChoiceResult =
  | { readonly kind: "applied" | "unavailable" | "unsupported" | "invalidScope" | "left" }
  | { readonly kind: "unconfirmed"; readonly reason: string };

/** Base64 without a data URL prefix. An image needs a supported image MIME type. */
export type ConversationAttachment = Readonly<PromptAttachment>;

export interface ConversationMessage {
  readonly text: string;
  readonly behavior?: "steer" | "followUp";
  /** Only an explicit folder delivery authorizes writing files to the target workspace. */
  readonly files?: {
    readonly delivery: "inline" | "folder";
    readonly attachments: readonly ConversationAttachment[];
  };
}

/**
 * `written`: this browser stored the message, and delivery follows by itself, across a reload too.
 * `left`: the visit had ended. `notStored`: this browser could not store it, so nothing will be
 * sent. `pageCommand`: the words are one of pi's commands that a page answers, not the session
 * (`/model`, `/scoped-models`, `/thinking`, `/login`, `/logout`, `/settings`, `/hotkeys`,
 * `/resume`, `/copy`); nothing was written, and the machine would only have refused it. `command`
 * is its name without the slash, `argument` what followed it. Answer it in the application. May
 * gain members: treat a kind you do not know as not written.
 */
export type ConversationSendResult =
  | { readonly kind: "written"; readonly clientMessageId: string }
  | { readonly kind: "empty" | "left" | "notStored" }
  | { readonly kind: "invalidFiles"; readonly reason: string }
  | { readonly kind: "pageCommand"; readonly command: string; readonly argument: string };

/**
 * `withdrawnHere`: the machine had not confirmed the message; its words come back at once, and the
 * machine is told to drop it. `sentToMachine`: the machine holds it and was asked; the row reads
 * `takingBack` until it answers, and the words come back when it has. Either way the words arrive
 * through `onDidReceiveWords`, and a message the agent took first stays in the transcript.
 * `notWritten`: this browser could not store the request, so nothing was asked. `left`: the visit
 * had ended.
 */
export type ConversationTakeBackResult = "withdrawnHere" | "sentToMachine" | "notWritten" | "left";

/**
 * One visit to a conversation: from the moment the application opened it until the reader left it. Coming
 * back to the same conversation is another visit, with another object. After a visit ended its
 * `snapshot()` is `undefined` and its calls do nothing, so work that outlasts the visit cannot act
 * on the conversation that replaced it.
 */
export interface ConversationVisit {
  snapshot(): ConversationSnapshot | undefined;
  listCommands(): Promise<ChoiceList<Readonly<SlashCommand>>>;
  answerCommand(requestId: string, value: string): Promise<CommandAnswer>;
  cancelCommand(requestId: string): "cancelled" | "gone" | "left";
  /** Read on conversation changes. Absent unless a command opened a tree. */
  tree(): ConversationTree | undefined;
  /** The machine's full catalog, including each model's enabled state. */
  modelCatalog(): Promise<ModelChoices<ConversationModel>>;
  /** Ask again when the model changes. The machine owns the level names. */
  thinkingLevels(): Promise<ModelChoices<string>>;
  /** Choose for this session only or also ask pi to remember the default for new sessions. */
  setModel(provider: string, modelId: string, scope: ModelChoiceScope): Promise<ModelChoiceResult>;
  /** A remembered level is a preference for the current model, not for every model. */
  setThinkingLevel(level: string, scope: ModelChoiceScope): Promise<ModelChoiceResult>;
  /**
   * Write a message as the reader. While a turn runs, `steer` (the default) reaches the agent
   * between its steps and `followUp` waits for the turn to end. With no turn running `behavior`
   * says nothing: the message starts a turn, or waits for a compaction that is running. Files
   * make this a message, not a page command. Without files, a line
   * that starts with `/` or `!` is a command, as in PI WEB's own composer; one of the commands a
   * page answers itself is not sent and answers `pageCommand`.
   */
  send(message: ConversationMessage): Promise<ConversationSendResult>;
  /** Take back a message this browser wrote that the agent has not taken yet (`meta.delivery`). */
  takeBack(clientMessageId: string): Promise<ConversationTakeBackResult>;
  /** Stop the running turn. Messages still queued come back through `onDidReceiveWords`. */
  stop(): Promise<void>;
  /** Read the rows before `start`, the rows after `end`, or the newest rows. */
  earlier(): Promise<void>;
  newer(): Promise<void>;
  newest(): Promise<void>;
  /** Answer a question the frontend drew itself (ConversationDialog). The machine checks the answer against the question. */
  answerDialog(dialogId: string, answer: boolean | string): Promise<void>;
  /** Close a question unanswered, as the reader's Cancel does. */
  cancelDialog(dialogId: string): Promise<void>;
  /** The session's draft as this browser keeps it; see ConversationDraft. */
  readonly draft: ConversationDraft;
}

/**
 * The visit's text draft in this browser. Writing a message does not clear the draft:
 * the application can clear it once `send` answers `written`. Returned words with no
 * listener go back to the saved draft for their own session.
 */
export interface ConversationDraft {
  /** The draft now; empty when there is none, and once the visit is over. */
  read(): string;
  /** Replace the draft. `left`: the visit is over and nothing was written. `notStored`: this browser could not keep it. */
  write(text: string): ConversationDraftWrite;
  /** Claim held files once for the application. Does not send them or clear the text. */
  takeAttachments(): Promise<
    | { readonly kind: "taken"; readonly attachments: readonly ConversationAttachment[] }
    | { readonly kind: "unreadable" | "left" }
  >;
  /** Called after another hand than this `write` changed the draft: a page or a plugin wrote it, it was sent, words came back. It may also be called with the draft unchanged: read it again. Returns the unsubscribe. */
  onDidChange(listener: () => void): () => void;
}

/** What became of writing a draft. May gain members: treat an unknown value as not written. */
export type ConversationDraftWrite = "written" | "left" | "notStored";

/**
 * Words for the place the reader writes in. `returned`: the reader's own words came back (a
 * message taken back or refused, a queue Stop returned) and belong where they can be edited and
 * sent again. `insert`: a card or an extension offers text at the cursor. `replace`: an extension
 * sets the whole text. `machineId` and `sessionId` name the conversation they belong to, which
 * need not be the one on screen any more.
 */
export interface ConversationWords {
  readonly machineId: string;
  readonly sessionId: string;
  readonly reason: "returned" | "insert" | "replace";
  readonly text: string;
  /** Files returned with a message, when the browser still has them. */
  readonly attachments?: readonly ConversationAttachment[];
  readonly shortfall?: { readonly missing: number; readonly unreadable?: number; readonly unknown: boolean };
}

/** The conversation open at the place the page is at. */
export interface Conversation {
  /** The visit to the conversation on screen, or `undefined` while none is open. Read it again after every change. */
  current(): ConversationVisit | undefined;
  /** Called after another conversation came on screen, the one on screen was left, or anything its snapshot reports changed. */
  onDidChange(listener: () => void): () => void;
  /** Start a new conversation in the folder the place is at and open it. `noFolder`: the place has no folder. `folderMissing`: the folder is gone from the machine's disk. */
  start(): "started" | "noFolder" | "folderMissing";
  /** Leave the conversation on screen without opening another. */
  close(): void;
  /**
   * A listener owns placing returned text and attachments in the correct session. Without one,
   * they go to that session's draft. Text offered by a pi extension goes to the current draft
   * when it is followed, and is otherwise ignored.
   */
  onDidReceiveWords(listener: (words: ConversationWords) => void): () => void;
}

export interface Notice {
  readonly text: string;
  readonly tone: "error" | "info";
}

export interface Notices {
  /** The notice to show now, or `undefined`. */
  read(): Notice | undefined;
  onDidChange(listener: (notice: Notice | undefined) => void): () => void;
  /** The reader has seen it. */
  dismiss(): void;
}
