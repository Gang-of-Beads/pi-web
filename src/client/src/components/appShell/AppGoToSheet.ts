import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { deepActiveElement } from "../modalLayerRegistry";
import { barKeyStyles, barSheetStyles } from "./panelHeaderStyles";
import { customElement, property } from "lit/decorators.js";
import "../ModalSurface";
import { interactiveSurfaceStyles, pageScrollerStyles } from "../shared";
import { renderCheckIcon, renderGridIcon, renderMenuIcon } from "../uiIcons";

/** One destination in the Go to sheet: a main view with a name and a badge. */
export interface GoToDestination {
  id: string;
  label: string;
  icon?: TemplateResult | undefined;
  badge?: string | number | undefined;
  badgeLabel?: string | undefined;
  selected?: boolean | undefined;
  /** A command rather than a place (Actions…): listed last, under a divider, full width. */
  command?: boolean | undefined;
}

/**
 * The extension page on the phone: every destination by name in two columns
 * of tiles (the owner's shape), opened from one control in the bar and
 * dropping from the top, under the finger that opened it, so nothing has
 * to travel down the screen to pick. The owner ruled it back in from the 8504 build:
 * the tool tiles stacked under the session list made the list page carry
 * two things, and a tool page had no way to another tool but back through
 * the list. Being a modal layer, the system back gesture closes it.
 */
@customElement("app-go-to-sheet")
export class AppGoToSheet extends LitElement {
  @property({ attribute: false }) destinations: readonly GoToDestination[] = [];
  /**
   * Where the list opens: over the screen as a sheet, or inside the column whose pages it swaps on
   * the wide layout, under that column's bar (AppColumnBar), where Go to folds the column and Back
   * over a page shows the list again.
   */
  @property({ reflect: true }) placement: "screen" | "column" = "screen";
  @property({ attribute: false }) onSelect?: (id: string) => void;
  @property({ attribute: false }) onClose?: () => void;
  /**
   * The sheet is the Go to menu page wherever pages replace the chat (owner, 2026-10-16): its
   * header holds the grid key in the top-left corner, since a page opened from the menu covers the
   * grid key with Back, and its Go to key closes the menu like Go to over a page. Dismissing the
   * sheet any other way (Escape, the back gesture) only closes it.
   */
  @property({ attribute: false }) onNavigation?: () => void;
  @property({ attribute: false }) onGoTo?: () => void;

  override render() {
    return this.placement === "column" ? html`<div class="body page-scroller" role="dialog" aria-label="Go to">${this.renderLists()}</div>` : html`
      <modal-surface .onClose=${() => this.onClose?.()} .label=${"Go to"} .initialFocus=${"button"}>
        <header class="panel-header">
          ${this.onNavigation === undefined ? nothing : html`<button type="button" class="panel-nav-key bar-key" data-corner-key="grid" title="Open navigation" aria-label="Open navigation" @click=${() => { this.onNavigation?.(); }}>${renderGridIcon()}</button>`}
          <h2 class="panel-header-title">Go to</h2>
          <button
            type="button"
            class="panel-key bar-key"
            data-corner-key="goTo"
            title="Close Go to"
            aria-label="Close Go to"
            @click=${() => { (this.onGoTo ?? this.onClose)?.(); }}
          >
            ${renderMenuIcon()}
          </button>
        </header>
        <div class="body page-scroller">${this.renderLists()}</div>
      </modal-surface>
    `;
  }

  /** The key that opened a column list, to take the focus back when the list goes; the sheet's modal surface does this itself. */
  private openedFrom: HTMLElement | undefined;

  /** In a column the list is no modal layer: the keyboard lands in it, and Escape reaches the app, which closes it. */
  override firstUpdated(): void {
    if (this.placement !== "column") return;
    const opener = deepActiveElement(this.ownerDocument);
    this.openedFrom = opener instanceof HTMLElement ? opener : undefined;
    this.renderRoot.querySelector<HTMLButtonElement>("button.destination")?.focus();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    const lost = deepActiveElement(this.ownerDocument);
    if (this.openedFrom?.isConnected === true && (lost === null || lost === this.ownerDocument.body)) this.openedFrom.focus();
  }

  private renderLists() {
    return html`
      <div class="views" role="list">
        ${this.destinations.filter((destination) => destination.command !== true).map((destination) => this.renderDestination(destination))}
      </div>
      ${this.destinations.some((destination) => destination.command === true) ? html`<div class="commands" role="list">
        ${this.destinations.filter((destination) => destination.command === true).map((destination) => this.renderDestination(destination))}
      </div>` : nothing}
    `;
  }

  private renderDestination(destination: GoToDestination) {
    const current = destination.selected === true;
    return html`
      <div class="destination-item" role="listitem"><button
        type="button"
        class=${current ? "destination current" : "destination"}
        aria-current=${current ? "true" : "false"}
        @click=${() => { this.onSelect?.(destination.id); this.onClose?.(); }}
      >
        <span class="destination-icon" aria-hidden="true">${destination.icon ?? nothing}</span>
        <span class="destination-label">${destination.label}</span>
        ${destination.badge === undefined || destination.badge === "" || destination.badge === 0 ? nothing : html`<span class="destination-badge" aria-label=${destination.badgeLabel ?? String(destination.badge)}>${destination.badge}</span>`}
        ${current ? html`<span class="destination-check" aria-hidden="true">${renderCheckIcon()}</span>` : nothing}
      </button></div>
    `;
  }

  static override styles = [interactiveSurfaceStyles, pageScrollerStyles, css`
    .panel-nav-key { margin-right: var(--pi-space-5); }
    :host { position: fixed; inset: 0; z-index: var(--pi-layer-overlay); color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); }
    :host([placement="column"]) { position: absolute; inset: var(--pi-panel-header-height) 0 0 0; z-index: var(--pi-layer-sticky); display: flex; flex-direction: column; background: var(--pi-bg); container-type: inline-size; }
    :host([placement="column"]) .views { grid-template-columns: minmax(0, 1fr); }
    @container (min-width: 420px) { :host([placement="column"]) .views { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    modal-surface { --modal-surface-max-height: min(70dvh, 560px); }
    .body { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: var(--pi-space-4); padding: var(--pi-space-4) var(--pi-reading-edge); padding-bottom: max(var(--pi-space-4), env(safe-area-inset-bottom)); overscroll-behavior: contain; }
    .views { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--pi-space-3); }
    .commands { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--pi-space-3); padding-top: var(--pi-space-4); border-top: 1px solid var(--pi-border); }
    .destination-item { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
    .destination-item:last-child:nth-child(odd) { grid-column: 1 / -1; }
    .destination { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto auto; align-items: center; gap: var(--pi-space-4); box-sizing: border-box; min-height: var(--pi-control-height-touch, 44px); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); color: var(--pi-text); padding: 0 var(--pi-space-5); font: inherit; text-align: start; cursor: pointer; }
    .destination.current { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
    .destination:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-tight); }
    @media (pointer: coarse) { .destination:active { background: var(--pi-surface-hover); } }
    .destination-icon { display: inline-grid; place-items: center; width: 20px; height: 20px; color: var(--pi-muted); }
    .destination-icon svg { width: 100%; height: 100%; }
    .destination.current .destination-icon { color: var(--pi-accent); }
    .destination-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--pi-text-md); }
    .destination-badge { min-width: 20px; border-radius: var(--pi-radius-pill); background: var(--pi-surface-hover); color: var(--pi-text-secondary); padding: 1px var(--pi-space-4); font-size: var(--pi-text-xs); text-align: center; }
    .destination-check { display: inline-grid; place-items: center; color: var(--pi-accent); }
    .destination-check .ui-icon { width: 16px; height: 16px; }
  `, barSheetStyles, barKeyStyles];
}

declare global {
  interface HTMLElementTagNameMap {
    "app-go-to-sheet": AppGoToSheet;
  }
}
