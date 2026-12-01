import { css, html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import type { PluginListRow, PluginListRowChoice } from "../../../../shared/pluginApiTypes";

/**
 * A list row that chooses one of a few options (owner, 2026-12-01: the Updates page's Quiet · Ask ·
 * Auto): the title on the first line with the options at its right end, the detail under it across
 * the row, as every row reads. The options are the page's buttons joined, the chosen one in the
 * accent colour the checkboxes use, and native radio inputs underneath, so arrow keys move the
 * choice and a screen reader hears a radio group named by the row's title.
 */
/** Puts the native radios back on the option in force, after a change the row did not take (one arriving while a choice is saved). */
function showChosen(event: Event, selected: string): void {
  const input = event.currentTarget;
  if (!(input instanceof HTMLInputElement)) return;
  for (const radio of input.closest("[role=radiogroup]")?.querySelectorAll<HTMLInputElement>("input[type=radio]") ?? []) radio.checked = radio.value === selected;
}

export function renderChoiceRow(row: PluginListRow, choice: PluginListRowChoice, idPrefix: string): TemplateResult {
  const prefix = encodeURIComponent(idPrefix);
  const titleId = `${prefix}-title`;
  const detailId = `${prefix}-detail`;
  const hasDetail = row.detail !== undefined && row.detail !== "";
  const busy = choice.busy === true;
  return html`
    <span class="title" id=${titleId} title=${row.title}>${row.title}</span>
    <span class="choice" role="radiogroup" aria-labelledby=${titleId} aria-describedby=${hasDetail ? detailId : nothing} aria-busy=${busy ? "true" : "false"}>
      ${choice.options.map((option) => html`
        <label class=${option.id === choice.selected ? "segment chosen" : "segment"}>
          <input
            type="radio"
            name=${prefix}
            value=${option.id}
            .checked=${live(option.id === choice.selected)}
            ?disabled=${option.disabled === true}
            aria-disabled=${busy ? "true" : nothing}
            @change=${(event: Event) => {
              if (busy || option.id === choice.selected) {
                showChosen(event, choice.selected);
                return;
              }
              choice.onSelect(option.id);
            }}
          >
          <span>${option.label}</span>
        </label>
      `)}
    </span>
    ${hasDetail ? html`<span class="detail" id=${detailId}>${row.detail}</span>` : nothing}
  `;
}

/**
 * While a choice is saved the options stay focusable (a disabled radio would drop the keyboard's
 * focus to the page) and say `aria-disabled`; a change then is put back. Each segment reaches the
 * coarse-pointer floor itself, so the group needs no clipping.
 */
export const choiceStyles = css`
  .choice { justify-self: end; display: inline-flex; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); }
  .choice[aria-busy="true"] { cursor: progress; }
  .segment { position: relative; box-sizing: border-box; display: inline-flex; -webkit-tap-highlight-color: transparent; touch-action: manipulation; align-items: center; justify-content: center; min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-5); background: var(--pi-surface-raised); color: var(--pi-text); font: var(--pi-text-sm) var(--pi-font-ui); white-space: nowrap; cursor: pointer; }
  .segment:first-child { border-start-start-radius: var(--pi-radius-md); border-end-start-radius: var(--pi-radius-md); }
  .segment:last-child { border-start-end-radius: var(--pi-radius-md); border-end-end-radius: var(--pi-radius-md); }
  .segment + .segment { border-left: 1px solid var(--pi-border); }
  .segment.chosen { background: var(--pi-accent); color: var(--pi-on-accent); font-weight: var(--pi-weight-semibold); }
  .segment input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: inherit; }
  .segment:has(input:disabled) { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
  .choice[aria-busy="true"] .segment:not(.chosen) { opacity: var(--pi-disabled-opacity); }
  .segment:has(input:focus-visible) { z-index: 1; outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-width); }
  .segment.chosen:has(input:focus-visible) { box-shadow: inset 0 0 0 var(--pi-focus-ring-width) var(--pi-on-accent); }
  @media (pointer: coarse) { .segment { min-height: var(--pi-control-height-touch); } }
`;
