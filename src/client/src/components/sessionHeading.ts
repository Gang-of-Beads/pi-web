import { css, html, nothing } from "lit";
import { renderPinIcon } from "./uiIcons.js";

/** The page owns selection and menus. Each surface supplies the mark appropriate to the status it knows. */
export function sessionHeading(label: string, icon: unknown, pinned: boolean, mark: unknown) {
  return html`<span class="row-title"><span class="row-icon" data-kind="session">${icon}</span>${pinned ? html`<span class="pin" title="Pinned" aria-label="Pinned">${renderPinIcon()}</span>` : nothing}<span class="row-name">${label}</span>${mark}</span>`;
}

export const sessionHeadingStyles = css`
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
    .row-icon { margin-right: var(--pi-space-3); }
    .row-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pi-muted); font-size: var(--pi-text-2xs); }
    .row-title { display: inline-flex; align-items: center; }
    .row.current { border-color: var(--pi-accent-border); background: var(--pi-selection-bg); }
    .pin { display: inline-flex; align-items: center; margin-right: var(--pi-space-2); color: var(--pi-accent); }
    .pin .ui-icon { width: 14px; height: 14px; }
    .row-icon { display: inline-grid; place-items: center; }
    .row-icon .ui-icon { width: 14px; height: 14px; }
    [data-kind="session"] { color: var(--pi-accent); }
    .row-title { min-width: 0; overflow: hidden; }
`;
