import { css, html, LitElement, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { FleetCoverage, FleetSession, FleetSessionsSnapshot, PiWebClient, SessionMarks, SessionTarget } from "../../../core.js";
import type * as Kit from "../../../ui/sessions.js";
import { sessionHeading, sessionHeadingStyles } from "../components/sessionHeading";
import { renderSessionRowIndicator, sessionRowIndicator } from "../components/sessionRowIndicator";
import { sessionStateBadgeStyles } from "../components/sessionStateBadgeStyles";
import { interactiveSurfaceStyles, pageScrollerStyles } from "../components/shared";
import { renderChatIcon, uiIconStyle } from "../components/uiIcons.js";

const boardWords: Record<FleetCoverage, string> = {
  unloaded: "Waiting for the session list…",
  loading: "Loading sessions…",
  partial: "Some sessions could not be refreshed.",
  failed: "The session list is unavailable.",
  complete: "",
};

function live(board: FleetSessionsSnapshot, row: FleetSession): boolean {
  return (board.coverage === "complete" || board.coverage === "partial") && row.machineId === board.machineId && row.remembered !== true;
}

function sameSession(a: SessionTarget, b: SessionTarget | undefined): boolean {
  return a.machineId === b?.machineId && a.sessionId === b.sessionId && a.cwd === b.cwd;
}

interface Board {
  client: PiWebClient;
  machineId: string;
  snapshot: FleetSessionsSnapshot;
  marks: SessionMarks;
  current: (SessionTarget & { pending: boolean }) | undefined;
}

/** A list watches one machine without selecting it. A retained button cannot act on its replacement’s board. */
@customElement("pi-web-session-list")
class SessionListElement extends LitElement {
  @property({ attribute: false }) client: PiWebClient | undefined;
  @property({ attribute: false }) machineId: string | undefined;
  @property({ attribute: false }) onSelect?: (row: FleetSession) => void;
  private board: Board | undefined;
  private release: (() => void) | undefined;
  private needsBinding = false;

  override connectedCallback(): void {
    super.connectedCallback();
    this.needsBinding = true;
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.stop();
    super.disconnectedCallback();
  }

  private stop(): void {
    this.board = undefined;
    this.release?.();
    this.release = undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.needsBinding && !changed.has("client") && !changed.has("machineId")) return;
    this.needsBinding = false;
    this.stop();
    const { client, machineId } = this;
    if (!this.isConnected || client === undefined || typeof machineId !== "string" || machineId.trim() === "") return;
    let visit = client.conversation.current();
    const selected = () => {
      const view = visit?.snapshot();
      if (view?.machineId !== machineId) return undefined;
      return { machineId, sessionId: view.sessionId, cwd: view.cwd, pending: view.pending };
    };
    const board: Board = { client, machineId, current: selected(), snapshot: client.fleet.sessions(machineId), marks: client.sessions.marks(machineId) };
    this.board = board;
    const list = client.fleet.onDidChangeSessions(machineId, snapshot => {
      if (this.board !== board || snapshot.machineId !== machineId) return;
      board.snapshot = snapshot;
      this.requestUpdate();
    });
    const marks = client.sessions.onDidChangeMarks(machineId, next => {
      if (this.board !== board || next.machineId !== machineId) return;
      board.marks = next;
      this.requestUpdate();
    });
    const selection = client.conversation.onDidChange(() => {
      if (this.board !== board) return;
      const current = client.conversation.current();
      if (current === visit && board.current?.pending !== true) return;
      visit = current;
      board.current = selected();
      this.requestUpdate();
    });
    const listeners = [list, marks, selection];
    this.release = () => { for (const release of listeners) release(); };
    listeners.push(client.onDidDispose(() => {
      if (this.board !== board) return;
      this.stop();
      this.requestUpdate();
    }));
  }

  private select(board: Board, row: FleetSession): void {
    if (!this.isConnected || this.board !== board || board.client !== this.client || board.machineId !== this.machineId) return;
    const snapshot = board.client.fleet.sessions(board.machineId);
    if (snapshot.machineId !== board.machineId) return;
    const current = snapshot.sessions.find(candidate => sameSession(row, candidate)
      && row.projectId === candidate.projectId && row.workspaceId === candidate.workspaceId);
    if (current !== undefined && live(snapshot, current)) this.onSelect?.(current);
  }

  override render() {
    const board = this.board;
    if (board === undefined) return nothing;
    const { snapshot, marks } = board;
    if (snapshot.machineId !== board.machineId || marks.machineId !== board.machineId) return nothing;
    const rows = snapshot.sessions.filter(row => row.machineId === board.machineId);
    const words = snapshot.coverage === "complete" && rows.length === 0 ? "No sessions" : snapshot.error ?? boardWords[snapshot.coverage];
    const pinned = new Set(marks.pins?.fresh === true ? marks.pins.global : []);
    const unread = new Map(marks.unread?.status === "fresh" ? marks.unread.sessions.map(row => [row.sessionId, row.cwd]) : []);
    return html`<div class="page-scroller" role="region" aria-label="Sessions">
      ${words === "" ? nothing : html`<div role="status">${words}</div>`}
      ${repeat(rows, row => JSON.stringify([row.machineId, row.projectId, row.workspaceId, row.sessionId, row.cwd]), row => {
        const enabled = live(snapshot, row);
        const active = sameSession(row, board.current);
        const indicator = sessionRowIndicator(row.streaming === true ? "working" : undefined, unread.get(row.sessionId) === row.cwd);
        return html`<button type="button" class=${active ? "row session current" : "row session"} ?disabled=${!enabled || this.onSelect === undefined}
          aria-current=${String(active)} title=${row.title} @click=${(event: MouseEvent) => { if (enabled && event.currentTarget instanceof HTMLButtonElement && event.currentTarget.isConnected) this.select(board, row); }}>
          ${sessionHeading(row.title, renderChatIcon(), pinned.has(row.sessionId), renderSessionRowIndicator(indicator))}
          <span class="row-path">${enabled ? "" : "Last known · "}${row.archived === true ? "Archived · " : ""}${row.cwd}</span>
        </button>`;
      })}
    </div>`;
  }

  static override styles = [css`${unsafeCSS(uiIconStyle)}`, interactiveSurfaceStyles, pageScrollerStyles, sessionStateBadgeStyles, sessionHeadingStyles, css`
    :host { display: flex; min-height: 0; min-width: 0; color: var(--pi-text); font: var(--pi-text-sm)/var(--pi-leading-tight) var(--pi-font-ui); }
    .page-scroller { display: grid; grid-auto-rows: max-content; flex: 1; min-width: 0; align-content: start; gap: var(--pi-space-3); overflow: auto; }
    .row { box-sizing: border-box; grid-template-columns: minmax(0, 1fr); width: 100%; min-height: var(--pi-control-height-touch); padding: var(--pi-space-4) var(--pi-space-5); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: inherit; text-align: start; font: inherit; cursor: pointer; }
    .row:disabled { cursor: default; }
    .row:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-inset); }
    [role="status"] { padding: var(--pi-space-5); overflow-wrap: anywhere; color: var(--pi-muted); }
  `];
}

export const SessionList: typeof Kit.SessionList = SessionListElement;
