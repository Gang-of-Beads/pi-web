import type { CSSResultGroup, TemplateResult } from "lit";
import type { PiWebUpdateModes, FileSuggestion, ProjectFolderListing, ProjectFolderListingRequest, ForegroundToken, MessageRoleToken, PluginListModel, PluginReadFailure, LegacyThemeToken, SemanticSurfaceToken, ShapeTypographyToken, TerminalCommandRun, TerminalInfo, DeleteWorkspaceFileResponse, FileContentResponse, FileTreeResponse, JsonValue, MachineKind, MoveWorkspaceFileOptions, MoveWorkspaceFileResponse, PiWebStatusResponse, TerminalCommandRunHandle, WorkspaceProviderMetadata, WorkspaceRemovalPresentation, WorkspaceUploadBatchProgress, WorkspaceUploadCancelHandle, StagedFileRequest, StagedFileState, WriteWorkspaceFileOptions, WriteWorkspaceFileResponse, MachineConnectionInput, PluginFleet, PluginMachineFacts, PluginSessionFacts, ListContext, ListItemAction, ListItemContext, ListKind, ListSection } from "./shared/pluginApiTypes.js";
export type { ThemeToken } from "./shared/pluginApiTypes.js";
export type { PiWebUpdateState } from "./shared/pluginApiTypes.js";
import type { ComposerSendResult, PluginButton, PluginExpandableRow, PluginMessageField, PluginOutputView, PluginPanelComposer, PluginPanelSession, PluginToggle } from "./shared/pluginApiTypes.js";
export type { ComposerSendResult, FileSuggestion, ProjectFolderContents, ProjectFolderCrumb, ProjectFolderEntry, ProjectFolderListing, ProjectFolderListingRequest, ProjectFolderUnreadableCause, LegacyThemeToken, SemanticSurfaceToken, TerminalInfo, FileContentMediaType, FileContentResponse, FileTreeEntry, FileTreeResponse, FleetCoverage, FleetMachine, FleetMachineActionResult, FleetMachinesSnapshot, FleetOpenResult, FleetReachability, FleetSession, FleetSessionsSnapshot, JsonObject, JsonPrimitive, JsonValue, ListContext, ListItem, ListItemAction, ListItemContext, ListKind, ListSection, MachineAddedFact, MachineConnection, MachineConnectionInput, MachineKind, MachineReachabilityChangedFact, MachineRemovedFact, PiWebComponentStatus, PiWebDockerMode, PluginButton, PluginCommandRefusal, PluginExpandableRow, PluginFleet, PluginListAction, PluginListGroup, PluginListModel, PluginListRead, PluginListRow, PluginListRowToggle, PluginListRowChoice, PluginListChoiceOption, PluginListStatus, PluginListTone, PluginListWords, PluginMachineFacts, PluginMessageField, PluginOutputView, PluginPanelComposer, PluginPanelDraftWrite, PluginPanelSendResult, PluginPanelSession, PluginBusState, PluginSessionBus, PluginReadFailure, PluginRowExpansion, PluginSessionCommandNotice, PluginSessionCommandOutcome, PluginSessionCommandRequest, PluginSessionFacts, PluginToggle, PiWebInstallationInfo, PiWebInstallationKind, PiWebPackageManager, PiWebReleaseStatus, PiWebServiceComponent, PiWebServiceRestartState, PiWebStatusMessage, PiWebStatusResponse, PiWebStatusSeverity, PiWebUpdateMode, PiWebUpdateModes, PiWebVersionResponse, SessionCreatedFact, SessionFactScope, SessionRenamedFact, SessionReplacedFact, SessionRunAskedBy, SessionRunEndedFact, SessionRunOutcome, SessionRunStartedFact, TerminalCommandRun, TerminalCommandRunHandle, TerminalCommandRunStatus, WorkspaceProviderCapabilities, WorkspaceProviderMetadata, WorkspaceRemovalPresentation, WorkspaceFileUploadProgress, WorkspaceUploadBatchFileProgress, WorkspaceUploadBatchProgress, WorkspaceUploadCancelHandle, StagedFileInfo, StagedFileRequest, StagedFileStage, StagedFileStageKind, StagedFileState, WriteWorkspaceFileOptions, WriteWorkspaceFileResponse, DeleteWorkspaceFileResponse, MoveWorkspaceFileOptions, MoveWorkspaceFileResponse, } from "./shared/pluginApiTypes.js";
export { CORE_STATUS_FLAGS } from "./shared/machineStatus.js";
export { daemonRestartEnding, daemonRestartStops, pluginsWait, SERVICE_RESTART_NOTES } from "./shared/serviceRestart.js";
export { workspaceFileRefusalOf, type WorkspaceFileRefusal } from "./shared/apiTypes.js";
import type { ProjectTrustDefault } from "./shared/apiTypes.js";
export type PluginId = string;
export type LocalContributionId = string;
export type QualifiedContributionId = `${PluginId}:${LocalContributionId}`;
export type HtmlTemplateTag = (strings: TemplateStringsArray, ...values: unknown[]) => TemplateResult;
export type SvgTemplateTag = (strings: TemplateStringsArray, ...values: unknown[]) => TemplateResult;
export interface PiWebPlugin {
    apiVersion: 2;
    name: string;
    activate: (context: PluginActivationContext) => PluginActivationResult;
}
/** Host-owned frozen values supplied once during browser plugin activation. */
export interface PluginActivationContext {
    readonly apiVersion: 2;
    /** Stable package/source identity, including on federated machines. */
    readonly pluginId: PluginId;
    /** Host-unique identity for qualified contribution references in this runtime. */
    readonly runtimePluginId: PluginId;
    readonly html: HtmlTemplateTag;
    readonly svg: SvgTemplateTag;
    /** Subscribe to a host fact; the returned function unsubscribes. Absent on hosts older than this contract. */
    readonly on?: <K extends PluginLifecycleEventKind>(kind: K, listener: PluginLifecycleListener<K>) => () => void;
    /** Session facts (`sessions.onDidCreate`, ...); see PluginSessionFacts. Absent on older hosts. */
    readonly sessions?: PluginSessionFacts;
    /** Machine facts (`machines.onDidAdd`, ...); see PluginMachineFacts. Absent on older hosts. */
    readonly machines?: PluginMachineFacts;
    /** Every configured machine, its session board and the host's navigation to a session on it. Absent on older hosts. */
    readonly fleet?: PluginFleet;
    /** This plugin's own configuration block, or undefined when unconfigured. */
    readonly settings?: PluginSettings | undefined;
    /** Call one of this host's JSON endpoints; the host owns path resolution. */
    readonly fetchJson?: (path: string, init?: {
        method?: string;
        body?: unknown;
    }) => Promise<unknown>;
    /**
     * Call one of this plugin's own declared daemon operations. The plugin names
     * the operation; the host builds the path, so a plugin never spells out a
     * URL and cannot drift from where the host actually serves it.
     */
    readonly callOperation?: (operation: string, input?: unknown) => Promise<unknown>;
    /**
     * The PI WEB status of the machine this registration belongs to (its components and their
     * versions, the release check, the update commands), read once for the page and every plugin. Absent on hosts older than this contract; read
     * `api/pi-web/status` through `fetchJson` there, which answers for the machine serving the page.
     */
    readonly readPiWebStatus?: (options?: {
        readonly fresh?: boolean;
    }) => Promise<unknown>;
    /**
     * Turn the background update of the machine this registration belongs to on or off (its
     * `autoUpdate` config, which a saved `updates.piWeb` overrides: the Updates page of a machine
     * older than the modes uses it). Rejects when the machine could not save it. Absent on hosts older than
     * the background update.
     */
    readonly savePiWebAutoUpdate?: (enabled: boolean) => Promise<void>;
    /**
     * Save how new versions reach the machine this registration belongs to: Quiet, Ask or Auto for PI
     * WEB and for its extensions (its `updates` config). Rejects when the machine could not save them.
     * Absent on hosts older than the modes.
     */
    readonly savePiWebUpdateModes?: (modes: Partial<PiWebUpdateModes>) => Promise<void>;
    /** Start this machine's PI WEB update, which the machine follows to its end. Rejects when it could not start or one is already under way. Absent on hosts older than the tracked update. */
    readonly applyPiWebUpdate?: () => Promise<void>;
    /** Show one of the app's pages by its qualified id (a plugin's global or workspace page), as Go to does. Absent on older hosts. */
    readonly openPage?: (pageId: QualifiedContributionId) => void;
    /**
     * Whether the application offers this kind of contribution. The default application presents
     * every kind except the legacy navSections and workspaceLabels. Ask when drawing, not just at
     * activation. Absent on older hosts: those present every kind they know.
     */
    readonly presents?: (kind: PluginContributionKind) => boolean;
    /** The look of the page: the themes on offer, the reader's choice and what is painted; see PluginAppearance. Absent on a host from before it. */
    readonly appearance?: PluginAppearance;
    /**
     * Host utilities a plugin surface needs but must not reimplement: the same
     * clipboard fallback chain, the same words for a failure, the same
     * interactive-surface styles every built-in surface carries, and the same
     * breakpoints.
     */
    readonly ui?: PluginHostUi;
}
/**
 * Host facts a plugin can subscribe to with `on`, delivered as the session and machine facts are
 * (read-only, a throwing listener is logged, nothing replayed). `session-activity-settled` fires for the
 * selected session when its turn ends, and when the last of its background runs ends while no
 * turn runs: work that may have changed what a panel shows is over. `session-selected` and
 * `session-left` name sessions by their real id: a new session still starting is announced as
 * selected once it has one, while leaving the previous session is announced at once.
 * `connection-changed` is the selected machine's announcements socket opening or going away, for
 * the machine it names. `page-shown` and `page-hidden` reach only the plugin whose page it is, once
 * per change of `host.shown()`, for the page, machine and, for a workspace page, workspace they name.
 */
export type PluginLifecycleEvent = {
    kind: "session-selected";
    sessionId: string;
    machineId: string | undefined;
} | {
    kind: "page-shown";
    pageId: QualifiedContributionId;
    machineId: string;
    workspaceId?: string;
} | {
    kind: "page-hidden";
    pageId: QualifiedContributionId;
    machineId: string;
    workspaceId?: string;
} | {
    kind: "session-left";
    sessionId: string;
    machineId: string;
} | {
    kind: "connection-changed";
    machineId: string;
    connected: boolean;
} | {
    kind: "theme-applied";
    themeId: string;
} | {
    kind: "session-activity-settled";
    sessionId: string;
    machineId: string;
} | {
    kind: "settings-changed";
    settings: PluginSettings;
};
/**
 * A plugin's own namespaced configuration block, delivered opaquely. Absent
 * means unconfigured, which a plugin must not read as "configured empty".
 */
export type PluginSettings = Readonly<Record<string, unknown>>;
/** One view of a shell. Detach releases only this reader. False means the input was not sent. */
export interface TerminalAttachment {
    input(data: string): boolean;
    resize(size: {
        cols: number;
        rows: number;
    }): boolean;
    detach(): void;
}
export interface WorkspaceTerminalSessions {
    /** A live stream of the terminal protocol's JSON frames, without exposing the socket. */
    attach?(terminalId: string, reader: {
        ready(): void;
        message(data: string): void;
        closed(): void;
    }, initialSize?: {
        cols: number;
        rows: number;
    }): TerminalAttachment;
    list(): Promise<TerminalInfo[]>;
    start(options?: {
        name?: string;
        cols?: number;
        rows?: number;
    }): Promise<TerminalInfo>;
    close(terminalId: string): Promise<void>;
    closeAll(): Promise<void>;
    continue(terminalId: string): Promise<TerminalInfo>;
    /** Give a shell a new name; the daemon keeps it, so every page that lists the shell reads it (R12). */
    rename(terminalId: string, name: string): Promise<TerminalInfo>;
    connect(terminalId: string, initialSize?: {
        cols: number;
        rows: number;
    }): WebSocket;
    listCommandRuns(): Promise<TerminalCommandRun[]>;
    cancelCommandRun(runId: string): Promise<TerminalCommandRun>;
}
/**
 * The machine's own terminals, in its home folder: sessions without command runs, whose records stay
 * project-scoped.
 */
export type MachineTerminalSessions = Omit<WorkspaceTerminalSessions, "listCommandRuns" | "cancelCommandRun">;
export interface PluginHostUi {
    readonly copyText: (text: string) => Promise<boolean>;
    readonly describeError: (error: unknown) => string;
    /** Adopt literal css groups into a plugin shadow root through the host's own mechanism. */
    readonly adoptSheets?: (root: ShadowRoot, groups: CSSResultGroup[]) => void;
    readonly surfaceStyles: CSSResultGroup;
    /** The list chrome every built-in list carries, so a contributed list matches them. */
    readonly listStyles: CSSResultGroup;
    /** The chevron the built-in lists and the chrome use for "this section opens",
     *  so a contributed list does not spell the same verb with a text arrow. */
    readonly renderDisclosureIcon?: (collapsed: boolean) => TemplateResult;
    /** The close mark the built-in dialogs draw, so a contributed dialog does not
     *  type the character and ship a different ink size beside them. */
    readonly renderCloseIcon?: () => TemplateResult;
    /** The ⋯ menu's sheet: its toggle, the floating panel, the subject line naming what it acts on and
     *  the scrim a tap elsewhere dismisses it through, so a contributed menu is the built-in one. */
    readonly actionMenuStyles?: CSSResultGroup;
    /** The inline style that stands a ⋯ menu's panel beside its trigger and inside the viewport. */
    readonly placeActionMenu?: (trigger: HTMLElement) => string;
    /** The workspace-panel body baseline (toolbar, list, viewer, empty states),
     *  so a contributed panel body matches the built-in panel instead of
     *  inventing its own chrome. Adopt per element instance in createRenderRoot:
     *  static styles freeze at module load, before the host is remembered. */
    readonly workspacePanelStyles: CSSResultGroup;
    readonly breakpoints: PluginBreakpoints;
    /** Sanitized markdown HTML, the same rendering the built-in surfaces trust. */
    readonly renderMarkdownHtml: (markdown: string) => string;
    /** The formatted-text stylesheet, so a plugin's rendered markdown matches
     *  the transcript's instead of becoming a second producer of it. */
    readonly textStyles: CSSResultGroup;
    /** Register a rendered modal layer for document-wide modality, focus, and
     *  isTop coordination with the app's own dialogs. */
    readonly registerModal: (registration: {
        element: HTMLElement;
        paintElement?: HTMLElement;
        focus?: () => void;
        onTopChange?: (isTop: boolean) => void;
    }) => {
        readonly isTop: boolean;
        focus(): boolean;
        unregister(): void;
    };
    /** Present a dialog over the app's modal layer: the host owns the shared
     *  surface, focus, Escape, backdrop, and the back gesture; the plugin owns
     *  only the content and its close callbacks. While another plugin's dialog is
     *  open, this one waits its turn; a dialog opened from your own open dialog
     *  stacks on it. `onClose` runs once however the dialog ends, also when the
     *  plugin is turned off before a waiting dialog was ever shown. */
    readonly showDialog: (dialog: PluginDialog) => PluginDialogHandle;
    /** Ask the reader to confirm on the app's own dialog (B40), never `window.confirm`.
     *  Resolves true only for the confirming key; Cancel, Escape, the backdrop,
     *  the back gesture and the plugin being turned off resolve false. It waits
     *  its turn like `showDialog`. Optional: an older host lacks it. */
    readonly confirm?: (request: PluginConfirmRequest) => Promise<boolean>;
    /** Draw a status page's list the way every status page draws it (grouped rows,
     *  tone colours, the empty-page box). Optional: an older host lacks it. */
    readonly renderList?: (model: PluginListModel) => TemplateResult;
    /** A button the way the host draws buttons, with danger ink and a busy state. Optional: an older
     *  host lacks it, and lacks the other components and the list's `expansion` / `headingAction`. */
    readonly renderButton?: (button: PluginButton) => TemplateResult;
    /** A monospace text view with its own scroll, held at the bottom until the reader scrolls up. Optional: an older host lacks it. */
    readonly renderOutput?: (output: PluginOutputView) => TemplateResult;
    /** One line of text and the composer's send key at its far right. Optional: an older host lacks it. */
    readonly renderMessageField?: (field: PluginMessageField) => TemplateResult;
    /** A row that opens: the row header is the disclosure, the body is the plugin's template. Optional: an older host lacks it. */
    readonly renderExpandableRow?: (row: PluginExpandableRow) => TemplateResult;
    /** A labelled checkbox the way Settings draws its checkboxes. Optional: an older host lacks it, and
     *  lacks the list row's `action` and `toggle`. */
    readonly renderToggle?: (toggle: PluginToggle) => TemplateResult;
    /** What a failed read means (B48): retry quietly after a delay, or a stated refusal to show.
     *  `attempt` counts the misses in a row from 0. Optional: an older host lacks it. */
    readonly readFailure?: (error: unknown, attempt: number) => PluginReadFailure;
    /** Namespaced query-string state the host keeps coordinated with route
     *  restoration. The namespace is the plugin's wire format for deep links. */
    readonly query: {
        read(namespace: string, key: string): string | undefined;
        write(namespace: string, key: string, value: string | undefined, options?: {
            replace?: boolean;
        }): void;
    };
}
/** What a plugin asks the reader to confirm. */
export interface PluginConfirmRequest {
    /** What is about to happen, naming the thing. */
    readonly title: string;
    /** The consequence, in a sentence or two. */
    readonly message: string;
    /** The verb on the confirming key. */
    readonly confirmLabel: string;
    readonly tone?: "danger" | "default";
}
/** A dialog a plugin asks the host to present over the app's modal layer. */
export interface PluginDialog {
    /** Accessible name applied to the host's shared modal surface. */
    readonly label: string;
    /** The dialog body, rendered as the shared surface's light children. */
    readonly content: TemplateResult;
    /** How the host presents the dialog. `overlay` (default) is the shared
     *  centered surface; `fullscreen` presents the content edge-to-edge like a
     *  page, so a surface authored against a large canvas survives direct load
     *  and refresh instead of being squeezed into a card. The content MUST
     *  work at both presentations unless it pins one explicitly. Fullscreen
     *  covers the backdrop entirely, so the content MUST provide its own close
     *  control - Escape and the backdrop are overlay affordances only. */
    /** `alert` is the compact centered card a confirmation uses: at most 480px wide and
     *  never touching a phone's edges, like the app's own small dialogs. */
    readonly presentation?: "overlay" | "fullscreen" | "alert";
    /** Called once for every close: Escape, backdrop, close(), or unregistration.
     *  On a fullscreen presentation only close() and unregistration fire. */
    readonly onClose?: () => void;
}
export interface PluginDialogHandle {
    /** Close the dialog exactly as a host dismissal would. */
    readonly close: () => void;
}
export interface PluginBreakpoints {
    readonly coarseOrMobile: string;
    readonly mobileNavigation: string;
    readonly desktopSideBySide: string;
    /** Short-viewport line (keyboard up, landscape phones): vertical chrome shrinks. */
    readonly shortViewport: string;
}
export type PluginLifecycleEventKind = PluginLifecycleEvent["kind"];
export type PluginLifecycleListener<K extends PluginLifecycleEventKind> = (event: Extract<PluginLifecycleEvent, {
    kind: K;
}>) => void;
export interface PluginActivationResult {
    contributions: PluginContributions;
    /** Released when the plugin is unregistered; subscriptions are dropped regardless. */
    dispose?: () => void;
}
/** A settings section a plugin owns inside the core settings shell. */
export interface SettingsSectionContribution {
    id: LocalContributionId;
    title: string;
    order?: number;
    render: (context: PluginRuntimeContext) => TemplateResult;
}
/** One project as the navigation sections render it. */
export interface NavProjectSnapshot {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}
/**
 * Whether a listing reaching the navigation sections has answered. The host
 * no longer emits `"failed"`: a listing without an answer stays `"loading"`
 * while the host reads it again by itself (B48). The member stays for
 * sections built against earlier hosts.
 */
export type NavProjectsLoad = "unloaded" | "loading" | "loaded" | "failed";
/** Activity flags for one node, keyed by qualified flag id; absent means not set. */
export type NavStatusFlags = Readonly<Record<string, boolean>>;
/** The slice of the host's machine status the navigation sections render. */
export interface NavStatusSnapshot {
    readonly projects: Readonly<Record<string, NavStatusFlags>>;
    readonly workspaces: Readonly<Record<string, NavStatusFlags>>;
}
/** Shell chrome the host keeps; the section body applies it to its own rows. */
export interface NavSectionDisplay {
    /** The shell hides non-visible sections rather than removing them. */
    readonly hidden: boolean;
    readonly collapsible: boolean;
    readonly collapsed: boolean;
    /** Rows render as a responsive tile grid instead of full-width rows. */
    readonly tiles: boolean;
    /** Whether a create control belongs in this section body right now. */
    readonly withCreate: boolean;
}
/**
 * What the host feeds a contributed navigation section. The snapshot and the
 * actions are the host's; a section renders them through its own rows and
 * never calls a PI WEB API or spells a URL.
 */
export interface NavSectionContext {
    readonly projects: readonly NavProjectSnapshot[];
    readonly projectsLoad: NavProjectsLoad;
    /**
     * Why the projects have not loaded, in the words of the server that said so (a remote machine whose
     * access gate refused this server's token, say); absent while a read is pending or has simply had no
     * answer, which the host's app row speaks for.
     */
    readonly projectsProblem?: string;
    readonly workspaces: readonly Workspace[];
    readonly workspacesLoad: NavProjectsLoad;
    readonly selectedProjectId?: string | undefined;
    readonly selectedWorkspaceId?: string | undefined;
    readonly machineId: string;
    readonly deletingWorkspaceIds: readonly string[];
    readonly statusSnapshot: NavStatusSnapshot | undefined;
    /** Label items for one workspace, looked up by id; the host owns the label contributions. */
    readonly labelItems: (workspaceId: string) => WorkspaceLabelItem[];
    readonly display: NavSectionDisplay;
    /** Sections are asked during render; late reads reach the screen through this. */
    readonly requestUpdate: () => void;
    readonly selectProject: (projectId: string) => void;
    /** Absent where a close affordance would not belong. */
    readonly closeProject?: (projectId: string) => void;
    /**
     * Open the host's rename dialog for a project. A project's name is its folder's, so renaming it
     * renames the folder. Absent where a rename would not belong.
     */
    readonly renameProject?: (projectId: string) => void;
    /** Why this machine cannot rename projects (it runs an older PI WEB); the item shows disabled with it. Absent when it can. */
    readonly renameProjectUnavailable?: string | undefined;
    /** Absent where a create control would not belong. */
    readonly addProject?: () => void;
    readonly selectWorkspace: (workspaceId: string) => void;
    /** Absent when the host offers no workspace removal. */
    readonly deleteWorkspace?: (workspaceId: string) => void;
    /** Host-provided trust reads and writes; absent means the rows omit trust. */
    readonly workspaceTrust?: NavWorkspaceTrustActions | undefined;
    /** Host-provided trust reads and writes for each project's folder; absent means the project rows omit trust. */
    readonly projectTrust?: NavProjectTrustActions | undefined;
    /** Read the listing again now. The host already retries a lost read by itself; a section needs no Retry control. */
    readonly retryProjectsLoad: () => void;
    /** Read the listing again now. The host already retries a lost read by itself; a section needs no Retry control. */
    readonly retryWorkspacesLoad: () => void;
    readonly toggleCollapsed: () => void;
    readonly focusPreviousSection: () => void | Promise<void>;
    readonly focusNextSection: () => void | Promise<void>;
    readonly cancelKeyboardNavigation: () => void | Promise<void>;
}
/** Host-provided trust reads and writes for the listed workspaces. */
export interface NavWorkspaceTrustActions {
    get(workspaceId: string): Promise<{
        trusted: boolean;
    }>;
    set(workspaceId: string, trusted: boolean): Promise<{
        trusted: boolean;
    }>;
}
/** Host-provided trust reads and writes for the listed projects: the trust of each project's main workspace folder. */
export interface NavProjectTrustActions {
    get(projectId: string): Promise<{
        trusted: boolean;
    }>;
    set(projectId: string, trusted: boolean): Promise<{
        trusted: boolean;
    }>;
}
/**
 * A section of the app's context navigation: the projects and workspaces
 * pickers. The shell reserves the slot vocabulary, keeps the section order,
 * the keyboard machine and the collapse state; the plugin brings the body.
 * The reserved ids are `projects` and `workspaces` - a contribution with an
 * unknown id has no slot and does not render.
 */
export interface NavSectionContribution {
    id: LocalContributionId;
    order?: number;
    /** Focus the section's first selectable row; false means nothing to focus. */
    focus?: () => Promise<boolean>;
    render: (context: NavSectionContext) => TemplateResult;
}
export interface PluginContributions {
    actions?: PluginAction[];
    navSections?: NavSectionContribution[];
    workspacePanels?: WorkspacePanelContribution[];
    /** Pages that need no project, about the machine on screen or about every machine; see GlobalPanelContribution. */
    globalPanels?: GlobalPanelContribution[];
    /** Label items beside each workspace in the workspace list, asked with the workspace's context; see WorkspaceLabelContribution. */
    workspaceLabels?: WorkspaceLabelContribution[];
    themes?: ThemeContribution[];
    themePairs?: ThemePairContribution[];
    composer?: ComposerContribution[];
    settingsSections?: SettingsSectionContribution[];
    messageRenderers?: MessageRendererContribution[];
    codeFenceRenderers?: CodeFenceRendererContribution[];
    toolRenderers?: ToolRendererContribution[];
    activityNotes?: ActivityNoteContribution[];
    /** Kept for compatibility; `listSections` on the `sessions` list is the spelling to use. */
    sessionSections?: SessionSectionContribution[];
    /** Buttons on transcript messages; see MessageActionContribution. */
    messageActions?: MessageActionContribution[];
    /** Content on every item of a Navigate list; see ListLabelContribution. */
    listLabels?: ListLabelContribution[];
    /** Entries in every item's menu of a Navigate list; see ListActionContribution. */
    listActions?: ListActionContribution[];
    /** Sections of a Navigate list; see ListSectionContribution. */
    listSections?: ListSectionContribution[];
}
/** A kind of contribution, by its key in PluginContributions; see `PluginActivationContext.presents`. */
export type PluginContributionKind = keyof PluginContributions;
/**
 * Plugin-drawn content on every item of one of the Navigate page's lists, on one line under the
 * item's name and status. The host gives the line a fixed height and clips what overflows; a list
 * where any item has a label reserves the line on every tile, so tiles keep one height. Read on
 * every draw: return what is cached, start any read yourself, and call `requestRender` when it
 * changes. A render that throws draws nothing for that item and is logged once.
 *
 * `state` gives an item a state of the plugin's own instead of, or beside, a line: the host draws
 * it where the item's own state mark goes, as a ring in the tone's colour with the words as its
 * name, while the item has no state of its own to show (a session that is idle). Nothing is
 * reserved for it, so tiles keep their height. The first contribution in `order` that answers
 * wins. A contribution gives `render`, `state`, or both.
 */
export interface ListLabelContribution {
    id: LocalContributionId;
    list: ListKind;
    order?: number;
    render?: (context: ListItemContext) => TemplateResult | undefined;
    state?: (context: ListItemContext) => ListItemState | undefined;
}
/** A state a plugin gives a list item: a few words a reader can ask for, and the colour of its mark. */
export interface ListItemState {
    label: string;
    tone: "accent" | "success" | "warning" | "danger" | "muted";
}
/**
 * Entries in every item's menu of a Navigate list, after the host's own entries and before its
 * destructive ones. Asked as the item's menu opens; the entries stay until it closes. An `actions`
 * that throws, or returns malformed entries, offers nothing for that item and is logged once; a `run`
 * that throws or rejects is logged and the reader is told.
 */
export interface ListActionContribution {
    id: LocalContributionId;
    list: ListKind;
    order?: number;
    actions: (context: ListItemContext) => ListItemAction[];
}
/**
 * Sections of a Navigate list, read on every draw. For `sessions` they join PI WEB's Pinned (100),
 * Active (500) and Archived (900). For `machines` and `projects` sections appear only while at
 * least one item lands in a plugin's section: PI WEB then adds Pinned (100, projects only) and Other (900, everything
 * unclaimed). An item lands in the first section, by `order`, whose `claims` is true.
 */
export interface ListSectionContribution {
    id: LocalContributionId;
    list: ListKind;
    sections: (context: ListContext) => ListSection[];
}
/**
 * A contribution's live state, read again on every redraw: a toggle says whether it is on, and a
 * control whose meaning changes says so in its title and icon. Absent members keep the
 * contribution's own `title` and `icon`; `pressed` absent means the control is not a toggle.
 */
export interface ContributionPresentation {
    readonly title?: string;
    readonly icon?: TemplateResult;
    readonly pressed?: boolean;
}
/** One transcript message as a plugin action may act on it; the scope travels with the row. */
export interface MessageActionRow {
    readonly machineId: string;
    readonly sessionId: string;
    readonly cwd: string | undefined;
    /**
     * The row's identity in the transcript, stable across redraws of the same message, with one
     * exception: a reply still being written before the provider sends its id is known by its place,
     * and its `messageId` changes once, when the id arrives.
     */
    readonly messageId: string;
    readonly role: "assistant" | "user";
    /** Exactly what the row's Copy takes: its text parts, trimmed, a blank line between. */
    readonly text: string;
    /** The reply is still being written: `text` is what has arrived so far. */
    readonly streaming: boolean;
    /** Redraw this row after state only the plugin sees changed. */
    readonly requestUpdate: () => void;
}
/**
 * A button on each transcript message of the roles it names, drawn beside Copy in the same box
 * and only on a message Copy is offered for. One action per plugin per role: two actions of one
 * plugin naming the same role fail its registration. A capability the row cannot use is absent
 * (`available`), not greyed out. A `run` that throws or rejects is logged and the reader is told.
 * An `available` that throws is logged and the button is not drawn on that row; a `presentation`
 * that throws is logged and the button is drawn with its declared title and icon.
 */
export interface MessageActionContribution {
    id: LocalContributionId;
    /** The accessible name and the tooltip. */
    title: string;
    icon: TemplateResult;
    roles: readonly ("assistant" | "user")[];
    order?: number;
    available?: (row: MessageActionRow) => boolean;
    presentation?: (row: MessageActionRow) => ContributionPresentation | undefined;
    run: (row: MessageActionRow) => void | Promise<void>;
}
/**
 * A section in every list of sessions (the Navigate page, the session search). A session lands in
 * the first section, by `order`, that claims it; core's are Pinned (100), Active (500) and Archived
 * (900), so a plugin picks an order between them. Inside a section, sessions order by what they need
 * from the reader, then by their last activity; a section does not choose its own order. Kept for
 * compatibility: it is one `listSections` section of the `sessions` list, which is the spelling to use.
 */
export interface SessionSectionContribution {
    id: LocalContributionId;
    title: string;
    order: number;
    /** Folded until the reader opens it, the first time a list shows it. */
    foldedByDefault?: boolean;
    /** Whether the session belongs here. A claim that throws claims nothing. */
    claims: (subject: SessionSectionSubject) => boolean;
}
/** What a section's claim sees of a session. */
export interface SessionSectionSubject {
    readonly sessionId: string;
    readonly machineId: string;
    readonly cwd: string;
    readonly name: string | undefined;
    readonly pinned: boolean;
    /** Shown archived: archived, or its folder is gone, which PI WEB lists in Archived without archiving it. */
    readonly archived: boolean;
}
/**
 * A short line beside the session's own activity state, for work the shell
 * does not own. "idle" is about the assistant's turn; a plugin that knows
 * something is still running says so here rather than teaching the shell a
 * domain that is not its own.
 */
export interface ActivityNoteContribution {
    id: LocalContributionId;
    order?: number;
    note: (context: ActivityNoteContext) => string | undefined;
}
export interface ActivityNoteContext {
    sessionId: string;
    machineId: string;
    sessionCwd: string | undefined;
    /** The session's status frame, which the shell holds but does not read here. */
    status: unknown;
    /** Whether the assistant's own turn is idle. */
    idle: boolean;
}
/** A custom row after the one being drawn: its tag, what it is, and its payload (`MessageRendererViewModel.followingRows`). */
export interface FollowingCustomRow {
    readonly tag: string;
    readonly kind: "message" | "entry";
    readonly payload: unknown;
}
/**
 * Claims one custom payload tag in the transcript: the custom messages of that type and, since
 * entry rows, the custom entries of that type an extension draws (`kind` tells them apart). The
 * runtime supplies the card chrome so plugin cards keep the corner and settled-outcome contracts;
 * an unclaimed tag is drawn by the extension's own pi renderer or as pi's default, never as nothing.
 * Several plugins may claim one tag: the row is drawn as an unclaimed one until the reader chooses
 * a plugin for it (Settings, PI WEB Plugins, Display choices), and load order never decides.
 * Claiming a tag twice in one plugin is a registration error.
 */
export interface MessageRendererViewModel {
    readonly sessionId: string;
    readonly messageId: string;
    readonly tag: string;
    readonly payload: unknown;
    readonly streaming: boolean;
    readonly createdAt: string | undefined;
    /**
     * Put text in the composer for the reader to edit and send. A card that
     * knows what a reply should say can offer it without sending anything in
     * the reader's name.
     */
    readonly insertIntoComposer?: ((text: string) => void) | undefined;
    /**
     * Send text to this session as the reader, exactly as typing it would. The
     * only channel a browser has into a running agent: a card that needs to act
     * says what it is sending and sends that.
     */
    readonly sendMessage?: ((text: string) => void | Promise<void>) | undefined;
    /**
     * What the reader said after this message: the texts of the later user messages in the
     * transcript as loaded, oldest first. A card that asks for a reply can tell it was answered
     * from this, rather than from its own memory, which a reload or a session switch erases.
     * Only what is loaded: a transcript whose newest messages are not loaded yet says less.
     */
    readonly followingUserTexts?: readonly string[] | undefined;
    /**
     * The custom rows after this one in the transcript as loaded, oldest first: what the session's
     * extensions recorded later (a reply one journaled, a result one posted), so a card can tell what
     * became of what it shows from the extension's own records rather than from what the reader typed.
     * Only what is loaded, as for `followingUserTexts`. Absent on hosts older than the field.
     */
    readonly followingRows?: readonly FollowingCustomRow[] | undefined;
    /**
     * What the row is: an extension's custom message, or a custom session entry an extension
     * registered a pi renderer for (`pi.registerEntryRenderer`). Absent on hosts older than entry rows,
     * where every row is a message.
     */
    readonly kind?: "message" | "entry" | undefined;
    /**
     * The lines the extension's own pi renderer draws for this row, as pi's terminal shows it. Absent
     * means no drawing is available: the session's runtime was not open when the row was read, no
     * extension registered a renderer for the type, or it drew nothing. A plugin may show the lines,
     * or draw the row its own way.
     */
    readonly drawn?: readonly string[] | undefined;
    /** The session the row belongs to, with its extension bus read as this plugin, as a tool row gets it. Absent on older hosts. */
    readonly session?: PluginPanelSession | undefined;
}
export interface MessageRendererContribution {
    id: LocalContributionId;
    tag: string;
    render: (view: MessageRendererViewModel) => TemplateResult;
}
/**
 * What a tool renderer is handed for one tool call: the tool's name, where the call stands, its
 * arguments, and the `details` its last update or its result carried (the extension's own data,
 * read defensively: anything may be there). A call the turn left unfinished reads as interrupted.
 */
export interface ToolRendererViewModel {
    readonly toolName: string;
    readonly status: "running" | "success" | "error" | "interrupted";
    readonly args: unknown;
    readonly details: unknown;
    /** The result's text, for a failure the details do not explain. */
    readonly resultText: string | undefined;
    /**
     * The session the row belongs to, with its extension bus read as this plugin: a row can follow what
     * its extension publishes, ask it, and load the files it names on `resource` channels
     * (`session.bus.resourceUrl`). No `runCommand`: a row draws, a page acts. Absent on older hosts.
     */
    readonly session?: PluginPanelSession | undefined;
}
/**
 * Claims one tool's rows in the transcript by its name: the claimant draws the call, live and
 * once it settles, in place of the host's tool card. It returns undefined for a call it cannot
 * draw yet (its details have not arrived), and the host's card draws it; a thrown error does the
 * same and is logged - a tool row is never an empty hole. Several plugins may claim one tool name: the
 * host's card draws it until the reader chooses one (Settings, PI WEB Plugins, Display choices), and
 * load order never decides. Claiming a name twice in one plugin is a registration error.
 */
export interface ToolRendererContribution {
    id: LocalContributionId;
    /** The tool name this renderer claims, as the agent calls it (a pi extension's `registerTool` name). */
    toolName: string;
    render: (view: ToolRendererViewModel) => TemplateResult | undefined;
}
/**
 * Claims one fenced code language in the transcript. The host parses and
 * sanitizes the markdown as before; once a code block has settled, the
 * claimant is handed the fence's source text and returns a DOM node the
 * transcript shows in the block's place, keeping the source block underneath
 * for copy. A thrown error or rejected promise leaves the plain code block
 * standing - a diagram that fails to draw is still readable text, never an
 * empty hole. Several plugins may claim one language: the plain code block stays
 * until the reader chooses one (Settings, PI WEB Plugins, Display choices), and
 * load order never decides. Claiming a language twice in one plugin is a
 * registration error.
 */
export interface CodeFenceRendererContribution {
    id: LocalContributionId;
    /** The info-string language this renderer claims, lowercase (a fence's language, such as "dot"). */
    language: string;
    render: (source: string) => Node | Promise<Node>;
}
export type ComposerSlot = "leading" | "trailing";
/**
 * What a composer control sees, bound to the machine and session the composer
 * showed when the context was made. The composer is reused across sessions and
 * machines, so work that outlives the click (a dictation still streaming) stays
 * with the session it started in.
 */
export interface ComposerRuntimeContext {
    /**
     * The session the context is bound to. A context made while a new session
     * was still starting reports the session's real id once it has one: the
     * same session under its lasting id, so read it when you need it rather
     * than keeping a copy. It changes at most that once, and only then.
     */
    sessionId: string | undefined;
    machineId: string | undefined;
    draft: string;
    busy: boolean;
    /**
     * Aborted when the composer leaves this context's session: the reader
     * switches session or machine, or the composer unmounts. A new session
     * getting its real id is not leaving it. Already aborted if that happened
     * before the context reached the plugin. Stop work bound to the session when
     * it fires. Absent on hosts older than this member: there, nothing tells the
     * plugin the composer left.
     */
    signal?: AbortSignal;
    /**
     * Append text to this session's draft. Once the composer has left the
     * session, the text joins that session's stored draft instead of the one on
     * screen. A context made before the composer had a session has no stored
     * draft, so its writes after the composer left are discarded.
     */
    insertText: (text: string) => void;
    /**
     * Replace this session's draft. Once the composer has left the session,
     * the stored draft is replaced instead of the one on screen, or the write is
     * discarded if the context was made before the composer had a session.
     */
    replaceDraft: (text: string) => void;
    notify: (message: string, severity: "info" | "warning" | "error") => void;
    /** Ask the composer to redraw after state only the plugin can see changed. */
    requestUpdate: () => void;
    /**
     * Press Send for this context's session: the draft on screen and its attachments go exactly as
     * the Send button sends them, a steer while a turn runs and a follow-up otherwise, and the
     * message records which plugin sent it. Put the words in the draft first (`replaceDraft`), where
     * the reader sees them and can change them; there is no way to send hidden text. Only while the
     * composer shows this session: once it left, the answer is "left" and nothing is sent (a stored
     * draft is never sent). "empty": nothing to send. "not-stored": this browser could not store the
     * message, which stays in the composer. Absent on hosts older than this member.
     */
    send?: () => Promise<ComposerSendResult>;
}
export interface ComposerStatusLine {
    text: string;
    severity: "info" | "problem";
    /**
     * Called by the close control the host draws for this status; a returned promise is awaited before
     * focus moves on. The plugin retires its own status; older hosts omit the close control.
     */
    dismiss?: () => void | Promise<void>;
}
export interface ComposerContribution {
    id: LocalContributionId;
    slot: ComposerSlot;
    title: string;
    icon?: TemplateResult;
    order?: number;
    /**
     * Whether this control belongs in the composer at all. A capability the
     * machine does not have is absent, not greyed out: a disabled control is a
     * promise the product cannot keep, and the reader cannot tell it apart from
     * one that is merely busy. Use `enabled` for "not right now".
     */
    available?: (context: ComposerRuntimeContext) => boolean;
    enabled?: (context: ComposerRuntimeContext) => boolean;
    disabledReason?: (context: ComposerRuntimeContext) => string | undefined;
    status?: (context: ComposerRuntimeContext) => ComposerStatusLine | undefined;
    /**
     * The control's live state, read on every redraw (after `requestUpdate`): `pressed` draws it as
     * a toggle, and `title` and `icon` replace the declared ones while the state lasts. One that
     * throws is logged and the control is drawn with its declared title and icon. Ignored by hosts
     * older than this member, which draw the declared title and icon.
     */
    presentation?: (context: ComposerRuntimeContext) => ContributionPresentation | undefined;
    run: (context: ComposerRuntimeContext) => void | Promise<void>;
}
export interface PluginMachine {
    id: string;
    name: string;
    kind: MachineKind;
}
/** The little of a selected session a plugin-side surface may read. */
export interface PluginSelectedSession {
    id?: string | undefined;
    cwd?: string | undefined;
    path?: string | undefined;
}
export interface PluginRuntimeState {
    /** Identity of the currently selected machine. Undefined only on older hosts or before machines load. */
    selectedMachine?: PluginMachine | undefined;
    selectedWorkspace?: Workspace | undefined;
    selectedSession?: PluginSelectedSession | undefined;
    workspaceTool?: string | undefined;
    mainView?: string | undefined;
    piWebStatus?: PiWebStatusResponse | undefined;
    /** The selected session's status, as far as a plugin reads it; undefined until it has been read. */
    status?: PluginSessionStatus | undefined;
}
/**
 * The part of the selected session's status a plugin may read. `isStreaming` says a turn is
 * running; `backgroundRunCount` counts its working subsessions, background tasks and the runs
 * server plugins report through `backgroundWork` that are still going, and is absent when there are none.
 */
export interface PluginSessionStatus {
    readonly isStreaming: boolean;
    readonly backgroundRunCount?: number | undefined;
}
/** The add-project dialog's submitted answer. */
export interface PluginProjectCreateInput {
    readonly path: string;
    readonly create?: boolean;
    readonly trust?: PluginProjectTrustChoice;
}
/** The add-machine dialog's submitted answer. */
export interface MachineCreateInput extends Partial<MachineConnectionInput> {
    readonly name: string;
    readonly baseUrl: string;
}
/** One listed machine's connection, for the dialog that changes it. */
export interface PluginMachineConnection {
    readonly name: string;
    readonly baseUrl: string;
    /** How it is saved now, with the access token where this page holds it. */
    readonly saved: MachineConnectionInput;
    /** Save another connection. Resolves to the reason it did not go through, or undefined when it did. */
    save: (connection: MachineConnectionInput) => Promise<string | undefined>;
}
/**
 * The dialog's trust checkbox answer; `changed` asks the host to save `trusted` as the folder's
 * decision: the reader changed the box, or the folder had no saved decision and the box showed the
 * checked default. A saved decision the reader left alone is `changed: false`.
 */
export interface PluginProjectTrustChoice {
    readonly trusted: boolean;
    readonly changed: boolean;
}
/** Server-resolved existing trust for one raw path. */
export interface PluginProjectTrustRead {
    readonly path: string;
    readonly decision: boolean | null;
    readonly trusted: boolean;
    /** The machine's `defaultProjectTrust`; absent from a machine that does not report it. */
    readonly defaultTrust?: ProjectTrustDefault;
}
/**
 * The add-project dialog's access to one machine's folders, captured when the dialog opens: every
 * folder listing, suggestion, trust read and the final add made through it go to `machine`,
 * whatever is selected afterwards.
 */
export interface PluginProjectFolders {
    readonly machine: {
        readonly id: string;
        readonly name: string | undefined;
    };
    listFolder: (request: ProjectFolderListingRequest, signal: AbortSignal) => Promise<PluginProjectFolderReply>;
    directories: (query: string, signal: AbortSignal) => Promise<FileSuggestion[]>;
    trust: (path: string) => Promise<PluginProjectTrustRead>;
    create: (input: PluginProjectCreateInput) => Promise<string | undefined>;
    /**
     * The project this machine already has at exactly that folder, from the host's project list for
     * the machine the face is bound to; undefined when the folder is not a project there or the list
     * has not been read. Optional for compatibility with older hosts.
     */
    projectAt?: (path: string) => {
        readonly name: string;
    } | undefined;
}
/**
 * How one folder listing came back, naming the machine that was asked: the listing; a new folder
 * name that machine refuses, with its reason; a machine too old to list folders; or no answer.
 */
export type PluginProjectFolderReply = {
    readonly kind: "listed";
    readonly machineId: string;
    readonly listing: ProjectFolderListing;
} | {
    readonly kind: "name-refused";
    readonly machineId: string;
    readonly reason: string;
} | {
    readonly kind: "unsupported";
    readonly machineId: string;
} | {
    readonly kind: "unanswered";
    readonly machineId: string;
    readonly reason: string;
};
export interface PluginPromptEditor {
    /** Insert text at the current cursor position. Replaces any selection.
     *  If the editor is not focused, focuses it first.
     *  No-op if the editor is not mounted. */
    insertText(text: string): void;
    /** Get the current prompt text content. Returns "" if the editor is not mounted. */
    getText(): string;
    /** Get the current selection range, or null if no selection or editor not mounted. */
    getSelection(): {
        start: number;
        end: number;
        text: string;
    } | null;
}
export interface PluginRuntimeContext {
    state: PluginRuntimeState;
    prompt: PluginPromptEditor;
    openActionPalette: () => void;
    focusPrompt: () => void;
    addProject: () => void | Promise<void>;
    /**
     * Create a project from the add-project dialog's answer. Resolves to the
     * reason the submit did not go through, or undefined when it did; the host
     * owns the project's placement in app state and the trust choice's write.
     */
    createProject: (input: PluginProjectCreateInput) => Promise<string | undefined>;
    /**
     * Create a machine from the add-machine dialog's answer. Resolves to the
     * reason the submit did not go through, or undefined when it did; the host
     * owns the machine's placement in app state and the selection that follows.
     * Absent where the host offers no machine creation.
     */
    createMachine?: (input: MachineCreateInput) => Promise<string | undefined>;
    /**
     * Machine management capabilities the host offers over its core selection
     * engine. Absent where the host offers no such management; the machines
     * plugin's palette actions omit the matching entries rather than guessing.
     */
    removeMachine?: (machineId: string) => void | Promise<void>;
    refreshMachine?: (machineId: string) => void | Promise<void>;
    /** Open a remote machine's PI WEB in a new tab; remote machines only. */
    openMachine?: (machineId: string) => void | Promise<void>;
    /** Open the host's rename dialog for a machine. Absent on older hosts. */
    renameMachine?: (machineId: string) => void;
    /**
     * The connection of the machine the action is about: the one whose row opened it, else the selected
     * one. Undefined for a machine without one (the local machine). Absent on older hosts.
     */
    machineConnection?: () => PluginMachineConnection | undefined;
    /** Directory suggestions below the typed path, on the selected machine. */
    projectDirectories: (query: string, signal: AbortSignal) => Promise<FileSuggestion[]>;
    /** Server-resolved existing trust for a raw path, on the selected machine. */
    projectTrust: (path: string) => Promise<PluginProjectTrustRead>;
    /** Folder access bound to the machine selected now, for the add-project dialog. Absent on hosts without the folder browser. */
    projectFolders?: () => PluginProjectFolders;
    configureAuth: () => void | Promise<void>;
    logoutAuth: () => void | Promise<void>;
    openThemePicker: () => void;
    selectMainView: (view: QualifiedContributionId | "navigation" | "chat") => void;
    selectWorkspaceTool: (tool: QualifiedContributionId) => void;
    openTerminal: (options?: {
        terminalId?: string | undefined;
    }) => void;
    refreshFiles: () => void | Promise<void>;
    /** Invalidate plugin workspace-panel data for the selected workspace, optionally targeting one qualified panel id. */
    refreshWorkspacePanels: (panelId?: QualifiedContributionId) => void | Promise<void>;
    refreshAppData: () => void | Promise<void>;
    /** Force a fresh PI WEB release check on the selected machine. Optional for compatibility with older hosts. */
    checkForPiWebUpdates?: () => void | Promise<void>;
    reloadPage: () => void;
    startSession: () => void | Promise<void>;
    archiveSession: () => void | Promise<void>;
    stopActiveWork: () => void | Promise<void>;
}
/**
 * An entry of the action palette. The official app binds its Add project and Add machine buttons
 * to the enabled actions of the bundled Workspaces and Machines plugins. Using the same local id
 * in another plugin contributes an ordinary action, not a replacement for a button.
 */
export interface PluginAction {
    id: LocalContributionId;
    title: string;
    description?: string;
    shortcut?: string;
    /** Former qualified action ids whose saved shortcut preference should still apply. */
    shortcutAliases?: QualifiedContributionId[];
    group?: string;
    enabled?: (context: PluginRuntimeContext) => boolean;
    /** Explain why a disabled action is visible but unavailable. */
    disabledReason?: (context: PluginRuntimeContext) => string | undefined;
    run: (context: PluginRuntimeContext) => void | Promise<void>;
}
/** Host-resolved workspace snapshot exposed to browser plugin callbacks. */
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
/**
 * One file's preview stages, loaded by the host in order; a plugin only draws its state. Declared
 * with the browser API, not with the shared types, because `observe` takes a DOM element and a
 * server plugin compiles without the DOM library.
 */
export interface StagedFile {
    readonly state: StagedFileState;
    subscribe(listener: (state: StagedFileState) => void): () => void;
    /** Starts once `element` is on screen, stops what is in flight when it leaves, and goes on when it returns. */
    observe(element: Element): void;
    /** The reader asks for the next stage, such as the original or ▶; while `retrying`, asks again now. */
    advance(): void;
    /** Stops for good: what is in flight is cancelled and the stage images are released. */
    cancel(): void;
}
export interface WorkspaceFiles {
    /** Read a file from the workspace. Works for local and federated machines. */
    readFile(path: string): Promise<FileContentResponse>;
    /** List the entries of a workspace directory. Pass "" for the workspace root.
     *  Works for local and federated machines. Rejects when the directory does not
     *  exist or cannot be read, matching readFile error behavior. */
    listFiles(path: string): Promise<FileTreeResponse>;
    /** Write content to a workspace file. Creates intermediate directories by default.
     *  Works for local and federated machines. Auto-refreshes the file explorer after success. */
    writeFile(path: string, content: string | Uint8Array, options?: WriteWorkspaceFileOptions): Promise<WriteWorkspaceFileResponse>;
    /** Delete a file from the workspace. Idempotent — returns { existed: false } if file doesn't exist.
     *  Deletes the entry itself (for symlinks, removes the symlink not the target). */
    deleteFile(path: string): Promise<DeleteWorkspaceFileResponse>;
    /** Move or rename a file within the workspace. Unix mv semantics.
     *  Default overwrite: false (safer than writeFile). Auto-refreshes the file explorer after success. */
    moveFile(fromPath: string, toPath: string, options?: MoveWorkspaceFileOptions): Promise<MoveWorkspaceFileResponse>;
    /** Browser-ready URL for streaming or downloading a workspace file. The host
     *  owns the path rules, so a plugin never spells one. */
    previewUrl(path: string, options?: {
        modifiedAt?: string;
        download?: boolean;
    }): string;
    /** The file endpoint's preview thresholds: reads above the inline limit must
     *  go through previewUrl, audio and video may play up to the media limit. */
    readonly limits: {
        readonly inlinePreviewBytes: number;
        readonly mediaPreviewBytes: number;
    };
    /** A file's preview stages in the order given, loaded by the host as its
     *  loading rule allows while the observed element is on screen: a photo's
     *  blurred look, a small image, then the photo; a video's cover, then ▶. The
     *  plugin only draws the state; a stage the machine cannot make is skipped
     *  with its reason, and one it does not answer for is asked for again. */
    stagedFile(path: string, request: StagedFileRequest): StagedFile;
    /** The workspace's configured default upload folder, workspace-relative. */
    readonly uploadFolder: string;
    /** Upload a batch of files sequentially with progress and cancellation. Each
     *  file lands at `destinationFolder/<file.name>`; progress reports per-file
     *  and batch state, and failures carry the per-file errors. */
    uploadFiles(files: readonly File[], options?: {
        destinationFolder?: string;
        createDirs?: boolean;
        overwrite?: boolean;
        onProgress?: (progress: WorkspaceUploadBatchProgress) => void;
    }): WorkspaceUploadCancelHandle;
}
export type WorkspacePanelFiles = WorkspaceFiles;
/** JSON-only request path to the server module that currently owns this workspace. */
export interface WorkspaceBackend {
    request(operation: string, input: JsonValue): Promise<JsonValue>;
}
export interface WorkspaceHost {
    /** Ends when this workspace visit or plugin activation ends, not when a page is merely hidden. */
    readonly visit?: AbortSignal;
    requestRender(): void;
    /** Whether the shown page holds the whole app canvas now. False for a
     *  page that did not declare `fullscreen`, and on a window too narrow to
     *  show it (the request is kept; the page returns to the canvas when the
     *  window widens). */
    workspacePanelFullscreen(): boolean;
    /** Ask for the whole app canvas, or give it back. The host ignores the ask
     *  from a page that did not declare `fullscreen`, and gives the canvas
     *  back itself when the reader leaves the page. */
    setWorkspacePanelFullscreen(fullscreen: boolean): void;
    /** Whether the window is wide enough to show a page on the whole canvas
     *  (the desktop side-by-side layout). A page that declared `fullscreen`
     *  draws its enter control only while this is true. Hosts older than this
     *  method lack it: offer no enter control there. */
    workspacePanelFullscreenAvailable?(): boolean;
    /** Re-read what the app shows about this machine, project and workspaces
     *  after the panel changed it on disk (a worktree added, a checkout gone):
     *  the host owns the catalog, so the panel reports and never edits it. */
    refreshAppData?(): void | Promise<void>;
    /** Whether this page is on screen now: the selected page, in a visible document, its region not
     *  hidden by the phone's chat, a covering modal, one of the app's full-screen pages or a folded column, and, for a
     *  workspace page, still drawn for this context's workspace. A render is not a look, since
     *  the host keeps the selected page drawn while the phone shows the chat. Hosts older than this
     *  method lack it; `page-shown` and `page-hidden` announce its changes. */
    shown?(): boolean;
}
export type WorkspacePanelHost = WorkspaceHost;
export interface WorkspaceContext {
    machine: PluginMachine;
    workspace: Workspace;
    state?: PluginRuntimeState;
    files: WorkspaceFiles;
    /** Present only when this browser entry has a paired active server backend. */
    backend?: WorkspaceBackend;
    host: WorkspaceHost;
}
export interface WorkspaceTerminalCommandInput {
    title: string;
    command: string;
    metadata?: Record<string, string>;
    open?: boolean;
}
export interface WorkspacePanelTerminal {
    /** Show the Terminal page, on `terminalId` when given. A frontend that shows no page for it only chooses the terminal. */
    open(options?: {
        terminalId?: string | undefined;
    }): void;
    runCommand(input: WorkspaceTerminalCommandInput): Promise<TerminalCommandRunHandle>;
    /** The pty capability itself, scoped by the host to this workspace. */
    sessions: WorkspaceTerminalSessions;
    activeCount: number;
    selectedId: string | undefined;
    autoStart: boolean;
    select: (terminalId: string | undefined, options?: {
        replace?: boolean | undefined;
    }) => void;
}
/**
 * A workspace's services for work the plugin goes on with after the reader leaves its page: a build
 * that then tests, an import that then tags. A page's own `files`, `backend` and `terminal` take no
 * new work once the reader leaves (`host.visit`); these keep working for the same machine, project
 * and workspace until `ended` aborts, which is when the plugin is turned off, the app goes away, or
 * the machine is removed or reached another way; the plugin's tasks on one machine share that
 * signal. They never open, select or focus anything, so
 * `open: true` on a command is ignored. A tab can close at any moment: work that must outlive it
 * belongs in the plugin's server half.
 */
export interface WorkspaceTask {
    readonly ended: AbortSignal;
    readonly files: WorkspaceFiles;
    /** Present only when this browser entry has a paired active server backend. */
    readonly backend?: WorkspaceBackend;
    readonly terminal: Pick<WorkspacePanelTerminal, "runCommand" | "sessions">;
}
export interface WorkspacePanelContext extends WorkspaceContext {
    prompt: PluginPromptEditor;
    terminal: WorkspacePanelTerminal;
    /** This workspace's services for work that goes on after the reader leaves the page; see `WorkspaceTask`. Absent on hosts older than this method. */
    task?: () => WorkspaceTask;
    /** The session on screen, while it is this workspace's; `runCommand` only for a plugin that declared `sessionCommands`. Absent on older hosts, with no session open, while the session is another workspace's, and while its folder is not known yet. */
    session?: PluginPanelSession;
    /** The draft and Send of the session on screen. Absent on older hosts and with no session open; archived sessions have none. */
    composer?: PluginPanelComposer;
}
export type WorkspacePanelIcon = TemplateResult;
/** The terminal capability a global page is handed: the machine's home folder, never a project's. */
export interface GlobalPanelTerminal {
    sessions: MachineTerminalSessions;
    selectedId: string | undefined;
    autoStart: boolean;
    select: (terminalId: string | undefined, options?: {
        replace?: boolean | undefined;
    }) => void;
    /** Show the global Terminal page, on `terminalId` when given. A frontend that shows no page for it only chooses the terminal. */
    open(options?: {
        terminalId?: string | undefined;
    }): void;
    /**
     * Start a shell in the home folder, type `command` into it, and show it on the global Terminal
     * page. Rejects with what became of a command that was not typed; PI WEB's own frontend tells
     * the reader as well, another frontend leaves that to the caller.
     */
    runInNewTerminal(input: {
        title: string;
        command: string;
    }): Promise<void>;
}
/**
 * What a global page is handed: the machine on screen, never a project. It has no workspace, no
 * files and no prompt editor, so a global page cannot reach a project by accident.
 */
export interface GlobalPanelContext {
    machine: PluginMachine;
    state?: PluginRuntimeState;
    host: WorkspaceHost;
    terminal: GlobalPanelTerminal;
    /** Check the machine on screen for a PI WEB release now, bypassing the cached answer. Absent on older hosts. */
    checkForPiWebUpdates?: () => Promise<void>;
    /** Open Settings at the field where the machine on screen saves its update command. Absent on older hosts. */
    openUpdateCommandSetting?: () => void;
    /** The fleet, the same as the activation context's. A fleet page takes its machines from here, never from `machine`. Absent on older hosts. */
    fleet?: PluginFleet;
}
/**
 * A page about the machine on screen, which needs no project. Go to lists it while no project is
 * in scope (the Navigate page on "All projects", nothing open, or a global page open), and in a
 * project's scope when its plugin brings no project page of its own. A plugin may bring both
 * kinds; the project page then stands for it in a project's scope.
 */
export interface GlobalPanelContribution {
    id: LocalContributionId;
    title: string;
    icon?: WorkspacePanelIcon;
    order?: number;
    /** Slots the host opens by name, e.g. `core:global.terminal`; the host never names a plugin. */
    routeAliases?: string[];
    /**
     * `machine` (default): a page about the machine on screen, from each machine's copy of the
     * plugin. `fleet`: one page about every machine, from this server's own copy only, offered on
     * whichever machine is selected; it reads its machines from `context.fleet`.
     */
    scope?: GlobalPanelScope;
    visible?: (context: GlobalPanelContext) => boolean;
    /**
     * The agent-side surface this page fronts, by the name its server plugin declares in
     * `agentFacts.surfaces`. Go to leaves the page out while the session on screen reports that
     * surface absent (nothing it loaded registers the surface's tools); a failed load, or no answer,
     * keeps it.
     */
    fronts?: string;
    badge?: (context: GlobalPanelContext) => string | number | TemplateResult | undefined;
    /** The page's controls, drawn at the top of its page and always visible. */
    toolbar?: (context: GlobalPanelContext) => TemplateResult;
    render: (context: GlobalPanelContext) => TemplateResult;
}
export type GlobalPanelScope = "machine" | "fleet";
export interface WorkspacePanelContribution {
    id: LocalContributionId;
    title: string;
    icon?: WorkspacePanelIcon;
    order?: number;
    /** Former URL tool/view values that should resolve to this panel. */
    routeAliases?: string[];
    visible?: (context: WorkspacePanelContext) => boolean;
    /**
     * The agent-side surface this page fronts, by the name its server plugin declares in
     * `agentFacts.surfaces`. Go to leaves the page out while the session on screen reports that
     * surface absent (nothing it loaded registers the surface's tools); a failed load, or no answer,
     * keeps it.
     */
    fronts?: string;
    badge?: (context: WorkspacePanelContext) => string | number | TemplateResult | undefined;
    /** Called when the host invalidates workspace-panel data. */
    onInvalidate?: (context: WorkspacePanelContext) => void | Promise<void>;
    /** No longer drawn: the host draws no title row under the app bar
     *  (2026-10). Kept so existing plugins still type-check; a page shows its
     *  own status in its toolbar or content. */
    summary?: (context: WorkspacePanelContext) => string | undefined;
    /** The panel's controls, drawn at the top of its page and always visible;
     *  the host draws no title row above them. Contents that belong to the
     *  page (lists, viewers) stay in `render`. */
    toolbar?: (context: WorkspacePanelContext) => TemplateResult;
    /** The page can take the whole app canvas on a wide window, hiding the
     *  app's other columns. The host draws no control for it: the page draws
     *  its own enter control (while `host.workspacePanelFullscreenAvailable()`)
     *  and its own exit control (while `host.workspacePanelFullscreen()`), and
     *  asks through `host.setWorkspacePanelFullscreen`. A page that does not
     *  declare it is never shown on the whole canvas, whatever a link says. */
    fullscreen?: boolean;
    render: (context: WorkspacePanelContext) => TemplateResult;
}
export interface WorkspaceLabelContext extends WorkspaceContext {
    machine: PluginMachine;
    workspace: Workspace;
    state?: PluginRuntimeState;
    files: WorkspaceFiles;
    host: WorkspaceHost;
}
export type WorkspaceLabelItem = WorkspaceLabelTextItem | WorkspaceLabelLinkItem | WorkspaceLabelRenderItem;
export interface WorkspaceLabelTextItem {
    type: "text";
    text: string;
    title?: string;
}
export interface WorkspaceLabelLinkItem {
    type: "link";
    text: string;
    href: string;
    title?: string;
    target?: "_blank" | "_self";
}
export interface WorkspaceLabelRenderItem {
    type: "render";
    render: () => TemplateResult;
}
/**
 * Label items beside each workspace in the workspace list. They are asked with the workspace's
 * context (its machine, its files, the host), which the Navigate lists' `listLabels` do not get, so
 * this stays the spelling for the workspace list.
 */
export interface WorkspaceLabelContribution {
    id: LocalContributionId;
    order?: number;
    visible?: (context: WorkspaceLabelContext) => boolean;
    items: (context: WorkspaceLabelContext) => WorkspaceLabelItem[];
}
export type ThemeColorScheme = "dark" | "light";
export type ThemeTokens = Record<LegacyThemeToken, string> & Partial<Record<SemanticSurfaceToken | ForegroundToken | ShapeTypographyToken | MessageRoleToken, string>>;
export interface ThemeContribution {
    id: LocalContributionId;
    /** Prefer this available concrete theme; tokens remain the fallback for other hosts. */
    replacedBy?: QualifiedContributionId;
    name: string;
    description?: string;
    order?: number;
    colorScheme: ThemeColorScheme;
    tokens: ThemeTokens;
}
export interface ThemePairContribution {
    id: LocalContributionId;
    name: string;
    description?: string;
    order?: number;
    light: LocalContributionId;
    dark: LocalContributionId;
}
/**
 * The look of the page, for whoever draws a way to choose it. The host paints the reader's choice
 * and keeps it in this browser; the application offers the choice in
 * Settings, Appearance. Where `presents("themes")` answers false nothing on the page offers it, and
 * a plugin may: on a page of its own, from an action, in a dialog. Everything here is about this
 * browser's page, never about a machine.
 */
export interface PluginAppearance {
    /** What is on offer, chosen and painted now; the same object until something it reports changes. */
    read(): AppearanceSnapshot;
    /**
     * Choose a theme by its qualified id: it is painted and remembered, and stops following the
     * system, as a pick in PI WEB's own Settings does. False for a theme that is not on offer, and
     * nothing changes.
     */
    chooseTheme(themeId: QualifiedContributionId): boolean;
    /** Follow the system's light and dark with the chosen theme and its partner, or stop. A theme without a partner stays as it is. */
    followSystem(follow: boolean): void;
    /** Called after anything `read()` reports changed. It may also be called when nothing did: read and compare. Returns the unsubscribe. */
    onDidChange(listener: () => void): () => void;
}
/** May carry members not named here: do not read them. */
export interface AppearanceSnapshot {
    /** Every theme the reader may choose: PI WEB's own two, then the plugins' in their order. */
    readonly themes: readonly AppearanceTheme[];
    /** The reader's choice. It need not be among `themes`: a theme whose plugin is not loaded stays chosen. */
    readonly chosenThemeId: QualifiedContributionId;
    /**
     * The theme painted now: the chosen one; its partner while the system is followed and prefers the
     * other side; PI WEB's own look while the chosen theme is not loaded. Undefined before the first
     * paint of a page whose chosen theme has not loaded yet.
     */
    readonly appliedThemeId: QualifiedContributionId | undefined;
    /** Whether the choice follows the system's light and dark: it does until the reader picks a theme or switches it off. True also for a chosen theme without a partner, where nothing switches. */
    readonly followsSystem: boolean;
    /**
     * Whether this PI WEB keeps one choice for every browser that opens it (its config, set in PI
     * WEB's own Settings): a choice made here is then made for all of them. A choice it could not
     * keep for them is taken back here too: the page returns to what the config holds, and
     * `onDidChange` tells. Undefined until its config has been read.
     */
    readonly sharedAcrossBrowsers: boolean | undefined;
}
export interface AppearanceTheme {
    readonly id: QualifiedContributionId;
    readonly name: string;
    readonly description?: string;
    readonly colorScheme: ThemeColorScheme;
    /** The theme this one changes places with while the system is followed; absent for a theme without a pair. */
    readonly partnerThemeId?: QualifiedContributionId;
    /** The tokens the theme declares, to draw a sample of it. Tokens it leaves out are derived from these when it is painted and are not listed. */
    readonly tokens: Readonly<ThemeTokens>;
}
