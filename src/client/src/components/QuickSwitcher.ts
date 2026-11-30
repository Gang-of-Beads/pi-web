import { searchPlaceholder } from "../keyboardShortcuts";
import { barKeyStyles } from "./appShell/panelHeaderStyles";
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { renderCheckIcon, renderChevronRightIcon, renderCrossIcon, renderPinIcon, uiIconStyle } from "./uiIcons.js";
import { reconcileBreadcrumbFilter, switcherBreadcrumb, type BreadcrumbLevel } from "../switcherBreadcrumb";
import { switcherEmptyMeaning, switcherScopeNotice } from "../switcherEmptyMeaning";
import type { BoardAnswer } from "../sync/sessionBoard";
import { switcherInitialFocus, touchPrimaryPointer } from "../keyboardDismissal";
import { customElement, property, state } from "lit/decorators.js";
import type { Machine, Project, SessionInfo, Workspace } from "../api";
import { quickSwitcherFilterSessions, quickSwitcherModel, quickSwitcherSessionSubtitle, sessionSubtitle, quickSwitcherWorkspaces, type QuickSwitcherFilter, type QuickSwitcherGroup, type QuickSwitcherModel } from "../quickSwitcher";
import { heldQuickOpenOrder, movedQuickOpenKey, quickOpenPreselect, quickOpenRow, quickOpenRowKey, rankQuickOpen, type QuickOpenRow, type QuickOpenScope, type RecentOpen } from "../quickOpen";
import { LongPressTracker } from "../longPress";
import { renderSessionRowIndicator, sessionRowIndicator } from "./sessionRowIndicator";
import type { SessionStateBadgeKind } from "./activityBadge";
import { sessionStateBadgeStyles } from "./sessionStateBadgeStyles";
import { sessionLabel } from "../sessionLabels";
import { keyBelongsToInputMethod, keyboardEventOriginatesFromNativeActivationControl } from "./keyboardEventTarget";
import "./ModalSurface";
import { scrollWhenSelected } from "./scrollWhenSelected";
import { interactiveSurfaceStyles } from "./shared";
import { actionMenuPanelStyle, actionMenuPanelStyleAtPointer, contextMenuFromMouse } from "./actionMenu.js";
import { machineSessionKey, machineWorkspaceKey } from "../machineKeys";
import type { PendingNavigation } from "../navigationIntent";
import { isOpeningKey, openingMarkStyles, renderOpeningSpinner, renderOpeningWords } from "./openingMark";
import { ActivityClock, CORE_SESSION_SECTIONS, modifiedMs, sessionRowKind, type SessionRowKind, type SessionSectionDefinition } from "../sessionOrder";
import { createHeldRowOrder } from "../heldRowOrder";
import { listFolds } from "../listFolds";
import { disclosureIconStyle, renderDisclosureIcon } from "./disclosureIcon.js";

/**
 * One-surface session switcher for touch layouts.
 *
 * Creating and opening are the two things done constantly on a phone, and both
 * previously required walking the navigation accordion one section at a time.
 * This sheet puts the create action, a search field, the recent sessions, and
 * the sibling workspaces on a single scrollable surface, so neither task needs
 * a drill-down.
 */
@customElement("quick-switcher")
export class QuickSwitcher extends LitElement {
  /** How much of the machine-wide board has answered; emptiness is claimed only for a complete one. */
  @property({ attribute: false }) boardAnswer: BoardAnswer = "none";
  @property({ attribute: false }) sessions: readonly SessionInfo[] = [];
  /** The key that opens the switcher, as the reader has it bound; shown in the search box. */
  @property({ attribute: false }) openerShortcut: string | undefined;
  @property({ attribute: false }) workspaces: readonly Workspace[] = [];
  @property({ attribute: false }) selectedSession?: SessionInfo;
  @property({ attribute: false }) selectedWorkspace?: Workspace;
  @property({ attribute: false }) activeSessionIds: ReadonlySet<string> = new Set();
  @property({ attribute: false }) waitingSessionIds: ReadonlySet<string> = new Set();
  @property({ attribute: false }) unreadSessionIds: ReadonlySet<string> = new Set();
  /** The open session, ranked as still unread while its row holds its place (`openRowHold.ts`). */
  @property({ attribute: false }) heldOpenSessionId: string | undefined;
  /** Core's and the plugins' session sections, in order (navigation-lists.md section 4). */
  @property({ attribute: false }) sessionSections: readonly SessionSectionDefinition[] = CORE_SESSION_SECTIONS;
  /** Holds a working session's place while it runs; see `ActivityClock`. */
  private readonly activityClock = new ActivityClock();
  private readonly folds = listFolds("quick-switcher");
  /** Bumped when the reader folds or unfolds a section, so the sheet draws the stored choice. */
  @state() private foldRevision = 0;
  /** Rows re-sort live, but never under a finger; see `heldRowOrder`. */
  private readonly rowOrder = createHeldRowOrder<SessionInfo>((session) => this.rowKey(session));
  private holdRecheck: ReturnType<typeof setTimeout> | undefined;
  /** Sessions the daemon reported as cut off by a restart. */
  @property({ attribute: false }) interruptedSessionIds: ReadonlySet<string> = new Set();
  /** Sessions whose agent stopped on an error; listed above everything else. */
  @property({ attribute: false }) errorSessionIds: ReadonlySet<string> = new Set();
  /** The browsed machine's global session pins. */
  @property({ attribute: false }) pinnedSessionIds: ReadonlySet<string> = new Set();
  /** Projects offered as context filters. */
  @property({ attribute: false }) projects: readonly Project[] = [];
  @property({ attribute: false }) machines: readonly Machine[] = [];
  @property({ attribute: false }) browseMachineId = "";
  @property({ attribute: false }) onSelectMachine?: (machineId: string) => void;
  @property({ type: Boolean }) browsingElsewhere = false;

  protected override willUpdate(changed: Map<string, unknown>): void {
    // A filter chosen on one machine's tab must not judge another machine's
    // rows: a leftover workspace path renders a false "No sessions yet."
    if (changed.has("browseMachineId") && changed.get("browseMachineId") !== undefined) this.filter = {};
    this.list = this.ranked() ? this.rankedList() : this.groupedList();
    this.placeCursor();
  }

  /** Whether the list is the ranked one: every machine, or a query on this one. */
  private ranked(): boolean {
    return this.scope === "all" || this.query.trim() !== "";
  }

  private rankedList(): SwitcherList {
    const rows = rankQuickOpen(this.scope === "all" ? this.everywhere : this.machineRows(), this.query, this.recent);
    const signature = `${this.scope}\u0000${this.query.trim().toLowerCase()}`;
    const keys = heldQuickOpenOrder(this.heldRanked?.signature === signature ? this.heldRanked.keys : undefined, rows.map(quickOpenRowKey));
    this.heldRanked = { signature, keys };
    const byKey = new Map(rows.map((row) => [quickOpenRowKey(row), row]));
    const drawn = keys.flatMap((key) => { const row = byKey.get(key); return row === undefined ? [] : [row]; });
    return { kind: "ranked", rows: drawn, keys: drawn.map(quickOpenRowKey) };
  }

  /** This machine's sessions as ranked rows, inside the path's project and folder. */
  private machineRows(): QuickOpenRow[] {
    const machine = { id: this.rowsMachineId, name: this.machines.find((candidate) => candidate.id === this.rowsMachineId)?.name ?? "" };
    return quickSwitcherFilterSessions(this.sessions, this.filter, this.workspaces).map((session) => quickOpenRow(session, machine, this.workspaces, this.projects));
  }

  private groupedList(): SwitcherList {
    this.heldRanked = undefined;
    const model = this.model();
    const held = this.rowOrder.order(model.groups.flatMap((group) => group.sessions), Date.now());
    const open = new Set(model.groups.filter((group) => !this.folds.isFolded(group.id, group.foldedByDefault === true)).flatMap((group) => group.sessions));
    const keys = held.filter((session) => open.has(session) && sessionRowKind(session) !== "folder-gone").map((session) => this.rowKey(session));
    return { kind: "groups", model, held, keys };
  }

  /**
   * The keyboard starts on the session most likely wanted (owner, 2026-11-30): the one opened before
   * this one, or the best match. It stays on its row while rows arrive, and is placed again for a new
   * query or scope, or when its row is gone.
   */
  private placeCursor(): void {
    const signature = `${this.scope}\u0000${this.query.trim().toLowerCase()}`;
    const keys = this.list.keys;
    if (this.cursorFor !== signature) this.cursorSteered = false;
    const kept = this.cursorFor === signature && this.cursorKey !== undefined && keys.includes(this.cursorKey);
    /** Until the reader moves it, an empty query's cursor goes on looking for the session opened before, whose machine may answer later; the rows stay put. */
    if (kept && (this.cursorSteered || this.query.trim() !== "")) return;
    const next = quickOpenPreselect(keys, this.query, this.recent, this.currentSessionKey);
    if (kept && next === this.cursorKey) return;
    this.cursorMoved = this.cursorMoved || next !== this.cursorKey;
    this.cursorKey = next;
    if (next !== undefined) this.cursorFor = signature;
  }
  /** Four-state session badge per session, computed upstream. */
  @property({ attribute: false }) sessionStates: ReadonlyMap<string, SessionStateBadgeKind> = new Map();
  @property({ type: Boolean }) canStartSession = false;
  /** The project New session starts in; undefined when it asks which. */
  @property({ attribute: false }) newSessionIn: string | undefined;
  @property({ attribute: false }) onCreateSession?: () => void;
  @property({ attribute: false }) onOpenSession?: (session: SessionInfo) => void;
  /** The session the reader tapped and is waiting for, and the machine these rows live on (D8). */
  @property({ attribute: false }) opening: PendingNavigation | undefined = undefined;
  @property({ attribute: false }) rowsMachineId = "";
  @property({ attribute: false }) onSelectWorkspace?: (workspace: Workspace) => void;
  @property({ attribute: false }) onBrowse?: () => void;
  /** Opens settings from the menu, so the phone's one menu key reaches it. */
  @property({ attribute: false }) onOpenSettings?: () => void;
  @property({ attribute: false }) onClose?: () => void;
  @property({ attribute: false }) onTogglePin?: (session: SessionInfo) => void;
  @property({ attribute: false }) onRenameSession?: (session: SessionInfo, name: string) => void | Promise<void>;
  /** Continues a session whose folder is gone in another folder, as Navigate's row menu does. */
  @property({ attribute: false }) onContinueElsewhere?: (session: SessionInfo) => void;
  /** Which machines the list searches: the reader's toggle, kept by the app (owner, 2026-11-30). */
  @property({ attribute: false }) scope: QuickOpenScope = "machine";
  @property({ attribute: false }) onScopeChange?: (scope: QuickOpenScope) => void;
  /** Every machine's sessions this browser knows, for the all-machines scope. */
  @property({ attribute: false }) everywhere: readonly QuickOpenRow[] = [];
  /** The machines whose sessions have not all answered yet, by name. */
  @property({ attribute: false }) unanswered: readonly string[] = [];
  /** The sessions this browser opened, newest first. */
  @property({ attribute: false }) recent: readonly RecentOpen[] = [];
  /** The session on screen, as a machine session key; the keyboard does not start on it. */
  @property({ attribute: false }) currentSessionKey: string | undefined;
  /** Opens a session of any machine. */
  @property({ attribute: false }) onOpenRow?: (session: SessionInfo, machineId: string) => void;

  @state() private query = "";
  @state() private filter: QuickSwitcherFilter = {};
  @state() private openMenuSessionId: string | undefined;
  @state() private menuStyle = "";
  /** Which breadcrumb level has its options open, if any. */
  @state() private openLevel: BreadcrumbLevel | undefined;
  @state() private renamingSessionId: string | undefined;
  /** The row the keyboard is on, VS Code's active item: Enter opens it. */
  @state() private cursorKey: string | undefined;
  /** The query and scope the cursor was placed for; another one places it again. */
  private cursorFor: string | undefined;
  /** The reader moved the cursor for this query: it is theirs, and rows arriving do not move it. */
  private cursorSteered = false;
  /** The ranked list's order while one query stands; see `heldQuickOpenOrder`. */
  private heldRanked: { readonly signature: string; readonly keys: readonly string[] } | undefined;
  /** The list as this update draws it, so the keyboard acts on the rows the eye sees. */
  private list: SwitcherList = { kind: "ranked", keys: [], rows: [] };
  private cursorMoved = false;
  private renameDraft = "";
  private heldSession: SessionInfo | undefined;
  /** The row a touch or pen press began on: a hold opens that row's menu at it, not at the first row's ⋯ (review of the folder-gone lists, round 3, P3). A mouse holds nothing, as on Navigate: its slow click opens the row (round 4, P3), and its press spends a touch hold's suppression no click spent, which swallowed its click (round 8, P3). A click the browser sends without a press - Space, a screen reader - neither acts on nor spends a hold's suppression, so it still opens the row and leaves the spend to the next real press (round 9, P3). */
  private heldRow: EventTarget | null = null;
  private readonly longPress = new LongPressTracker({
    onLongPress: () => { this.openRowMenu(this.heldSession?.id, this.heldRow); },
    setTimer: (callback, ms) => window.setTimeout(callback, ms),
    clearTimer: (handle) => { window.clearTimeout(handle); },
  });

  override render() {
    const list = this.list;
    const workspaces = quickSwitcherWorkspaces(this.workspaces, this.query);
    const otherWorkspaces = workspaces.filter((workspace) => workspace.id !== this.selectedWorkspace?.id);

    return html`
      <modal-surface
        .onClose=${() => this.onClose?.()}
        .initialFocus=${switcherInitialFocus({ touchPrimary: touchPrimaryPointer() })}
        .label=${"Sessions"}
        @keydown=${(event: KeyboardEvent) => { this.handleKeyDown(event); }}
      >
        <header>
          <input
            type="search"
            inputmode="search"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            enterkeyhint="search"
            aria-label=${this.scope === "all" ? "Search sessions" : "Search sessions and projects"}
            aria-controls=${list.kind === "ranked" && list.rows.length > 0 ? "quick-open-rows" : nothing}
            aria-activedescendant=${this.cursorDomId() ?? nothing}
            placeholder=${searchPlaceholder("Search sessions", this.openerShortcut)}
            .value=${this.query}
            @input=${(event: Event) => { this.onQueryInput(event); }}
          >
          ${this.onScopeChange === undefined ? nothing : html`<button
            type="button"
            class="scope-key"
            aria-pressed=${this.scope === "all" ? "true" : "false"}
            title=${this.scope === "all" ? "Searching every machine; press to search only this one" : "Searching this machine; press to search every machine"}
            @mousedown=${(event: MouseEvent) => { event.preventDefault(); }}
            @click=${() => { this.onScopeChange?.(this.scope === "all" ? "machine" : "all"); }}
          >All machines</button>`}
          <button class="bar-key" title="Close" aria-label="Close" @click=${() => this.onClose?.()}>${renderCrossIcon()}</button>
        </header>
        ${this.scope === "all" ? nothing : this.renderBreadcrumb()}
        <div class="body">
          ${this.renderCreateRow()}
          ${list.kind === "ranked" ? this.renderRanked(list.rows) : html`
            ${this.renderGroups(list.model.groups, list.held)}
            ${this.renderScopeNotice()}
            ${this.renderEmptyMeaning(list.model.matchCount)}
          `}
          ${this.scope === "all" || otherWorkspaces.length === 0 ? null : html`
            <h3>Workspaces</h3>
            <div class="rows">
              ${otherWorkspaces.map((workspace) => html`
                <button class=${`row workspace-row ${isOpeningKey(this.opening, this.workspaceKey(workspace)) ? "opening" : ""}`} aria-busy=${isOpeningKey(this.opening, this.workspaceKey(workspace)) ? "true" : "false"} @click=${() => { this.selectWorkspace(workspace); }}>
                  <span class="row-title-line"><span class="row-title">${workspace.label}</span>${workspace.isMain ? html`<span class="row-tag" title="Main workspace" aria-label="Main workspace">main</span>` : nothing}</span>
                  <span class="row-subtitle">${renderOpeningWords(this.opening, this.workspaceKey(workspace)) ?? workspace.path}</span>
                  ${isOpeningKey(this.opening, this.workspaceKey(workspace)) ? html`<span class="row-state">${renderOpeningSpinner()}</span>` : nothing}
                </button>
              `)}
            </div>
          `}
        </div>
        <footer>
          <button @click=${() => { this.browse(); }}>Browse machines and projects</button>
          ${this.onOpenSettings === undefined ? nothing : html`<button @click=${() => { this.openSettings(); }}>Settings</button>`}
        </footer>
      </modal-surface>
    `;
  }

  /**
   * One tab per machine, browsing that machine's sessions without leaving
   * the switcher. The tabs only exist when there is a choice to make.
   */
  /**
   * The context path: machine (only where there is a choice), project, folder.
   * Tapping a level opens its own options; the list below narrows to whatever
   * the path says, so the reader never has to guess which kind of thing a
   * chip was.
   */
  /**
   * Keyboard focus follows the level the reader opened, and comes back to the
   * level when it closes. Without this the options were reachable only by
   * walking the DOM, and choosing one dropped focus to the sheet.
   */
  protected override updated(changed: Map<string, unknown>): void {
    if (this.cursorMoved) {
      this.cursorMoved = false;
      this.renderRoot.querySelector(".row.cursor")?.scrollIntoView({ block: "nearest" });
    }
    if (!changed.has("openLevel")) return;
    const root = this.shadowRoot;
    if (root === null) return;
    if (this.openLevel !== undefined) {
      root.querySelector<HTMLButtonElement>(".crumb-option")?.focus();
      return;
    }
    if (changed.get("openLevel") === undefined) return;
    root.querySelector<HTMLButtonElement>(".crumb")?.focus();
  }

  /**
   * The breadcrumb's project chips list every project. They used to list only the projects whose
   * workspaces had already arrived; workspaces load per project, one request each, so the row grew
   * as the responses came back, and a project the reader was about to pick could appear or vanish
   * under their finger. Which projects exist is not a function of what has loaded.
   */
  private renderBreadcrumb() {
    const input = {
      machines: this.machines,
      machineId: this.browseMachineId,
      projects: this.projects,
      projectId: this.filter.projectId,
      folders: this.workspaces.map((workspace) => ({ id: workspace.id, label: workspace.label, path: workspace.path, projectId: workspace.projectId })),
      folderPath: this.filter.workspacePath,
    };
    const reconciled = reconcileBreadcrumbFilter(input);
    const segments = switcherBreadcrumb({ ...input, ...reconciled });
    if (segments.length === 0) return nothing;
    const open = segments.find((segment) => segment.level === this.openLevel);
    return html`
      <nav class="crumb-nav" aria-label="Context">
        <div class="crumbs">
        ${segments.map((segment, index) => html`
          ${index === 0 ? nothing : html`<span class="crumb-sep">${renderChevronRightIcon()}</span>`}
          <button
            type="button"
            class=${segment.chosen ? "crumb chosen" : "crumb"}
            aria-expanded=${this.openLevel === segment.level ? "true" : "false"}
            aria-haspopup="true"
            aria-controls="crumb-options"
            @click=${() => { this.openLevel = this.openLevel === segment.level ? undefined : segment.level; }}
          >${segment.label}</button>
        `)}
        </div>
      ${open === undefined ? nothing : html`
        <div class="crumb-options" id="crumb-options" role="group" aria-label=${open.level === "machine" ? "Choose a machine" : open.level === "project" ? "Choose a project" : "Choose a folder"}>
          ${open.level === "machine" ? nothing : html`
            <button type="button" aria-pressed=${open.chosen ? "false" : "true"} class="crumb-option" @click=${() => { this.clearLevel(open.level); }}>
              ${open.level === "project" ? "All projects" : "All folders"}
            </button>
          `}
          ${open.options.map((option) => html`
            <button
              type="button"
              aria-pressed=${option.current ? "true" : "false"}
              class=${option.current ? "crumb-option current" : "crumb-option"}
              @click=${() => { this.chooseLevel(open.level, option.id); }}
            >
              <span class="crumb-option-label">${option.label}</span>
              ${option.detail === undefined ? nothing : html`<span class="crumb-option-detail">${option.detail}</span>`}
            </button>
          `)}
        </div>
      `}
      </nav>
    `;
  }

  /** Says when the list is wider than the path; see `switcherScopeNotice`. */
  private renderScopeNotice() {
    const notice = switcherScopeNotice({
      projectId: this.filter.projectId,
      knownFolderCount: this.workspaces.filter((workspace) => workspace.projectId === this.filter.projectId).length,
    });
    return notice === undefined ? nothing : html`<p class="scope-notice" role="status">${notice}</p>`;
  }

  /** The empty state, named rather than asserted; see `switcherEmptyMeaning`. */
  private renderEmptyMeaning(matchCount: number) {
    const meaning = switcherEmptyMeaning({
      answer: this.boardAnswer,
      matchCount,
      query: this.query,
      scoped: this.filter.projectId !== undefined || this.filter.workspacePath !== undefined,
    });
    if (meaning.kind === "none" || meaning.kind === "unknown") return nothing;
    return html`<p class="empty" role="status">
      <span>${meaning.message}</span>
      ${meaning.kind === "scope" ? html`<button type="button" class="empty-widen" @click=${() => { this.filter = {}; this.openLevel = undefined; }}>Show every project</button>` : nothing}
    </p>`;
  }

  private clearLevel(level: BreadcrumbLevel): void {
    this.filter = level === "project" ? {} : withoutFolder(this.filter);
    this.openLevel = undefined;
  }

  private chooseLevel(level: BreadcrumbLevel, id: string): void {
    if (level === "machine") this.onSelectMachine?.(id);
    else if (level === "project") this.filter = { projectId: id };
    else this.filter = { ...this.filter, workspacePath: id };
    this.openLevel = undefined;
  }

  private renderCreateRow() {
    const subtitle = this.browsingElsewhere
      ? "Open a session on this machine first"
      : this.newSessionIn === undefined
        ? "Choose a project"
        : `In ${this.newSessionIn}`;
    return html`
      <button
        class="row create-row"
        ?disabled=${!this.canStartSession}
        title=${this.canStartSession ? "Start a new session" : "Open a session on this machine first"}
        @click=${() => { this.createSession(); }}
      >
        <span class="row-title">+ New session</span>
        <span class="row-subtitle">${subtitle}</span>
      </button>
    `;
  }

  /**
   * One foldable section, as on the Navigate page: folded or open as the reader last left it in this
   * sheet; a folded section, or one folded by default, says its count, and an open empty one says so.
   * Its rows come in the order the whole sheet holds (`held`), so a finger on any section keeps every
   * row in place (review 1005 navigation P1-3).
   */
  private renderGroup(group: QuickSwitcherGroup, held: readonly SessionInfo[]) {
    const foldedByDefault = group.foldedByDefault === true;
    const folded = this.folds.isFolded(group.id, foldedByDefault);
    const title = foldedByDefault || folded ? `${group.title} (${String(group.sessions.length)})` : group.title;
    const members = new Set(group.sessions);
    return html`
      <h3><button type="button" class="section-toggle" aria-expanded=${folded ? "false" : "true"} @click=${() => { this.folds.toggle(group.id, foldedByDefault); this.foldRevision += 1; }}><span class="section-fold" aria-hidden="true">${renderDisclosureIcon(folded)}</span>${title}</button></h3>
      ${folded ? nothing : group.sessions.length === 0 && group.emptyText !== undefined
        ? html`<p class="section-empty" role="status">${group.emptyText}</p>`
        : html`<div class="rows" @pointerdown=${() => { this.rowOrder.hold(); }} @pointerup=${() => { this.letGoOfRows(); }} @pointercancel=${() => { this.letGoOfRows(); }}>
          ${held.filter((session) => members.has(session)).map((session) => this.renderSessionRow(session))}
        </div>`}
    `;
  }


  /** The sheet's sections over one held order of all their rows; see `heldRowOrder`. */
  private renderGroups(groups: readonly QuickSwitcherGroup[], held: readonly SessionInfo[]) {
    return groups.map((group) => this.renderGroup(group, held));
  }

  /** The ranked list: one column in rank order, so the keyboard's down is the eye's down. */
  private renderRanked(rows: readonly QuickOpenRow[]) {
    return html`
      ${rows.length === 0 ? nothing : html`<div class="rows ranked" id="quick-open-rows">${rows.map((row) => this.renderRankedRow(row))}</div>`}
      ${this.renderRankedMeaning(rows.length)}
    `;
  }

  /**
   * A row of the machine these props describe keeps its menu and marks; another machine's row only
   * opens. Both say the same subtitle, from the same row (`quickOpenRow`), the machine first when
   * every machine is listed.
   */
  private renderRankedRow(row: QuickOpenRow) {
    const subtitle = withPlace(this.scope === "all" ? row.machineName : undefined, sessionSubtitle(row.session, row.project));
    if (row.machineId === this.rowsMachineId) return this.renderSessionRow(row.session, subtitle);
    const key = quickOpenRowKey(row);
    const opening = isOpeningKey(this.opening, key);
    return html`
      <div class="row-wrap">
        <button
          id=${this.rowDomId(key) ?? nothing}
          class=${`row session-row${key === this.cursorKey ? " cursor" : ""}${opening ? " opening" : ""}${ROW_KIND_CLASS[sessionRowKind(row.session)]}`}
          aria-busy=${opening ? "true" : "false"}
          @click=${() => { this.onOpenRow?.(row.session, row.machineId); }}
        >
          <span class="row-title" dir="auto">${sessionLabel(row.session)}</span>
          <span class="row-subtitle">${renderOpeningWords(this.opening, key) ?? subtitle}</span>
          ${opening ? html`<span class="row-state">${renderOpeningSpinner()}</span>` : nothing}
        </button>
      </div>
    `;
  }

  /**
   * What a ranked list says under its rows: the machines whose sessions have not all answered, and
   * for an empty list what the empty means. A list still waiting for a machine (or for the machine
   * list itself) claims nothing about that machine: "so far" is all it knows.
   */
  private renderRankedMeaning(count: number) {
    const waiting = this.machines.length === 0 || this.unanswered.length > 0;
    const reading = this.unanswered.length > 0 ? html`<p class="scope-notice" role="status">Not answered yet: ${this.unanswered.join(", ")}</p>` : nothing;
    if (count > 0) return reading;
    const query = this.query.trim();
    const words = query === ""
      ? (waiting ? "Reading sessions…" : "No sessions yet.")
      : `No session matches “${query}”${waiting ? " so far" : ""}.`;
    return html`<p class="empty" role="status"><span>${words}</span></p>${reading}`;
  }

  /** The id of a drawn row the search field names as its active one (VS Code's active item), by its place in the list. */
  private rowDomId(key: string): string | undefined {
    const index = this.list.keys.indexOf(key);
    return index === -1 ? undefined : `quick-open-row-${String(index)}`;
  }

  private cursorDomId(): string | undefined {
    return this.cursorKey === undefined ? undefined : this.rowDomId(this.cursorKey);
  }

  private rowElement(key: string): HTMLElement | null {
    const id = this.rowDomId(key);
    return id === undefined ? null : this.renderRoot.querySelector<HTMLElement>(`#${id}`);
  }

  /** The finger lifted: the order still holds for a moment, then takes the live one. */
  private letGoOfRows(): void {
    const holdMs = this.rowOrder.letGo(Date.now());
    if (this.holdRecheck !== undefined) clearTimeout(this.holdRecheck);
    this.holdRecheck = setTimeout(() => { this.holdRecheck = undefined; this.requestUpdate(); }, holdMs);
  }

  private renderSessionRow(session: SessionInfo, subtitle?: string) {
    if (this.renamingSessionId === session.id) return this.renderRenameRow(session);
    const selected = this.selectedSession?.id === session.id;
    const unread = this.unreadSessionIds.has(session.id);
    const pinned = this.pinnedSessionIds.has(session.id);
    const kind = sessionRowKind(session);
    const rawStateKind = this.sessionStates.get(session.id);
    // An interrupted run's marker replaces any idle-state dot: being cut off by
    // a restart is more informative than being briefly quiet, and two marks in
    // the same corner read as noise. The moment the session works again the
    // marker yields to the live state (three dots / green / amber / red).
    const interrupted = this.interruptedSessionIds.has(session.id) && rawStateKind !== "working";
    const stateKind = interrupted ? undefined : rawStateKind;
    return html`
      <div class="row-wrap">
        <button
          id=${this.rowDomId(this.rowKey(session)) ?? nothing}
          class=${`row session-row ${selected ? "selected" : ""} ${unread ? "unread" : ""} ${isOpeningKey(this.opening, this.rowKey(session)) ? "opening" : ""}${this.rowKey(session) === this.cursorKey ? " cursor" : ""}${ROW_KIND_CLASS[kind]}`}
          aria-current=${selected ? "true" : nothing}
          aria-busy=${isOpeningKey(this.opening, this.rowKey(session)) ? "true" : "false"}
          aria-haspopup=${ROW_TAP[kind] === "menu" ? "menu" : nothing}
          aria-expanded=${ROW_TAP[kind] === "menu" ? String(this.openMenuSessionId === session.id) : nothing}
          ${scrollWhenSelected(selected, session.id)}
          @click=${(event: MouseEvent) => { if (event.detail > 0 && this.longPress.consumeSuppressedClick()) return; this.tapRow(session, event.currentTarget); }}
          @contextmenu=${(event: MouseEvent) => { this.openRowMenuAtPointer(session.id, event); }}
          @pointerdown=${(event: PointerEvent) => { if (event.pointerType === "mouse") { this.longPress.consumeSuppressedClick(); return; } this.heldSession = session; this.heldRow = event.currentTarget; this.longPress.start(event); }}
          @pointermove=${(event: PointerEvent) => { this.longPress.move(event); }}
          @pointerup=${() => { this.longPress.cancel(); }}
          @pointercancel=${() => { this.longPress.cancel(); }}
        >
          <span class="row-title" dir="auto">${pinned ? html`<span class="pin-mark" title="Pinned" aria-label="Pinned">${renderPinIcon()}</span> ` : nothing}${sessionLabel(session)}</span>
          <span class="row-subtitle">${renderOpeningWords(this.opening, this.rowKey(session)) ?? subtitle ?? quickSwitcherSessionSubtitle(session, this.workspaces, this.projects)}</span>
          ${isOpeningKey(this.opening, this.rowKey(session)) ? html`<span class="row-state">${renderOpeningSpinner()}</span>` : interrupted ? html`<span class="row-flag interrupted" title="A restart interrupted this run" aria-label="A restart interrupted this run"></span>` : html`<span class="row-state">${renderSessionRowIndicator(sessionRowIndicator(stateKind, unread))}</span>`}
        </button>
        <button
          class="row-menu-toggle"
          title="Session actions"
          aria-label=${`Actions for ${sessionLabel(session)}`}
          aria-haspopup="menu"
          aria-expanded=${this.openMenuSessionId === session.id ? "true" : "false"}
          @click=${(event: MouseEvent) => { this.openRowMenu(session.id, event.target); }}
        >⋯</button>
        ${this.openMenuSessionId === session.id ? this.renderRowMenu(session) : nothing}
      </div>
    `;
  }

  /**
   * A right-click opens the menu where the pointer is. The press that came with it started a
   * hold, and its release lands on the menu rather than the row, so the hold is dropped here:
   * left running, it fired half a second later and closed the menu it found open.
   */
  private openRowMenuAtPointer(sessionId: string, event: MouseEvent): void {
    event.preventDefault();
    if (!contextMenuFromMouse(event)) return;
    this.longPress.cancel();
    this.openMenuSessionId = sessionId;
    this.menuStyle = actionMenuPanelStyleAtPointer(event);
  }

  /**
   * The row menu is fixed and viewport-constrained like every other row menu:
   * absolutely positioned under the row, the last row's menu was clipped by
   * the scrolling body, and scrolling to reach it moved the row away.
   */
  private openRowMenu(sessionId: string | undefined, target: EventTarget | null): void {
    this.openMenuSessionId = this.openMenuSessionId === sessionId ? undefined : sessionId;
    this.menuStyle = this.openMenuSessionId === undefined ? "" : actionMenuPanelStyle(target, { constrainTo: "viewport" });
  }

  /**
   * A row whose folder is gone cannot open: its menu offers Continue in another folder and its global
   * pin (review of the folder-gone lists, P1); Navigate's menu for it also has its project pin and,
   * when they apply, Mark as read and Archive.
   */
  private renderRowMenu(session: SessionInfo) {
    const pinned = this.pinnedSessionIds.has(session.id);
    const pin = html`<button role="menuitem" @click=${() => { this.togglePin(session); }}>${pinned ? "Unpin globally" : "Pin globally"}</button>`;
    const items = sessionRowKind(session) === "folder-gone"
      ? html`<button role="menuitem" ?disabled=${this.onContinueElsewhere === undefined} @click=${() => { this.continueElsewhere(session); }}>Continue in another folder…</button>${pin}`
      : html`<button role="menuitem" @click=${() => { this.openSession(session); }}>Open</button>${pin}<button role="menuitem" ?disabled=${this.onRenameSession === undefined} @click=${() => { this.startRename(session); }}>Rename</button>`;
    return html`<div class="action-menu-panel row-menu" role="menu" style=${this.menuStyle}>${items}</div>`;
  }

  /**
   * A tapped row opens its session; a row whose folder is gone shows its menu instead, where Continue is
   * (review of the folder-gone lists, round 2, P1). The click that ends a hold is not a tap: the hold
   * opened the menu and that click closed it again (round 3, P3).
   */
  private tapRow(session: SessionInfo, target: EventTarget | null): void {
    if (ROW_TAP[sessionRowKind(session)] === "menu") this.openRowMenu(session.id, target);
    else this.openSession(session);
  }

  private continueElsewhere(session: SessionInfo): void {
    this.openMenuSessionId = undefined;
    this.onContinueElsewhere?.(session);
  }

  private renderRenameRow(session: SessionInfo) {
    return html`
      <form id=${this.rowDomId(this.rowKey(session)) ?? nothing} class="row rename-row" @submit=${(event: Event) => { event.preventDefault(); void this.confirmRename(session); }}>
        <input
          class="rename-input"
          aria-label=${`Rename ${sessionLabel(session)}`}
          .value=${this.renameDraft}
          @input=${(event: Event) => { if (event.target instanceof HTMLInputElement) this.renameDraft = event.target.value; }}
          @keydown=${(event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); this.renamingSessionId = undefined; } }}
        >
        <div class="rename-actions">
          <button type="submit" title="Save name" aria-label="Save name">${renderCheckIcon()}</button>
          <button type="button" title="Cancel rename" aria-label="Cancel rename" @click=${() => { this.renamingSessionId = undefined; }}>${renderCrossIcon()}</button>
        </div>
      </form>
    `;
  }

  private togglePin(session: SessionInfo): void {
    this.openMenuSessionId = undefined;
    this.onTogglePin?.(session);
  }

  private startRename(session: SessionInfo): void {
    this.openMenuSessionId = undefined;
    this.renameDraft = sessionLabel(session);
    this.renamingSessionId = session.id;
  }

  private async confirmRename(session: SessionInfo): Promise<void> {
    const name = this.renameDraft.trim();
    this.renamingSessionId = undefined;
    if (name === "" || name === sessionLabel(session)) return;
    await this.onRenameSession?.(session, name);
  }

  /**
   * Escape is owned by the modal surface. Up and down move the keyboard's row, as in VS Code's
   * quick open, and Enter opens it: "type two letters, hit go" works on a phone keyboard too. A
   * rename, a menu or the path's options keep their own keys.
   */
  private handleKeyDown(event: KeyboardEvent): void {
    if (keyBelongsToInputMethod(event) || this.renamingSessionId !== undefined || this.openMenuSessionId !== undefined || this.openLevel !== undefined) return;
    const step = ARROW_STEP[event.key];
    if (step !== undefined) {
      const next = movedQuickOpenKey(this.list.keys, this.cursorKey, step);
      if (next === undefined) return;
      event.preventDefault();
      this.cursorMoved = next !== this.cursorKey;
      this.cursorKey = next;
      this.cursorSteered = true;
      return;
    }
    if (event.key !== "Enter" || keyboardEventOriginatesFromNativeActivationControl(event)) return;
    const key = this.cursorKey;
    if (key === undefined) return;
    event.preventDefault();
    this.openKey(key);
  }

  /** Opens the row the keyboard is on, wherever it lives. */
  private openKey(key: string): void {
    const list = this.list;
    if (list.kind === "groups") {
      const session = list.held.find((candidate) => this.rowKey(candidate) === key);
      if (session !== undefined) this.openSession(session);
      return;
    }
    const row = list.rows.find((candidate) => quickOpenRowKey(candidate) === key);
    if (row === undefined) return;
    /** Enter does what a tap does: a row of this machine whose folder is gone opens its menu, at the row. */
    if (row.machineId === this.rowsMachineId) this.tapRow(row.session, this.rowElement(key));
    else this.onOpenRow?.(row.session, row.machineId);
  }

  /** The sections of the list on this machine with no query, as the eye sees them. */
  private model() {
    return quickSwitcherModel({
      sessions: quickSwitcherFilterSessions(this.sessions, this.filter, this.workspaces),
      activeSessionIds: this.activeSessionIds,
      errorSessionIds: this.errorSessionIds,
      waitingSessionIds: this.waitingSessionIds,
      unreadSessionIds: this.unreadSessionIds,
      heldOpenSessionId: this.heldOpenSessionId,
      interruptedSessionIds: this.interruptedSessionIds,
      pinnedSessionIds: this.pinnedSessionIds,
      query: this.query,
      machineId: this.rowsMachineId,
      sections: this.sessionSections,
      activityAt: (session, rank) => this.activityClock.timeOf(this.rowKey(session), rank, modifiedMs(session.modified)),
    });
  }

  /**
   * Context filters. Nothing selected is focus mode - every session this
   * browser loaded, across every workspace - so the default answers "what needs
   * me anywhere" and narrowing is a deliberate act.
   */
  private onQueryInput(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    this.query = event.target.value;
  }

  private createSession(): void {
    if (!this.canStartSession) return;
    this.onCreateSession?.();
    this.onClose?.();
  }

  /** The switcher stays open while the session loads; the app closes it when the session is on screen (D8). */
  private openSession(session: SessionInfo): void {
    this.openMenuSessionId = undefined;
    this.onOpenSession?.(session);
  }

  private rowKey(session: SessionInfo): string {
    return machineSessionKey(this.rowsMachineId, session.id);
  }

  private workspaceKey(workspace: Workspace): string {
    return machineWorkspaceKey(this.rowsMachineId, workspace.projectId, workspace.id);
  }

  private selectWorkspace(workspace: Workspace): void {
    this.onSelectWorkspace?.(workspace);
    // The sheet stays open so the workspace's own sessions can be picked
    // immediately; only choosing a session or creating one dismisses it.
    this.query = "";
  }

  private openSettings(): void {
    this.onClose?.();
    this.onOpenSettings?.();
  }

  private browse(): void {
    this.onBrowse?.();
    this.onClose?.();
  }

  static override styles = [interactiveSurfaceStyles, sessionStateBadgeStyles, openingMarkStyles, css`${unsafeCSS(disclosureIconStyle)}`, css`${unsafeCSS(uiIconStyle)}
    .session-row.opening { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
    .row.cursor { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: calc(-1 * var(--pi-focus-ring-width)); }
    .rows.ranked { grid-template-columns: minmax(0, 1fr); }
    .scope-key { box-sizing: border-box; min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-muted); font: inherit; font-size: var(--pi-text-sm); white-space: nowrap; cursor: pointer; }
    .scope-key[aria-pressed="true"] { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); color: var(--pi-text-bright); }
    @media (pointer: coarse) { .scope-key { min-height: var(--pi-control-height-touch, 44px); } }
    :host { position: fixed; inset: 0; z-index: var(--pi-layer-overlay); color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; --qs-menu-size: var(--pi-control-height); }
    @media (pointer: coarse) { :host { --qs-menu-size: var(--pi-control-height-touch, 44px); } }
    modal-surface {
      --modal-surface-place-items: end center;
      --modal-surface-backdrop-padding: 0;
      --modal-surface-width: min(560px, 100vw);
      --modal-surface-max-height: min(88dvh, 760px);
    }
    /* Off a touch screen it hangs from the top, as VS Code's quick open does: rows arriving from
       other machines grow it downwards, and the search box stays where the reader is typing. */
    @media not (pointer: coarse) {
      modal-surface { --modal-surface-place-items: start center; --modal-surface-backdrop-padding: 12dvh 0 0; --modal-surface-max-height: min(76dvh, 760px); }
    }
    header { display: grid; grid-template-columns: minmax(0, 1fr); grid-auto-flow: column; grid-auto-columns: auto; gap: var(--pi-space-4); align-items: center; box-sizing: border-box; min-height: var(--pi-panel-header-height); padding: var(--pi-space-2) var(--pi-bar-inset); border-bottom: 1px solid var(--pi-border); }
    input { box-sizing: border-box; min-width: 0; height: var(--pi-control-height-comfort); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-bg); color: var(--pi-text); padding: 0 var(--pi-space-5); font: var(--pi-control-font-size, var(--pi-text-base)) var(--pi-font-ui); line-height: inherit; }
    input::-webkit-search-cancel-button { display: none; }
    input:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-tight); }
    .body { flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--pi-space-5); overscroll-behavior: contain; }
    h3 { margin: var(--pi-space-7) 0 var(--pi-space-3); color: var(--pi-muted); font-size: var(--pi-text-xs); font-weight: var(--pi-weight-semibold); text-transform: uppercase; }
    .section-toggle { display: inline-flex; align-items: center; gap: var(--pi-space-2); box-sizing: border-box; min-height: var(--pi-control-height); margin: 0; padding: 0 var(--pi-space-2); border: 1px solid transparent; border-radius: var(--pi-radius-md); background: transparent; color: inherit; font: inherit; text-transform: inherit; cursor: pointer; }
    .section-toggle:focus-visible { border-color: var(--pi-accent); }
    .section-fold { display: inline-grid; place-items: center; width: 12px; height: 12px; }
    .section-empty { margin: 0 0 var(--pi-space-3); color: var(--pi-muted); font-size: var(--pi-text-sm); }
    @media (pointer: coarse) { .section-toggle { min-height: var(--pi-control-height-touch, 44px); } }
    /* Tiles rather than one session per row. A phone showed four wide,
       mostly empty cards at a time, so choosing between a dozen sessions meant
       scrolling a list that wasted half its width on every row. auto-fit keeps
       a single column when there is only room for one. */
    .rows { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--pi-space-3); align-content: start; }
    .row { box-sizing: border-box; font: inherit; position: relative; display: grid; gap: var(--pi-space-1); width: 100%; min-height: var(--pi-row-min-height); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); color: var(--pi-text); padding: var(--pi-space-5) var(--pi-space-6); text-align: left; cursor: pointer; }
    @media (hover: hover) { .row:hover:not(:disabled) { background: var(--pi-surface-hover); } }
    /* The row dims, but the line that says what to do first must stay readable:
       dimming the remedy with the control took it to 2.14:1. */
    .row:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
    .row:disabled .row-subtitle { opacity: calc(1 / var(--pi-disabled-opacity)); color: var(--pi-text); }
    /* One clamp at every width: a title that wraps to two lines on a phone and
       one on a desktop makes the same list two different shapes. Two lines are
       always reserved, so a short name and a long one occupy the same box. */
    .row-title-line { display: flex; align-items: center; gap: var(--pi-space-3); min-width: 0; }
    .row-title-line .row-title { min-width: 0; }
    .row-title { min-width: 0; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; min-height: calc(2 * 1.3em); font-size: var(--pi-text-md); line-height: 1.3; overflow-wrap: anywhere; }
    .row-subtitle { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pi-muted); font-size: var(--pi-text-xs); }
    /* The create tile is a CTA, not a data row: its title and subtitle center
       like the app's empty states instead of leaving a tall left-titled box
       with a 44px void between the two lines. */
    .create-row { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); place-items: center; text-align: center; }
    .create-row .row-title { font-weight: var(--pi-weight-strong); }
    .session-row.selected { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
    .session-row.unread .row-title { color: var(--pi-text-bright); font-weight: var(--pi-weight-strong); }
    .session-row.folder-missing .row-title { color: var(--pi-muted); }
    /* The state mark sits under the corner menu button rather than beside it:
       the toggle spans the tile's top-right corner down to 44px on touch, and
       a badge centred on the tile's midline landed inside that box - tapping
       the state opened the menu. */
    .row-flag, .row-state { position: absolute; bottom: var(--pi-space-5); right: calc((var(--qs-menu-size) - var(--pi-dot-md)) / 2 - 1px); }
    .row-state { display: inline-flex; align-items: center; }
    .row-flag { box-sizing: border-box; width: var(--pi-dot-md); height: var(--pi-dot-md); border-radius: 50%; }
    /* Hollow rather than filled: this one marks work that stopped, so it should
       not read as another kind of activity at a glance. */
    .row-flag.interrupted { background: transparent; border: 2px solid var(--pi-warning, var(--pi-accent)); }
    /* The path scrolls sideways rather than wrapping: it keeps one line so it
       never competes with the session list for height. */
    /* The path row and the open level stack; the nav is their column, not a
       row that would set the option list beside the crumbs. */
    .crumb-nav { flex: 0 0 auto; display: flex; flex-direction: column; min-width: 0; }
    .crumbs { flex: 0 0 auto; display: flex; align-items: center; gap: var(--pi-space-2); padding: var(--pi-space-3) var(--pi-space-5); border-bottom: 1px solid var(--pi-border-muted); overflow-x: auto; scrollbar-width: none; white-space: nowrap; }
    .crumbs::-webkit-scrollbar { display: none; }
    .crumb { box-sizing: border-box; flex: 0 0 auto; min-height: var(--pi-control-height); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text-secondary); cursor: pointer; }
    .crumb.chosen { background: var(--pi-selection-bg); color: var(--pi-text-bright); border-color: var(--pi-accent-border); }
    .crumb:focus-visible, .crumb-option:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-tight); }
    /* The drawn box stays on the bar template; a thumb gets the 44px floor
       through reach, as the message actions do. */
    @media (pointer: coarse) { .crumb { position: relative; } .crumb::after { content: ""; position: absolute; inset: calc((var(--pi-control-height) - var(--pi-control-height-touch, 44px)) / 2) 0; } }
    .scope-notice { margin: 0 var(--pi-space-5) var(--pi-space-3); color: var(--pi-muted); font-size: var(--pi-text-2xs); }
    .empty-widen { box-sizing: border-box; min-height: var(--pi-control-height-comfort); margin-top: var(--pi-space-3); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); font: inherit; cursor: pointer; }
    .crumb-sep { flex: 0 0 auto; display: inline-grid; place-items: center; color: var(--pi-muted); }
    .crumb-sep .ui-icon { width: 14px; height: 14px; }
    .crumb-options { flex: 0 0 auto; display: flex; flex-direction: column; gap: var(--pi-space-2); padding: var(--pi-space-3) var(--pi-space-5); border-bottom: 1px solid var(--pi-border-muted); max-height: 40vh; overflow-y: auto; }
    .crumb-option { box-sizing: border-box; display: grid; gap: 2px; width: 100%; min-height: var(--pi-control-height-comfort); padding: var(--pi-space-2) var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); text-align: start; cursor: pointer; }
    .crumb-option.current { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); }
    .crumb-option-detail { color: var(--pi-muted); font-size: var(--pi-text-2xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* Chips ghost by default and carry their selected state in the tint, not
       in an outline: a row of outlined pills read as a wall of boxes (C4). */
    /* Nested chips read as a second level, not as peers of the projects. */
    /* One box per session. The menu button used to have a column of its own
       beside the tile, so a row of three sessions read as six boxes; it is
       used occasionally, while the name is read every time. */
    /* The grid stretches this wrapper, so the tile inside must fill it or the
       tiles in one row end up different heights - which is exactly what the
       owner kept reporting. */
    .row-wrap { position: relative; display: block; height: 100%; }
    .row-wrap > .row { height: 100%; }
    /* A long press must not race the platform's own text callout. */
    .row-wrap .session-row { padding-right: calc(var(--qs-menu-size) + var(--pi-space-2)); -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    /* On a narrow phone the menu button's own column left the name about a
       hundred pixels, so two tiles read worse than one. The button moves into
       the tile's corner instead: it is used occasionally, the name is read
       every time. The tile reserves the button's width once, on the row, so
       the title and the subtitle end at the same right edge. */
    .row-menu-toggle { box-sizing: border-box; padding: 0; font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; position: absolute; top: 0; right: 0; width: var(--qs-menu-size); min-height: var(--qs-menu-size); border: 1px solid transparent; border-radius: var(--pi-radius-lg); background: transparent; color: var(--pi-muted); font-size: var(--pi-text-xs); line-height: 1; cursor: pointer; }
    .row-menu-toggle:focus-visible { color: var(--pi-text); border-color: var(--pi-accent); }
    @media (hover: hover) { .row-menu-toggle:hover { color: var(--pi-text); border-color: var(--pi-accent); } }
    /* A half-width tile on a small phone shows about nine characters per line,
       fewer than the single-column row it replaced, so phones get narrower
       columns. The title clamp is not part of this breakpoint: it is the same
       two lines everywhere. */
    @media (max-width: 430px) {
      .rows { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
    }
    /* This component does not adopt the shared listStyles, so the shared
       .action-menu-panel positioning does not exist here: the fixed placement
       is declared locally. */
    .row-menu { position: fixed; z-index: var(--pi-layer-popover); box-sizing: border-box; overflow: auto; display: grid; gap: var(--pi-space-1); min-width: 160px; padding: var(--pi-space-2); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); box-shadow: var(--pi-elevation-2); }
    .row-menu button { box-sizing: border-box; min-height: var(--pi-control-height-comfort); border: 0; border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-text); padding: 0 var(--pi-space-5); font: inherit; text-align: left; cursor: pointer; }
    /* Coarse pointers get the comfort floor: every target the quick switcher
       ships reaches 44px on touch (the close key through barKeyStyles). Placed after every base declaration it
       raises - a media query carries no extra specificity, so an earlier
       coarse rule loses to a later base rule (the drawer collapse shipped
       exactly that bug once). */
    @media (pointer: coarse) {
      .row-menu-toggle { width: var(--qs-menu-size); min-height: var(--qs-menu-size); }
      .row-menu button { min-height: var(--pi-control-height-touch); }
      input { height: var(--pi-panel-header-control-height); }
    }
    .row-menu button:focus-visible:not(:disabled) { background: var(--pi-selection-bg); }
    @media (hover: hover) { .row-menu button:hover:not(:disabled) { background: var(--pi-selection-bg); } }
    .row-menu button:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
    .pin-mark { display: inline-flex; align-items: center; }
    .pin-mark svg, .pin-mark .ui-icon { width: 14px; height: 14px; }
    .pin-mark { color: var(--pi-accent); }
    /* "· main" was prose inside a two-line clamp, so the state it carried was
       the first thing a long workspace name cut off. */
    .row-tag { display: inline-block; margin-left: var(--pi-space-2); border-radius: var(--pi-radius-pill); background: var(--pi-selection-bg); color: var(--pi-text-bright); padding: 0 var(--pi-space-2); font-size: var(--pi-text-2xs); line-height: 16px; vertical-align: middle; }
    /* The row keeps its own inset when it enters edit mode: content that shifts
       under the caret is the one thing a rename must not do. */
    .rename-row { grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--pi-space-4); padding: var(--pi-space-5) var(--pi-space-6); }
    .rename-input { box-sizing: border-box; width: 100%; min-height: var(--pi-control-height-comfort); border: 1px solid var(--pi-accent); border-radius: var(--pi-radius-md); background: var(--pi-bg); color: var(--pi-text); padding: 0 var(--pi-space-5); font: var(--pi-control-font-size, var(--pi-text-base)) var(--pi-font-ui); line-height: inherit; }
    @media (pointer: coarse) { .rename-input { min-height: var(--pi-control-height-touch); } }
    .rename-actions { display: flex; gap: var(--pi-space-3); }
    .rename-actions button { box-sizing: border-box; font: inherit; width: var(--pi-control-height-comfort); min-height: var(--pi-control-height-comfort); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); cursor: pointer; }
    @media (pointer: coarse) { .rename-actions button { width: var(--pi-control-height-touch); min-height: var(--pi-control-height-touch); } }
    .empty { margin: var(--pi-space-7) var(--pi-space-2); color: var(--pi-muted); }
    footer { flex: 0 0 auto; box-sizing: border-box; min-height: var(--pi-panel-header-height); padding: var(--pi-space-2) var(--pi-bar-inset) max(var(--pi-space-2), env(safe-area-inset-bottom)); border-top: 1px solid var(--pi-border); display: flex; flex-direction: column; gap: var(--pi-space-2); }
    footer button { box-sizing: border-box; font: inherit; width: 100%; min-height: var(--pi-control-height-touch); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); color: var(--pi-text); cursor: pointer; }
  `, barKeyStyles];
}

declare global {
  interface HTMLElementTagNameMap {
    "quick-switcher": QuickSwitcher;
  }
}

/** The list one update draws: today's sections, or the ranked rows of quick open. */
type SwitcherList =
  | { readonly kind: "groups"; readonly keys: readonly string[]; readonly model: QuickSwitcherModel; readonly held: readonly SessionInfo[] }
  | { readonly kind: "ranked"; readonly keys: readonly string[]; readonly rows: readonly QuickOpenRow[] };

const ARROW_STEP: Readonly<Partial<Record<string, number>>> = { ArrowDown: 1, ArrowUp: -1 };

function withPlace(place: string | undefined, subtitle: string): string {
  return place === undefined || place === "" ? subtitle : `${place} · ${subtitle}`;
}

/** The class a session row adds for what it is: a row whose folder is gone is drawn muted, as on Navigate. */
const ROW_KIND_CLASS: Readonly<Record<SessionRowKind, string>> = { live: "", archived: "", "folder-gone": " folder-missing", "project-gone": " folder-missing" };

/** What a tap on a session row does, by what the row is. */
const ROW_TAP: Readonly<Record<SessionRowKind, "open" | "menu">> = { live: "open", archived: "open", "folder-gone": "menu", "project-gone": "open" };

/** The same filter with its folder level cleared, kept out of the component so
 *  the exact-optional shape is expressed once. */
function withoutFolder(filter: QuickSwitcherFilter): QuickSwitcherFilter {
  const next: QuickSwitcherFilter = {};
  if (filter.machineId !== undefined) next.machineId = filter.machineId;
  if (filter.projectId !== undefined) next.projectId = filter.projectId;
  return next;
}
