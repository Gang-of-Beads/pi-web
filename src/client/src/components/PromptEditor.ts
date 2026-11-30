import type { EditorView } from "@codemirror/view";
import { renderCrossIcon, renderUpIcon, uiIconStyle } from "./uiIcons.js";
import * as composerEditor from "./composerEditorSetup";
import { keyBelongsToInputMethod } from "./keyboardEventTarget";
import { ComposerModelLabelController, minimumReadableProviderPrefix } from "./composerModelLabelController";
import { registerRenderedModal, type RenderedModalRegistration } from "./modalLayerRegistry";

type ComposerEditorModule = typeof composerEditor;
import { css, unsafeCSS, LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { DELIVERY_GRACE_MS, deliveryTakesBack, deliveryWords } from "../deliveryWords";
import { joinTakenBack } from "../composerTakeBack";
import { settleOutbox } from "../outboxSettlement";
import { returnedWordsNotice, returnWordsToSavedDraft } from "../returnedWords";
import { PHONE_LAYOUT_MEDIA_QUERY, SHORT_VIEWPORT_MEDIA_QUERY as shortViewportMediaQuery } from "../breakpoints";
import { customElement, property, query, state } from "lit/decorators.js";
import { api, type FileSuggestion, type PromptAttachment, type SessionModel, type SessionStatus, type SlashCommand } from "../api";
import type { PromptAttachmentDelivery } from "../../../shared/apiTypes";
import type { ComposerRuntimeContext, ComposerSendResult, ComposerSlot, ComposerStatusLine, QualifiedComposerContribution } from "../plugins/types";
import { capturePromptAttachments, effectivePromptAttachmentDelivery, isInlinePromptAttachment, type CapturedAttachment } from "../promptAttachmentCapture";
import { dataTransferHasFiles, filesFromDataTransfer } from "../fileDrop";
import { inputModeForDraft, inputModesEqual, type InputMode } from "../inputModes";
import { machineSessionKey } from "../machineKeys";
import { asksExtensionCompletion, detectPromptCompletionTrigger, fileCompletionInsertText, modelCompletionChoices, type PromptCompletionTrigger } from "../promptCompletions";
import { sessionModelChoice, type SessionModelChoice } from "../sessionModelChoice";
import { clearDraft, loadDraft, restoresDraftOnFirstRender, savesOutgoingDraft, saveDraft } from "../promptDraftStorage";
import { composerWriteTarget, currentComposerScope, draftStorageKey, renamedSessionId, sameComposerScope, takeComposerCarry, type ComposerScope } from "../composerScope";
import { addToHeldComposerAttachments, holdComposerAttachments, restoreHeldComposerAttachments, takeHeldComposerAttachments } from "../composerAttachmentHold";
import { appendTakeBack, forgetPendingPrompt, heldWords, loadPayload, loadPendingPrompts, OUTBOX_CHANGED_EVENT, withdrawLocally, type OperationKind, type OperationScope, type PendingPrompt } from "../pendingOutbox";
import { operationKindOf, promptAttachmentOf, trackComposerSend, withDictatedText, withoutSent, withoutSentFiles, writeOutgoingOperation } from "../composerWrites";
import { historyIndexStep, type HistoryDirection, loadPromptHistory, recallPromptHistoryAttachments, rememberPromptHistory, searchPromptHistory, type PromptHistoryEntry } from "../promptHistory";
import { attachmentShortfallNote, capturedAttachmentOf, type AttachmentShortfall } from "../returnedAttachments";
import { createMobilePromptEnterMedia, readPromptEnterPreference, shouldSendPromptOnEnterShortcut, shouldUsePromptEnterShiftShortcut } from "../promptEnterBehavior";
import { type CompletionItem, attachmentZoomStyles } from "./shared";
import { renderAttachIcon, renderSendIcon, renderQueueIcon, renderSteerIcon, renderStopIcon, renderThinkingGauge } from "./promptEditorIcons";
import { askPlugin, askPluginOr, reportPluginFailure } from "../plugins/pluginContainment";
import { thinkingGauge, thinkingLevelLabel } from "../../../shared/thinkingLevels";
import { readBlobAsBase64, sentImageAttachments } from "../sentImages";
import type { SentPrompt } from "../resendMessage";
import { openingMarkStyles, renderOpeningSpinner } from "./openingMark";
import type { StatusArrival } from "../appState";
import "./AutocompleteMenu";
import "./PromptHistoryPanel";

export const promptEditorStyles = css`${unsafeCSS(uiIconStyle)}
  /* Mobile browsers paint a rectangular highlight on tap, which looks pasted-on
     over a round or rounded control. Suppressed in favour of the app's own
     pressed and focus styling; :focus-visible still shows keyboard focus, so
     nothing is lost for keyboard users. */
  button, [role="button"], a, summary, label, input, select { font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; -webkit-tap-highlight-color: transparent; }
  /* Follows the control's own shape rather than boxing a circle. */
  button:focus-visible, [role="button"]:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset); }
  /* Motion is a preference, not a decoration: a user who asks for less of it
     gets none. Kept to a blanket rule because every animation here is
     ornamental — progress bars, pulses, fades — so there is no reduced variant
     worth designing separately. */
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
  }

  ${attachmentZoomStyles}
  /* Tap targets should not wait for a double-tap-zoom gesture to be ruled out.
     Scoped to controls, so scrollable and pannable surfaces keep the gestures
     they set for themselves; and it lives here rather than on the app shell
     because shell styles do not cross a component's shadow boundary. */
  button, [role="button"], input, select, summary { font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; touch-action: manipulation; }
  :host { position: relative; z-index: 5; display: block; color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; }
    /* Control chrome, not content: buttons and labels here are not copy targets. (T1/T3) */
    :host, :host * { -webkit-user-select: none; user-select: none; }
    :host textarea, :host input, :host [contenteditable], :host .attachment-error { -webkit-user-select: text; user-select: text; }
  footer { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--pi-space-4); padding: var(--pi-space-6) var(--pi-chat-gutter); border-top: 1px solid var(--pi-border); max-width: var(--pi-chat-measure, 100%); margin-inline: auto; }
  /* Same column as the expanded composer and the transcript: the private
     10px inset made the box edge jump 6px one way on desktop and the other
     way on the phone when the composer collapsed. */
  .expand-composer { box-sizing: border-box; display: flex; align-items: center; gap: var(--pi-space-4); width: 100%; min-height: var(--pi-control-height-touch); padding: var(--pi-space-2) var(--pi-space-5); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-muted); font: inherit; font-size: var(--pi-text-sm); text-align: start; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .expand-composer:focus-visible { border-color: var(--pi-accent); color: var(--pi-text-bright); outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-tight); }
  @media (hover: hover) { .expand-composer:hover { border-color: var(--pi-accent); color: var(--pi-text-bright); } }
  .expand-composer-label { flex: 0 0 auto; }
  .expand-composer-hint { display: inline-flex; flex: 0 0 auto; margin-inline-start: auto; color: var(--pi-muted); }
  .expand-composer-hint .ui-icon { width: var(--pi-dot-md); height: var(--pi-dot-md); }
  .expand-composer-draft { min-width: 0; overflow: hidden; color: var(--pi-muted); font-size: var(--pi-text-xs); text-overflow: ellipsis; white-space: nowrap; }
  /* Desktop only (owner, 2026-09-29): the action row gets the same space below it as above it,
     the gap from the input. The phone's bar rule centres the row on its own. */
  @media not (${unsafeCSS(PHONE_LAYOUT_MEDIA_QUERY)}) {
    footer { padding-bottom: var(--pi-space-4); }
  }
  footer.shell-mode { border-top-color: var(--pi-success); background: var(--pi-success-bg); }
  .editor-wrap { min-width: 0; }
  /* The clip is clamped against the box it floats in, so that box must be the
     input itself and nothing else: anchored to the whole wrap it measured the
     hints above the field too, and on a short viewport with the keyboard up it
     stood taller than the 40px field and spilled over the border. */
  .editor-box { position: relative; min-width: 0; display: grid; }
  /* One height for everything in the row: a control that brings its own box (the model
     chip, a plugin's control) used to sit taller than the icon buttons beside it. The
     button selector is specific enough not to depend on where a plugin's own sheet lands. */
  .actions > * { box-sizing: border-box; align-self: center; }
  .actions button { box-sizing: border-box; height: var(--pi-control-height-comfort); min-height: var(--pi-control-height-comfort); }
  .actions { display: flex; gap: var(--pi-space-4); align-items: center; justify-content: flex-end; flex-wrap: nowrap; white-space: nowrap; }
  .actions button { line-height: var(--pi-panel-header-control-height); }
  .compact-status { display: flex; min-width: 0; align-items: center; gap: var(--pi-space-3); color: var(--pi-muted); font-size: var(--pi-text-xs); flex: 1 1 0; }
  .compact-status > button { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .status-loading > button:disabled { opacity: 1; cursor: progress; }
  .select-model-missing { gap: var(--pi-space-3); }
  .status-loading > button, .status-unknown > button { color: var(--pi-muted); }
  .status-unknown .unknown-mark { font-weight: var(--pi-weight-semibold); }
  .status-loading .opening-spinner { border-color: color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor; }
  .select-model-missing .opening-spinner { width: 12px; height: 12px; }
  .status-loading .select-thinking .opening-spinner { width: 16px; height: 16px; }
  @media (prefers-reduced-motion: reduce) { .status-loading .opening-spinner { border-color: currentColor; } }
  .select-model { max-width: min(42vw, 320px); min-height: var(--pi-control-height-comfort); display: inline-flex; align-items: center; box-sizing: border-box; }
  .select-model-not-configured { border-color: var(--pi-warning-border); color: var(--pi-warning); }
  .select-model-label { position: relative; flex: 1 1 auto; min-width: 0; display: inline-grid; grid-template-columns: minmax(0, 1fr); align-items: center; overflow: hidden; }
  .select-model-natural, .select-model-visible-label { grid-area: 1 / 1; min-width: 0; }
  .select-model-natural, .select-model-minimum-label, .select-model-visible-label { display: inline-flex; align-items: center; white-space: nowrap; }
  .select-model-natural { visibility: hidden; justify-self: start; width: max-content; }
  .select-model-minimum-label { position: absolute; top: 0; left: 0; width: max-content; visibility: hidden; }
  .select-model-visible-label { overflow: hidden; }
  .select-model-provider { flex: 0 0 auto; display: inline-flex; white-space: nowrap; }
  .select-model-provider-name { flex: 0 0 auto; white-space: nowrap; }
  .select-model-separator, .select-model-id { flex: 0 0 auto; white-space: nowrap; }
  .select-model-label:not([data-mode="provider"]) .select-model-visible-label .select-model-provider { display: none; }
  .select-model-label:not([data-mode="provider"]) .select-model-visible-label .select-model-id { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .icon-button { position: relative; flex: 0 0 auto; display: inline-grid; place-items: center; width: var(--pi-control-height-comfort); height: var(--pi-control-height-comfort); box-sizing: border-box; padding: 0; }
  /* With a mouse the composer's keys are the scale's small step and the model reads at the size of a control's text (owner, 2026-11-27). */
  @media not (pointer: coarse) {
    .actions button { height: var(--pi-control-height); min-height: var(--pi-control-height); }
    .icon-button { width: var(--pi-control-height); }
    .select-model { min-height: var(--pi-control-height); font-size: var(--pi-text-sm); }
  }
  .icon-button .prompt-action-icon, .icon-button .prompt-thinking-gauge { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  .icon-button .prompt-action-icon-filled { fill: currentColor; stroke: none; }
  .icon-button[aria-pressed="true"] { background: var(--pi-selection-bg); color: var(--pi-text); }
  .send-button:not(:disabled) { color: var(--pi-accent, var(--pi-text)); }
  .stop-button:not(:disabled) { color: var(--pi-danger); }
  .select-thinking .prompt-thinking-gauge .gauge-bar { fill: currentColor; stroke: none; opacity: .28; }
  .select-thinking .prompt-thinking-gauge .gauge-bar-active { opacity: 1; }
  /* Inside the field, not over its edge: on a phone the field is 40px tall at
     one line and a 36px control with an 8px offset stood past the top rule. */
  /* The clip sat 2px off the box's inner corner, which read as stuck to the
     border; it keeps the same breathing room the text inside does. */
  /* The clip is anchored inside the box, so it must never be taller than the
     box: a one-line composer on a short viewport is 40px, and a 32px control
     plus its two 6px gaps is 44 - it spilled over the border, which is the
     overflow reported twice now. It shrinks with the box instead. */
  button.editor-attach { position: absolute; right: var(--pi-space-3); bottom: var(--pi-space-3); z-index: 2; box-sizing: border-box; width: min(var(--pi-control-height), calc(100% - 2 * var(--pi-space-3))); height: min(var(--pi-control-height), calc(100% - 2 * var(--pi-space-3))); aspect-ratio: 1; }
  .editor-attach .prompt-action-icon { width: 18px; height: 18px; }
  textarea, .markdown-editor .cm-editor { box-sizing: border-box; width: 100%; min-height: 54px; max-height: 220px; resize: none; overflow: hidden; border-radius: var(--pi-radius-md); border: 1px solid var(--pi-border); background: var(--pi-bg); color: var(--pi-text); font: var(--pi-control-font-size, 16px)/1.4 var(--pi-control-font-family, system-ui, sans-serif); line-height: inherit; }
  textarea { overflow-y: auto; padding: var(--pi-space-4); padding-right: calc(var(--pi-space-3) + var(--pi-control-height) + var(--pi-space-3)); }
  /* A phone with the keyboard open leaves roughly 400px of viewport, and a
     composer sized for a full screen took 119px of it - the transcript was
     left with about two lines. The composer keeps a floor so it stays usable
     and gives the rest back to what is being read. */
  @media ${unsafeCSS(shortViewportMediaQuery)} {
    textarea, .markdown-editor .cm-editor { min-height: 40px; max-height: 22dvh; }
    .markdown-editor .cm-scroller { max-height: 22dvh; }
    .markdown-editor .cm-content { min-height: 28px; }
  }
  .markdown-editor .cm-scroller { max-height: 220px; overflow-y: auto; font-family: var(--pi-control-font-family, system-ui, sans-serif); line-height: 1.4; }
  .markdown-editor .cm-content { min-height: 38px; padding: var(--pi-space-4) 44px var(--pi-space-4) var(--pi-space-4); caret-color: var(--pi-text); text-align: start; unicode-bidi: plaintext; --pi-composer-pad: 8px; }
  .markdown-editor .cm-cursor, .markdown-editor .cm-dropCursor { border-left-width: 2px; }
  /* The caret should sit on the line the text will occupy: 1.4 * font-size is
     the line's height, and centering a caret of that height in the line box
     keeps it visually aligned with the surrounding text instead of hanging
     lower -- the old 1.25em + margin approach drifted as the font size changed. */
  .markdown-editor .cm-cursor { height: 1.4em !important; }
  /* An empty document still has one line, and a min-height on the content
     stretches that single line box to fill it. The caret is sized from the line
     box, so before the first keystroke it rendered at the full height of the
     editor and then snapped down once text arrived. Pinning the line box to the
     text's own line-height keeps the caret the same size whether or not
     anything has been typed; the editor keeps its minimum size through the
     container, not by inflating the line. */
  .markdown-editor .cm-line { padding: 0; min-height: calc(var(--pi-control-font-size, 16px) * 1.4); line-height: 1.4; unicode-bidi: plaintext; }
  /* The placeholder fills the empty first line, in its flow: it starts where
     the first keystroke lands, and it is one text line tall because the label
     ellipsizes and the hints keep their width, so it cannot stretch the line
     or the caret sized from it. It was once taken out of flow, laid over the
     content box, to stop a wrapping one-sentence hint from stretching the line;
     on Chrome for Android a long press in the empty composer then showed no
     Paste at all, or selected the placeholder and opened Paste in the screen's
     top-left corner (owner, 2026-11-04). It restates CodeMirror's own
     vertical-align and user-select: the :host [contenteditable] rule above
     made the hint selectable, and a long press now and then selected it. */
  .markdown-editor .cm-placeholder { display: inline-flex; width: 100%; align-items: center; vertical-align: top; pointer-events: none; -webkit-user-select: none; user-select: none; }
  .markdown-editor .cm-placeholder { color: var(--pi-dim); }
  /* Two parts, not one sentence: the prompt sits at the reading edge and the
     trigger characters group at the trailing edge, quiet enough to read as a
     hint. */
  .composer-placeholder { display: flex; flex: 1 1 auto; align-items: center; justify-content: space-between; gap: var(--pi-space-4); min-width: 0; }
  .composer-placeholder-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .composer-placeholder-hints { flex: 0 0 auto; color: var(--pi-muted); font-size: var(--pi-text-xs); letter-spacing: normal; }
  /* CodeMirror suppresses its own outline, so the focus ring belongs on the
     bordered box the user actually sees. Without this the composer was the one
     control in the app that gave no sign of being focused. */
  .markdown-editor .cm-focused { outline: none; }
  .markdown-editor:focus-within .cm-editor { border-color: var(--pi-accent); box-shadow: 0 0 0 1px var(--pi-accent-ring, var(--pi-accent)); }
  /* drawSelection() renders the caret and selection itself, and CodeMirror's
     base colors for them assume a light editor (black caret, pale selection).
     Re-theme them so they stay readable in every pi-web theme. The focused
     selection rule must outspecify CodeMirror's base rule for the focused
     selection background. */
  .markdown-editor .cm-cursor { border-left-color: var(--pi-text); }
  .markdown-editor .cm-editor .cm-selectionBackground { background: color-mix(in srgb, var(--pi-text) 18%, transparent); }
  .markdown-editor .cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground { background: color-mix(in srgb, var(--pi-accent) 32%, transparent); }  .shell-mode textarea, .shell-mode .markdown-editor .cm-editor { border-color: var(--pi-success); box-shadow: 0 0 0 1px var(--pi-success-ring); }
  .mode-hint { justify-self: start; border: 1px solid var(--pi-success-border); border-radius: var(--pi-radius-pill); background: var(--pi-success-surface); color: var(--pi-success); padding: var(--pi-space-1) var(--pi-space-4); font-size: var(--pi-text-xs); pointer-events: none; margin: 0 0 var(--pi-space-2); }
  .mode-hint-problem { border-color: var(--pi-danger); background: var(--pi-danger-bg, var(--pi-surface)); color: var(--pi-danger); }
  /* A plugin status keeps the strip every composer hint draws. Its close is a small drawn mark like
     the attachment badge, so the strip keeps its height, and the thumb reaches it through a
     pseudo-element as large as any other control. */
  .composer-status { display: flex; align-items: center; gap: var(--pi-space-3); box-sizing: border-box; min-width: 0; }
  .composer-status-label { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
  .composer-status-close { --composer-status-close-size: 16px; position: relative; z-index: 1; flex: 0 0 auto; display: inline-grid; place-items: center; box-sizing: border-box; width: var(--composer-status-close-size); height: var(--composer-status-close-size); padding: 0; border: 0; border-radius: var(--pi-radius-pill); background: none; color: inherit; font-size: var(--pi-text-xs); pointer-events: auto; cursor: pointer; }
  .composer-status-close::after { content: ""; position: absolute; inset: calc((var(--composer-status-close-size) - var(--pi-control-height-touch, 44px)) / 2); }
  /* Attachments live above the text box, so pasted images/files are visible
     before the user starts editing the message body and never get hidden below
     the keyboard/action row on mobile. */
  /* The undelivered strip is its own box: with no style of its own it read
     as loose text continuing the transcript, so a failed message looked like
     something the agent had said. */
  .pending-prompts { display: grid; gap: var(--pi-space-2); box-sizing: border-box; margin: 0 var(--pi-bar-inset) var(--pi-space-3); padding: var(--pi-space-3) var(--pi-space-4); border: 1px solid var(--pi-warning-border); border-radius: var(--pi-radius-lg); background: color-mix(in srgb, var(--pi-warning) 8%, var(--pi-surface)); color: var(--pi-text); }
  .pending-prompt { display: flex; align-items: center; gap: var(--pi-space-3); min-width: 0; }
  .pending-prompt .pending-prompt-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pending-prompt .pending-prompt-state { flex: 0 0 auto; color: var(--pi-warning); font-size: var(--pi-text-xs); }
  .pending-prompt button { box-sizing: border-box; flex: 0 0 auto; min-height: var(--pi-control-height); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); font: inherit; cursor: pointer; }
  @media (pointer: coarse) { .pending-prompt button { min-height: var(--pi-control-height-touch); } }
  .attachments { display: flex; flex-wrap: wrap; align-items: center; gap: var(--pi-space-4); margin: 0; padding: 0 0 var(--pi-space-1); }
  .attachment-chip { box-sizing: border-box; position: relative; width: 56px; height: 56px; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); overflow: hidden; background: var(--pi-bg); }
  .attachment-chip img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .attachment-chip-file { display: grid; place-items: center; }
  .attachment-file-preview { box-sizing: border-box; display: grid; place-items: center; width: var(--pi-control-height-comfort); height: 26px; border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-xs); background: var(--pi-surface); color: var(--pi-muted); font: var(--pi-weight-bold) var(--pi-text-2xs)/1 var(--pi-font-ui, system-ui, sans-serif); line-height: inherit; letter-spacing: normal; }
  .attachment-file-name { position: absolute; right: var(--pi-space-2); bottom: var(--pi-space-1); left: var(--pi-space-2); overflow: hidden; color: var(--pi-muted); font-size: var(--pi-text-2xs); line-height: 1.2; text-align: center; text-overflow: ellipsis; white-space: nowrap; }
  /* A square badge in the corner, not a circle over the picture: the round
     44px control covered the thumbnail it was meant to remove (owner). The
     drawn box stays small and the thumb reaches it through a pseudo-element. */
  .attachment-remove { box-sizing: border-box; position: absolute; top: 0; right: 0; display: inline-grid; place-items: center; width: 16px; height: 16px; padding: 0; line-height: 1; border-radius: 0 var(--pi-radius-md) 0 var(--pi-radius-md); border: 1px solid var(--pi-border); background: var(--pi-surface); color: var(--pi-text); font-size: var(--pi-text-2xs); cursor: pointer; }
  .attachment-remove::after { content: ""; position: absolute; inset: calc(-1 * var(--pi-space-6)); }
  /* A thumb is about 9mm wide. An 18px remove badge on a 56px thumbnail means
     the tap lands on the image instead, so on touch the badge grows and the
     chip grows with it rather than swallowing its own control. */
  @media (pointer: coarse) {
    .attachment-chip { width: 72px; height: 72px; }
    /* Still clamped: a touch-sized control must not outgrow a one-line field
       on a short viewport, which is exactly where the keyboard puts it. */
    button.editor-attach { width: min(var(--pi-control-height-comfort), calc(100% - 2 * var(--pi-space-3))); height: min(var(--pi-control-height-comfort), calc(100% - 2 * var(--pi-space-3))); }
  }
  .attachment-error { flex-basis: 100%; color: var(--pi-danger); font-size: var(--pi-text-xs); }
  /* Bordered controls, the owner's ruling against the ghosted round: on a
     phone an outline is what tells a glyph apart from decoration. The send
     action alone carries the accent. */
  button { font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); padding: var(--pi-space-4) var(--pi-space-5); cursor: pointer; }
  button:not(:disabled):active { background: var(--pi-surface-hover); }
  button:disabled, textarea:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
  @media (max-width: 760px) {
    footer { gap: var(--pi-space-3); padding: var(--pi-space-3) var(--pi-chat-gutter); }
    /* The action row is a bar: one bar tall, its 36px controls centred. */
    .actions { min-height: var(--pi-panel-header-height); gap: var(--pi-space-3); }
    .compact-status { flex: 1 1 220px; gap: var(--pi-space-3); }
    .select-model { max-width: min(58vw, 260px); }
    /* Vertical padding stacks on the 36px line-height and grew the row to 50;
       the bar centres its own controls. */
    button { padding: 0 var(--pi-space-4); }
  }
  @media (max-width: 430px) {
    .compact-status { flex-basis: 170px; font-size: var(--pi-text-2xs); }
    .select-model { max-width: 48vw; }
    button { padding: 0 var(--pi-space-4); }
    /* Narrow screens are phones: the touch targets get *bigger*, not smaller,
       and the caret keeps the line height it has on wide screens. The model
       chip rises with them so the toolbar stays one height. */
    .icon-button { width: var(--pi-control-height-comfort); height: var(--pi-control-height-comfort); }
    .select-model { min-height: var(--pi-control-height-comfort); }
    .markdown-editor .cm-cursor { height: 1.4em !important; }
  }

  /* Coarse pointers keep the drawn 36px box the whole phone chrome shares
     (the owner measured the 44px squares as too big) and grow only what a
     finger can hit: a reach pseudo-element brings the target to the 44px
     floor without redrawing the control, as the message actions do. */
  @media (pointer: coarse) {
    .icon-button::after { content: ""; position: absolute; inset: calc((var(--pi-control-height-comfort) - var(--pi-control-height-touch, 44px)) / 2); }
    .attachment-remove { width: 18px; height: 18px; }
    .select-model { position: relative; min-height: var(--pi-control-height-comfort); }
    .select-model::after { content: ""; position: absolute; inset: calc((var(--pi-control-height-comfort) - var(--pi-control-height-touch, 44px)) / 2); }
    .select-thinking { min-width: var(--pi-control-height-comfort); }
    .compact-status > button { min-width: var(--pi-control-height-comfort); min-height: var(--pi-control-height-comfort); }
  }

  `;

function renderModelLabelText(provider: string, model: string): TemplateResult {
  return html`${provider === "" ? nothing : html`<span class="select-model-provider"><span class="select-model-provider-name">${provider}</span><span class="select-model-separator">/</span></span>`}<span class="select-model-id">${model}</span>`;
}

type PendingAttachment = CapturedAttachment & { id: string };

@customElement("prompt-editor")
export class PromptEditor extends LitElement {
  @property() sessionId?: string;
  @property() cwd?: string;
  @property() machineId = "local";
  @property() projectId?: string;
  @property() workspaceId?: string;
  @property({ type: Boolean }) canSteer = false;
  @property({ type: Boolean }) isCompacting = false;
  @property({ type: Boolean }) canStop = false;
  @property({ attribute: false }) status?: SessionStatus;
  /** Whether a missing `status` is on its way; the session controller owns the answer. */
  @property({ attribute: false }) statusArrival: StatusArrival = "none";
  @property({ type: Boolean }) sending = false;
  /**
   * Send handler. Resolving `false` means the message was not accepted, and the
   * composer puts its contents back rather than losing them.
   */
  /**
   * The composer as one line, for a reader who asked for the transcript.
   *
   * The styles and the up-arrow hint survived the wave that removed the property
   * ("the composer no longer collapses while a question is answered"), so nothing
   * could put the component in this state. Nothing sets it by default: the shell
   * does, when it has a reason to, and the harness can.
   */
  @property({ type: Boolean, reflect: true }) collapsed = false;

  /** Asked to come back, when the reader taps the collapsed composer. */
  @property({ attribute: false }) onExpand?: () => void;

  /** A command this page handles itself (sign-in): it never reaches the outbox. Returns whether it was handled. */
  @property({ attribute: false }) onLocalCommand?: (text: string) => boolean;
  /** An operation was written to the outbox: its row shows at once, whatever is still ahead of it. */
  @property({ attribute: false }) onOutgoingWritten?: (record: PendingPrompt) => void;
  @property({ attribute: false }) onStop?: () => void;
  @property({ attribute: false }) composerContributions: readonly QualifiedComposerContribution[] = [];
  @property({ attribute: false }) onPluginNotice?: (message: string, severity: "info" | "warning" | "error") => void;
  @property({ attribute: false }) onSelectModel?: () => void;
  @property({ attribute: false }) onSelectThinking?: () => void;
  @property({ attribute: false }) availableThinkingLevels: readonly string[] = [];
  @query(".markdown-editor") private editorHost?: HTMLDivElement;
  @query(".attachment-input") private attachmentInput?: HTMLInputElement;
  @query("dialog.attachment-zoom") private attachmentZoomDialog?: HTMLDialogElement;
  private attachmentZoomRegistration: RenderedModalRegistration | undefined;
  private readonly modelLabel = new ComposerModelLabelController(this, () => this.renderRoot.querySelector<HTMLElement>(".select-model-label"));
  // `draft` is the live document text but is intentionally NOT reactive: it
  // changes on every keystroke and the visible text is owned by CodeMirror, not
  // by Lit's render. Re-rendering the surrounding template on each keystroke is
  // wasted work and, on iOS, can interrupt an in-progress touch gesture (the
  // long-press edit/paste callout). Only `currentInputMode` (shell vs. normal)
  // is reactive, since that is the only draft-derived value the template shows.
  private draft = "";
  /** Whether a draft has already been read back into this editor. */
  private hasRenderedOnce = false;
  @state() private currentInputMode: InputMode = { kind: "normal" };
  @state() private completions: CompletionItem[] = [];
  @state() private selectedIndex = 0;
  /** Whether the prompt-history sheet is open over the transcript. */
  @state() private historyOpen = false;
  /** This session's own user prompts: history that reached the server, so the
   * picker works on a device that never typed here. Most recent first. */
  @property({ attribute: false }) sessionPrompts: PromptHistoryEntry[] = [];
  /**
   * Identities the transcript already draws. One message has one row, so the tray here
   * only speaks for an outbox entry nothing else shows - a message recovered after a
   * reload - and never repeats the bubble that is already saying "Sending".
   */
  @property({ attribute: false }) rowedMessageIds: ReadonlySet<string> = new Set();
  @state() private zoomedAttachment?: { src: string; alt: string } | undefined;
  @state() private attachments: PendingAttachment[] = [];
  @state() private attachmentError: string | undefined = undefined;
  /**
   * Files still being read into the composer. Attaching is asynchronous, and a
   * send inside that window used to go out as text alone, leaving the image to
   * follow as a second message with no body.
   */
  @state() private attachingCount = 0;
  private attachingSettled: Promise<void> = Promise.resolve();
  private attachmentSeq = 0;
  private requestVersion = 0;
  private historyIndex: number | undefined;
  private historyDraftBeforeBrowse = "";
  private historyAttachmentsBeforeBrowse: PendingAttachment[] = [];
  /** The latest history recall; an older one whose attachments arrive late puts nothing back. */
  private historyRecall = 0;
  /** Edit and send again taps whose images are still joining (`takeBackSent`), by the words and the images' addresses. */
  private readonly joiningTakeBacks = new Set<string>();
  private editor: EditorView | undefined;
  /** The editor module; set exactly when `editor` is set. */
  private cm: ComposerEditorModule | undefined;
  private readonly mobilePromptEnterMedia = createMobilePromptEnterMedia();
  private explicitShiftKeyActive = false;
  /** Aborted when the composer leaves the scope it shows: a switch of session or machine, or unmounting. */
  private scopeExit = new AbortController();

  protected override willUpdate(changed: PropertyValues<this>) {
    const sessionChanged = changed.has("sessionId");
    const machineChanged = changed.has("machineId");
    const hadRendered = this.hasRenderedOnce;
    if (!restoresDraftOnFirstRender({ hasRendered: hadRendered, sessionChanged, machineChanged })) return;
    this.hasRenderedOnce = true;
    const previousSessionId = sessionChanged ? changed.get("sessionId") : this.sessionId;
    const previousMachineId = machineChanged ? changed.get("machineId") : this.machineId;
    const previousKey = draftStorageKey(previousMachineId, previousSessionId);
    const switched = hadRendered && (sessionChanged || machineChanged);
    const left = switched && !this.isRenamedFrom(previousMachineId, previousSessionId);
    const carried = left && takeComposerCarry({ machineId: previousMachineId, sessionId: previousSessionId }, this.composerScope());
    const leavesWords = left && !carried;
    const currentKey = draftStorageKey(this.machineId, this.sessionId);
    if (previousKey !== undefined && savesOutgoingDraft({ hasRendered: hadRendered }) && leavesWords) saveDraft(previousKey, this.draft);
    if (carried && currentKey !== undefined && previousKey !== undefined) {
      saveDraft(currentKey, this.draft);
      clearDraft(previousKey);
      holdComposerAttachments(previousKey, []);
    }
    this.draft = currentKey !== undefined ? loadDraft(currentKey) : "";
    this.currentInputMode = inputModeForDraft(this.draft);
    this.completions = [];
    this.selectedIndex = 0;
    if (left) this.leaveComposerScope();
    if (leavesWords && previousKey !== undefined) holdComposerAttachments(previousKey, this.attachments);
    if (left || !hadRendered) {
      const returning = currentKey === undefined ? [] : takeHeldComposerAttachments(currentKey).map((attachment) => this.withAttachmentId(attachment));
      this.attachments = [...returning, ...(leavesWords ? [] : this.attachments)];
      if (currentKey !== undefined) this.restoreAttachments(currentKey);
    }
    if (leavesWords) {
      this.attachmentError = undefined;
      this.zoomedAttachment = undefined;
    }
    // The sheet lists one session's history; carried across a switch it would
    // answer for prompts the reader was never looking at.
    if (sessionChanged || machineChanged) this.historyOpen = false;
  }

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    // Status updates churn once per token during streaming and hand us a fresh
    // object reference each time. When nothing else changed, only re-render if a
    // status field the template actually displays differs, so streaming does not
    // disturb the editor DOM (and any in-progress touch gesture survives).
    if (changed.has("status") && changed.size === 1) {
      return !sessionStatusRenderEqual(changed.get("status"), this.status);
    }
    return true;
  }

  @state() private pendingPrompts: PendingPrompt[] = [];
  @state() private preparingSend = false;
  /**
   * An Enter pressed while a send was being written: it sends once that write succeeds; a refused write drops it, and the refusal notice covers it.
   * A composer unmounted by then does not send it: what it holds is not on screen any more, and its words wait in the stored draft (clearSent).
   */
  private sendAfterWrite: { behavior: "steer" | "followUp" | undefined } | undefined;
  private draftRefused = false;
  /** The send being written to the outbox while `preparingSend`; a plugin's press waits for it. */
  private preparing: Promise<unknown> = Promise.resolve();

  /** A forgotten record of this session leaves the strip at once. */
  forgetOutgoing(clientMessageId: string): void {
    const key = this.outboxKey();
    if (key === "") return;
    forgetPendingPrompt(key, clientMessageId);
    this.pendingPrompts = this.pendingPromptsForSession();
  }

  override firstUpdated(): void {
    this.createEditor();
    this.pendingPrompts = this.pendingPromptsForSession();
  }

  private readonly onOutboxChanged = (event: Event) => {
    const key = machineSessionKey(this.machineId, this.sessionId ?? "");
    if (key === "") return;
    const changed: unknown = event instanceof CustomEvent ? event.detail : undefined;
    if (changed !== undefined && changed !== key) return;
    this.pendingPrompts = this.pendingPromptsForSession();
  };

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.scopeExit.signal.aborted) this.scopeExit = new AbortController();
    this.pendingPrompts = this.pendingPromptsForSession();
    window.addEventListener(OUTBOX_CHANGED_EVENT, this.onOutboxChanged);
  }

  protected override updated(changed: PropertyValues) {
    if (changed.has("attachments")) {
      const key = draftStorageKey(this.machineId, this.sessionId);
      if (key !== undefined) holdComposerAttachments(key, this.attachments);
    }
    if (changed.has("sessionId") || changed.has("machineId")) {
      this.syncEditorDoc();
      // The strip must carry the scope it belongs to: rows loaded for the
      // previous session may not render - or act - against this one.
      this.pendingPrompts = this.pendingPromptsForSession();
    }
    this.syncAttachmentZoomDialog();
  }

  override disconnectedCallback(): void {
    this.scopeExit.abort();
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key !== undefined) holdComposerAttachments(key, this.attachments);
    window.removeEventListener(OUTBOX_CHANGED_EVENT, this.onOutboxChanged);
    if (this.pendingRevealTimer !== undefined) {
      clearTimeout(this.pendingRevealTimer);
      this.pendingRevealTimer = undefined;
    }
    this.releaseAttachmentZoomModal();
    this.editor?.destroy();
    this.editor = undefined;
    super.disconnectedCallback();
  }

  override render() {
    const shellInputMode = this.currentInputMode.kind === "shell" ? this.currentInputMode : undefined;
    const shellMode = shellInputMode !== undefined;
    const queuesInput = this.canSteer || this.isCompacting;
    return html`
      <footer class=${shellMode ? "shell-mode" : ""} data-live-behind-modal @paste=${(event: ClipboardEvent) => { void this.handlePaste(event); }} @dragover=${(event: DragEvent) => { this.handleDragOver(event); }} @drop=${(event: DragEvent) => { void this.handleDrop(event); }}>
        <input class="attachment-input" type="file" multiple hidden @change=${(event: Event) => { void this.handleFileInput(event); }} />
        ${this.renderPendingPrompts()}
        ${this.renderAttachments()}
        ${this.collapsed ? this.renderCollapsedComposer() : null}
        <div class="editor-wrap" ?hidden=${this.collapsed}>
          ${shellMode ? html`<div class="mode-hint">Shell command${shellInputMode.excludeFromContext ? " · excluded from context" : ""}</div>` : null}
          ${this.renderComposerContributionStatus()}
          ${this.isCompacting && !shellMode ? html`<div class="mode-hint">Compacting history · message will be queued</div>` : null}
          <div class="editor-box">
            <div
              class="markdown-editor"
              aria-label="Message pi"
            ></div>
            <button class="editor-attach icon-button" title="Attach files" aria-label="Attach files" @click=${() => { this.attachmentInput?.click(); }}>${renderAttachIcon()}</button>
          </div>
          <autocomplete-menu .items=${this.completions} .selectedIndex=${this.selectedIndex} .onPick=${(item: CompletionItem) => { this.pick(item); }}></autocomplete-menu>
        </div>
        <div class="actions">
          ${this.renderComposerContributions("leading")}
          ${this.renderCompactStatus()}
          ${this.renderHistoryButton()}
          ${this.renderComposerContributions("trailing")}
          <button class="icon-button send-button" title=${queuesInput ? "Steer — joins the current turn at the next safe point" : "Send message"} aria-label=${queuesInput ? "Steer current response (queued if busy)" : "Send message"} ?disabled=${this.preparingSend} @click=${() => { void this.send(this.canSteer ? "steer" : "followUp"); }}>${this.canSteer ? renderSteerIcon() : queuesInput ? renderQueueIcon() : renderSendIcon()}</button>
          <button class="icon-button stop-button" ?disabled=${!this.canStop} title=${this.canStop ? "Stop current work and clear queued messages" : "Nothing running"} aria-label="Stop current work" @click=${() => this.onStop?.()}>${renderStopIcon()}</button>
        </div>
      </footer>
      ${this.renderAttachmentZoom()}
      ${this.renderHistoryPanel()}
    `;
  }


  /** The start of the unsent draft, so a collapsed composer is not a black box. */
  private renderCollapsedComposer() {
    return html`
      <button
        type="button"
        class="expand-composer"
        aria-label="Message pi"
        @click=${() => { this.expandComposer(); }}
      >
        <span class="expand-composer-label">Message pi…</span>
        ${this.draftPreview === "" ? null : html`<span class="expand-composer-draft" dir="auto">${this.draftPreview}</span>`}
        <span class="expand-composer-hint">${renderUpIcon()}</span>
      </button>
    `;
  }

  /** Back to the editor, caret where the reader was. */
  private expandComposer(): void {
    this.onExpand?.();
    this.collapsed = false;
    void this.updateComplete.then(() => { this.editor?.focus(); });
  }

  private get draftPreview(): string {
    const text = (this.editor?.state.doc.toString() ?? this.draft).trim().replace(/\s+/gu, " ");
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }

  focusInput() {
    this.editor?.focus();
  }

  /**
   * Take a message back into the composer: its text, plus its images and files as fresh pending
   * attachments, without losing anything the reader already has there. A file comes back only
   * while it was never saved to the workspace: once saved, its reference is in the text and the
   * message carries no file. What did not come back is said under the attachments, or, when the
   * words carry a notice of why they came back, that notice instead: one notice, not two.
   *
   * Every "put it back" path - Discard, recall, stop, edit and send again - lands here, so
   * none of them can overwrite a half-typed draft (see composerTakeBack).
   */
  takeBack(prompt: { text: string; attachments: readonly PromptAttachment[]; shortfall?: AttachmentShortfall; notice?: string }): void {
    const current = this.editor?.state.doc.toString() ?? this.draft;
    this.attachmentError = prompt.notice ?? attachmentShortfallNote(prompt.shortfall);
    this.attachments = [...this.attachments, ...prompt.attachments.map((attachment, index) => this.withAttachmentId(capturedAttachmentOf(attachment, index)))];
    this.replaceText(joinTakenBack(current, prompt.text));
    this.focusInput();
  }

  /**
   * Edit and send again: its words come back at once, and an image the transcript holds by
   * reference (r158) joins when its bytes arrive, as a history recall's do. The words waited for
   * the fetch with nothing on screen, and a second tap meanwhile brought them back twice (r158
   * review). A send meanwhile waits for the images; a second tap on the same message while they
   * join changes nothing. Images that arrive after the composer left the session join its saved draft.
   */
  takeBackSent(prompt: SentPrompt): void {
    const held = prompt.images.flatMap((image) => (image.kind === "inline" ? [image.attachment] : []));
    if (held.length === prompt.images.length) {
      this.takeBack({ text: prompt.text, attachments: held });
      return;
    }
    const joinKey = [prompt.text, ...prompt.images.map((image) => (image.kind === "referenced" ? image.path ?? "" : ""))].join("\n");
    if (this.joiningTakeBacks.has(joinKey)) return;
    this.joiningTakeBacks.add(joinKey);
    const scope = this.composerScope();
    const images = sentImageAttachments(prompt.images);
    this.takeBack({ text: prompt.text, attachments: [] });
    this.attachingCount += 1;
    this.attachingSettled = this.attachingSettled.then(async () => { await images; }).catch(() => undefined);
    void images.then((returned) => {
      const now = currentComposerScope(scope);
      if (!sameComposerScope(now, this.composerScope())) {
        const key = draftStorageKey(now.machineId, now.sessionId);
        if (key !== undefined) this.restoreTakenBack(key, { text: "", ...returned });
        return;
      }
      this.attachments = [...this.attachments, ...returned.attachments.map((attachment, index) => this.withAttachmentId(capturedAttachmentOf(attachment, index)))];
      this.attachmentError = attachmentShortfallNote(returned.shortfall);
    }).finally(() => {
      this.attachingCount -= 1;
      this.joiningTakeBacks.delete(joinKey);
    });
  }

  /**
   * An extension's `pasteToEditor`: the text goes in at the caret, over a selection, as a paste
   * does. Before the editor is drawn there is no caret, so the text joins the end of the draft.
   */
  pasteText(text: string): void {
    const editor = this.editor;
    const cm = this.cm;
    if (editor === undefined || cm === undefined) {
      this.replaceText(`${this.draft}${text}`);
      return;
    }
    const { from, to } = editor.state.selection.main;
    editor.dispatch({ changes: { from, to, insert: text }, selection: cm.cursorAt(from + text.length) });
  }

  replaceText(text: string): void {
    this.draft = text;
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key !== undefined) saveDraft(key, text);

    const editor = this.editor;
    if (editor !== undefined && this.cm !== undefined) {
      const current = editor.state.doc.toString();
      editor.dispatch({
        ...(current === text ? {} : { changes: { from: 0, to: current.length, insert: text } }),
        selection: this.cm.cursorAt(text.length),
      });
    }

    // Invalidate completion requests started for either the previous document or
    // the replacement dispatch, then return the editor to a clean completion state.
    this.requestVersion += 1;
    this.currentInputMode = inputModeForDraft(text);
    this.completions = [];
    this.selectedIndex = 0;
  }

  /** Get the underlying CM6 EditorView, or undefined if not yet mounted. */
  get view(): EditorView | undefined {
    return this.editor;
  }

  private renderCompactStatus() {
    const status = this.status;
    if (status === undefined) return this.renderStatusMissing(this.statusArrival);
    return html`
      <div class="compact-status" role="group" aria-label="Session status">
        ${this.renderModelButton(sessionModelChoice(status.model))}
        <button class="select-thinking icon-button" title=${`Thinking level: ${thinkingLevelLabel(status.thinkingLevel)}`} aria-label=${`Thinking level: ${thinkingLevelLabel(status.thinkingLevel)}`} @click=${() => this.onSelectThinking?.()}>${renderThinkingGauge(thinkingGauge(status.thinkingLevel, this.availableThinkingLevels))}</button>
      </div>
    `;
  }

  /**
   * The model and thinking keys while the session's status is missing, drawn in place and disabled:
   * the row used to sit empty and then fill in, which felt abrupt (owner, 2026-10-31). While the
   * status is on its way (`statusArrival`, owned by the session controller) each key turns the opening
   * spinner; when none will come (a refused new-session start, a read that answered with a fact) the
   * keys stay still and read "Model unknown" and "?", so a status that will not arrive never reads
   * as loading, nor as an empty key (review of r177).
   */
  private renderStatusMissing(arrival: StatusArrival) {
    const look = MISSING_STATUS_LOOK[arrival];
    const modelMark = look.spins ? renderOpeningSpinner() : nothing;
    const thinkingMark = look.spins ? renderOpeningSpinner() : html`<span class="unknown-mark" aria-hidden="true">?</span>`;
    return html`
      <div class=${look.row} role="group" aria-label="Session status" aria-busy=${look.busy}>
        <button class="select-model select-model-missing" disabled title=${look.model} aria-label=${look.model}>${modelMark}<span>${look.word}</span></button>
        <button class="select-thinking icon-button" disabled title=${look.thinking} aria-label=${look.thinking}>${thinkingMark}</button>
      </div>
    `;
  }

  private renderModelButton(choice: SessionModelChoice) {
    if (choice.kind === "not-configured") {
      return html`<button class="select-model select-model-not-configured" title="Select model: no model is configured" aria-label="Model not configured. Select a model" @click=${() => this.onSelectModel?.()}>Not configured</button>`;
    }
    const { provider, id: model } = choice;
    const prefix = provider === "" ? "" : `${provider}/`;
    const minimumProvider = minimumReadableProviderPrefix(provider);
    return html`<button class="select-model" title=${`Select model: ${prefix}${model}`} aria-label=${`${prefix}${model}`} @click=${() => this.onSelectModel?.()}><span class="select-model-label" data-mode=${this.modelLabel.mode}><span class="select-model-natural" aria-hidden="true">${renderModelLabelText(provider, model)}</span><span class="select-model-minimum-label" aria-hidden="true">${minimumProvider === "" ? nothing : renderModelLabelText(minimumProvider, model)}</span><span class="select-model-visible-label">${renderModelLabelText(this.modelLabel.providerCaption(provider, model), model)}</span></span></button>`;
  }

  private pendingRevealTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Whether storage holds anything for this session.
   *
   * Read from storage rather than the in-memory list: the caller uses it as the
   * gate for walking the transcript, and an entry written by another tab (or by a
   * restored record) has to be seen too. Cheap - a tiny array - so the render path
   * can afford it, while the walk it guards cannot be done every render.
   */
  hasStoredOutbox(): boolean {
    const key = this.outboxKey();
    return key !== "" && loadPendingPrompts(key).length > 0;
  }

  /**
   * Retire the rows the transcript already shows.
   *
   * Called with the settled identities rather than deciding here: the transcript
   * belongs to the chat and the identity rule belongs to the register. A row
   * dropped this way is not unsent any more, whatever the send call reported -
   * the POST timing out while the daemon accepted is what put "Unsent / Retry"
   * under a running turn, with the message visible in the transcript above it.
   */
  settleOutbox(delivered: ReadonlySet<string>): void {
    if (delivered.size === 0) return;
    const key = this.outboxKey();
    if (key === "") return;
    const stored = loadPendingPrompts(key);
    if (stored.length === 0) return;
    const ids = stored.map((prompt) => prompt.clientMessageId).filter((id): id is string => typeof id === "string" && id !== "");
    const settlement = settleOutbox(ids, (id) => delivered.has(id));
    if (settlement.drop.length === 0) return;
    for (const id of settlement.drop) forgetPendingPrompt(key, id);
    this.pendingPrompts = this.pendingPromptsForSession();
  }

  private outboxKey(): string {
    return machineSessionKey(this.machineId, this.sessionId ?? "");
  }

  private renderPendingPrompts() {
    const now = Date.now();
    const messages = this.pendingPrompts.filter((prompt) => prompt.kind === "message");
    const lingering = messages.filter((prompt) => !(now - Date.parse(prompt.at) < DELIVERY_GRACE_MS) && !this.rowedMessageIds.has(prompt.clientMessageId));
    if (lingering.length === 0) {
      const rowless = messages.filter((prompt) => !this.rowedMessageIds.has(prompt.clientMessageId)).map((prompt) => Date.parse(prompt.at));
      if (rowless.length > 0 && this.pendingRevealTimer === undefined) {
        this.pendingRevealTimer = setTimeout(() => { this.pendingRevealTimer = undefined; this.requestUpdate(); }, Math.min(...rowless) + DELIVERY_GRACE_MS - now);
      }
      return null;
    }
    return html`
      <div class="pending-prompts" role="status" aria-label="Messages on their way">
        ${lingering.map((prompt) => {
          const takingBack = this.pendingPrompts.some((entry) => entry.takeBackOf === prompt.clientMessageId);
          const state = takingBack ? "takingBack" : "sending";
          const words = deliveryWords(takingBack ? "takingBack" : "unconfirmed");
          return html`
            <div class="pending-prompt">
              <span class="pending-prompt-text">${prompt.text.slice(0, 80)}${prompt.text.length > 80 ? "…" : ""}</span>
              <span class="pending-prompt-state">${words.text}</span>
              ${deliveryTakesBack(state) ? html`<button type="button" @click=${() => { void this.takeBackMessage({ clientMessageId: prompt.clientMessageId, text: prompt.text, ...(prompt.attachments === undefined ? {} : { attachments: prompt.attachments }), ...(prompt.behavior === undefined ? {} : { kind: prompt.behavior }) }); }}>Take back</button>` : nothing}
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderAttachments() {
    if (this.attachments.length === 0 && this.attachmentError === undefined) return null;
    return html`
      <div class="attachments" aria-label="Pending attachments">
        ${this.attachments.map((attachment) => html`
          <div class=${`attachment-chip ${isInlinePromptAttachment(attachment) ? "attachment-chip-image" : "attachment-chip-file"}`} title=${attachment.name}>
            ${this.renderAttachmentPreview(attachment)}
            <button type="button" class="attachment-remove" title="Remove attachment" aria-label=${`Remove ${attachment.name}`} @click=${() => { this.removeAttachment(attachment.id); }}>${renderCrossIcon()}</button>
          </div>
        `)}
        ${this.attachmentError !== undefined ? html`<div class="attachment-error">${this.attachmentError}</div>` : null}
      </div>
    `;
  }

  private renderAttachmentPreview(attachment: PendingAttachment) {
    if (isInlinePromptAttachment(attachment)) {
      const src = `data:${attachment.mimeType};base64,${attachment.data}`;
      return html`<img
        src=${src}
        alt=${attachment.name}
        role="button"
        tabindex="0"
        title="Click to enlarge"
        @click=${() => { this.openAttachmentZoom(src, attachment.name); }}
        @keydown=${(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); this.openAttachmentZoom(src, attachment.name); } }}
      />`;
    }
    return html`
      <div class="attachment-file-preview" aria-hidden="true">${fileExtensionLabel(attachment.name)}</div>
      <span class="attachment-file-name">${attachment.name}</span>
    `;
  }

  private removeAttachment(id: string) {
    this.attachments = this.attachments.filter((attachment) => attachment.id !== id);
  }

  private readonly openAttachmentZoom = (src: string, alt: string): void => {
    this.zoomedAttachment = { src, alt };
  };

  private readonly closeAttachmentZoom = (): void => {
    this.zoomedAttachment = undefined;
  };

  /** A tap anywhere closes the picture, the image included. */
  private readonly onAttachmentZoomDialogClick = (): void => {
    this.closeAttachmentZoom();
  };

  private syncAttachmentZoomDialog(): void {
    const dialog = this.attachmentZoomDialog;
    // Truthy check on purpose: the @query handle is null until the element
    // first renders (its declared type says undefined, but Lit's decorator
    // returns null when nothing matches) - the undefined-only guard let that
    // null through and the tap crashed the update cycle.
    if (!dialog) {
      this.releaseAttachmentZoomModal();
      return;
    }
    if (this.zoomedAttachment !== undefined) {
      this.attachmentZoomRegistration ??= registerRenderedModal({ element: dialog, nativeTopLayer: true, focus: () => { dialog.focus(); } });
      try {
        if (!dialog.open) dialog.showModal();
      } catch {
        this.zoomedAttachment = undefined;
        this.releaseAttachmentZoomModal();
        return;
      }
      this.attachmentZoomRegistration.focus();
      return;
    }
    if (dialog.open) dialog.close();
    this.releaseAttachmentZoomModal();
  }

  private releaseAttachmentZoomModal(): void {
    const registration = this.attachmentZoomRegistration;
    this.attachmentZoomRegistration = undefined;
    registration?.unregister();
  }

  private renderAttachmentZoom() {
    const zoomed = this.zoomedAttachment;
    return html`
      <dialog class="attachment-zoom" tabindex="-1" aria-label="Image, tap to close" @click=${this.onAttachmentZoomDialogClick} @close=${this.closeAttachmentZoom} @cancel=${this.closeAttachmentZoom}>
        ${zoomed === undefined ? null : html`
          <img class="attachment-zoom-full" src=${zoomed.src} alt=${zoomed.alt} />
        `}
      </dialog>
    `;
  }

  /** Files dropped on the chat around the composer (`fileDrop.ts`), taken as if dropped here. */
  attachFiles(files: readonly File[]): Promise<void> {
    return this.addAttachmentFiles([...files]);
  }

  private async handlePaste(event: ClipboardEvent) {
    const files = filesFromDataTransfer(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    await this.addAttachmentFiles(files);
  }

  private handleDragOver(event: DragEvent) {
    if (event.dataTransfer === null) return;
    if (dataTransferHasFiles(event.dataTransfer)) event.preventDefault();
  }

  private async handleDrop(event: DragEvent) {
    const files = filesFromDataTransfer(event.dataTransfer);
    if (files.length === 0) return;
    event.preventDefault();
    await this.addAttachmentFiles(files);
  }

  private async handleFileInput(event: Event) {
    if (!(event.target instanceof HTMLInputElement) || event.target.files === null) return;
    const files = Array.from(event.target.files);
    event.target.value = "";
    await this.addAttachmentFiles(files);
  }

  private async addAttachmentFiles(files: File[]) {
    this.attachmentError = undefined;
    this.attachingCount += 1;
    const scopeKey = machineSessionKey(this.machineId, this.sessionId ?? "");
    const capture = capturePromptAttachments(files, readBlobAsBase64);
    this.attachingSettled = this.attachingSettled
      .then(async () => { await capture; })
      .catch(() => undefined);
    let captured: Awaited<typeof capture>;
    try {
      captured = await capture;
    } finally {
      this.attachingCount -= 1;
    }
    // Capture is async: after a session switch the result belongs to the
    // session it was attached in, not the composer now showing another.
    if (machineSessionKey(this.machineId, this.sessionId ?? "") !== scopeKey) {
      addToHeldComposerAttachments(scopeKey, captured.attachments);
      return;
    }
    const { attachments, error } = captured;
    if (attachments.length > 0) {
      this.attachments = [...this.attachments, ...attachments.map((attachment) => this.withAttachmentId(attachment))];
    }
    if (error !== undefined) this.attachmentError = error;
  }

  /** Put back what this browser kept of the session's attachments (D2), once per page, before anything attached since. */
  private restoreAttachments(key: string): void {
    void restoreHeldComposerAttachments(key).then((stored) => {
      if (stored === undefined || stored.length === 0 || draftStorageKey(this.machineId, this.sessionId) !== key) return;
      this.attachments = [...stored.map((attachment) => this.withAttachmentId(attachment)), ...this.attachments];
    });
  }

  /** A fresh id from this composer: held attachments may come from an earlier composer whose ids collide. */
  private withAttachmentId(attachment: CapturedAttachment): PendingAttachment {
    return { ...attachment, id: `attachment-${String(++this.attachmentSeq)}` };
  }

  private currentAttachments(): PromptAttachment[] {
    return this.attachments.map((attachment) => promptAttachmentOf(attachment));
  }

  private renderHistoryButton() {
    const key = draftStorageKey(this.machineId, this.sessionId);
    const localCount = key === undefined ? 0 : loadPromptHistory(key).length;
    if (localCount === 0 && this.sessionPrompts.length === 0) return null;
    return html`
      <button
        class="editor-history icon-button"
        type="button"
        title="Reuse an earlier prompt"
        aria-label="Reuse an earlier prompt"
        @click=${() => { this.openPromptHistoryPicker(); }}
      ><svg class="prompt-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path></svg></button>
    `;
  }

  /** The searchable history sheet, anchored above the composer so it never
   * covers the editor it fills. */
  private renderHistoryPanel() {
    if (!this.historyOpen) return null;
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key === undefined) return null;
    return html`
      <prompt-history-panel
        .sessionKey=${key}
        .sessionPrompts=${this.sessionPrompts}
        .onPick=${(entry: PromptHistoryEntry) => { this.restoreHistoryEntry(entry); }}
        .onClose=${() => { this.historyOpen = false; }}
      ></prompt-history-panel>
    `;
  }

  /** Fill the composer from a history pick, its attachments after any already there, and get out of the way. */
  private restoreHistoryEntry(entry: PromptHistoryEntry): void {
    this.historyIndex = undefined;
    this.historyOpen = false;
    this.replaceText(entry.text);
    this.recallHistoryAttachments(entry, this.attachments);
    this.focusInput();
  }

  private leaveComposerScope(): void {
    this.scopeExit.abort();
    if (this.isConnected) this.scopeExit = new AbortController();
  }

  private composerScope(): ComposerScope {
    return { machineId: this.machineId, sessionId: this.sessionId };
  }

  /** Whether this composer is drawn and shows `scope`'s session, under its current id. */
  showsScope(scope: ComposerScope): boolean {
    return this.isConnected && sameComposerScope(currentComposerScope(scope), this.composerScope());
  }

  /** The draft on screen. */
  draftText(): string {
    return this.editor?.state.doc.toString() ?? this.draft;
  }

  /** Whether the composer holds anything a page reload would lose: words, or files attached and not sent (those live in memory only). */
  holdsDraft(): boolean {
    return this.draftText().trim() !== "" || this.attachments.length > 0;
  }

  /**
   * Whether the scope shown before is this one under its new id (renameComposerScope): a session
   * that was still starting got its id. The draft, attachments and outbox moved with it, so the
   * composer stays in the scope rather than leaving it.
   */
  private isRenamedFrom(machineId: unknown, sessionId: unknown): boolean {
    if (typeof machineId !== "string" || typeof sessionId !== "string") return false;
    return sameComposerScope(currentComposerScope({ machineId, sessionId }), this.composerScope());
  }

  /**
   * Put a history entry's attachments after `base` once they are read, or say how many could not
   * come back. A send meanwhile waits for them, as for a file still being read; a later recall, or
   * a switch to another session, supersedes this one.
   */
  private recallHistoryAttachments(entry: PromptHistoryEntry, base: PendingAttachment[]): void {
    const scope = this.composerScope();
    const key = draftStorageKey(scope.machineId, scope.sessionId);
    if (key === undefined) return;
    const recall = ++this.historyRecall;
    this.attachments = base;
    this.attachmentError = undefined;
    if (entry.attachments === undefined) return;
    this.attachingCount += 1;
    const recalled = recallPromptHistoryAttachments(key, entry);
    this.attachingSettled = this.attachingSettled.then(async () => { await recalled; }).catch(() => undefined);
    void recalled.then(({ attachments, shortfall }) => {
      if (recall !== this.historyRecall || !sameComposerScope(currentComposerScope(scope), this.composerScope())) return;
      this.attachments = [...this.attachments, ...attachments.map((attachment) => this.withAttachmentId(attachment))];
      this.attachmentError = attachmentShortfallNote(shortfall);
    }).finally(() => { this.attachingCount -= 1; });
  }

  /**
   * Apply a contribution's draft write for the scope it was bound to, under that scope's current
   * id (a session that was still starting may have its real id by now). Once the composer shows
   * another scope, or has unmounted, the write goes to that scope's stored draft rather than
   * into the draft on screen (see composerWriteTarget).
   */
  writeScopedDraft(bound: ComposerScope, nextDraft: (current: string) => string): void {
    const target = composerWriteTarget(currentComposerScope(bound), this.isConnected ? this.composerScope() : undefined);
    if (target.kind === "editor") this.replaceText(nextDraft(this.editor?.state.doc.toString() ?? this.draft));
    else if (target.kind === "storedDraft") saveDraft(target.draftKey, nextDraft(loadDraft(target.draftKey)));
  }

  /**
   * A page's send of the stored draft whose write failed after this composer was drawn on the
   * session: it took the words and files before the write, so they come back here, the words after
   * what the reader typed meanwhile and the files after those on screen. Held instead, the files
   * would be written over by this composer's next hold. Answers false, changing nothing, unless
   * this composer shows `bound`.
   */
  giveBackUnsent(bound: ComposerScope, unsent: { readonly draft: string; readonly attachments: readonly CapturedAttachment[] }): boolean {
    if (!this.showsScope(bound)) return false;
    this.attachments = [...this.attachments, ...unsent.attachments.map((attachment) => this.withAttachmentId(attachment))];
    this.replaceText(joinTakenBack(this.draftText(), unsent.draft));
    return true;
  }

  private composerContributionContext(entry: QualifiedComposerContribution): ComposerRuntimeContext {
    const scope = this.composerScope();
    const via = entry.sourcePluginId ?? entry.pluginId;
    return {
      get sessionId() { return currentComposerScope(scope).sessionId; },
      machineId: scope.machineId,
      draft: this.draftText(),
      busy: this.sending,
      signal: this.scopeExit.signal,
      insertText: (text: string) => { this.writeScopedDraft(scope, (current) => withDictatedText(current, text)); },
      replaceDraft: (text: string) => { this.writeScopedDraft(scope, () => text); },
      notify: (message: string, severity: "info" | "warning" | "error") => { this.onPluginNotice?.(message, severity); },
      requestUpdate: () => { this.requestUpdate(); },
      send: () => this.sendBoundDraft(scope, via),
    };
  }

  private renderComposerContributions(slot: ComposerSlot) {
    const entries = this.composerContributions.flatMap((entry) => {
      const context = this.composerContributionContext(entry);
      return entry.slot === slot && composerContributionAvailable(entry, context) ? [{ entry, context }] : [];
    });
    if (entries.length === 0) return null;
    return html`${entries.map(({ entry, context }) => {
      const enabled = askPluginOr(entry, "enabled", "its control is disabled", () => entry.enabled?.(context) ?? true, () => false);
      const reason = enabled ? undefined : askPlugin(entry, "disabledReason", "its control gives no reason", () => entry.disabledReason?.(context));
      const shown = askPlugin(entry, "presentation", "its control is drawn with its default title and icon", () => entry.presentation?.(context)) ?? {};
      const title = shown.title ?? entry.title;
      return html`<button
        type="button"
        class="icon-button"
        ?disabled=${!enabled}
        title=${reason ?? title}
        aria-label=${title}
        aria-pressed=${shown.pressed === undefined ? nothing : String(shown.pressed)}
        @click=${() => { void entry.run(this.composerContributionContext(entry)); }}
      >${shown.icon ?? entry.icon ?? title}</button>`;
    })}`;
  }

  private renderComposerContributionStatus() {
    const lines = this.composerContributions.flatMap((entry) => {
      const context = this.composerContributionContext(entry);
      if (!composerContributionAvailable(entry, context)) return [];
      const status = askPlugin(entry, "status", "its status line is not drawn", () => entry.status?.(context));
      return status === undefined ? [] : [{ entry, status }];
    });
    if (lines.length === 0) return null;
    return html`${lines.map(({ entry, status }) => html`<div class=${status.severity === "problem" ? "mode-hint mode-hint-problem composer-status" : "mode-hint composer-status"}><span class="composer-status-label">${status.text}</span>${status.dismiss === undefined ? nothing : html`<button type="button" class="composer-status-close" aria-label=${`Dismiss ${entry.title} status`} title="Dismiss status" @click=${(event: Event) => { this.dismissComposerStatus(entry, status, event.currentTarget); }}>${renderCrossIcon()}</button>`}</div>`)}`;
  }

  /**
   * Run the plugin's own dismiss for the status that was drawn. A close pressed from the keyboard
   * that leaves with its line hands focus to the editor instead of letting it fall to the page; a
   * close still drawn once the dismiss settles keeps the focus it can be pressed with again, and a
   * tap moves none, which would raise the phone keyboard.
   */
  private dismissComposerStatus(entry: QualifiedComposerContribution, status: ComposerStatusLine, close: EventTarget | null): void {
    const fromKeyboard = close instanceof Element && close.matches(":focus-visible");
    void Promise.resolve().then(() => status.dismiss?.()).then(async () => {
      await this.updateComplete;
      const focus = document.activeElement;
      const focusHeldElsewhere = focus instanceof HTMLElement && focus !== document.body && focus !== this;
      if (fromKeyboard && close instanceof Element && !close.isConnected && !focusHeldElsewhere) this.editor?.focus();
    }, (error: unknown) => {
      reportPluginFailure(entry, entry.id, "status.dismiss", "its status remains until the plugin clears it", error);
    });
  }

  private effectiveAttachmentDelivery(): PromptAttachmentDelivery {
    // Keep the UI simple on mobile: images ride inline, everything else falls
    // back to workspace files automatically.
    return effectivePromptAttachmentDelivery("inline", this.attachments);
  }

  /**
   * The editor ships with the page (owner, 2026-10-06). It used to arrive by a
   * dynamic import when the composer mounted; one failed fetch of that file left
   * the tab with no input until a reload, because Chrome remembers a failed
   * module import and fails every later one for the same file.
   */
  private createEditor() {
    if (!this.editorHost || this.editor !== undefined) return;
    const view = composerEditor.createComposerEditor({
      parent: this.editorHost,
      doc: this.draft,
      placeholderText: composerPlaceholder(),
      contentAttributesFor: (leadingText) => inputAssistanceContentAttributes(leadingText),
      onDocChanged: (text) => { this.updateDraft(text); },
      onKeyUp: (event) => this.handleEditorKeyUp(event),
      onBlur: () => { this.resetEditorModifierState(); },
      onKeyDown: (event, view) => this.handleEditorKeyDown(event, view),
      onArrow: (view, direction) => this.handleEditorArrow(view, direction),
      onEscape: () => this.closeCompletions(),
      onTab: (view) => this.handleEditorTab(view),
    });
    this.cm = composerEditor;
    this.editor = view;
  }

  private syncEditorDoc() {
    const editor = this.editor;
    const cm = this.cm;
    if (!editor || cm === undefined) return;
    const current = editor.state.doc.toString();
    if (current === this.draft) return;
    editor.dispatch({
      changes: { from: 0, to: current.length, insert: this.draft },
      selection: cm.cursorAt(this.draft.length),
    });
  }

  private updateDraft(value: string) {
    this.draft = value;
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key !== undefined) this.noteDraftStored(saveDraft(key, this.draft));
    const nextInputMode = inputModeForDraft(this.draft);
    if (!inputModesEqual(nextInputMode, this.currentInputMode)) this.currentInputMode = nextInputMode;
    void this.refreshCompletions();
  }

  /**
   * The list at the cursor. A session whose extensions stack an autocomplete provider is asked
   * alongside the composer's own completions, and its items win when it has any, as pi's editor
   * asks the stack before its built-in provider (pi-insertion-points.md slice 6).
   */
  private async refreshCompletions() {
    const trigger = this.currentTrigger();
    const version = ++this.requestVersion;
    this.selectedIndex = 0;
    const extensionAsk = this.extensionCompletionAsk();
    if (trigger === undefined && extensionAsk === undefined) {
      this.completions = [];
      return;
    }
    const [extension, own] = await Promise.all([extensionAsk ?? Promise.resolve([]), this.ownCompletions(trigger)]);
    if (version !== this.requestVersion) return;
    if (extension.length > 0) this.completions = extension;
    else if (own !== undefined) this.completions = own;
  }

  /** The session's extension autocomplete providers' items at the cursor; undefined when pi's editor would not ask them here. */
  private extensionCompletionAsk(): Promise<CompletionItem[]> | undefined {
    const status = this.status;
    const triggerCharacters = status?.sessionId === this.sessionId ? status?.extensionUi?.completion?.triggerCharacters : undefined;
    const sessionId = this.sessionId;
    const cwd = this.cwd;
    const text = this.draft;
    const cursor = this.editor?.state.selection.main.head ?? text.length;
    if (triggerCharacters === undefined || sessionId === undefined || sessionId === "" || cwd === undefined || cwd === "" || !asksExtensionCompletion(text, cursor, triggerCharacters)) return undefined;
    return api.extensionCompletions({ id: sessionId, cwd }, { text, cursor }, this.machineId)
      .then((answer) => answer.items.map((item): CompletionItem => ({
        kind: "extension",
        replaceFrom: cursor,
        replaceTo: cursor,
        insertText: item.label,
        detail: "",
        ...(item.description === undefined ? {} : { description: item.description }),
        extension: { item, prefix: answer.prefix, text, cursor },
      })))
      .catch((): CompletionItem[] => []);
  }

  /**
   * The composer's own completions for the trigger: none without a trigger, which clears the list;
   * undefined when the trigger needs a session or workspace the composer does not have, which leaves
   * the list as it is, as before extension providers were asked.
   */
  private async ownCompletions(trigger: PromptCompletionTrigger | undefined): Promise<CompletionItem[] | undefined> {
    if (trigger === undefined) return [];
    if (trigger.kind === "command" && this.sessionId !== undefined && this.sessionId !== "" && this.cwd !== undefined && this.cwd !== "") {
      const commands = await api.commands({ id: this.sessionId, cwd: this.cwd }, this.machineId).catch(emptySlashCommands);
      return commands
        .filter((command) => command.name.toLowerCase().includes(trigger.query.toLowerCase()))
        .slice(0, 12)
        .map((command) => ({
          kind: "command",
          replaceFrom: trigger.from,
          replaceTo: trigger.to,
          insertText: `/${command.name}`,
          detail: command.source,
          ...(command.description === undefined ? {} : { description: command.description }),
          ...(command.argumentHint === undefined ? {} : { argumentHint: command.argumentHint }),
        }));
    } else if (trigger.kind === "file" && this.projectId !== undefined && this.workspaceId !== undefined) {
      const files = await api.files(trigger.query, { scope: trigger.fileScope, machineId: this.machineId, projectId: this.projectId, workspaceId: this.workspaceId }).catch(emptyFileSuggestions);
      return files
        .slice(0, 12)
        .map((file) => {
          const insertText = fileCompletionInsertText(file.path, trigger.quoted === true, file.path.endsWith("/") ? trigger.allPrefix : undefined);
          return {
            kind: "file",
            replaceFrom: trigger.from,
            replaceTo: trigger.to,
            insertText,
            detail: file.kind,
            ...(file.path.endsWith("/") && insertText.endsWith("\"") ? { cursorOffset: insertText.length - 1 } : {}),
          };
        });
    } else if (trigger.kind === "model" && this.sessionId !== undefined && this.sessionId !== "" && this.cwd !== undefined && this.cwd !== "") {
      const models = await api.models({ id: this.sessionId, cwd: this.cwd }, this.machineId).then((response) => response.models).catch(emptySessionModels);
      return modelCompletionChoices(models, trigger.query).map((choice) => ({
        kind: "model",
        replaceFrom: trigger.from,
        replaceTo: trigger.to,
        ...choice,
      }));
    }
    return undefined;
  }

  /**
   * Applies an extension item through the session's providers, against the text it was suggested
   * for; a draft or session changed meanwhile keeps the reader's typing, and a failed apply says so.
   */
  private async pickExtension(choice: NonNullable<CompletionItem["extension"]>) {
    this.completions = [];
    const sessionId = this.sessionId;
    const cwd = this.cwd;
    const machineId = this.machineId;
    if (sessionId === undefined || cwd === undefined) {
      this.onPluginNotice?.("The completion could not be applied: no session is selected.", "error");
      return;
    }
    try {
      const applied = await api.applyExtensionCompletion({ id: sessionId, cwd }, { text: choice.text, cursor: choice.cursor, prefix: choice.prefix, item: choice.item }, machineId);
      const editor = this.editor;
      if (editor === undefined || this.sessionId !== sessionId || this.cwd !== cwd || this.machineId !== machineId || this.draft !== choice.text) return;
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: applied.text },
        selection: this.cm !== undefined ? this.cm.cursorAt(applied.cursor) : undefined,
        scrollIntoView: true,
      });
    } catch (error) {
      this.onPluginNotice?.(`The completion could not be applied: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  private currentTrigger(): PromptCompletionTrigger | undefined {
    return detectPromptCompletionTrigger(this.draft, this.editor?.state.selection.main.head ?? this.draft.length);
  }

  private moveCompletion(delta: number): boolean {
    if (!this.completions.length) return false;
    this.selectedIndex = (this.selectedIndex + delta + this.completions.length) % this.completions.length;
    return true;
  }

  private handleEditorArrow(view: EditorView, direction: HistoryDirection): boolean {
    // In a completion list, Up moves toward the top of the list; in history, Up
    // moves further back in time. The two are opposite directions through an
    // array, so they are named rather than shared as a raw step.
    if (this.completions.length) return this.moveCompletion(direction === "older" ? -1 : 1);
    return this.browsePromptHistory(view, historyIndexStep(direction));
  }

  private browsePromptHistory(view: EditorView, delta: 1 | -1): boolean {
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key === undefined) return false;
    const history = loadPromptHistory(key);
    if (history.length === 0) return false;
    const cursor = view.state.selection.main.head;
    const selectionEmpty = view.state.selection.main.empty;
    const doc = view.state.doc.toString();
    if (this.historyIndex === undefined) {
      if (!(selectionEmpty && cursor === doc.length && doc.trim() === "")) return false;
      this.historyDraftBeforeBrowse = doc;
      this.historyAttachmentsBeforeBrowse = this.attachments;
      this.historyIndex = 0;
    } else {
      const nextIndex = this.historyIndex + delta;
      if (nextIndex < 0) return true;
      if (nextIndex >= history.length) {
        this.historyIndex = undefined;
        this.replaceText(this.historyDraftBeforeBrowse);
        this.recallHistoryAttachments({ text: this.historyDraftBeforeBrowse }, this.historyAttachmentsBeforeBrowse);
        return true;
      }
      this.historyIndex = nextIndex;
    }
    const next = history[this.historyIndex] ?? { text: this.historyDraftBeforeBrowse };
    this.replaceText(next.text);
    this.recallHistoryAttachments(next, this.historyAttachmentsBeforeBrowse);
    return true;
  }

  private closeCompletions(): boolean {
    if (!this.completions.length) return false;
    this.completions = [];
    return true;
  }

  private handleEditorKeyDown(event: KeyboardEvent, view: EditorView): boolean {
    if (event.key === "Shift") {
      this.explicitShiftKeyActive = true;
      return false;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r") {
      event.preventDefault();
      return this.openPromptHistoryPicker();
    }
    if (event.key !== "Enter") {
      this.explicitShiftKeyActive = false;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") this.historyIndex = undefined;
      return false;
    }
    if (event.defaultPrevented || keyBelongsToInputMethod(event) || view.composing) return false;

    const shiftKey = shouldUsePromptEnterShiftShortcut(event.shiftKey, this.explicitShiftKeyActive, this.mobilePromptEnterMedia);
    this.explicitShiftKeyActive = false;
    return this.handleEditorEnter(view, shiftKey);
  }

  private handleEditorKeyUp(event: KeyboardEvent): boolean {
    if (event.key === "Shift") this.explicitShiftKeyActive = false;
    return false;
  }

  private resetEditorModifierState(): boolean {
    this.explicitShiftKeyActive = false;
    return false;
  }

  private handleEditorEnter(view: EditorView, shiftKey: boolean): boolean {
    if (!shiftKey && this.completions.length) {
      const completion = this.completions[this.selectedIndex];
      if (completion !== undefined) this.pick(completion);
      return true;
    }
    if (!shouldSendPromptOnEnterShortcut(shiftKey, this.mobilePromptEnterMedia, readPromptEnterPreference())) {
      return this.cm?.composerNewline(view) ?? false;
    }
    // Enter sends as steer while the agent is mid-turn (the pi TUI default):
    // the message interrupts the current work at the next safe point. While
    // compacting the only queueable mode is follow-up.
    void this.send(this.canSteer ? "steer" : "followUp");
    return true;
  }

  private handleEditorTab(view: EditorView): boolean {
    if (this.completions.length) {
      const completion = this.completions[this.selectedIndex];
      if (completion !== undefined) this.pick(completion);
      return true;
    }
    const trigger = this.currentTrigger();
    if (trigger?.kind === "file") {
      void this.refreshCompletions();
      return true;
    }
    return this.cm?.composerIndent(view) ?? false;
  }

  private pick(item: CompletionItem) {
    if (item.extension !== undefined) {
      void this.pickExtension(item.extension);
      return;
    }
    const editor = this.editor;
    if (!editor) return;
    const suffix = item.kind === "file" && (item.insertText.endsWith("/") || item.cursorOffset !== undefined) ? "" : " ";
    const cursor = item.replaceFrom + (item.cursorOffset ?? item.insertText.length) + suffix.length;
    const replaceTo = item.insertText.endsWith("\"") && this.draft.slice(item.replaceTo).startsWith("\"") ? item.replaceTo + 1 : item.replaceTo;
    editor.dispatch({
      changes: { from: item.replaceFrom, to: replaceTo, insert: `${item.insertText}${suffix}` },
      selection: this.cm !== undefined ? this.cm.cursorAt(cursor) : undefined,
      scrollIntoView: true,
    });
    this.completions = [];
  }

  /**
   * Open the searchable history sheet. Empty handed is a no-op: the button is
   * already hidden then, and the shortcut must not open an empty room.
   */
  private openPromptHistoryPicker(): boolean {
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key === undefined) return false;
    if (searchPromptHistory(key, "", this.sessionPrompts).length === 0) return false;
    this.historyOpen = true;
    return true;
  }

  /** This session's outbox: its messages and take-backs the machine has not answered, in order. */
  private pendingPromptsForSession(): PendingPrompt[] {
    const key = this.outboxKey();
    return key === "" ? [] : loadPendingPrompts(key);
  }

  /**
   * Take a message back (docs/design/message-states.md, "Operations"). One still in this browser's
   * outbox is withdrawn here, its words back at once, and the machine is told in its place; one the
   * machine already answered is asked of the machine after everything written before it, and its
   * words come back once the machine confirms.
   */
  async takeBackMessage(message: { clientMessageId: string; text: string; attachments?: PromptAttachment[]; shortfall?: AttachmentShortfall; kind?: "steer" | "followUp"; scope?: OperationScope }): Promise<TakeBackPath> {
    const bound = message.scope ?? this.scope();
    if (bound === undefined) return "notWritten";
    const held = heldWords(renamedOperationTarget(bound).key, message.clientMessageId);
    const loaded = held === undefined ? undefined : await loadPayload(held);
    const attachments = (loaded?.kind === "ready" ? loaded.record.attachments : undefined) ?? message.attachments;
    const count = held?.attachmentRef?.count ?? 0;
    const shortfall = message.shortfall ?? (attachments === undefined && count > 0 ? { missing: count, unknown: false } : undefined);
    const { scope, key } = renamedOperationTarget(bound);
    const withdrawn = withdrawLocally(key, message.clientMessageId);
    if (withdrawn !== undefined) {
      this.restoreTakenBack(key, { text: withdrawn.text, attachments: attachments ?? withdrawn.attachments ?? [], ...(shortfall === undefined ? {} : { shortfall }) });
      if (this.outboxKey() === key) this.pendingPrompts = this.pendingPromptsForSession();
      return "withdrawnHere";
    }
    if (!await appendTakeBack(key, { clientMessageId: message.clientMessageId, text: message.text, scope, ...(attachments === undefined ? {} : { attachments }), ...(shortfall === undefined ? {} : { shortfall }), ...(message.kind === undefined ? {} : { behavior: message.kind }) })) {
      if (this.outboxKey() === key) this.onPluginNotice?.("This browser could not store the take-back, so the message was not taken back.", "error");
      return "notWritten";
    }
    if (this.outboxKey() === key) this.pendingPrompts = this.pendingPromptsForSession();
    return "sentToMachine";
  }

  private restoreTakenBack(key: string, prompt: { text: string; attachments: readonly PromptAttachment[]; shortfall?: AttachmentShortfall }): void {
    if (this.outboxKey() === key) { this.takeBack(prompt); return; }
    const stored = returnWordsToSavedDraft(key, prompt);
    const note = returnedWordsNotice(stored, attachmentShortfallNote(prompt.shortfall));
    if (note !== undefined) this.onPluginNotice?.(note, stored ? "warning" : "error");
  }

  /** The session this composer writes for, with the folder its operations run in; undefined until both are known. */
  private scope(): OperationScope | undefined {
    if (this.sessionId === undefined || this.sessionId === "" || this.cwd === undefined || this.cwd === "") return undefined;
    return { machineId: this.machineId, sessionId: this.sessionId, cwd: this.cwd };
  }

  /**
   * Send the composer's contents: written to the outbox at once - durable, and shown as sending -
   * and sent in the background after everything written before it (outboxEngine.ts). A command the
   * page handles itself never reaches the outbox.
   */
  private send(streamingBehavior?: "steer" | "followUp", via?: string): Promise<DraftSendOutcome> {
    return trackComposerSend(this.outboxKey(), this.sendComposerDraft(streamingBehavior, via));
  }

  private async sendComposerDraft(streamingBehavior: "steer" | "followUp" | undefined, via: string | undefined): Promise<DraftSendOutcome> {
    if (this.preparingSend) {
      if (via === undefined) this.sendAfterWrite = { behavior: streamingBehavior };
      return "busy";
    }
    // A file still being read belongs to this message. Sending without it is
    // how one submission became a text message plus a bodiless image.
    if (this.attachingCount > 0) {
      await this.attachingSettled;
      return await this.send(streamingBehavior, via);
    }
    const originalDraft = this.draft;
    const text = originalDraft.trim();
    const pending = this.attachments;
    if (text === "" && pending.length === 0) return "empty";
    if (pending.length === 0 && this.onLocalCommand?.(text) === true) {
      this.resetComposer();
      return "handledHere";
    }
    const behavior = this.canSteer || this.isCompacting ? streamingBehavior : undefined;
    this.preparingSend = true;
    const written = this.writeDraft(originalDraft, text, pending, behavior, via).finally(() => { this.preparingSend = false; });
    this.preparing = written;
    const outcome = await written;
    const next = this.sendAfterWrite;
    this.sendAfterWrite = undefined;
    if (outcome === "written" && next !== undefined && this.isConnected) void this.send(next.behavior);
    return outcome;
  }

  private async writeDraft(originalDraft: string, text: string, pending: PendingAttachment[], behavior: "steer" | "followUp" | undefined, via: string | undefined): Promise<DraftSendOutcome> {
    const key = this.outboxKey();
    const attachments = pending.length > 0 ? this.currentAttachments() : undefined;
    const delivery = this.effectiveAttachmentDelivery();
    try {
      const written = await this.writeOperation(operationKindOf(text, attachments !== undefined), text, behavior, attachments === undefined ? undefined : { attachments, delivery }, via);
      if (!written) {
        if (this.outboxKey() === key) this.onPluginNotice?.("This browser could not store the message, so it was not sent. It is still in the composer.", "error");
        return "notStored";
      }
      if (key !== "") rememberPromptHistory(key, text, pending);
      this.clearSent(key, { draft: originalDraft, attachments: pending });
      return "written";
    } catch {
      if (this.outboxKey() === key) this.onPluginNotice?.("This browser could not keep the attachments. The message and attachments are still in the composer.", "error");
      return "notStored";
    }
  }

  /**
   * A plugin's composer control pressing Send for the session its context is bound to: the draft
   * on screen goes exactly as the Send button sends it, marked with the plugin that pressed it.
   * Only while the composer shows that session: a session the reader left is answered "left" and
   * its stored draft is never sent. A file still being read, or a send still being written, is
   * waited for first, as the Send button waits. `refusal` sees the words about to go in the same
   * turn they go, so a draft it refuses is answered with its refusal and stays in the composer.
   */
  async sendBoundDraft<Refusal extends string = never>(bound: ComposerScope, via: string, refusal?: (words: string) => Refusal | undefined): Promise<ComposerSendResult | Refusal> {
    for (;;) {
      if (!this.showsScope(bound)) return "left";
      if (this.attachingCount > 0) {
        await this.attachingSettled;
        continue;
      }
      if (this.preparingSend) {
        await this.preparing.catch(() => undefined);
        continue;
      }
      const refused = refusal?.(this.draft.trim());
      if (refused !== undefined) return refused;
      const outcome = await this.send(this.canSteer ? "steer" : "followUp", via);
      if (outcome !== "busy") return PLUGIN_SEND_RESULT[outcome];
    }
  }

  /**
   * A message is written: its words and files leave wherever they wait now. The write of large
   * attachments takes a while, and the reader may have typed on (only what they added stays) or
   * left the session, whose saved draft and held files then still hold the sent message; left
   * there, they read as unsent and a second Send made a duplicate. A `/new` that lands during the
   * send carries the composer, with the same attachments, to the new session (review of /new,
   * client F4). Text rewritten rather than added to keeps its words; only the sent files leave it.
   *
   * A composer that unmounted during the write (a page replaced the chat) has left too: what it
   * still holds is not on screen, and the stored draft may hold words a page wrote since, so only
   * the sent words and files leave the stored draft and the hold. The sent files leave the hold
   * even when the stored words no longer begin with the sent ones (a page rewrote the draft):
   * they were sent, and held they read as unsent and go again with the page's next send.
   *
   * The same holds on screen: a composer whose text was rewritten during the write (a page's
   * setDraft while a phone hides the chat, or the reader replacing it) keeps the new text, but the
   * sent files leave it. Kept, they went again with the next Send - a photo sent twice, live on a
   * 393x850 phone in the release review of 2.202610.15.
   */
  private clearSent(key: string, sent: SentContent): void {
    const here = withoutSent(this.draft, this.attachments, sent);
    if (here !== undefined && this.isConnected && (this.outboxKey() === key || sent.attachments.some((attachment) => this.attachments.includes(attachment)))) {
      if (here.draft === "" && here.attachments.length === 0) {
        this.resetComposer();
        return;
      }
      this.attachments = here.attachments;
      this.replaceText(here.draft);
      return;
    }
    if (key === "") return;
    if (this.isConnected && this.outboxKey() === key) {
      this.attachments = withoutSentFiles(this.attachments, sent.attachments);
      return;
    }
    const held = takeHeldComposerAttachments(key);
    if (held.length > 0) holdComposerAttachments(key, withoutSentFiles(held, sent.attachments));
    const stored = loadDraft(key);
    if (stored.startsWith(sent.draft)) saveDraft(key, stored.slice(sent.draft.length).trimStart());
  }

  /**
   * Send words that did not come from the composer - a message card's own Send - the one way every
   * message goes: written to this session's outbox, after everything written before it.
   */
  async sendText(text: string, behavior: "steer" | "followUp"): Promise<void> {
    if (text.trim() === "") return;
    if (!await this.writeOperation("message", text.trim(), behavior, undefined)) this.onPluginNotice?.("This browser could not store the message, so it was not sent.", "error");
  }

  /** Write one operation at the end of the outbox and show its row; the engine hears the write and sends it. Returns whether it was written. */
  private async writeOperation(kind: OperationKind, text: string, behavior: "steer" | "followUp" | undefined, files: { attachments: PromptAttachment[]; delivery: PromptAttachmentDelivery } | undefined, via?: string): Promise<boolean> {
    const key = this.outboxKey();
    const scope = this.scope();
    if (key === "" || scope === undefined) return false;
    const written = await writeOutgoingOperation(key, { kind, scope, text, behavior, files, via });
    if (written === undefined) return false;
    if (this.outboxKey() === key) this.pendingPrompts = this.pendingPromptsForSession();
    this.onOutgoingWritten?.(written);
    return true;
  }

  /** A draft this browser refused to store is said once, until a save succeeds again. */
  private noteDraftStored(stored: boolean): void {
    if (!stored && !this.draftRefused) this.onPluginNotice?.("This browser could not store the draft. It is still in the composer, but a reload would lose it.", "error");
    this.draftRefused = !stored;
  }

  private resetComposer() {
    this.draft = "";
    this.currentInputMode = { kind: "normal" };
    const key = draftStorageKey(this.machineId, this.sessionId);
    if (key !== undefined) clearDraft(key);
    this.completions = [];
    this.attachments = [];
    this.attachmentError = undefined;
    // `draft` is not reactive, so the cleared text will not flow to CodeMirror
    // via `updated()`; push it to the editor document explicitly.
    this.syncEditorDoc();
  }

  static override styles = [promptEditorStyles, openingMarkStyles];
}

/** How the model and thinking keys look while the status is missing, for each answer to whether it is on its way. */
const MISSING_STATUS_LOOK: Readonly<Record<StatusArrival, { readonly row: string; readonly busy: "true" | "false"; readonly spins: boolean; readonly word: string; readonly model: string; readonly thinking: string }>> = {
  "on-its-way": { row: "compact-status status-loading", busy: "true", spins: true, word: "Model", model: "Reading the session's model", thinking: "Reading the thinking level" },
  none: { row: "compact-status status-unknown", busy: "false", spins: false, word: "Model unknown", model: "Model unknown", thinking: "Thinking level unknown" },
};

/** What one press of Send did with the composer's contents. */
type DraftSendOutcome = "written" | "handledHere" | "empty" | "notStored" | "busy";

const PLUGIN_SEND_RESULT: Readonly<Record<Exclude<DraftSendOutcome, "busy">, ComposerSendResult>> = {
  written: "sent",
  handledHere: "sent",
  empty: "empty",
  notStored: "not-stored",
};

// The only `status` fields the template reads directly are the model identity
// and thinking level (shown in renderCompactStatus). Everything else the editor
// cares about (canSteer/canStop/isCompacting/sending) is passed as a separate
// property that Lit already diffs by value. Comparing just these fields lets us
// ignore the per-token status churn that does not change anything on screen.
function sessionStatusRenderEqual(a: SessionStatus | undefined, b: SessionStatus | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return a.model?.id === b.model?.id
    && a.model?.provider === b.model?.provider
    && a.thinkingLevel === b.thinkingLevel;
}

function emptySlashCommands(): SlashCommand[] {
  return [];
}

function emptyFileSuggestions(): FileSuggestion[] {
  return [];
}

function emptySessionModels(): SessionModel[] {
  return [];
}

function fileExtensionLabel(name: string): string {
  const trimmed = name.trim();
  const dotIndex = trimmed.lastIndexOf(".");
  if (dotIndex >= 0 && dotIndex < trimmed.length - 1) return trimmed.slice(dotIndex + 1, dotIndex + 5).toUpperCase();
  return "FILE";
}

const proseInputAssistanceAttributes: Record<string, string> = {
  spellcheck: "true",
  autocorrect: "on",
  autocapitalize: "sentences",
  writingsuggestions: "true",
  dir: "auto",
};

const codeLikeInputAssistanceAttributes: Record<string, string> = {
  spellcheck: "false",
  autocorrect: "off",
  autocapitalize: "off",
  writingsuggestions: "false",
  dir: "auto",
};

function inputAssistanceContentAttributes(draftBeforeCursor: string): Record<string, string> {
  // CodeMirror is optimized for code and disables these by default, but the chat prompt is usually prose.
  return inputModeForDraft(draftBeforeCursor).kind === "normal" ? proseInputAssistanceAttributes : codeLikeInputAssistanceAttributes;
}


/**
 * The empty composer says what the field is for, and shows the three trigger
 * characters as a separate hint. Appending them to the sentence read as part
 * of it - "Message pi… / @ #" - so the symbols looked like stray punctuation
 * rather than the affordances they are.
 */
export function composerPlaceholder(): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "composer-placeholder";
  const label = document.createElement("span");
  label.className = "composer-placeholder-label";
  label.textContent = "Message pi…";
  const hints = document.createElement("span");
  hints.className = "composer-placeholder-hints";
  hints.textContent = "/ @ #";
  wrap.append(label, hints);
  return wrap;
}

/** How a take-back went: withdrawn on this device (never sent), asked of the machine, or not written at all. */
export type TakeBackPath = "withdrawnHere" | "sentToMachine" | "notWritten";


/**
 * The scope and outbox key a take-back writes under, read again after each await: a session still
 * starting can get its real id meanwhile, and its outbox moves there (renameComposerScope).
 */
function renamedOperationTarget(bound: OperationScope): { scope: OperationScope; key: string } {
  const scope = { ...bound, sessionId: renamedSessionId(bound.machineId, bound.sessionId) };
  return { scope, key: machineSessionKey(scope.machineId, scope.sessionId) };
}

/** Whether a composer contribution draws now; one whose `available` throws does not. */
function composerContributionAvailable(entry: QualifiedComposerContribution, context: ComposerRuntimeContext): boolean {
  return askPluginOr(entry, "available", "its control is not drawn", () => entry.available?.(context) ?? true, () => false);
}

interface SentContent {
  draft: string;
  attachments: readonly PendingAttachment[];
}


