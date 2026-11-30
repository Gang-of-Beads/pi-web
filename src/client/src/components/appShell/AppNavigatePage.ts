import { projectRowClass } from "../../projectFolder";
import { barKeyStyles } from "./panelHeaderStyles";
import type { NavigateGridKey } from "../../appShell/cornerKeys";
import { MachineListPresenceController } from "./machineListPresenceController";
import { isPendingStartSessionInfo } from "../../sessionPersistence";
import type { ListTilesPerRow } from "../../../../shared/apiTypes";
import type { NavigateListScope } from "../../goToScope";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { SessionInfo } from "../../api";
import { choiceMatchesQuery, navigateModel, type NavigateChoice, type NavigateInput, type NavigateLevel, type NavigateSection, type NavigateSessionRow, type NavigateSessionState } from "../../navigateModel";
import { switcherBreadcrumb, type BreadcrumbLevel } from "../../switcherBreadcrumb";
import { createHeldRowOrder, TAP_SETTLE_MS } from "../../heldRowOrder";
import { ListMotion } from "../../listMotion";
import type { BreadcrumbSegment } from "../../switcherBreadcrumb";
import { ActivityClock, modifiedMs, sessionRowKind, shownArchived, type SessionRowKind } from "../../sessionOrder";
import { listFolds, type ListFolds } from "../../listFolds";
import { mergedOrder, navigateChoiceSections, type NavigateChoiceList, type NavigateChoiceSection, type NavigateListAction, type NavigateListEntries, type NavigateListLabel, type NavigateListState, type NavigateListSubject } from "../../navigateListEntries";
import { disclosureIconStyle, renderDisclosureIcon } from "../disclosureIcon.js";
import { renderChatIcon, renderCheckIcon, renderChevronRightIcon, renderGearIcon, renderGridIcon, renderMachineIcon, renderMenuIcon, renderPendingRingIcon, renderPinIcon, renderProjectIcon, uiIconStyle } from "../uiIcons.js";
import { actionMenuStyles, interactiveSurfaceStyles, pageScrollerStyles } from "../shared";
import { switcherEmptyMeaning } from "../../switcherEmptyMeaning";
import type { BoardAnswer } from "../../sync/sessionBoard";
import { sessionStateBadgeStyles } from "../sessionStateBadgeStyles.js";
import { SESSION_STATE_LABELS } from "../activityBadge";
import { actionMenuPanelStyle, actionMenuPanelStyleAtPointer, contextMenuFromMouse } from "../actionMenu";
import { navigateBulkActions, navigateRowActions, rowMenuParts, type NavigateBulkActionId, type NavigateBulkGroup, type NavigateRowAction, type NavigateRowActionId, type NavigateRowFacts, type NavigateRowKind } from "../../navigateRowActions";
import { NavigateSelection, type NavigateSelectionState } from "../../navigateSelection";
import { NavigateReorder, type TouchDragReadiness } from "../../navigateReorder";
import { tagSuggestions, typedTag, withTag } from "../../tagSearch";
import type { ReorderPoint } from "../../listReorder";
import { isSelecting, type SelectionOutcome } from "../../selectionModel";
import { keyBelongsToInputMethod } from "../keyboardEventTarget";
import { renderSelectionActions, renderSelectionHeader, selectionBarStyles } from "./navigateSelectionBar";
import { sessionLabel } from "../../sessionLabels";
import { LOCAL_MACHINE_ID, machineSessionKey } from "../../machineKeys";
import type { PendingNavigation } from "../../navigationIntent";
import type { InstantRowMark } from "../../instantActions";
import type { UndoBarView } from "../../controllers/instantActionController";
import "../UndoBar";
import { ProjectTrustItems, projectTrustItemStyles, type ProjectTrustActions } from "./projectTrustItem";
import { isOpeningKey, openingMarkStyles, renderOpeningSpinner, renderOpeningStateMark, renderOpeningWords } from "../openingMark";

/** What a tap on a session row does. */
type SessionRowTap = "open" | "continue";

/** The New session menu shares the one open-menu slot with the row menus. */
const NEW_SESSION_MENU = "new-session";

/**
 * The New session button in each tap mode: it starts a session or opens its menu, or, while picking,
 * names the mode and leaves it. Before it is pressed it says where the session starts: the project
 * the list is narrowed to, or, listing all projects, that it asks (owner, 2026-10-14: the reader
 * must always know which project a new session goes to).
 */
const CREATE_BUTTON: Readonly<Record<SessionRowTap, (project: string | undefined) => { label: string; place: string | undefined; picking: boolean }>> = {
  open: (project) => (project === undefined ? { label: "+ New session…", place: "Choose a project", picking: false } : { label: "+ New session", place: `in ${project}`, picking: false }),
  continue: () => ({ label: "✕ Continue from…", place: undefined, picking: true }),
};

/**
 * The one navigation surface: where you are, what is under it, and what you
 * can open.
 *
 * It replaces four surfaces that each navigated away from the others - the
 * projects sheet, the quick-access menu, the panel accordion - so a reader
 * could arrive somewhere with no way back. Here the path is the only
 * navigation: tapping a higher level widens, tapping a choice narrows, and
 * neither leaves the page. Only opening a session leaves, because that is the
 * thing the page exists to reach.
 */
export type NavigateKind = "sessions" | "machine" | "project";

/**
 * Work in progress is the shared bouncing dots, not a static green pip: a
 * still dot the owner had to squint at could not be told from the idle one,
 * and the transcript already animates work this way. Every category wears the
 * switcher's mark and words (B14); an unknown state wears none.
 */
/** The states that say nothing is going on: a plugin's state takes the idle dot's place, or the empty one of a session not known. */
const PLUGIN_STATE_SHOWS: ReadonlySet<NavigateSessionState> = new Set(["idle", "unknown"]);

function renderNavigateStateMark(state: NavigateSessionState, pluginState?: NavigateListState) {
  if (pluginState !== undefined && PLUGIN_STATE_SHOWS.has(state)) return html`<span class="session-state declared" data-tone=${pluginState.tone} role="img" title=${pluginState.label} aria-label=${pluginState.label}></span>`;
  if (state === "unknown") return nothing;
  const label = SESSION_STATE_LABELS[state];
  if (state === "opening") return renderOpeningStateMark(label);
  if (state === "working") {
    const dots = [0, 1, 2].map((index) => html`<span class="state-dot" style=${`animation-delay:${(index * 0.14).toFixed(2)}s`}></span>`);
    return html`<span class="session-state running" role="img" title=${label} aria-label=${label}><span class="state-dots">${dots}</span></span>`;
  }
  return html`<span class=${`session-state ${state}`} role="img" title=${label} aria-label=${label}></span>`;
}

/** What one render draws, worked out before it so the rows can be measured where they stand (`ListMotion`). */
interface NavigateView {
  readonly listed: Omit<NavigateInput, "query">;
  readonly model: ReturnType<typeof navigateModel>;
  readonly segments: readonly BreadcrumbSegment[];
  readonly sections: readonly NavigateSection[];
  readonly choices: readonly NavigateChoice[];
  /** The machines or projects in sections while a plugin contributes one; undefined lists `choices` as they are. */
  readonly choiceSections: readonly NavigateChoiceSection[] | undefined;
  /** Each row as list contributions see it, by row key. */
  readonly subjects: ReadonlyMap<string, NavigateListSubject>;
  /** Each row's plugin labels, by row key. */
  readonly labels: ReadonlyMap<string, readonly NavigateListLabel[]>;
  /** The state a plugin gives a row, by row key; drawn while the row has no state of its own. */
  readonly states: ReadonlyMap<string, NavigateListState>;
  /** Some row of the list has a label, so every tile reserves the line and the tiles keep one height. */
  readonly labelLine: boolean;
  /** The rows the list draws, in order: what `ListMotion` compares between renders. */
  readonly rowKeys: readonly string[];
}

/** The list a kind of choice belongs to, as list contributions name it. */
const CHOICE_LIST: Readonly<Record<NavigateLevel, NavigateChoiceList>> = {
  machine: "machines",
  project: "projects",
};

/**
 * What the reader sets on this page that makes the list another list. Lit
 * records which of them an update changed; any of them is a new scope, which
 * applies at once.
 */
const SCOPE_PROPERTIES = ["kind", "query", "pathProjectId", "foldRevision", "tilesPerRow"] as const;

function sessionRowKey(row: NavigateSessionRow): string {
  return `session:${row.machineId}:${row.session.id}`;
}

function choiceRowKey(choice: NavigateChoice): string {
  return `${choice.level}:${choice.id}`;
}

/** A session row as list contributions see it: the facts its section claim sees. */
function sessionSubject(row: NavigateSessionRow): NavigateListSubject {
  return { list: "sessions", machineId: row.machineId, sessionId: row.session.id, cwd: row.session.cwd, name: row.session.name, pinned: row.pinned, archived: shownArchived(row.session) };
}

/** What a selectable row carries into the selection: its id, its group, and the facts its bulk actions read. */
interface SelectableRow {
  readonly id: string;
  readonly group: NavigateBulkGroup;
  readonly facts: NavigateRowFacts;
}

/**
 * The lists a row can be dragged within (R11): the Pinned sessions, on the Projects page the
 * pinned projects and the rest, and on the Machines page the machines, each in its own order.
 * A row moves only within its own list.
 */
type DragList = "pinned-sessions" | "pinned-projects" | "projects" | "machines";

/** The group a Select key starts, per kind of list; machines have no bulk actions (bulk-selection.md). */
const SEARCH_WORDS: Readonly<Record<NavigateKind, string>> = { sessions: "sessions, #tags", machine: "machines", project: "projects" };

/** A row's group as its `data-select-group` names it. */
const SELECT_GROUP_OF: Readonly<Record<string, NavigateBulkGroup | undefined>> = { live: "live", archived: "archived", projects: "projects" };

const SELECT_KEY_GROUP: Readonly<Record<NavigateKind, NavigateBulkGroup | undefined>> = {
  sessions: "live",
  project: "projects",
  machine: undefined,
};

const GRID_KEYS: Record<NavigateGridKey, { title: string; label: string; inert: boolean }> = {
  return: { title: "Back", label: "Back to where you were", inert: false },
  fold: { title: "Close navigation panel", label: "Close navigation panel", inert: false },
  stay: { title: "Navigation", label: "Navigation", inert: true },
};

@customElement("app-navigate-page")
export class AppNavigatePage extends LitElement {
  @property({ attribute: false }) input?: Omit<NavigateInput, "query">;
  @property({ attribute: false }) onChoose?: (level: NavigateLevel, id: string) => void;
  @property({ attribute: false }) onWiden?: (level: NavigateLevel) => void;
  @property({ attribute: false }) onOpenSession?: (session: SessionInfo, machineId: string) => void;
  /** The session the reader tapped and is waiting for; its row answers the tap (D8). */
  @property({ attribute: false }) opening: PendingNavigation | undefined = undefined;
  /** New session, with the project the list is narrowed to; undefined lists all projects, and the app asks which. */
  @property({ attribute: false }) onCreateSession?: (projectId: string | undefined) => void;
  /**
   * The project New session would start in for a narrowing, named by the app that decides it, so
   * the button and the tap agree; undefined when the app would ask.
   */
  @property({ attribute: false }) newSessionTargetName?: (projectId: string | undefined) => string | undefined;
  /** Continue a session in a new one; absent where that cannot be offered. */
  @property({ attribute: false }) onContinueFrom?: (session: SessionInfo, machineId: string) => void;
  @property({ attribute: false }) onAddProject?: () => void;
  @property({ attribute: false }) onAddMachine?: () => void;
  @property({ attribute: false }) onClose?: () => void;
  @property({ attribute: false }) onMachinesVisibilityChange?: (owner: HTMLElement, visible: boolean) => void;
  @property({ type: Boolean }) foreground = true;
  /**
   * The page is the desktop's resident panel: one narrow column read with a mouse beside the chat.
   * The list's tools then float as one card over the list, a row takes one line of title, and the
   * search, the create key and Select share a line (owner, 2026-11-27). A phone's page and the
   * full-window overlay keep the layout they had.
   */
  @property({ type: Boolean, reflect: true }) panel = false;
  /**
   * Opens the Go to sheet; the host passes it on the phone, where Navigate is a page with no app
   * bar. It shows in every scope, with or without a chosen project: Go to also holds Settings and
   * Actions, so it is how the phone reaches them (owner, 2026-10-04).
   */
  /** Opens Go to, told what this page lists so Go to offers that scope's pages (go-to-scopes.md). */
  @property({ attribute: false }) onOpenGoTo?: (scope: NavigateListScope) => void;
  /**
   * The Settings key, for the desktop overlay, where nothing else on the page reaches Settings.
   * The phone host leaves it out: its Settings is a line in Go to, so the header is the path and
   * the Go to key, the same shape as the chat's header (owner, 2026-10-04: the path was cut to
   * "Lo…" behind four keys).
   */
  @property({ attribute: false }) onOpenSettings?: () => void;
  /** What the row menu does; the page names the action, the host performs it and answers "cancelled" when it was not taken, such as a removal its machine's reach refused at the press. */
  @property({ attribute: false }) onRowAction?: (kind: NavigateRowKind, id: string, action: NavigateRowActionId) => Promise<SelectionOutcome>;
  @property({ attribute: false }) canRenameSession = false;
  /** Whether the host can archive, restore and delete sessions of the machine this page lists. */
  @property({ attribute: false }) canArchiveSessions = false;
  @property({ attribute: false }) canCloseProject = false;
  /** Whether project menus offer Rename (the project's folder is renamed with it). */
  @property({ attribute: false }) canRenameProject = false;
  /** Why the listed machine cannot rename projects; Rename shows disabled with it. */
  @property({ attribute: false }) renameProjectUnavailable: string | undefined;
  /** Reads and writes the trust of a project's folder; absent means project menus omit trust. */
  @property({ attribute: false }) projectTrust?: ProjectTrustActions;
  private readonly trustItems = new ProjectTrustItems(this, () => this.projectTrust);
  /** The host renames and removes machines from their row, as Settings → Machines does (owner, 2026-10-14). */
  @property({ attribute: false }) canManageMachines = false;
  /** Project ids the reader pinned; the host owns the store. */
  @property({ attribute: false }) pinnedProjectIds: ReadonlySet<string> = new Set();
  /** How much of the machine-wide board has answered; emptiness is claimed only for a complete one. */
  @property({ attribute: false }) boardAnswer: BoardAnswer = "none";
  @property({ attribute: false }) loadingChoices = false;
  /** Why the browsed machine's projects are not listed, when a server said so; shown at the machine level instead of an empty list. */
  @property({ attribute: false }) projectsProblem: string | undefined;
  /** What the grid key in the page's top-left corner does; see GRID_KEYS. */
  @property({ type: String }) gridKey: NavigateGridKey = "stay";
  /** The host is carrying out a change the reader asked for from this list; its result applies without motion. */
  @property({ attribute: false }) readerChanging = false;
  /** Runs a bulk action on the selected rows; a press refused by the machine's known reach answers "cancelled". Absent, the selection offers no actions. */
  @property({ attribute: false }) onBulkAction?: (group: NavigateBulkGroup, action: NavigateBulkActionId, ids: readonly string[]) => Promise<SelectionOutcome>;
  /** Told when selecting starts, with the way out the back gesture takes, and when it ends. */
  @property({ attribute: false }) onSelectingChange?: (exit: (() => void) | undefined) => void;
  /** Selecting many rows (state diagram D9); the page draws what it says. */
  private readonly selection = new NavigateSelection((next, previous) => { this.selectionChanged(next, previous); });
  /** The reader put the Pinned section in a new order (R11): the whole order, for the scope the list stands in. */
  @property({ attribute: false }) onReorderPins?: (order: readonly string[], scopeProjectId: string | undefined) => void;
  /** The reader put the pinned projects, or the other projects, in a new order (R11). */
  @property({ attribute: false }) onReorderProjects?: (pinned: boolean, order: readonly string[]) => void;
  /** The reader put the machines in a new order (R11). */
  @property({ attribute: false }) onReorderMachines?: (order: readonly string[]) => void;
  /** Whether this page's projects are the selected machine's, which the host can reorder. */
  @property({ attribute: false }) canReorderProjects = false;
  /** What plugins add to the lists: labels, menu entries and the machines' and projects' sections; absent adds nothing. */
  @property({ attribute: false }) listEntries: NavigateListEntries | undefined;
  /** Dragging a row to another place within its list (R11, state diagram D9). */
  private readonly reorder = new NavigateReorder({
    order: (id) => this.dragIds(this.dragListOf(id), id),
    rowAt: (point, dragged) => this.dragRowAt(point, dragged),
    changed: () => { this.requestUpdate(); },
    drop: (id, order) => { this.dropped(this.dragListOf(id), order); },
    settleHold: () => { this.selection.pointerEnd(); },
  });
  /** The row lifted by the last render, so the next one can set it down. */
  private liftedKey: string | undefined;
  /** Where the pointer held the lifted row, relative to its box, measured on its first lifted render. */
  private dragGrab: ReorderPoint | undefined;
  @state() private query = "";
  /** What a tap on a session row does: open it, or continue it in a new session after New session's "Continue from…". */
  @state() private rowTap: SessionRowTap = "open";
  /** Rows re-sort live, but never under a finger; see `heldRowOrder`. */
  private readonly rowOrder = createHeldRowOrder<NavigateSessionRow>((row) => `${row.machineId}:${row.session.id}`);
  /** Holds a working session's place while it runs; see `ActivityClock`. */
  private readonly activityClock = new ActivityClock();
  /** Each list's folds, kept apart so a machines section never folds a session section of the same id. */
  private readonly folds: Readonly<Record<NavigateKind, ListFolds>> = { sessions: listFolds("navigate"), machine: listFolds("navigate-machines"), project: listFolds("navigate-projects") };
  private holdRecheck: ReturnType<typeof setTimeout> | undefined;
  /** Server changes to the rows slide into place; see `ListMotion`. */
  private readonly motion = new ListMotion();
  private view: NavigateView | undefined;
  /** The machine the list showed last render; another one is a new scope. */
  private shownMachineId: string | undefined;
  /** Until when a change to the rows counts as the reader's: the moment after any press or key in the app. */
  private readerQuietUntil = 0;
  private readonly noteReaderInput = (): void => {
    this.readerQuietUntil = Date.now() + TAP_SETTLE_MS;
  };

  constructor() {
    super();
    new MachineListPresenceController(this, () => this.foreground && this.kind === "machine", (visible) => { this.onMachinesVisibilityChange?.(this, visible); });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("keydown", this.cancelDragOnEscape, { capture: true });
    document.addEventListener("pointerdown", this.noteReaderInput, { capture: true, passive: true });
    document.addEventListener("keydown", this.noteReaderInput, { capture: true, passive: true });
  }

  override disconnectedCallback(): void {
    this.exitSelection();
    this.openedForVisit = new Set();
    this.reorder.cancel();
    document.removeEventListener("keydown", this.cancelDragOnEscape, { capture: true });
    document.removeEventListener("pointerdown", this.noteReaderInput, { capture: true });
    document.removeEventListener("keydown", this.noteReaderInput, { capture: true });
    this.rowOrder.release();
    if (this.holdRecheck !== undefined) clearTimeout(this.holdRecheck);
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues): void {
    const machineSwitched = this.shownMachineId !== undefined && this.input !== undefined && this.input.scope.machineId !== this.shownMachineId;
    if (machineSwitched) {
      this.pathProjectId = undefined;
      this.lastProjectId = undefined;
    }
    /** A query typed for one list, or on one machine, would filter the next to nothing: each starts clean, before it is drawn. */
    if (changed.has("kind") || machineSwitched) this.query = "";
    if (this.readerChanging || changed.get("readerChanging") === true) this.noteReaderInput();
    this.view = this.computeView();
    if (this.view === undefined) return;
    const machineId = this.view.listed.scope.machineId;
    const scopeChanged = SCOPE_PROPERTIES.some((name) => changed.has(name)) || machineId !== this.shownMachineId;
    if (changed.has("kind") || changed.has("pathProjectId") || machineId !== this.shownMachineId) {
      this.exitSelection();
      if (this.openedForVisit.size > 0) this.openedForVisit = new Set();
    }
    else this.pruneSelection();
    this.shownMachineId = machineId;
    this.motion.prepare(this.listBody(), this.view.rowKeys, { scopeChanged, readerActive: Date.now() < this.readerQuietUntil || this.reorder.state.phase !== "idle" });
  }

  protected override updated(): void {
    this.motion.play(this.listBody());
    this.placeLiftedRow();
  }

  /**
   * The lifted row follows the pointer: its box is measured where the list now puts it, and a
   * transform carries it to the pointer, keeping the spot it was held by under the finger. The row
   * the last render lifted is set down first.
   */
  private placeLiftedRow(): void {
    const state = this.reorder.state;
    const key = state.phase === "dragging" ? this.dragKey(this.dragListOf(state.id), state.id) : undefined;
    if (this.liftedKey !== undefined && this.liftedKey !== key) {
      const previous = this.rowWrap(this.liftedKey);
      previous?.classList.remove("lifted");
      previous?.style.removeProperty("transform");
      this.dragGrab = undefined;
    }
    this.liftedKey = key;
    if (state.phase !== "dragging" || key === undefined) return;
    const element = this.rowWrap(key);
    if (element === null) return;
    element.classList.add("lifted");
    element.style.removeProperty("transform");
    const box = element.getBoundingClientRect();
    const origin = this.reorder.pressOrigin ?? state.at;
    this.dragGrab ??= { x: origin.x - box.left, y: origin.y - box.top };
    element.style.transform = `translate(${String(Math.round(state.at.x - this.dragGrab.x - box.left))}px, ${String(Math.round(state.at.y - this.dragGrab.y - box.top))}px)`;
  }

  private rowWrap(key: string): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(`.row-wrap[data-motion-key="${CSS.escape(key)}"]`);
  }

  /** The list a dragged row belongs to, by what the page lists. */
  private dragListOf(id: string): DragList {
    if (this.kind === "sessions") return "pinned-sessions";
    if (this.kind === "machine") return "machines";
    return this.pinnedProjectIds.has(id) ? "pinned-projects" : "projects";
  }

  private dragKey(list: DragList, id: string): string {
    if (list === "pinned-sessions") return `session:${this.view?.listed.scope.machineId ?? ""}:${id}`;
    return list === "machines" ? `machine:${id}` : `project:${id}`;
  }

  /** The rows a dragged row moves among: its list's, and only those of its own section where the list has sections. */
  private dragIds(list: DragList, id: string): readonly string[] {
    const ids = this.listIds(list);
    const section = this.view?.choiceSections?.find((candidate) => candidate.choices.some((choice) => choice.id === id));
    if (section === undefined) return ids;
    const members = new Set(section.choices.map((choice) => choice.id));
    return ids.filter((candidate) => members.has(candidate));
  }

  /** A list's rows, in the order the page draws them: the Pinned section's of this machine, or one group of projects. */
  private listIds(list: DragList): readonly string[] {
    const view = this.view;
    if (view === undefined) return [];
    if (list === "pinned-sessions") {
      const section = view.sections.find((candidate) => candidate.ordering === "pins");
      return section === undefined ? [] : section.rows.filter((row) => row.machineId === view.listed.scope.machineId).map((row) => row.session.id);
    }
    if (list === "machines") return view.choices.filter((choice) => choice.level === "machine").map((choice) => choice.id);
    const pinned = list === "pinned-projects";
    return view.choices.filter((choice) => choice.level === "project" && this.pinnedProjectIds.has(choice.id) === pinned).map((choice) => choice.id);
  }

  private dragRowAt(point: ReorderPoint, dragged: string): string | undefined {
    const list = this.dragListOf(dragged);
    return this.dragIds(list, dragged).find((id) => {
      if (id === dragged) return false;
      const box = this.rowWrap(this.dragKey(list, id))?.getBoundingClientRect();
      return box !== undefined && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
    });
  }

  /**
   * The order applies on the page at once: the rows the press held are let go and the change counts
   * as the reader's, so nothing slides back to the old order or replays the move. A drag inside a
   * section saves its list's whole order, the section's rows in their new order where they stood.
   */
  private dropped(list: DragList, order: readonly string[]): void {
    this.rowOrder.release();
    this.noteReaderInput();
    if (list === "pinned-sessions") this.onReorderPins?.(order, this.pathProjectId);
    else if (list === "machines") this.onReorderMachines?.(mergedOrder(this.listIds(list), order));
    else this.onReorderProjects?.(list === "pinned-projects", mergedOrder(this.listIds(list), order));
  }

  private readonly cancelDragOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || this.reorder.state.phase !== "dragging") return;
    event.preventDefault();
    event.stopPropagation();
    this.reorder.cancel();
  };

  private readonly touchDrag = {
    handleEvent: (event: TouchEvent): void => {
      const touch = event.touches[0];
      if (touch === undefined) return;
      if (this.reorder.move({ x: touch.clientX, y: touch.clientY })) event.preventDefault();
    },
    passive: false,
  };

  private listBody(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".body");
  }

  private computeView(): NavigateView | undefined {
    const input = this.input;
    if (input === undefined) return undefined;
    const listed = this.listedInput(input);
    const model = navigateModel({ ...listed, query: this.query, activityAt: (row, rank) => this.activityClock.timeOf(`${row.machineId}:${row.session.id}`, rank, modifiedMs(row.session.modified)) });
    const segments = switcherBreadcrumb({
      machines: listed.machines,
      machineId: listed.scope.machineId,
      projects: listed.projects,
      projectId: listed.scope.projectId,
      folders: input.folders,
      folderPath: undefined,
    }).filter((segment) => segment.level !== "folder");
    const kind = this.kind;
    if (kind === "sessions") {
      const sections = this.draggedSections(this.orderedSections(model.sections));
      const rows = sections.flatMap((section) => section.rows);
      return { listed, model, segments, sections, choices: [], choiceSections: undefined, ...this.rowEntries(rows.map((row) => [sessionRowKey(row), sessionSubject(row)])), rowKeys: rows.map(sessionRowKey) };
    }
    const levelChoices = model.sections.flatMap((section) => section.choices).filter((choice) => choice.level === kind);
    const choices = this.draggedChoices(kind === "project" ? pinnedFirst(levelChoices, this.pinnedProjectIds) : levelChoices);
    const subjectOf = (choice: NavigateChoice) => this.choiceSubject(choice, listed);
    const choiceSections = this.listEntries === undefined ? undefined : navigateChoiceSections(CHOICE_LIST[kind], choices, this.listEntries.sections(CHOICE_LIST[kind]), subjectOf);
    const drawn = choiceSections?.flatMap((section) => section.choices) ?? choices;
    return { listed, model, segments, sections: [], choices, choiceSections, ...this.rowEntries(drawn.map((choice) => [choiceRowKey(choice), subjectOf(choice)])), rowKeys: drawn.map(choiceRowKey) };
  }

  /** Every row as list contributions see it, its plugin labels read once per draw, and whether the list reserves their line. */
  private rowEntries(rows: readonly (readonly [string, NavigateListSubject])[]): Pick<NavigateView, "subjects" | "labels" | "labelLine" | "states"> {
    const subjects = new Map(rows);
    const entries = this.listEntries;
    if (entries === undefined) return { subjects, labels: new Map(), labelLine: false, states: new Map() };
    const labels = new Map(rows.map(([key, subject]): [string, readonly NavigateListLabel[]] => [key, entries.labels(subject)]));
    const states = new Map(rows.flatMap(([key, subject]): [string, NavigateListState][] => {
      /** Only a session tile has a state mark to draw it in. */
      if (subject.list !== "sessions") return [];
      const state = entries.state(subject);
      return state === undefined ? [] : [[key, state]];
    }));
    return { subjects, labels, labelLine: [...labels.values()].some((line) => line.length > 0), states };
  }

  /** A machine or project choice as list contributions see it. */
  private choiceSubject(choice: NavigateChoice, listed: Omit<NavigateInput, "query">): NavigateListSubject {
    const subjects: Readonly<Record<NavigateLevel, () => NavigateListSubject>> = {
      machine: () => ({ list: "machines", machineId: choice.id }),
      project: () => ({
        list: "projects",
        machineId: listed.scope.machineId,
        projectId: choice.id,
        name: choice.label,
        path: listed.projects.find((project) => project.id === choice.id)?.path,
        pinned: this.pinnedProjectIds.has(choice.id),
      }),
    };
    return subjects[choice.level]();
  }

  /**
   * Every session on the machine, for the default view. Narrowing to a
   * project is a deliberate step down the path, not the starting point: the
   * list people want on opening is "what am I running", not "what is in the
   * folder I happen to be standing in".
   */
  @property({ attribute: false }) machineSessions: readonly SessionInfo[] = [];
  /** What a moved or returned session or project row of this machine says under its name, keyed `kind:id` (`instantActions.ts`). */
  @property({ attribute: false }) rowMarks: ReadonlyMap<string, InstantRowMark> = new Map();
  /** The same for machine rows, which this PI WEB's own roster holds. */
  @property({ attribute: false }) machineRowMarks: ReadonlyMap<string, InstantRowMark> = new Map();
  /** The Undo bar while an action taken on this page has its window open; it docks at the page's bottom (owner, 2026-10-21). */
  @property({ attribute: false }) undoBar: UndoBarView | undefined;
  @property({ attribute: false }) onUndo?: (actionId: number) => void;
  @property({ attribute: false }) onUndoPause?: (reason: string) => void;
  @property({ attribute: false }) onUndoResume?: (reason: string) => void;
  /** Tiles per row the reader chose for this layout (listTiles.ts); undefined keeps the width rule. */
  @property({ attribute: false }) tilesPerRow: ListTilesPerRow | undefined;

  /** Which kind of thing the page is listing; one page shows one kind. */
  @state() private kind: NavigateKind = "sessions";
  /** The project the reader stepped into on this page, if any. */
  @state() private pathProjectId: string | undefined = undefined;
  /** Bumped when the reader folds or unfolds a section, so the page draws the stored choice. */
  @state() private foldRevision = 0;
  /**
   * Sections an action opened for this visit only (owner, 2026-10-21): archiving into a folded
   * Archived shows the row landing there, and the reader's own fold choice is kept for next time.
   * The visit ends with the list (another kind, project or machine) or the page.
   */
  @state() private openedForVisit: ReadonlySet<string> = new Set();
  @state() private openMenuRowId: string | undefined = undefined;
  /** The open menu's plugin entries, asked once as it opens, so entries a plugin reads in later never move Archive or Remove under the reader's finger. */
  @state() private openMenuActions: readonly NavigateListAction[] = [];
  @state() private menuStyle = "";

  /** Open the page on one kind; the keyboard shortcuts name a kind, not a panel. */
  showKind(kind: NavigateKind): void {
    this.kind = kind;
  }

  /**
   * The project the scope switch names when the list shows the whole machine: the one the reader
   * last stepped into on this page, else the project of the session behind it.
   */
  @state() private lastProjectId: string | undefined = undefined;

  /**
   * The grid key is a two-place toggle (owner, 2026-10-04): from a page it opens Navigate, and on
   * Navigate it returns to that page. It always holds the window's top-left corner, drawn as the
   * place the reader is in (owner, 2026-10-16, replacing "absent with nowhere to return to" of
   * 2026-10-04). Widening the list is the scope switch's job, not this key's.
   */
  private renderQuickAccess() {
    const key = GRID_KEYS[this.gridKey];
    return html`<button
      type="button"
      class="quick-access current bar-key"
      data-corner-key="grid"
      aria-pressed="true"
      aria-disabled=${key.inert ? "true" : nothing}
      title=${key.title}
      aria-label=${key.label}
      @click=${() => { if (!key.inert) this.onClose?.(); }}
    >${renderGridIcon()}</button>`;
  }

  /**
   * `<project> | All projects` (owner, 2026-10-04): one tap narrows the list to a project or
   * widens it to the machine. The path stays the place indicator; it is no longer the only way out
   * of a project.
   */
  private renderScopeSwitch(projects: readonly { id: string; name: string }[], sessionProjectId: string | undefined) {
    const projectId = this.pathProjectId ?? this.lastProjectId ?? sessionProjectId;
    const project = projectId === undefined ? undefined : projects.find((candidate) => candidate.id === projectId);
    if (project === undefined) return nothing;
    const narrowed = this.pathProjectId !== undefined;
    return html`<div class="scope-switch" role="group" aria-label="Which sessions to list">
      <button type="button" class=${narrowed ? "scope current" : "scope"} aria-pressed=${narrowed ? "true" : "false"} title=${project.name} @click=${() => { this.narrowTo(project.id); }}><span class="scope-label">${project.name}</span></button>
      <button type="button" class=${narrowed ? "scope" : "scope current"} aria-pressed=${narrowed ? "false" : "true"} @click=${() => { this.widenToMachine(); }}><span class="scope-label">All projects</span></button>
    </div>`;
  }

  private narrowTo(projectId: string): void {
    if (this.pathProjectId === projectId) return;
    this.pathProjectId = projectId;
    this.lastProjectId = projectId;
    this.onChoose?.("project", projectId);
  }

  /** Only a project the reader stepped into is widened through the app: the machine-wide list needs no selection change. */
  private widenToMachine(): void {
    if (this.pathProjectId === undefined) return;
    this.pathProjectId = undefined;
    this.onWiden?.("project");
  }

  /**
   * A path level steps the page up to it, and every level above a project lists the machine
   * again; the list under the path is always the sessions there. Like the grid key, a project
   * level widens through the app only from a project the reader stepped into: on the
   * machine-wide page the tap changed nothing visible and dropped the session behind the page.
   */
  private pathStepPressed(level: BreadcrumbLevel): void {
    if (level === "folder") return;
    const steppedIn = this.pathProjectId !== undefined;
    this.pathProjectId = undefined;
    this.kind = "sessions";
    if (level !== "project" || steppedIn) this.onWiden?.(level);
  }

  showEverything(): void {
    this.pathProjectId = undefined;
    this.kind = "sessions";
    this.query = "";
  }

  private tapSessionRow(row: NavigateSessionRow, target: EventTarget | null): void {
    const tap = this.rowTap;
    this.rowTap = "open";
    if (ROW_TAP_REACHES[sessionRowKind(row.session)] === "menu") this.showRowMenu(sessionRowKey(row), target);
    else ROW_TAPS[tap](this, row);
  }

  /** Opens a row's menu at the row, as its ⋯ key does. */
  private showRowMenu(rowId: string, target: EventTarget | null): void {
    if (this.openMenuRowId !== rowId) this.toggleRowMenu(rowId, target);
  }

  override render() {
    const view = this.view;
    const input = this.input;
    if (view === undefined || input === undefined) return html`<slot name="app-row"></slot><p class="empty" role="status">Reading this machine…</p>`;
    const { listed, model, segments, choices } = view;
    const showsSessions = this.kind === "sessions";
    return html`
      <section class="navigate" @pointerdown=${this.pressGuard} @click=${this.holdReleaseGuard}>
        <div class="head-stack">
          <div class="list-head" ?inert=${isSelecting(this.selection.state)}>${this.renderBrowseHeader(segments, listed, input.scope.projectId, showsSessions)}</div>
          ${isSelecting(this.selection.state) ? this.renderSelection(this.selection.state) : nothing}
        </div>
        <div
          class=${this.tilesPerRow === undefined ? "body page-scroller" : `body page-scroller tiles-${String(this.tilesPerRow)}`}
          @pointerdown=${() => { this.rowOrder.hold(); }}
          @pointermove=${(event: PointerEvent) => { if (event.pointerType === "mouse") this.reorder.move({ x: event.clientX, y: event.clientY }); }}
          @pointerup=${(event: PointerEvent) => { this.letGoOfRows(); if (event.pointerType === "mouse") this.reorder.release(); }}
          @pointercancel=${(event: PointerEvent) => { this.letGoOfRows(); if (event.pointerType === "mouse") this.reorder.cancel(); }}
          @touchmove=${this.touchDrag}
          @touchend=${() => { this.reorder.release(); }}
          @touchcancel=${() => { this.reorder.cancel(); }}
        >
          ${showsSessions
            ? html`
                ${repeat(view.sections, (section) => section.id, (section) => this.renderSessionSection(section))}
                ${this.renderSessionsEmptyState(model.matchCount)}
              `
            : html`
                ${view.choiceSections === undefined
                  ? repeat(choices, choiceRowKey, (choice) => this.renderChoice(choice))
                  : repeat(view.choiceSections, (section) => section.id, (section) => this.renderChoiceSection(section))}
                ${this.renderChoicesStatus(choices, this.shownChoices(view))}
              `}
        </div>
        <undo-bar .view=${this.undoBar} .onUndo=${this.onUndo} .onPause=${this.onUndoPause} .onResume=${this.onUndoResume}></undo-bar>
      </section>
    `;
  }


  /**
   * Under the choices: a query that matches none of the rows on show says so (and where the matches
   * are, when only folded sections hold them); an empty list says so once the choices answered; while
   * they load there is nothing to claim, unless a server said why they cannot. A list with rows on
   * screen has answered, whatever else is still loading.
   */
  private renderChoicesStatus(choices: readonly NavigateChoice[], shown: readonly NavigateChoice[]) {
    const query = this.query.trim();
    const answered = !this.loadingChoices || choices.length > 0;
    if (query !== "" && answered && !shown.some((choice) => choiceMatchesQuery(choice, query))) {
      return html`<p class="empty" role="status">${choices.length === 0 ? `Nothing matches “${query}”.` : `What matches “${query}” is in a folded section.`}</p>`;
    }
    if (choices.length > 0) return nothing;
    if (this.loadingChoices) {
      return this.projectsProblem === undefined || this.pathProjectId !== undefined ? nothing : html`<p class="empty problem" role="status">${this.projectsProblem}</p>`;
    }
    return html`<p class="empty" role="status">Nothing to choose at this level.</p>`;
  }

  /** The choices on show: a folded section's are not, so neither Enter nor the status line counts them. */
  private shownChoices(view: NavigateView): readonly NavigateChoice[] {
    return view.choiceSections?.filter((section) => !this.sectionFolded(section)).flatMap((section) => section.choices) ?? view.choices;
  }

  /** The page's own header while browsing: the path, the kinds, the scope switch, and the list's search and create keys. */
  private renderBrowseHeader(segments: readonly BreadcrumbSegment[], listed: Omit<NavigateInput, "query">, sessionProjectId: string | undefined, showsSessions: boolean) {
    return html`
        <header class="path-bar">
          ${this.renderQuickAccess()}
          <div class="path-row">
            ${segments.map((segment, index) => html`
              ${index === 0 ? nothing : html`<span class="path-sep">${renderChevronRightIcon()}</span>`}
              <button
                type="button"
                class=${segment.chosen ? "path-step chosen" : "path-step"}
                title=${segment.label}
                @click=${() => { this.pathStepPressed(segment.level); }}
              ><span class="path-step-label">${segment.label}</span></button>
            `)}
          </div>
          <div class="path-bar-actions">
            ${this.onOpenSettings === undefined ? nothing : html`<button type="button" class="bar-key" aria-label="Settings" title="Settings" @click=${() => { this.onOpenSettings?.(); }}>${renderGearIcon()}</button>`}
            ${this.onOpenGoTo === undefined ? nothing : html`<button type="button" class="bar-key" data-corner-key="goTo" aria-label="Go to a view" title="Go to a view" aria-haspopup="dialog" @click=${() => { this.onOpenGoTo?.(this.pathProjectId === undefined ? { kind: "machine" } : { kind: "project", projectId: this.pathProjectId }); }}>${renderMenuIcon()}</button>`}
          </div>
        </header>
        <slot name="app-row"></slot>
        <div class="list-tools">
          <nav class="kinds" aria-label="What to list">
            ${this.renderKindTab("machine", "Machines", renderMachineIcon())}
            ${this.renderKindTab("project", "Projects", renderProjectIcon())}
            ${this.renderKindTab("sessions", "Sessions", renderChatIcon())}
          </nav>
          ${showsSessions ? this.renderScopeSwitch(listed.projects, sessionProjectId) : nothing}
          ${this.renderListHeader(showsSessions)}
        </div>
    `;
  }

  /** What the list on screen holds, for the search box's words. */
  private renderListHeader(showsSessions: boolean) {
    const words = SEARCH_WORDS[this.kind];
    return html`
        <div class="search-row">
          <input
            class="search"
            type="search"
            inputmode="search"
            autocomplete="off"
            spellcheck="false"
            enterkeyhint="search"
            aria-label=${`Search ${words}`}
            placeholder=${`Search ${words}`}
            .value=${this.query}
            @input=${(event: Event) => { if (event.target instanceof HTMLInputElement) this.query = event.target.value; }}
            @keydown=${(event: KeyboardEvent) => { this.searchKey(event); }}
          />
        </div>
        ${showsSessions ? this.renderTagSuggestions() : nothing}
        <div class="actions">
          ${showsSessions ? this.renderCreateSession() : this.renderAddChoice()}
          ${this.renderSelectKey()}
        </div>
    `;
  }

  private renderAddChoice() {
    const adds: Record<NavigateKind, { label: string; run: (() => void) | undefined } | undefined> = {
      sessions: undefined,
      project: { label: "+ Add project", run: this.onAddProject },
      machine: { label: "+ Add machine", run: this.onAddMachine },
    };
    const add = adds[this.kind];
    const run = add?.run;
    if (add === undefined || run === undefined) return nothing;
    return html`<button type="button" class="create" @click=${() => { run(); }}>${add.label}</button>`;
  }

  /** While the last search term is a `#` tag, the tags the listed rows carry that it can become, with how many rows carry each (B42). */
  private renderTagSuggestions() {
    const typed = typedTag(this.query);
    const counts = this.view?.model.tagCounts;
    if (typed === undefined || counts === undefined) return nothing;
    const suggestions = tagSuggestions(counts, typed);
    if (suggestions.length === 0) return nothing;
    return html`<div class="tag-suggestions" role="group" aria-label="Tags">
      ${suggestions.map((suggestion) => html`<button type="button" class="tag-suggestion" @click=${() => { this.pickTag(suggestion.tag); }}>#${suggestion.tag}<span class="tag-count">${suggestion.count}</span></button>`)}
    </div>`;
  }

  /**
   * Escape empties the search and keeps the page open; Enter opens the one row the search left, as
   * the quick switcher's search does.
   */
  private searchKey(event: KeyboardEvent): void {
    if (keyBelongsToInputMethod(event)) return;
    if (event.key === "Escape" && this.query !== "") {
      event.preventDefault();
      event.stopPropagation();
      this.query = "";
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || this.query.trim() === "") return;
    const open = this.onlyMatch();
    if (open === undefined) return;
    event.preventDefault();
    open();
  }

  /** The row the search left alone, as the way to open it. */
  private onlyMatch(): (() => void) | undefined {
    const view = this.view;
    if (view === undefined) return undefined;
    if (this.kind === "sessions") {
      const rows = view.sections.filter((section) => !this.sectionFolded(section)).flatMap((section) => section.rows);
      const row = rows.length === 1 ? rows[0] : undefined;
      return row === undefined ? undefined : () => { this.tapSessionRow(row, null); };
    }
    const query = this.query.trim();
    const matched = this.shownChoices(view).filter((choice) => choiceMatchesQuery(choice, query));
    const choice = matched.length === 1 ? matched[0] : undefined;
    return choice === undefined ? undefined : () => { this.openChoice(choice); };
  }

  private pickTag(tag: string): void {
    this.query = withTag(this.query, tag);
    this.renderRoot.querySelector<HTMLInputElement>(".search")?.focus();
  }

  /**
   * A quiet way into selecting for a mouse, which has no long press (owner, 2026-09-30); the
   * phone's hold is the gesture there, so the key stays off coarse pointers.
   */
  private renderSelectKey() {
    const group = SELECT_KEY_GROUP[this.kind];
    if (group === undefined || this.onBulkAction === undefined) return nothing;
    return html`<button type="button" class="select-key" @click=${() => { this.selection.dispatch({ type: "start", group }); }}>Select</button>`;
  }

  /**
   * Selecting lays its keys over the browsing header instead of replacing it (owner, 2026-10-09):
   * the header keeps its height, inert under the overlay, so no row moves when the page enters or
   * leaves selecting, and the row under the finger that held it is still under the finger. The
   * overlay lets the phone's header show through dimmed; off a touch screen it is opaque, and the
   * resident panel draws the actions where its tools card stands.
   */
  private renderSelection(state: Exclude<NavigateSelectionState, { phase: "browsing" }>) {
    const chosen = this.selectableRows().filter((row) => row.group === state.group && state.ids.has(row.id));
    const bar = {
      state,
      /** The actions of the group already chosen; while nothing is, the bar shows its hint instead. */
      actions: this.onBulkAction === undefined ? [] : navigateBulkActions(state.group, chosen),
      canSelectAll: this.selectAllTarget(state) !== undefined,
      onExit: () => { this.exitSelection(); },
      onSelectAll: () => {
        const target = this.selectAllTarget(state, this.groupInView());
        if (target !== undefined) this.selection.dispatch({ type: "select-all", ...target });
      },
      onChoose: (action: NavigateBulkActionId, ids: readonly string[]) => { void this.runBulkAction(state.group, action, ids); },
    };
    return html`
      <div class="selection-overlay">
        ${renderSelectionHeader(bar)}
        <div class="selection-card">${renderSelectionActions(bar)}</div>
      </div>
    `;
  }

  /**
   * What Select all takes: once a row is chosen, every visible row of its group not chosen yet;
   * while none is, every visible row of the group the reader looks at (`inView`, else the first in
   * list order). Undefined when that adds nothing.
   */
  private selectAllTarget(state: Exclude<NavigateSelectionState, { phase: "browsing" }>, inView?: NavigateBulkGroup): { group: NavigateBulkGroup; ids: string[] } | undefined {
    if (state.phase === "acting") return undefined;
    const group = state.ids.size > 0 ? state.group : inView ?? this.firstVisibleGroup();
    if (group === undefined) return undefined;
    const ids = this.visibleSelectableIds(group);
    return ids.some((id) => !state.ids.has(id)) ? { group, ids } : undefined;
  }

  /** The group of the first selectable row on screen, read from the list as it is scrolled. */
  private groupInView(): NavigateBulkGroup | undefined {
    const body = this.listBody();
    if (body === null) return undefined;
    const box = body.getBoundingClientRect();
    for (const row of body.querySelectorAll<HTMLElement>("[data-select-group]")) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > box.top && rect.top < box.bottom) return SELECT_GROUP_OF[row.dataset["selectGroup"] ?? ""];
    }
    return undefined;
  }

  private async runBulkAction(group: NavigateBulkGroup, action: NavigateBulkActionId, ids: readonly string[]): Promise<void> {
    const run = this.onBulkAction;
    if (run === undefined) return;
    this.selection.dispatch({ type: "choose", action });
    const outcome = await run(group, action, ids).catch((): SelectionOutcome => "cancelled");
    if (outcome === "done") this.openDestination(action);
    this.selection.dispatch({ type: "settled", outcome });
  }

  private async runRowAction(kind: NavigateRowKind, id: string, action: NavigateRowActionId): Promise<void> {
    const outcome = await this.onRowAction?.(kind, id, action).catch((): SelectionOutcome => "cancelled");
    if (outcome === "done") this.openDestination(action);
  }

  /**
   * An action that moves rows to another section unfolds it, so the rows are seen landing there
   * rather than vanishing (owner, 2026-10-21); only once it was taken, since a press refused at the
   * tap moves nothing.
   */
  private openDestination(action: NavigateRowActionId | NavigateBulkActionId): void {
    const sectionId = DESTINATION_SECTION[action];
    const section = sectionId === undefined ? undefined : this.view?.sections.find((candidate) => candidate.id === sectionId);
    if (section === undefined || !this.sectionFolded(section)) return;
    this.openedForVisit = new Set([...this.openedForVisit, section.id]);
  }

  private sectionFolded(section: Pick<NavigateSection, "id" | "foldedByDefault">): boolean {
    return this.folds[this.kind].isFolded(section.id, section.foldedByDefault === true) && !this.openedForVisit.has(section.id);
  }

  /** The reader's tap folds or opens a section; one an action opened for this visit folds back without touching the stored choice. */
  private toggleSection(section: Pick<NavigateSection, "id" | "foldedByDefault">): void {
    if (this.openedForVisit.has(section.id)) this.openedForVisit = new Set([...this.openedForVisit].filter((id) => id !== section.id));
    else this.folds[this.kind].toggle(section.id, section.foldedByDefault === true);
    this.foldRevision += 1;
  }

  /** A chosen row that left the list, or moved to the other group (restored on another device, say), leaves the selection. */
  private pruneSelection(): void {
    const state = this.selection.state;
    if (!isSelecting(state)) return;
    this.selection.dispatch({ type: "rows", ids: new Set(this.selectableRows().filter((row) => row.group === state.group).map((row) => row.id)) });
  }

  /** Leave selecting, from the way-out key, Escape, the back gesture, or a change of list. */
  exitSelection(): void {
    this.selection.dispatch({ type: "exit" });
  }

  private selectionChanged(next: NavigateSelectionState, previous: NavigateSelectionState): void {
    this.requestUpdate();
    if (isSelecting(next) === isSelecting(previous)) return;
    if (isSelecting(next)) {
      this.openMenuRowId = undefined;
      this.reorder.heldBySelection();
      document.addEventListener("keydown", this.escapeSelection, { capture: true });
      this.onSelectingChange?.(() => { this.exitSelection(); });
      /** The header holding the Select key turns inert, which drops its focus to the page: the keyboard picks up at the way out. */
      if (this.shadowRoot?.activeElement?.closest(".list-head") != null) void this.updateComplete.then(() => { this.renderRoot.querySelector<HTMLElement>(".selection-header .quick-access")?.focus(); });
      return;
    }
    document.removeEventListener("keydown", this.escapeSelection, { capture: true });
    this.onSelectingChange?.(undefined);
  }

  private readonly pressGuard = { handleEvent: (): void => { this.selection.pressStarted(); this.reorder.pressStarted(); }, capture: true };

  /** A click with no press behind it is neither a hold's release nor a drop's: a keyboard Enter or an assistive click goes to the row (round 10, P3). */
  private readonly holdReleaseGuard = { handleEvent: (event: MouseEvent): void => {
    if (event.detail === 0) return;
    this.selection.swallowHoldRelease(event);
    this.reorder.swallowDropClick(event);
  }, capture: true };

  private readonly escapeSelection = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.exitSelection();
  };

  /**
   * The rows a selection may hold, in list order. A session pinned on another machine stands in
   * this list but is acted on there, so it is not selectable here; neither is an archived one
   * where this host cannot change archives.
   */
  private selectableRows(): SelectableRow[] {
    const view = this.view;
    if (view === undefined) return [];
    if (this.kind !== "sessions") {
      return view.choices.flatMap((choice): SelectableRow[] => choice.level === "project"
        ? [{ id: choice.id, group: "projects", facts: { pinned: this.pinnedProjectIds.has(choice.id), closable: this.canCloseProject } }]
        : []);
    }
    return view.sections.flatMap((section) => section.rows.flatMap((row): SelectableRow[] => {
      const group = this.sessionGroup(row);
      return group === undefined ? [] : [{ id: row.session.id, group, facts: this.sessionFacts(row) }];
    }));
  }

  /** Select all takes what the reader can see: rows of folded sections stay as they are. */
  private visibleSelectableIds(group: NavigateBulkGroup): string[] {
    const view = this.view;
    if (view === undefined) return [];
    if (this.kind !== "sessions") {
      const folded = new Set((view.choiceSections ?? []).filter((section) => this.sectionFolded(section)).flatMap((section) => section.choices.map((choice) => choice.id)));
      return this.selectableRows().filter((row) => row.group === group && !folded.has(row.id)).map((row) => row.id);
    }
    return view.sections
      .filter((section) => !this.sectionFolded(section))
      .flatMap((section) => section.rows.filter((row) => this.sessionGroup(row) === group).map((row) => row.session.id));
  }

  /** The group an empty selection's Select all takes: the first one the reader can see, in list order. */
  private firstVisibleGroup(): NavigateBulkGroup | undefined {
    const view = this.view;
    if (view === undefined) return undefined;
    if (this.kind !== "sessions") return this.visibleSelectableIds("projects").length > 0 ? "projects" : undefined;
    return view.sections
      .filter((section) => !this.sectionFolded(section))
      .flatMap((section) => section.rows)
      .map((row) => this.sessionGroup(row))
      .find((group) => group !== undefined);
  }

  /** A row whose folder is gone is in Archived without being archived: neither group's bulk actions apply to it. */
  private sessionGroup(row: NavigateSessionRow): NavigateBulkGroup | undefined {
    if (row.machineId !== this.view?.listed.scope.machineId) return undefined;
    return SESSION_BULK_GROUP[sessionRowKind(row.session)](this.canArchiveSessions);
  }

  private sessionFacts(row: NavigateSessionRow): NavigateRowFacts {
    return { pinned: row.pins.global, archived: sessionRowKind(row.session) === "archived", archivable: this.canArchiveSessions && !isPendingStartSessionInfo(row.session), unread: this.input?.unreadSessionIds?.has(row.session.id) === true };
  }

  /** While selecting, a row that can be chosen leads with its mark instead of its icon: while nothing is chosen, a row of either group. */
  private rowIcon(group: NavigateBulkGroup | undefined, id: string, icon: unknown) {
    const selected = this.rowSelected(group, id);
    if (selected === undefined) return icon;
    return selected ? renderCheckIcon() : renderPendingRingIcon();
  }

  /** Whether a row is selected; undefined when it cannot be: not selecting, or another group already chosen. */
  private rowSelected(group: NavigateBulkGroup | undefined, id: string): boolean | undefined {
    const state = this.selection.state;
    if (!isSelecting(state) || group === undefined) return undefined;
    if (state.group === group) return state.ids.has(id);
    return state.ids.size === 0 ? false : undefined;
  }

  /**
   * The sections with their rows in the sequence this page opened with: a
   * refresh changes what a row says, never where it sits.
   */
  private orderedSections(sections: readonly NavigateSection[]): NavigateSection[] {
    const ordered = this.rowOrder.order(sections.flatMap((section) => section.rows), Date.now());
    const placeOf = new Map(ordered.map((row, index) => [`${row.machineId}:${row.session.id}`, index]));
    return sections
      .filter((section) => section.id !== "choices" && (section.rows.length > 0 || section.emptyText !== undefined))
      .map((section) => ({ ...section, rows: [...section.rows].sort((left, right) => (placeOf.get(`${left.machineId}:${left.session.id}`) ?? 0) - (placeOf.get(`${right.machineId}:${right.session.id}`) ?? 0)) }));
  }

  /** While a choice is dragged, its group stands in the order the drag would drop; the other group keeps its place. */
  private draggedChoices(choices: NavigateChoice[]): NavigateChoice[] {
    const state = this.reorder.state;
    if (state.phase !== "dragging") return choices;
    const moving = new Set(state.order);
    const inOrder = state.order.flatMap((id) => choices.filter((choice) => choice.id === id));
    const slots = choices.flatMap((choice, index) => (moving.has(choice.id) ? [index] : []));
    const placed = new Map(slots.map((slot, rank) => [slot, inOrder[rank]]));
    return choices.map((choice, index) => placed.get(index) ?? choice);
  }

  /** While a pinned row is dragged, the Pinned section stands in the order the drag would drop. */
  private draggedSections(sections: NavigateSection[]): NavigateSection[] {
    const state = this.reorder.state;
    if (state.phase !== "dragging") return sections;
    const place = new Map(state.order.map((id, index) => [id, index]));
    const placeOf = (row: NavigateSessionRow) => place.get(row.session.id) ?? state.order.length;
    return sections.map((section) => section.ordering === "pins" ? { ...section, rows: [...section.rows].sort((left, right) => placeOf(left) - placeOf(right)) } : section);
  }

  /**
   * Absence is not negation: while the host is still reading, an empty list
   * means "not known yet". Saying "No sessions here yet." at that moment is
   * how a tap that did work read as a tap that did nothing.
   */
  private renderSessionsEmptyState(matchCount: number) {
    const meaning = switcherEmptyMeaning({
      answer: this.boardAnswer,
      matchCount,
      query: this.query,
      scoped: this.pathProjectId !== undefined,
    });
    if (meaning.kind === "none" || meaning.kind === "unknown") return nothing;
    return html`<p class="empty" role="status">${meaning.message}</p>`;
  }

  /**
   * The path is the only scope control: standing on the machine lists every
   * session it runs, and stepping into a project narrows to that project.
   * There is no separate widen button - the path level above you is it.
   */
  private listedInput(input: Omit<NavigateInput, "query">): Omit<NavigateInput, "query"> {
    if (this.pathProjectId !== undefined) return input;
    return {
      ...input,
      scope: { ...input.scope, projectId: undefined, folderPath: undefined },
      // Pins are cross-machine and arrive already carrying their machine;
      // rebuilding them from this machine's list dropped the ones pinned
      // elsewhere.
      sessions: this.machineSessions,
    };
  }

  private renderKindTab(kind: NavigateKind, label: string, icon: unknown) {
    return html`<button
      type="button"
      class=${this.kind === kind ? "kind current" : "kind"}
      aria-pressed=${this.kind === kind ? "true" : "false"}
      @click=${() => { this.kind = kind; }}
    ><span class="kind-icon" data-kind=${kind}>${icon}</span><span class="kind-label">${label}</span></button>`;
  }

  private openChoice(choice: NavigateChoice): void {
    if (choice.level === "project") { this.pathProjectId = choice.id; this.lastProjectId = choice.id; }
    this.onChoose?.(choice.level, choice.id);
    this.kind = "sessions";
  }

  private renderChoice(choice: NavigateChoice) {
    const icon = choice.level === "machine" ? renderMachineIcon() : renderProjectIcon();
    const kind: NavigateRowKind = choice.level;
    const rowId = choiceRowKey(choice);
    const group: NavigateBulkGroup | undefined = choice.level === "project" ? "projects" : undefined;
    const selected = this.rowSelected(group, choice.id);
    const draggable = this.query.trim() === "" && (choice.level === "machine" ? this.onReorderMachines !== undefined : this.canReorderProjects);
    const readiness: TouchDragReadiness = choice.level === "machine" ? "long-press" : isSelecting(this.selection.state) ? "rest" : "batch-hold";
    const mark = (choice.level === "machine" ? this.machineRowMarks : this.rowMarks).get(`${choice.level}:${choice.id}`);
    return this.renderRowShell(rowId, kind, choice.id, choice.label, html`
      <button
        type="button"
        class=${`row${choice.current ? " current" : ""}${projectRowClass(choice)}${markClass(mark)}`}
        title=${choice.detail ?? choice.label}
        aria-pressed=${selected === undefined ? nothing : String(selected)}
        aria-disabled=${selected === undefined && isSelecting(this.selection.state) ? "true" : nothing}
        data-select-group=${group ?? nothing}
        @pointerdown=${(event: PointerEvent) => { this.selection.pointerDown(group, choice.id, event); if (draggable) this.reorder.mouseDown(choice.id, event); }}
        @pointermove=${(event: PointerEvent) => { this.selection.pointerMove(event); }}
        @pointerup=${() => { this.selection.pointerEnd(); }}
        @pointercancel=${() => { this.selection.pointerEnd(); }}
        @touchstart=${draggable ? (event: TouchEvent) => { this.reorder.touchStart(choice.id, event, readiness); } : nothing}
        @click=${(event: MouseEvent) => { if (this.selection.click(group, choice.id, event) === "row") this.openChoice(choice); }}
      >
        <span class="row-title"><span class="row-icon" data-kind=${choice.level}>${this.rowIcon(group, choice.id, icon)}</span>${kind === "project" && this.pinnedProjectIds.has(choice.id) ? html`<span class="pin" title="Pinned" aria-label="Pinned">${renderPinIcon()}</span>` : nothing}<span class="row-name">${choice.label}</span></span>
        ${mark !== undefined ? renderMark(mark) : choice.reachability !== undefined ? html`<span class="row-path reachability" data-state=${choice.reachability.state} title=${choice.reachability.reason ?? choice.reachability.text}><span class="reachability-dot" aria-hidden="true"></span>${choice.reachability.text}${choice.reachability.reason === undefined ? nothing : html`<span class="reachability-reason">: ${choice.reachability.reason}</span>`}</span>` : choice.detail === undefined ? nothing : html`<span class="row-path">${choice.detail}</span>`}
        ${this.renderLabelLine(rowId)}
      </button>
    `, {
      hasPath: choice.detail !== undefined || choice.reachability !== undefined,
      closable: kind === "project" && this.canCloseProject,
      pinned: kind === "project" && this.pinnedProjectIds.has(choice.id),
      renamable: kind === "machine" ? this.canManageMachines : this.canRenameProject,
      ...(kind === "project" && this.renameProjectUnavailable !== undefined ? { renameUnavailable: this.renameProjectUnavailable } : {}),
      removable: kind === "machine" && this.canManageMachines && choice.id !== LOCAL_MACHINE_ID,
    }, group, selected);
  }

  /**
   * One thing on the left, one control on the right. The row used to carry a
   * second line of path under the name and no way to act on it; the name is
   * what a list is scanned by, and everything you can do to the row lives
   * behind the menu beside it.
   */
  private renderRowShell(
    rowId: string,
    kind: NavigateRowKind,
    id: string,
    label: string,
    row: unknown,
    facts: { pinned?: boolean; projectPinned?: boolean | undefined; hasPath?: boolean; closable?: boolean; archived?: boolean; folderMissing?: boolean; archivable?: boolean; renamable?: boolean; renameUnavailable?: string; removable?: boolean; unread?: boolean },
    group: NavigateBulkGroup | undefined,
    selected: boolean | undefined,
  ) {
    const actions = navigateRowActions(kind, {
      ...facts,
      renamable: kind === "session" ? this.canRenameSession : facts.renamable === true,
    });
    const open = this.openMenuRowId === rowId;
    const selecting = isSelecting(this.selection.state);
    const subject = this.view?.subjects.get(rowId);
    const pluginActions = open ? this.openMenuActions : !selecting && subject !== undefined && actions.length <= 1 ? this.listEntries?.actions(subject) ?? [] : [];
    const menu = !selecting && (actions.length > 1 || pluginActions.length > 0);
    const { leading, destructive } = rowMenuParts(actions);
    const hostEntry = (action: NavigateRowAction) => html`
      <button type="button" role="menuitem" ?disabled=${action.unavailable !== undefined} title=${action.unavailable ?? nothing} @click=${() => { this.openMenuRowId = undefined; void this.runRowAction(kind, id, action.id); }}>${action.label}${action.unavailable === undefined ? nothing : html`<span class="action-menu-reason">${action.unavailable}</span>`}</button>
    `;
    return html`
      <div class=${`row-wrap${open ? " menu-open" : ""}${selected === true ? " selected" : ""}`} data-motion-key=${rowId} @contextmenu=${(event: MouseEvent) => { this.rowContextMenu(rowId, menu, group, id, event); }}>
        ${row}
        ${!menu ? nothing : html`
          <button
            type="button"
            class="action-menu-toggle"
            title="Actions"
            aria-label=${`Actions for ${label}`}
            aria-haspopup="menu"
            aria-expanded=${open ? "true" : "false"}
            @click=${(event: MouseEvent) => { this.toggleRowMenu(rowId, event.currentTarget); this.readTrustOnOpen(rowId, kind, id); }}
          >⋯</button>
        `}
        ${open && menu ? html`
          <div
            class="menu-scrim"
            @click=${() => { this.openMenuRowId = undefined; }}
          ></div>
          <div class="action-menu-panel" role="menu" aria-label=${`Actions for ${label}`} style=${this.menuStyle}>
            <p class="action-menu-subject">${label}</p>
            ${leading.map(hostEntry)}
            ${kind === "project" && this.view !== undefined ? this.trustItems.render(this.view.listed.scope.machineId, id) : nothing}
            ${pluginActions.map((action) => html`
              <button type="button" role="menuitem" data-plugin-action=${action.id} @click=${() => { this.openMenuRowId = undefined; action.run(); }}>${action.title}</button>
            `)}
            ${destructive.map(hostEntry)}
          </div>
        ` : nothing}
      </div>
    `;
  }

  /**
   * New session, and inside it "Continue from…" (owner 2026-10-08: no extra button, no hint line). The
   * menu offers an empty session or picking one to continue; while picking, the button itself says so
   * and a tap on it leaves. A machine that cannot continue sessions gets the plain button.
   */
  private renderCreateSession() {
    const button = CREATE_BUTTON[this.rowTap](this.newSessionTargetName?.(this.pathProjectId));
    const menu = this.onContinueFrom !== undefined && this.rowTap === "open";
    const fullName = button.place === undefined ? button.label : `${button.label} ${button.place}`;
    const short = this.panel && !button.picking;
    return html`
      <button
        type="button"
        class="create"
        title=${short ? fullName : nothing}
        aria-label=${short ? fullName : nothing}
        aria-pressed=${button.picking ? "true" : nothing}
        aria-haspopup=${menu ? "menu" : nothing}
        aria-expanded=${menu ? (this.openMenuRowId === NEW_SESSION_MENU ? "true" : "false") : nothing}
        @click=${(event: MouseEvent) => { CREATE_TAPS[this.rowTap](this, event.currentTarget); }}
      ><span class="create-label">${short ? "+ New" : button.label}</span>${button.place === undefined ? nothing : html`<span class="create-place">${button.place}</span>`}</button>
      ${this.openMenuRowId === NEW_SESSION_MENU ? html`
        <div class="menu-scrim" @click=${() => { this.openMenuRowId = undefined; }}></div>
        <div class="action-menu-panel" role="menu" aria-label="New session" style=${this.menuStyle}>
          <button type="button" role="menuitem" @click=${() => { this.openMenuRowId = undefined; this.onCreateSession?.(this.pathProjectId); }}>Empty session</button>
          <button type="button" role="menuitem" title="Start a new session that carries an existing session's whole history" @click=${() => { this.openMenuRowId = undefined; this.rowTap = "continue"; }}>Continue from…</button>
        </div>
      ` : nothing}
    `;
  }

  /** New session's tap: start one at once where nothing can be continued, otherwise open its menu. */
  tapNewSession(target: EventTarget | null): void {
    if (this.onContinueFrom === undefined) {
      this.onCreateSession?.(this.pathProjectId);
      return;
    }
    this.toggleRowMenu(NEW_SESSION_MENU, target);
  }

  /** The project the session list is narrowed to; undefined while it lists all projects. */
  get listedProjectId(): string | undefined {
    return this.pathProjectId;
  }

  /** Leave picking without continuing anything. */
  stopPicking(): void {
    this.rowTap = "open";
  }

  /**
   * A right-click opens the row's menu where the pointer is (R14). A touch long press fires the
   * same event on Android, and there the hold is selection's: the browser's own menu must not
   * open over it.
   */
  private rowContextMenu(rowId: string, menu: boolean, group: NavigateBulkGroup | undefined, id: string, event: MouseEvent): void {
    if (!contextMenuFromMouse(event)) {
      event.preventDefault();
      this.selection.touchContextMenu(group, id, event);
      return;
    }
    if (!menu) return;
    event.preventDefault();
    this.openMenuRowId = rowId;
    this.openMenuActions = this.pluginActionsOf(rowId);
    this.menuStyle = actionMenuPanelStyleAtPointer(event);
    if (group === "projects") this.readTrustOnOpen(rowId, "project", id);
  }

  /** A project row's menu reads the project's trust as it opens, on the machine the page lists. */
  private readTrustOnOpen(rowId: string, kind: NavigateRowKind, id: string): void {
    if (kind !== "project" || this.openMenuRowId !== rowId || this.view === undefined) return;
    void this.trustItems.load(this.view.listed.scope.machineId, id);
  }

  private toggleRowMenu(rowId: string, target: EventTarget | null): void {
    this.openMenuRowId = this.openMenuRowId === rowId ? undefined : rowId;
    this.openMenuActions = this.openMenuRowId === undefined ? [] : this.pluginActionsOf(this.openMenuRowId);
    this.menuStyle = this.openMenuRowId === undefined ? "" : actionMenuPanelStyle(target, { constrainTo: "viewport" });
  }

  /** A row's plugin menu entries now; none for a row the lists have no item for (New session's menu). */
  private pluginActionsOf(rowId: string): readonly NavigateListAction[] {
    const subject = this.view?.subjects.get(rowId);
    return subject === undefined ? [] : this.listEntries?.actions(subject) ?? [];
  }

  /** The name alone: the owner's call, after a row of hashes and then a line of
   *  state proved to be noise on a list whose job is to be scanned. */
  private renderSession(row: NavigateSessionRow, draggable: boolean) {
    const label = sessionLabel(row.session);
    const key = machineSessionKey(row.machineId, row.session.id);
    const opening = isOpeningKey(this.opening, key);
    const group = this.sessionGroup(row);
    const id = row.session.id;
    const kind = sessionRowKind(row.session);
    const tapOpensMenu = ROW_TAP_REACHES[kind] === "menu" && !isSelecting(this.selection.state);
    const selected = this.rowSelected(group, id);
    const mark = row.machineId === this.view?.listed.scope.machineId ? this.rowMarks.get(`session:${id}`) : undefined;
    return this.renderRowShell(sessionRowKey(row), "session", id, label, html`
      <button
        type="button"
        class=${`row session${row.current ? " current" : ""}${opening ? " opening" : ""}${SESSION_ROW_CLASS[kind]}${markClass(mark)}`}
        aria-current=${row.current ? "true" : "false"}
        aria-busy=${opening ? "true" : "false"}
        aria-pressed=${selected === undefined ? nothing : String(selected)}
        aria-disabled=${selected === undefined && isSelecting(this.selection.state) ? "true" : nothing}
        data-select-group=${group ?? nothing}
        aria-haspopup=${tapOpensMenu ? "menu" : nothing}
        aria-expanded=${tapOpensMenu ? String(this.openMenuRowId === sessionRowKey(row)) : nothing}
        title=${label}
        @pointerdown=${(event: PointerEvent) => { this.selection.pointerDown(group, id, event); if (draggable) this.reorder.mouseDown(id, event); }}
        @pointermove=${(event: PointerEvent) => { this.selection.pointerMove(event); }}
        @pointerup=${() => { this.selection.pointerEnd(); }}
        @pointercancel=${() => { this.selection.pointerEnd(); }}
        @touchstart=${draggable ? (event: TouchEvent) => { this.reorder.touchStart(id, event, isSelecting(this.selection.state) ? "rest" : "batch-hold"); } : nothing}
        @click=${(event: MouseEvent) => { if (this.selection.click(group, id, event) === "row") this.tapSessionRow(row, event.currentTarget); }}
      >
        <span class="row-title"><span class="row-icon" data-kind="session">${this.rowIcon(group, id, renderChatIcon())}</span>${row.pinned ? html`<span class="pin" title="Pinned" aria-label="Pinned">${renderPinIcon()}</span>` : nothing}<span class="row-name">${label}</span>${opening ? renderOpeningSpinner() : renderNavigateStateMark(row.state, this.view?.states.get(sessionRowKey(row)))}</span>
        ${this.opening?.key === key && this.opening.phase !== "going" ? html`<span class="row-path">${renderOpeningWords(this.opening, key)}</span>` : mark !== undefined ? renderMark(mark) : renderSessionPath(row)}
        ${this.renderLabelLine(sessionRowKey(row))}
      </button>
    `, { ...this.sessionFacts(row), projectPinned: row.pins.project, folderMissing: sessionRowKind(row.session) === "folder-gone" }, group, selected);
  }

  /**
   * The Archived group: one key that says how many there are and opens the rows. Collapsed
   * by default, because the list is scanned for what the reader works in.
   */
  /**
   * One foldable section (owner, 2026-10-04): its title, folded or open as the reader last left it
   * in this list, and its rows. A folded section, and one folded by default (Archived), says its
   * count, so a folded list still answers "how many"; one that is open and empty says so instead of
   * vanishing.
   */
  private renderSessionSection(section: NavigateSection) {
    const folded = this.sectionFolded(section);
    return html`
      ${this.renderSectionToggle(section, section.rows.length)}
      ${folded ? nothing : section.rows.length === 0 && section.emptyText !== undefined
        ? html`<p class="empty section-empty" role="status" data-motion-key=${`empty:${section.id}`}>${section.emptyText}</p>`
        : repeat(section.rows, sessionRowKey, (row) => this.renderSession(row, section.ordering === "pins" && row.machineId === this.view?.listed.scope.machineId && this.query.trim() === ""))}
    `;
  }

  /** A plugin-contributed section of machines or projects, drawn and folded like a session section (r145). */
  private renderChoiceSection(section: NavigateChoiceSection) {
    return html`
      ${this.renderSectionToggle(section, section.choices.length)}
      ${this.sectionFolded(section) ? nothing : repeat(section.choices, choiceRowKey, (choice) => this.renderChoice(choice))}
    `;
  }

  /** A section's title key: folded or open as the reader last left it, with its count while folded or folded by default. */
  private renderSectionToggle(section: Pick<NavigateSection, "id" | "title" | "foldedByDefault">, count: number) {
    const folded = this.sectionFolded(section);
    const title = section.foldedByDefault === true || folded ? `${section.title} (${String(count)})` : section.title;
    return html`<button
      type="button"
      class="section-toggle section-title"
      data-motion-key=${`section:${section.id}`}
      aria-expanded=${folded ? "false" : "true"}
      @click=${() => { this.toggleSection(section); }}
    ><span class="section-fold" aria-hidden="true">${renderDisclosureIcon(folded)}</span>${title}</button>`;
  }

  /** The row's plugin labels, on the line every tile of the list reserves once any of its rows has one. */
  private renderLabelLine(rowKey: string) {
    const view = this.view;
    if (view?.labelLine !== true) return nothing;
    return html`<span class="row-labels">${(view.labels.get(rowKey) ?? []).map((label) => html`<span class="row-label" data-plugin-label=${label.id}>${label.content}</span>`)}</span>`;
  }

  /** The finger lifted: the order still holds for a moment, then takes the live one. */
  private letGoOfRows(): void {
    const holdMs = this.rowOrder.letGo(Date.now());
    if (this.holdRecheck !== undefined) clearTimeout(this.holdRecheck);
    this.holdRecheck = setTimeout(() => { this.holdRecheck = undefined; this.requestUpdate(); }, holdMs);
  }


  static override styles = [css`${unsafeCSS(uiIconStyle)}`, css`${unsafeCSS(disclosureIconStyle)}`, interactiveSurfaceStyles, actionMenuStyles, pageScrollerStyles, sessionStateBadgeStyles, openingMarkStyles, selectionBarStyles, projectTrustItemStyles, css`
    .row.session.opening { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); }
    .row .row-title { flex: 1 1 auto; min-width: 0; }
    .row-name { min-width: 0; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; min-height: calc(2 * 1.3em); line-height: 1.3; overflow-wrap: anywhere; }
    .row.session { display: grid; align-content: center; gap: var(--pi-space-2); }
    /* Two lines of name, like the quick-access card: a one-line clamp turned
       every session into the same truncated prefix. */
    .row .row-title { display: flex; align-items: flex-start; gap: var(--pi-space-2); white-space: normal; }
    .session-state { flex: 0 0 auto; margin-left: auto; margin-top: calc(0.65em - var(--pi-dot-md) / 2); }
    /* The working mark is three dots in a row, not one dot: the shared badge
       box is a circle the width of a single dot, which cut the third one in
       half on the board. Only the animated mark widens; the still states keep
       the circle. */
    .session-state.running { width: auto; min-width: var(--pi-dot-md); overflow: visible; }
    /* A plugin's state is a ring, as the host's own "work still running" is: something about the
       session beyond its turn. Solid marks stay the host's. */
    .session-state.declared { background: transparent; border: 2px solid var(--declared-tone, var(--pi-muted)); animation: none; }
    .session-state.declared[data-tone="accent"] { --declared-tone: var(--pi-accent); }
    .session-state.declared[data-tone="success"] { --declared-tone: var(--pi-success); }
    .session-state.declared[data-tone="warning"] { --declared-tone: var(--pi-warning); }
    .session-state.declared[data-tone="danger"] { --declared-tone: var(--pi-danger); }
    /* One box, two things: the name on the left and the menu on the right
       live inside the same bordered row. The menu used to float outside the
       box, which read as a stray glyph beside the list. */
    /* A board of places, not a dense list: the tile is tall enough to read
       two lines without crowding and to be hit with a thumb anywhere on it. */
    .row-wrap { position: relative; display: block; height: 100%; --tile-menu-size: var(--pi-control-height); --tile-menu-inset: var(--pi-space-2); --tile-menu-top: var(--pi-space-1); }
    @media (pointer: coarse) { .row-wrap { --tile-menu-size: var(--pi-control-height-touch, 44px); --tile-menu-inset: var(--pi-space-4); --tile-menu-top: var(--pi-space-4); } }

    /* The open menu names its subject and the tile it belongs to lights up:
       a floating panel over a two-column board said nothing about which tile
       it was acting on. */
    .row-wrap.menu-open > .row { border-color: var(--pi-accent); }
    .row-wrap.selected > .row { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
    .row-wrap.lifted { z-index: 3; }
    .row-wrap.lifted > .row { border-color: var(--pi-accent); outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: 0; cursor: grabbing; }
    .head-stack { position: relative; flex: 0 0 auto; }
    .list-head { display: flex; flex-direction: column; }
    /* The kinds, the scope and the list's own keys are one group; only the desktop panel draws it as one. */
    .list-tools { display: contents; }
    .selection-overlay { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; background: var(--pi-bg-overlay); }
    .selection-overlay .selection-header { background: var(--pi-bg); }
    /* The scrim is for the phone's hold, which keeps the header in view under the finger. A mouse
       enters from the Select key, and the dimmed header the scrim let through read as a black
       box on the desktop (owner, 2026-11-30). */
    @media not (pointer: coarse) { .selection-overlay { background: var(--pi-bg); } }
    :host([panel]) .selection-card { flex: 1 1 auto; box-sizing: border-box; margin: var(--pi-space-2) var(--pi-space-4) 0; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); box-shadow: var(--pi-elevation-3); }
    :host([panel]) .selection-card .selection-actions, :host([panel]) .selection-card .selection-hint { padding: var(--pi-space-4); }
    .row[aria-disabled="true"] { opacity: var(--pi-disabled-opacity); }
    /* A hold is the row's own gesture: iOS must not start a callout or a text selection under it, which cancels the press. */
    .row-wrap > .row { -webkit-touch-callout: none; }
    .select-key { box-sizing: border-box; flex: 0 0 auto; min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-5); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-muted); font: inherit; cursor: pointer; }
    @media (pointer: coarse) { .select-key { display: none; } }
    /* One scrolling row of tag chips under the search, so typing a hash adds one row and no more; its
       padding holds each chip's 44px reach, which the scrolling row would otherwise clip. */
    .tag-suggestions { display: flex; gap: var(--pi-space-2); overflow-x: auto; padding: var(--pi-space-3) var(--pi-bar-inset); scrollbar-width: none; }
    .tag-suggestion { position: relative; flex: 0 0 auto; box-sizing: border-box; display: inline-flex; align-items: center; gap: var(--pi-space-2); min-height: var(--pi-control-height); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text-secondary); font: inherit; font-size: var(--pi-text-xs); cursor: pointer; }
    .tag-count { color: var(--pi-muted); }
    @media (hover: hover) { .tag-suggestion:hover { border-color: var(--pi-accent-border); } }
    .tag-suggestion:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-inset); }
    @media (pointer: coarse) { .tag-suggestion::after { content: ""; position: absolute; inset: calc((var(--pi-control-height) - var(--pi-control-height-touch)) / 2) 0; } }
    /* B35: the header's keys keep their drawn height and a finger reaches 44px. The kinds and the
       create key stand 4px apart, so their reach grows only up and down, laid from inside their 1px
       border; a path step and a scope clip their text in a span and the switch rounds its own ends,
       so the reach is not clipped, and the path row clips only sideways. */
    @media (pointer: coarse) {
      .kind, .create, .path-step, .scope { position: relative; }
      .kind::after, .create::after { content: ""; position: absolute; inset: calc((var(--pi-control-height-comfort) - var(--pi-control-height-touch)) / 2 - 1px) 0; }
      .scope::after { content: ""; position: absolute; inset: calc((var(--pi-control-height-comfort) - var(--pi-control-height-touch)) / 2) 0; }
      .path-step::after { content: ""; position: absolute; inset: calc((var(--pi-panel-header-control-height) - var(--pi-control-height-touch)) / 2 - 1px) 0; }
    }
    .action-menu-panel { min-width: 160px; }
    .row-wrap > .row { height: 100%; }
    .row-wrap .action-menu-toggle { position: absolute; top: var(--tile-menu-top); right: var(--tile-menu-inset); box-sizing: border-box; display: grid; place-items: center; width: var(--tile-menu-size); min-width: 0; height: var(--tile-menu-size); padding: 0; border: 1px solid transparent; border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-text-secondary); font: var(--pi-text-md)/1 var(--pi-font-ui); }
    /* With a mouse the corner reads as one line (owner, 2026-11-26): the key is the scale's smallest
       control and sits high enough that its centre is the title's first line, where the state dot
       already is, and its glyph is large and bright enough to read as a control. A finger keeps the
       44px key it had. */
    @media (pointer: coarse) { .row-wrap .action-menu-toggle { border-radius: var(--pi-radius-lg); color: var(--pi-muted); font: var(--pi-text-xs) var(--pi-font-ui); } }
    .row-wrap .action-menu-toggle:focus-visible { color: var(--pi-text); border-color: var(--pi-accent); }
    @media (hover: hover) { .row-wrap .action-menu-toggle:hover { color: var(--pi-text); border-color: var(--pi-accent); } }

    /* The desktop's resident panel (owner, 2026-11-27). The tools float as a card with the list
       passing under its lower edge; their controls keep the comfort height and take the list's own
       text size, so the header and the rows read at one scale; search, create and Select share a
       line; a row is one line of title over its place. */
    :host([panel]) .head-stack { z-index: 1; }
    :host([panel]) .list-tools { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-auto-flow: row dense; row-gap: var(--pi-space-4); margin: var(--pi-space-2) var(--pi-space-4) 0; padding: var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); box-shadow: var(--pi-elevation-3); }
    :host([panel]) .list-tools > * { grid-column: 1 / -1; margin: 0; padding: 0; }
    :host([panel]) .list-tools > .search-row { grid-column: 1; }
    :host([panel]) .list-tools > .search-row ~ .actions { grid-column: 2; padding-left: var(--pi-space-3); }
    :host([panel]) .list-tools > .search-row ~ .actions .create { flex: 0 0 auto; }
    :host([panel]) .kind, :host([panel]) .scope, :host([panel]) .search, :host([panel]) .create, :host([panel]) .select-key { font-size: var(--pi-text-base); }
    :host([panel]) .create { display: inline-flex; align-items: center; justify-content: center; padding: 0 var(--pi-space-5); color: var(--pi-accent); font-weight: var(--pi-weight-semibold); }
    :host([panel]) .create-place { display: none; }
    :host([panel]) .select-key { padding: 0 var(--pi-space-4); }
    :host([panel]) .body { margin-top: calc(-1 * var(--pi-space-6)); padding-top: calc(var(--pi-space-6) + var(--pi-space-5)); }
    :host([panel]) .row-name { -webkit-line-clamp: 1; min-height: 0; }
    :host([panel]) .row { min-height: 0; padding-top: var(--pi-space-6); padding-bottom: var(--pi-space-6); gap: var(--pi-space-3); }

    :host { display: block; min-height: 0; height: 100%; color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); user-select: none; -webkit-user-select: none; }
    .navigate { display: flex; flex-direction: column; min-height: 0; height: 100%; }
    ::slotted([slot="app-row"]) { flex: 0 0 auto; }
    .path-bar { box-sizing: border-box; flex: 0 0 auto; display: flex; align-items: center; gap: var(--pi-space-2); min-height: var(--pi-panel-header-height); padding: 0 var(--pi-bar-inset); border-bottom: 1px solid var(--pi-border); }
    /* The corner key stands where it stands on the conversation's bar (AppContextBar), and the
       rows under it keep its edge. */
    :host { --pi-bar-inset: var(--pi-chat-gutter); }
    /* No sideways scrolling on a phone: the path shares the width and each
       step ellipsises, so the whole scope is readable at a glance (owner). */
    .path-row { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: var(--pi-space-2); overflow: clip visible; }
    .path-step { box-sizing: border-box; flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; white-space: nowrap; min-height: var(--pi-panel-header-control-height); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text-secondary); font: inherit; cursor: pointer; }
    .path-step-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .path-step.chosen { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); color: var(--pi-text-bright); }
    .path-sep { flex: 0 0 auto; display: inline-grid; place-items: center; color: var(--pi-muted); }
    .path-sep .ui-icon { width: 14px; height: 14px; }
    /* The key back to every session this machine runs reads as the place the
       reader is in while that list is shown. */
    .quick-access.current.bar-key { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); color: var(--pi-accent); }
    .scope-switch { flex: 0 0 auto; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0; margin: var(--pi-space-3) var(--pi-bar-inset) 0; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); }
    .scope:first-child { border-radius: var(--pi-radius-sm) 0 0 var(--pi-radius-sm); }
    .scope:last-child { border-radius: 0 var(--pi-radius-sm) var(--pi-radius-sm) 0; }
    .scope { box-sizing: border-box; min-height: var(--pi-control-height-comfort); min-width: 0; display: inline-flex; align-items: center; justify-content: center; padding: 0 var(--pi-space-4); border: 0; background: var(--pi-surface); color: var(--pi-muted); font: inherit; font-size: var(--pi-text-sm); white-space: nowrap; cursor: pointer; }
    .scope-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .scope + .scope { border-left: 1px solid var(--pi-border); }
    .scope.current { background: var(--pi-selection-bg); color: var(--pi-accent); }
    .scope:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: calc(-1 * var(--pi-focus-ring-width)); }
    .path-bar-actions { flex: 0 0 auto; display: inline-flex; align-items: center; gap: var(--pi-space-3); }
    .kinds { flex: 0 0 auto; display: flex; gap: var(--pi-space-2); padding: var(--pi-space-3) var(--pi-bar-inset) 0; }
    .kind { box-sizing: border-box; flex: 1 1 0; min-width: 0; display: inline-flex; align-items: center; justify-content: center; gap: var(--pi-space-2); min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-3); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text-secondary); font: inherit; font-size: var(--pi-text-xs); cursor: pointer; }
    .kind.current { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); color: var(--pi-text-bright); }
    .kind-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .kind-icon, .row-icon { display: inline-grid; place-items: center; }
    .kind-icon .ui-icon, .row-icon .ui-icon { width: 14px; height: 14px; }
    /* One colour per kind, so a folder is never mistaken for a session. */
    [data-kind="session"] { color: var(--pi-accent); }
    [data-kind="folder"] { color: var(--pi-success); }
    [data-kind="project"] { color: var(--pi-purple); }
    [data-kind="machine"] { color: var(--pi-warning); }
    .row-icon { margin-right: var(--pi-space-3); }
    .row-title { display: inline-flex; align-items: center; }
    .search-row { flex: 0 0 auto; padding: var(--pi-space-3) var(--pi-bar-inset) 0; }
    .search { box-sizing: border-box; width: 100%; min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); font: var(--pi-control-font-size, 16px)/1.4 var(--pi-font-ui); }
    .actions { flex: 0 0 auto; display: flex; gap: var(--pi-space-3); padding: var(--pi-space-3) var(--pi-bar-inset) 0; }
    .create { box-sizing: border-box; flex: 1 1 0; display: grid; align-content: center; gap: var(--pi-space-1); min-height: var(--pi-control-height-comfort); padding: var(--pi-space-3) var(--pi-space-4); border: 1px solid var(--pi-accent-border); border-radius: var(--pi-radius-md); background: var(--pi-selection-bg); color: var(--pi-text-bright); font: inherit; cursor: pointer; }
    .create[aria-pressed="true"] { border-color: var(--pi-accent); }
    .create-label, .create-place { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .create-place { color: var(--pi-muted); font-size: var(--pi-text-2xs); }
    /* Two entries to a line: the owner reads this list as a board of places,
       and one tall row per screen line wasted half the width. */
    /* The quick-access board's shape, which the owner asked this page to
       follow: cards that fit the width, a two-line title, the place under it
       and the menu in the card's own corner. */
    .body { position: relative; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: var(--pi-space-3) var(--pi-bar-inset) var(--pi-space-5); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); align-content: start; gap: var(--pi-space-3); }
    @media (max-width: 430px) { .body { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); } }
    /* A chosen count replaces the width rule (listTiles.ts, owner 2026-10-06). */
    .body.tiles-1 { grid-template-columns: minmax(0, 1fr); }
    .body.tiles-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .section-title, .empty { grid-column: 1 / -1; }
    .row-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pi-muted); font-size: var(--pi-text-2xs); }
    .row-path.reachability { display: block; }
    .row-labels { display: flex; align-items: center; gap: var(--pi-space-3); min-width: 0; height: 1.5em; line-height: 1.5em; overflow: hidden; white-space: nowrap; color: var(--pi-muted); font-size: var(--pi-text-2xs); }
    .row-label { flex: 0 0 auto; display: inline-flex; align-items: center; max-height: 100%; }
    .reachability-dot { box-sizing: border-box; display: inline-block; width: var(--pi-dot-md); height: var(--pi-dot-md); margin-right: var(--pi-space-2); border-radius: 50%; vertical-align: middle; background: var(--pi-dim); }
    .reachability[data-state="online"] .reachability-dot { background: var(--pi-success); }
    .reachability[data-state="error"] .reachability-dot { background: var(--pi-danger); }
    .reachability[data-state="offline"] .reachability-dot { background: var(--pi-muted); }
    .reachability[data-state="checking"] .reachability-dot { visibility: hidden; }
    .reachability-reason { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .reachability[data-state="error"] { color: var(--pi-danger); }
    .row.folder-missing .row-name, .row.folder-missing .row-icon { color: var(--pi-muted); }
    .section-title { margin: var(--pi-space-5) 0 0; color: var(--pi-muted); font: var(--pi-text-2xs) var(--pi-font-ui); font-weight: var(--pi-weight-strong); letter-spacing: .08em; text-transform: uppercase; }
    /* A section title stands close to its own rows (owner, 2026-10-09: "the Pinned / Active
       margins are too tall"). The 44px coarse-pointer target no longer sets the box's height; a
       hit area reaches up over the margin and the grid gap above and down over the gap below,
       up to the neighbouring tiles but never onto them. */
    .section-toggle { position: relative; justify-self: start; display: inline-flex; align-items: center; gap: var(--pi-space-2); box-sizing: border-box; padding: var(--pi-space-3) var(--pi-space-2); border: 1px solid transparent; border-radius: var(--pi-radius-md); background: transparent; cursor: pointer; text-align: start; }
    .section-toggle::after { content: ""; position: absolute; inset: calc(-1 * var(--pi-space-7)) 0 calc(-1 * var(--pi-space-3)); }
    .section-toggle:focus-visible { border-color: var(--pi-accent); }
    .section-fold { display: inline-grid; place-items: center; width: 12px; height: 12px; }
    .section-empty { margin: 0 0 var(--pi-space-2); }
    .row { box-sizing: border-box; display: grid; gap: var(--pi-space-2); width: 100%; min-height: calc(var(--pi-row-min-height, 48px) + var(--pi-space-6)); padding: var(--pi-space-4) calc(var(--tile-menu-inset) + var(--tile-menu-size) + var(--pi-space-2)) var(--pi-space-4) var(--pi-space-5); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); font: inherit; text-align: start; cursor: pointer; }
    .row.current { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); }
    /* A row the machine sent back keeps its place with the reason under its name for a moment. */
    .row.returned { border-color: var(--pi-danger); }
    .row-path.mark-pending { color: var(--pi-dim); }
    .row-path.mark-returned { color: var(--pi-danger); }
    .row-title { min-width: 0; overflow: hidden; }
    .row-detail { min-width: 0; display: flex; gap: var(--pi-space-3); overflow: hidden; color: var(--pi-muted); font-size: var(--pi-text-2xs); white-space: nowrap; }
    .pin { display: inline-flex; align-items: center; margin-right: var(--pi-space-2); color: var(--pi-accent); }
    .pin .ui-icon { width: 14px; height: 14px; }
    .empty { margin: var(--pi-space-5) 0; color: var(--pi-muted); font-size: var(--pi-text-xs); }
    .empty.problem { color: var(--pi-danger); font-size: var(--pi-text-sm); overflow-wrap: anywhere; }
  `, barKeyStyles];
}


declare global {
  interface HTMLElementTagNameMap {
    "app-navigate-page": AppNavigatePage;
  }
}

/**
 * A pin means "keep this close", so a pinned project leads the board, in the order the reader
 * dragged the pins into (R11); the rest keep the order the model gave them.
 */
function pinnedFirst<T extends { id: string }>(choices: readonly T[], pinned: ReadonlySet<string>): T[] {
  return [...[...pinned].flatMap((id) => choices.filter((choice) => choice.id === id)), ...choices.filter((choice) => !pinned.has(choice.id))];
}

/** The section an action moves its rows into. */
const DESTINATION_SECTION: Readonly<Record<NavigateRowActionId | NavigateBulkActionId, string | undefined>> = {
  open: undefined,
  pin: undefined,
  unpin: undefined,
  "pin-project": undefined,
  "unpin-project": undefined,
  rename: undefined,
  archive: "archived",
  restore: "active",
  "delete-archived": undefined,
  "continue-elsewhere": undefined,
  "copy-path": undefined,
  "close-project": undefined,
  "remove-machine": undefined,
  "mark-read": undefined,
};

/** Which bulk actions a session row takes, by what it is: a row whose folder is gone takes none (it is in Archived without being archived). */
const SESSION_BULK_GROUP: Readonly<Record<SessionRowKind, (canArchive: boolean) => NavigateBulkGroup | undefined>> = {
  live: () => "live",
  archived: (canArchive) => (canArchive ? "archived" : undefined),
  "folder-gone": () => undefined,
  "project-gone": () => "live",
};

/** The class a session row adds for what it is: a row whose folder is gone is drawn muted. */
const SESSION_ROW_CLASS: Readonly<Record<SessionRowKind, string>> = { live: "", archived: "", "folder-gone": " folder-missing", "project-gone": " folder-missing" };

/** The line under a session's name: its folder; a folder that is gone says so, its full path in the line's title (owner, 2026-11-14). */
const SESSION_PATH_LINE: Readonly<Record<SessionRowKind, (row: NavigateSessionRow) => { readonly text: string; readonly title: string | undefined }>> = {
  live: (row) => ({ text: row.path, title: undefined }),
  archived: (row) => ({ text: row.path, title: undefined }),
  "folder-gone": (row) => ({ text: `Folder missing${row.path === "" ? "" : ` · ${row.path}`}`, title: row.session.cwd }),
  "project-gone": (row) => ({ text: `Project removed${row.path === "" ? "" : ` · ${row.path}`}`, title: row.session.cwd }),
};

function renderSessionPath(row: NavigateSessionRow) {
  const line = SESSION_PATH_LINE[sessionRowKind(row.session)](row);
  return line.text === "" ? nothing : html`<span class="row-path" title=${line.title ?? nothing}>${line.text}</span>`;
}

/** A row's class for its mark: the danger border on a row that went back. */
function markClass(mark: InstantRowMark | undefined): string {
  return mark?.tone === "returned" ? " returned" : "";
}

/** The line under a moved or returned row's name: still on its way, not confirmed yet, or why it came back. */
function renderMark(mark: InstantRowMark) {
  return html`<span class=${`row-path mark-${mark.tone}`} title=${mark.words}>${mark.words}</span>`;
}

/** Each tap mode's action on the New session button. */
const CREATE_TAPS: Readonly<Record<SessionRowTap, (page: AppNavigatePage, target: EventTarget | null) => void>> = {
  open: (page, target) => { page.tapNewSession(target); },
  continue: (page) => { page.stopPicking(); },
};

/**
 * What a tap on a session row reaches, by what the row is, in every tap mode, as session search's
 * `ROW_TAP`: a row whose folder is gone can neither open nor be continued from, so its tap shows its
 * menu in place, where Continue in another folder is. The open path closed the list first and refused
 * only then (review of the folder-gone lists, round 2, P1), and picking it in Continue from… failed
 * (round 3, P3). The row tells assistive technology the same.
 */
const ROW_TAP_REACHES: Readonly<Record<SessionRowKind, "row" | "menu">> = { live: "row", archived: "row", "folder-gone": "menu", "project-gone": "row" };

/** Each tap mode's action on a row its tap reaches. */
const ROW_TAPS: Readonly<Record<SessionRowTap, (page: AppNavigatePage, row: NavigateSessionRow) => void>> = {
  open: (page, row) => { page.onOpenSession?.(row.session, row.machineId); },
  continue: (page, row) => { page.onContinueFrom?.(row.session, row.machineId); },
};
