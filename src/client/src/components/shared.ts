import { css } from "lit";
import type { DeferredImageRef, ExtensionCompletionItem, ExtensionNoticeLevel } from "../../../shared/apiTypes";

type ChatRole = "user" | "assistant" | "tool" | "system" | "bash" | "skill";

/**
 * What every interactive control in this app owes a touch.
 *
 * A shadow root inherits no styles, so each component that draws a button used
 * to repeat these two declarations - and most of them did not. Forty of the
 * forty-eight components never set them, which is why tapping a session, a
 * project, a status chip or a switcher flashed the platform's default blue
 * block and waited out the double-tap-zoom delay before acting.
 *
 * Every component's styles include this, and a test asserts that, so a new
 * component cannot reintroduce the flash by omission.
 */
export const interactiveSurfaceStyles = css`
  button,
  a,
  summary,
  label,
  input,
  select,
  textarea,
  [role="button"],
  [role="option"],
  [role="tab"],
  [role="switch"],
  [role="menuitem"],
  [role="checkbox"],
  [role="radio"] {
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
`;

/**
 * Every scroller that scrolls a whole page - the conversation, the session list, the page a plugin
 * draws, Settings - draws no scrollbar and reserves no room for one (owner, 2026-10-16 for the
 * conversation, 2026-10-21 for every page). A rail that grew with the gesture re-wrapped the text
 * under it, a reserved rail pulled a page's right edge in from the bar above it wherever the
 * platform draws classic scrollbars (Windows, Linux, Macs set to always show them), and phones drew
 * a transient indicator over the content. Wheel, trackpad, touch,
 * keyboard and paging scrolling are unchanged. A whole-page scroller carries the `page-scroller`
 * class, or has it on its host when the host is the scroller. Settings and Go to are pages even
 * where they open as a dialog; inner scrollers (code, tables, chip rows, output boxes, and the
 * lists inside other dialogs) keep their rails. Under forced colors (Windows high
 * contrast) the rail stays: it is the only position cue there, and those readers asked for
 * system-drawn controls.
 */
export const pageScrollerStyles = css`
  @media (forced-colors: none) {
    .page-scroller, :host(.page-scroller) { scrollbar-width: none; }
    .page-scroller::-webkit-scrollbar { display: none; }
    :host(.page-scroller)::-webkit-scrollbar { display: none; }
  }
`;

export interface ToolPreview {
  diff?: string;
  firstChangedLine?: number;
  error?: string;
}

/** The execution status the data carries: what actually happened to the call. */
export const ToolExecutionStatus = {
  Pending: "pending",
  Running: "running",
  Success: "success",
  Error: "error",
} as const;
export type ToolExecutionStatus = (typeof ToolExecutionStatus)[keyof typeof ToolExecutionStatus];

/**
 * What the card displays. There is no displayed "pending": a call the agent
 * has issued while the turn streams is running - the owner read "pending" as
 * waiting for something that never started, when the command was executing.
 * The same call with no turn behind it is interrupted, not pending.
 */
export type ToolExecutionDisplayStatus = Exclude<ToolExecutionStatus, "pending"> | "interrupted";

export function toolExecutionDisplayStatus(status: ToolExecutionStatus, streaming: boolean): ToolExecutionDisplayStatus {
  if (status !== ToolExecutionStatus.Pending) return status;
  return streaming ? "running" : "interrupted";
}

export interface ToolExecutionPart {
  type: "toolExecution";
  toolCallId?: string;
  toolName: string;
  summary: string;
  args?: unknown;
  status: ToolExecutionStatus;
  resultText?: string;
  content?: unknown;
  details?: unknown;
  preview?: ToolPreview;
  /** The lines an extension tool's own pi renderers draw for its arguments and its result (pi-insertion-points.md slice 2). */
  drawnCall?: readonly string[];
  drawnResult?: readonly string[];
  /** How long the tool ran, as pi recorded it on the final result (pi 1.1.0); absent before 1.1.0 and while it runs. */
  durationMs?: number;
}


/** What the read of a skill file returned: the text the model was given, or the tool's error. */
export interface SkillReadResult {
  text: string;
  isError: boolean;
}

/** Where a custom row comes from: a custom message, or a custom session entry an extension draws. */
export type CustomRowKind = "message" | "entry";

export type ChatPart =
  /** `display`: how an extension's markdown transformer has the text drawn; `text` stays what was said. */
  | { type: "text"; text: string; display?: string }
  | { type: "image"; mimeType: string; data: string }
  /** A deferred image, fetched by address when it scrolls into view (`DeferredImageRef`). */
  | { type: "image"; mimeType: string; ref: DeferredImageRef }
  /** A run of adjacent thinking blocks (`joinThinking`); `contentIndex`: pi's index of the run's last block, so a live delta can tell the next block from more of it. */
  | { type: "thinking"; text: string; display?: string; contentIndex?: number }
  | { type: "skillInvocation"; name: string; location: string; content: string }
  /** The agent's `read` of a skill file: the one row for the call and, once it has returned, what it returned. */
  | { type: "skillRead"; name: string; path: string; toolCallId?: string; result?: SkillReadResult }
  | { type: "toolCall"; toolCallId?: string; toolName: string; summary: string; args?: unknown; drawnCall?: readonly string[] }
  | ToolExecutionPart
  | { type: "toolResult"; toolCallId?: string; toolName: string; text: string; isError: boolean; content?: unknown; details?: unknown; drawnResult?: readonly string[]; durationMs?: number }
  /**
   * An extension's custom message or entry. `drawn`: the lines the extension's own pi renderer
   * draws, from the daemon; `text`: a message's content, pi's default when nothing draws it.
   */
  | { type: "custom"; tag: string; payload: unknown; kind: CustomRowKind; drawn?: readonly string[]; text?: string }
  /** An extension's notify, live only; see extensionNotices.ts. */
  | { type: "extensionNotice"; id: string; level: ExtensionNoticeLevel; text: string; count: number; at: number }
  | { type: "empty" };

/**
 * Delivery state of a message this browser sent (docs/design/message-states.md). `sending` and
 * `takingBack` are this device's until the machine answers; the rest are the machine's. A
 * message never fails: it is on its way until the machine takes it, or it leaves the transcript
 * (taken back, or cancelled by a refusal) and its words go back to the composer. Only messages
 * sent from this browser carry one: history loaded from the server is delivered by definition.
 */
export type MessageDeliveryState = "sending" | "takingBack" | "received" | "queued" | "delivered";

export interface MessageDelivery {
  /** Correlation id minted by this browser and echoed back by the server. */
  clientMessageId: string;
  state: MessageDeliveryState;
  /** How the agent will take the message when it is still queued. */
  kind?: "steer" | "followUp";
  /** A `!` command's line rather than a message: it reads "Sending…" until it runs, never "Queued" (`deliveryMark`). */
  shell?: true;
}

export interface ChatLine {
  role: ChatRole;
  parts: ChatPart[];
  source?: "compaction" | "branch_summary";
  meta?: {
    timestamp?: string;
    /** The provider's id for the reply this line belongs to; see messageIdentity.ts. */
    responseId?: string;
    /** The daemon's id for the history entry this line was read from; a row with no other identity is keyed by it (rowIdentity.ts). */
    entryId?: string;
    /** Built from an assistant reply that ended in an error; see retriedAttempt.ts. */
    failedAttempt?: true;
    /** A model error's provider text, whole, shown behind Details under the row's sentence (B34). */
    failureDetail?: string;
    /** Present only on messages this browser sent; see MessageDelivery. */
    delivery?: MessageDelivery;
    clientMessageId?: string;
    /**
     * The server's optimistic copy of an accepted prompt. The agent commits its
     * own copy later, and that copy supersedes this line rather than following
     * it - which is how the same message stops rendering twice on a client that
     * cannot correlate by id (another device, or this one after a reload).
     */
    echo?: boolean;
    /**
     * The sender-minted identity riding on an echo line. The echo is the only
     * copy another device holds while a message waits in the queue, so a
     * withdrawal frame must be able to find it by id.
     */
    echoClientMessageId?: string;
    model?: { provider?: string; id?: string; responseId?: string };
    /** Thinking level the assistant message was generated with, when known. */
    thinkingLevel?: string;
    /** The plugin whose composer control pressed Send for this message, as the machine stamped it. */
    sentVia?: string;
    /** The device whose batch carried this message, as the machine stamped it. */
    sentBy?: string;
  };
}

export interface CompletionItem {
  kind: "command" | "file" | "model" | "extension";
  replaceFrom: number;
  replaceTo: number;
  insertText: string;
  detail: string;
  description?: string;
  /** What a command takes after its name (`<provider/model>`), shown beside it and not inserted. */
  argumentHint?: string;
  cursorOffset?: number;
  /** An extension provider's item, applied by the session's providers against the text it was suggested for. */
  extension?: { item: ExtensionCompletionItem; prefix: string; text: string; cursor: number };
}

/**
 * The visible viewport, for a dialog the browser lifts into the top layer.
 *
 * A modal `<dialog>` is placed against the browser's layout viewport rather
 * than the app shell, and Chrome on Android can keep that wider than the screen
 * after Back. These insets and limits frame what the shell measured as visible,
 * so a centred dialog stays centred on the screen; unmeasured, they are the
 * whole viewport. Only for a dialog opened with `showModal()`: one opened with
 * `show()` stays in the shell, which already frames the visible viewport, and
 * would count the offsets twice.
 */
export const visibleViewportDialogBox = css`
  top: var(--pi-app-viewport-offset-top, 0px);
  left: var(--pi-app-viewport-offset-left, 0px);
  right: calc(100% - var(--pi-app-viewport-offset-left, 0px) - var(--pi-app-visible-width, 100%));
  bottom: calc(100% - var(--pi-app-viewport-offset-top, 0px) - var(--pi-app-visible-height, 100%));
  max-width: calc(0.96 * var(--pi-app-visible-width, 100vw) - env(safe-area-inset-left) - env(safe-area-inset-right));
  max-height: calc(0.96 * var(--pi-app-visible-height, 100vh) - env(safe-area-inset-top) - env(safe-area-inset-bottom));
`;

/** The full-size attachment dialog, drawn the same wherever an attachment can be opened (five stylesheets carried their own copy). */
export const attachmentZoomStyles = css`
  /* An image attachment opens full-size in its own dialog: the native
     top layer covers the page, Esc and a backdrop click close it, and the
     controls are reachable by keyboard like every other control in the app. */
  dialog.attachment-zoom { box-sizing: border-box; position: fixed; ${visibleViewportDialogBox} margin: auto; width: fit-content; height: fit-content; padding: 0; border: none; background: transparent; overflow: visible; }
  dialog.attachment-zoom[open] { display: flex; }
  dialog.attachment-zoom::backdrop { background: rgba(0, 0, 0, 0.8); }
  .attachment-zoom-full { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; border-radius: var(--pi-radius-md); object-fit: contain; }
`;

export const workspacePanelStyles = css`
  /* Motion is decoration here: scroll shadows, hover fades, pulsing dots. A
     reader who asked the system for less motion gets none of it. */
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
  }

  ${attachmentZoomStyles}
  :host { display: flex; flex-direction: column; min-height: 0; color: var(--pi-text); background: var(--pi-bg); font: var(--pi-text-sm) var(--pi-font-ui); line-height: inherit; container-type: inline-size; }
  .workspace-tool-toolbar { flex: 0 0 auto; box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: var(--pi-space-4); min-height: var(--pi-panel-header-height); padding: var(--pi-space-2) var(--pi-bar-inset); border-bottom: 1px solid var(--pi-border-muted); }
  .workspace-tool-toolbar button { box-sizing: border-box; min-height: var(--pi-panel-header-control-height); }
  /* With a mouse a page's own keys are the scale's small step and read at the size of the rows under them (owner, 2026-11-27). */
  @media not (pointer: coarse) { .workspace-tool-toolbar button { min-height: var(--pi-control-height); font-size: var(--pi-text-sm); } }
  .workspace-tool-toolbar button:disabled { opacity: var(--pi-disabled-opacity); cursor: wait; }
  button { box-sizing: border-box; min-height: var(--pi-control-height); font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; display: inline-flex; align-items: center; gap: var(--pi-space-3); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); padding: var(--pi-space-3) var(--pi-space-4); cursor: pointer; }
  button.selected { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
  .panel-content { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
  .empty-state { box-sizing: border-box; width: min(100%, 380px); margin: auto; padding: var(--pi-space-9); display: grid; gap: var(--pi-space-4); color: var(--pi-muted); text-align: center; }
  .empty-state h2 { margin: 0; color: var(--pi-text); font-family: var(--pi-font-display); font-size: var(--pi-text-lg); font-weight: var(--pi-weight-semibold); letter-spacing: -0.01em; line-height: 1.3; }
  .empty-state p { margin: 0; line-height: 1.45; }
  small, .muted { color: var(--pi-muted); font-size: var(--pi-text-2xs); }
  .workspace-label-item { box-sizing: border-box; border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-xs); background: var(--pi-surface); color: var(--pi-muted); padding: 0 var(--pi-space-2); font-size: var(--pi-text-2xs); line-height: 16px; }
  .workspace-label-item, .workspace-label-render, .workspace-label-separator { color: var(--pi-muted); }
  .workspace-label-link { color: var(--pi-accent); text-decoration: none; }
  .workspace-label-link:focus { text-decoration: underline; }
  @media (hover: hover) { .workspace-label-link:hover { text-decoration: underline; } }
  .toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: var(--pi-space-4); box-sizing: border-box; min-height: var(--pi-panel-header-height); padding: 0 var(--pi-bar-inset); border-bottom: 1px solid var(--pi-border-muted); }
  .toolbar button { margin-left: auto; box-sizing: border-box; min-height: var(--pi-panel-header-control-height); }
  .split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-rows: minmax(160px, 34%) minmax(0, 1fr); }
  /* With nothing selected there is no second pane to show, so the list takes
     the panel rather than sitting above an empty one. */
  .split.list-only { grid-template-rows: minmax(0, 1fr) 0; }
  .split.list-only > :nth-child(2) { display: none; }
  /* Alone, the list is the page, so it draws no rail, as every page scroller (pageScrollerStyles);
     the plugin draws this list, so it cannot carry that class. */
  @media (forced-colors: none) {
    .split.list-only > .list { scrollbar-width: none; }
    .split.list-only > .list::-webkit-scrollbar { display: none; }
  }
  .list { min-height: 0; overflow: auto; border-bottom: 1px solid var(--pi-border); padding: var(--pi-space-3); }
  .row { box-sizing: border-box; display: grid; min-height: var(--pi-control-height); align-items: center; grid-template-columns: 18px minmax(0, 1fr); gap: var(--pi-space-2); width: 100%; border: 0; border-radius: var(--pi-radius-sm); background: transparent; text-align: left; padding: var(--pi-space-2) var(--pi-space-3) var(--pi-space-2) calc(var(--pi-space-3) + var(--depth, 0) * var(--pi-space-6)); }
  /* A tree read with a mouse is scanned, not tapped: 25px rows show a quarter more of it (owner, 2026-11-26). */
  @media not (pointer: coarse) { .row { min-height: calc(1.3em + 2 * var(--pi-space-2)); font-size: var(--pi-text-sm); } }
  .row.selected { background: var(--pi-selection-bg); }
  @media (hover: hover) { .row:hover { background: var(--pi-selection-bg); } }
  .row span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .summary { margin: var(--pi-space-2) var(--pi-space-3) var(--pi-space-4); color: var(--pi-muted); }
  /* File preview presentation lives in <workspace-file-viewer>'s own shadow root. */
  .viewer { min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  pre { margin: 0; padding: var(--pi-space-5); overflow: auto; font: var(--pi-text-xs) var(--pi-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
  p { margin: var(--pi-space-5); }
`;

/**
 * The row-menu control and its floating panel, on their own.
 *
 * They used to be reachable only by adopting the whole list stylesheet, so a
 * surface that wanted a ⋯ menu also inherited `section { padding }` and every
 * other list rule - which is how the navigate rows ended up inset twice as far
 * as the bar above them.
 */
export const actionMenuStyles = css`
  .action-menu { position: relative; align-self: stretch; }
  .action-menu-toggle { box-sizing: border-box; display: grid; place-items: center; height: 100%; min-width: var(--pi-control-height); padding: 0; color: var(--pi-muted); border: 0; border-radius: 0; background: transparent; }
  @media (hover: hover) { .action-menu-toggle:hover { color: var(--pi-text); background: var(--pi-surface-hover); } }
  /* The row menu is the same verb as the tile menu and the session row menu,
     so it carries the same floor: a 32px column in a sheet whose other
     controls measured 44px was the widest touch-floor split left. */
  @media (pointer: coarse) { .action-menu-toggle { min-width: var(--pi-control-height-touch); } }
  /* The placement right-aligns a panel to its trigger when 200px fit there and passes that room as
     --action-menu-room: a min-width the room cannot hold beat the max-width and pushed the panel
     past the left edge (terminal tab menu at 393px, R12). */
  .action-menu-panel { position: fixed; z-index: var(--pi-layer-popover); box-sizing: border-box; min-width: min(240px, calc(100vw - 2 * var(--pi-bar-inset)), var(--action-menu-room, 100vw)); max-width: calc(100vw - 2 * var(--pi-bar-inset)); overflow: auto; padding: var(--pi-space-2); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); box-shadow: var(--pi-elevation-2); }
  .action-menu-panel button { box-sizing: border-box; display: block; min-height: var(--pi-control-height-comfort); width: 100%; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border: 0; background: transparent; color: var(--pi-text); }
  .action-menu-panel button + button { border-top: 1px solid var(--pi-border-muted); }
  @media (hover: hover) { .action-menu-panel button:hover { background: var(--pi-selection-bg); } }
  /* A disabled entry says why under its label: a touch reader never sees a title. */
  .action-menu-panel button:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
  .action-menu-panel .action-menu-reason { display: block; white-space: normal; color: var(--pi-muted); font-size: var(--pi-text-xs); }
  /* After the base rule it raises: a media query carries no extra specificity,
     so a coarse floor written earlier loses to a later base declaration. */
  @media (pointer: coarse) { .action-menu-panel button { min-height: var(--pi-control-height-touch); } }
  /* A menu stays until it is answered or dismissed: a tap anywhere else
     takes it back, which is what a reader expects of a popup. */
  .menu-scrim { position: fixed; inset: 0; z-index: calc(var(--pi-layer-popover) - 1); background: transparent; }
  .action-menu-subject { margin: 0; padding: var(--pi-space-3) var(--pi-space-4); border-bottom: 1px solid var(--pi-border); color: var(--pi-muted); font-size: var(--pi-text-2xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

export const listStyles = css`
  /* Mobile browsers paint a rectangular highlight on tap, which looks pasted-on
     over a round or rounded control. Suppressed in favour of the app's own
     pressed and focus styling; :focus-visible still shows keyboard focus, so
     nothing is lost for keyboard users. */
  button, [role="button"], a, summary, label, input, select { font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; -webkit-tap-highlight-color: transparent; }
  /* Follows the control's own shape: the outline already traces the border
     box, and inheriting a parent's radius squared off every rounded button
     the moment it took keyboard focus. */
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
  :host { display: flex; flex-direction: column; min-height: 0; overflow: hidden; color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; }
  /* A host \`display\` beats the UA stylesheet's \`[hidden] { display: none }\`, so
     without this every "hidden" list still occupies its full height: the mobile
     accordion would render one visible section pushed below a screenful of
     collapsed ones. Must stay ahead of any other :host display rule. */
  :host([hidden]) { display: none; }
  :host([collapsed]) { flex: 0 0 auto; min-height: auto; overflow: hidden; }
  /* Search affordance shared by the lists that have one, so a second list does
     not drift from the first. Class named for the role, not the list. */
  .list-search { position: sticky; top: 0; z-index: 3; display: flex; align-items: center; gap: var(--pi-space-3); margin: 0 0 var(--pi-space-3); padding-bottom: var(--pi-space-3); background: var(--pi-bg); }
  .list-search-input { box-sizing: border-box; flex: 1 1 auto; min-width: 0; height: var(--pi-control-height-comfort); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); padding: 0 var(--pi-space-5); font: var(--pi-control-font-size, 14px) var(--pi-control-font-family, system-ui, sans-serif); line-height: inherit; }
  .list-search-input::placeholder { color: var(--pi-muted); }
  .list-search-input::-webkit-search-cancel-button { display: none; }
  .list-search-input:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-tight); }
  .list-search-clear { box-sizing: border-box; flex: 0 0 auto; display: inline-grid; place-items: center; width: var(--pi-control-height-comfort); height: var(--pi-control-height-comfort); padding: 0; font-size: var(--pi-text-lg); line-height: 1; }
  /* Coarse pointers get the comfort floor on the shared search row. Placed
     after every base declaration it raises - a media query carries no extra
     specificity, so an earlier coarse rule loses to a later base rule. */
  @media (pointer: coarse) {
    .list-search-input { height: var(--pi-control-height-touch, 44px); }
    .action-row .action-main:active { background: var(--pi-surface-hover); }
    .list-search-clear { width: var(--pi-control-height-touch, 44px); height: var(--pi-control-height-touch, 44px); }
  }
  .search-empty { padding: var(--pi-space-6) var(--pi-space-2); color: var(--pi-muted); }
  section { box-sizing: border-box; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: var(--pi-reading-edge); }
  h2 { flex: 0 0 auto; display: flex; justify-content: space-between; align-items: center; gap: var(--pi-space-4); margin: 0 0 var(--pi-space-2); color: var(--pi-muted); font-size: var(--pi-text-xs); }
  /* The create control for a section, carried by its heading rather than by a
     bar of its own: a stacked bar cost a fifth of a phone screen before any
     content, and the heading was already a flex row with a free trailing edge.
     Sized to the tap-target floor even though the glyph is small. */
  /* The glyph is the mark and the label is the word: sized apart on purpose,
     and sized here so every "+ something" control in the app agrees. */
  .section-add-label { font-size: var(--pi-text-xs); white-space: nowrap; }
  /* The glyph decorates the label without moving it: absolutely placed, so
     the text alone is centred and the button's weight is where it reads. */
  .section-add-glyph { font-size: var(--pi-text-lg); line-height: 1; }
  .section-add { box-sizing: border-box; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: var(--pi-space-2); min-width: var(--pi-control-height); min-height: var(--pi-control-height); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); line-height: 1; cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .section-add:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-inset); }
  @media (hover: hover) { .section-add:hover { border-color: var(--pi-accent); } }
  /* Coarse pointers get the comfort floor. Declared after every base rule it
     raises - a media query carries no extra specificity. */
  @media (pointer: coarse) {
    .section-add { min-width: 0; min-height: var(--pi-panel-header-control-height); }
  }
  /* On a phone the context row above already names the step being chosen, so a
     heading repeating that word only costs the list its first rows. The row's
     own controls (count, create, clean up) stay, so nothing is lost with it. */
  @media (max-width: 760px) {
    section { padding-top: var(--pi-space-3); }
    h2 { margin-bottom: var(--pi-space-2); }
    /* The heading packs word + checkbox + badges + buttons; when they exceed
       the row the only shrinkable item is the title word, and the checkbox
       slid onto it. Wrapping moves the overflow to a second line instead. */
    h2 { flex-wrap: wrap; row-gap: var(--pi-space-2); }
    /* A heading that is only a word: the context row already said it. Headings
       carrying controls (count, create, clean up) are untouched. */
    /* Inheritable, so a surface that stacks several of these lists can ask for
       their names back: the context sheet has no row above naming the step. */
    h2 > span:only-child { display: var(--pi-list-word-heading-display, none); }
    h2:has(> span:only-child) { margin: var(--pi-list-word-heading-margin, 0); }
  }
  .list-body { flex: 1 1 auto; min-height: 0; overflow: auto; }
  /* Tile/card layout for management lists (workspaces, projects, machines).
     Rows become compact cards in an auto-fit grid; the row menu moves into
     the card's corner so the two-column row grid can collapse to one. */
  .list-body.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); grid-auto-rows: min-content; gap: var(--pi-space-3); align-content: start; padding: var(--pi-space-2) 0; }
  /* Tiles in a row share a height, so the row is a grid of equal boxes rather
     than a ragged one. A tile that sizes to its own title makes the row's
     height an accident of which names happen to be long. */
  .list-body.tiles .action-row { grid-template-columns: minmax(0, 1fr); margin: 0; align-self: stretch; }
  /* The menu button floats in the corner, so the text must reserve the space it
     occupies - inset plus size plus a gap. This was a hardcoded 30px while the
     button measured 32px at a 6px inset, and 36px at 4px on coarse pointers, so
     a long name ran underneath the button on every phone. Derive it instead. */
  .list-body.tiles .action-main { border-radius: var(--pi-radius-lg); padding: var(--pi-space-5) calc(var(--pi-tile-menu-inset) + var(--pi-tile-menu-size) + var(--pi-space-2) + var(--pi-dot-md) + var(--pi-space-2)) var(--pi-space-5) var(--pi-space-5); align-content: center; }
  /* One height for one shape. The title clamps to two lines and the path to
     two, so a long name cannot make its tile taller than the one beside it -
     measured 82 against 95 before this. */
  .list-body.tiles .action-main { min-height: calc(var(--pi-row-min-height) + var(--pi-space-9)); }
  .list-body.tiles .action-name { min-height: 2.5em; }
  .list-body.tiles small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; overflow-wrap: anywhere; line-height: 1.3; }
  .list-body.tiles .action-menu { position: absolute; top: var(--pi-tile-menu-inset); right: var(--pi-tile-menu-inset); align-self: auto; }
  /* One nowrap line cut most tile names to the same prefix; two wrapped lines
     reach the tail that tells worktree-agent-a0… tiles apart. break-all because
     branch names have no spaces to wrap at. */
  /* Two lines are reserved whether or not the name needs both, so a one-line
     tile stands as tall as a two-line one beside it. */
  .list-body.tiles .workspace-primary-label { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; min-height: calc(2 * 1.3em); line-height: 1.3; overflow: hidden; word-break: break-all; }
  /* In a row the toggle drops its left border on purpose: the primary region
     sits against it and draws the divider. A tile floats it in the corner with
     nothing on its left, so the same rule left the button open on one side.
     Give it back a full border and its own radius. */
  .list-body.tiles .action-menu-toggle { box-sizing: border-box; height: var(--pi-control-height); min-width: var(--pi-control-height); border: 0; border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-muted); }
  @media (hover: hover) { .list-body.tiles .action-menu-toggle:hover { background: var(--pi-surface-hover); color: var(--pi-text); } }
  /* Both the menu button's own corner and the activity dot's offset are derived
     from these, so nothing has to guess the button's width. The defaults are
     declared before the coarse-pointer override: a media query adds no
     specificity, so declaring them afterwards pinned the size at 32px on touch
     screens while the button itself measured 36px, and the dot the derivation
     exists to keep clear landed back on the button. */
  .list-body.tiles { --pi-tile-menu-size: var(--pi-control-height); --pi-tile-menu-inset: var(--pi-space-3); }
  /* Touch needs a bigger target than a mouse; 32px is the smallest a finger
     hits reliably next to a tile's own tap area. Recorded exemption from the
     coarse 44px comfort floor: the tile grid's own cells carry the row's tap
     area, and the 36px menu sits inside that cell (24px AA floor still
     applies and is met). */
  @media (pointer: coarse) {
    .list-body.tiles { --pi-tile-menu-size: var(--pi-control-height-comfort); --pi-tile-menu-inset: var(--pi-space-2); }
    .list-body.tiles .action-menu-toggle { height: var(--pi-control-height-comfort); min-width: var(--pi-control-height-comfort); }
    .list-body.tiles .action-menu { top: var(--pi-tile-menu-inset); right: var(--pi-tile-menu-inset); }
  }
  /* The activity dot shares the menu button's centre line: both corner marks
     are derived from the same inset and size, so they read as one row of
     corner affordances instead of two marks 10px apart. */
  .list-body.tiles .action-activity { transform: none; top: calc(var(--pi-tile-menu-inset) + (var(--pi-tile-menu-size) / 2) - (var(--pi-dot-md) / 2)); right: calc(var(--pi-tile-menu-inset) + var(--pi-tile-menu-size) + var(--pi-space-2)); }
  button { font: var(--pi-text-xs) var(--pi-font-ui); line-height: inherit; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); padding: var(--pi-space-4) var(--pi-space-5); cursor: pointer; }
  section > button { display: block; width: 100%; text-align: left; margin: var(--pi-space-3) 0; }
  .subheading { margin-top: var(--pi-space-7); }
  .section-toggle { display: flex; flex: 1 1 auto; min-width: 0; align-self: stretch; align-items: center; justify-content: space-between; gap: var(--pi-space-4); width: 100%; border: 0; background: transparent; color: inherit; padding: 0; font: inherit; text-align: left; text-transform: inherit; }
  .section-toggle span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .section-title { display: grid; gap: var(--pi-space-1); min-width: 0; }
  .section-toggle .section-selected { display: block; color: var(--pi-text); font-size: var(--pi-text-xs); font-weight: var(--pi-weight-semibold); line-height: 1.25; text-transform: none; }
  .section-toggle .section-count { flex: 0 0 auto; display: inline; color: var(--pi-muted); font-size: inherit; }
  .section-toggle small { display: inline; color: inherit; font-size: inherit; }
  /* One surface per row. The body and the overflow menu used to be two
     outlined boxes butted together, so their shared edge stacked into a hard
     rule and the row read as a table cell. The border and the radius belong to
     the row; what sits inside it is transparent. */
  .action-row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; margin: var(--pi-space-3) 0; cursor: pointer; box-sizing: border-box; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); overflow: hidden; }
  .action-row:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset); }
  .action-row.selected { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
  .action-row.archived .action-main { color: var(--pi-muted); }
  /* Written to work whether the primary region is a div or a real <button>:
     the font and cursor resets are inert on a div and stop a button from
     inheriting the UA's centred, small-font control styling. */
  .action-main { position: relative; box-sizing: border-box; min-height: var(--pi-row-min-height); min-width: 0; width: 100%; display: flex; flex-wrap: wrap; align-items: center; border: 0; background: transparent; color: var(--pi-text); padding: var(--pi-space-2) var(--pi-space-9) var(--pi-space-2) calc(var(--pi-space-5) + var(--depth, 0) * var(--pi-space-7)); font: inherit; text-align: left; cursor: pointer; }
  button.action-main:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: calc(var(--pi-focus-ring-offset) * -1); }
  /* One line, then the ellipsis (owner: rows of equal height read calmer
     than clamped two-line rows of different heights). */
  .action-name { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; line-height: 1.4; }
  @media (hover: hover) { .action-row:not(.selected):hover { background: var(--pi-surface-hover); } }
  .workspace-row .action-main { border-radius: var(--pi-radius-md) 0 0 var(--pi-radius-md); }
  .workspace-primary { min-width: 0; display: flex; align-items: baseline; gap: var(--pi-space-3); }
  .workspace-primary-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .workspace-status { flex: 0 0 auto; color: var(--pi-warning); font-size: var(--pi-text-xs); }
  /* The provider chip is a second line under the name, not a subscript
   * squeezed beside it (owner: the git tag sat off the baseline and cramped). */
  .workspace-secondary { display: block; flex: 1 1 100%; min-width: 0; margin-top: var(--pi-space-1); }
  .action-main > .row-path { display: block; flex: 1 1 100%; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: start; }
  .workspace-menu-panel { width: max-content; min-width: min(120px, calc(100vw - 16px)); padding: var(--pi-space-4); }
  .workspace-menu-actions { margin: 0 0 var(--pi-space-4); padding-bottom: var(--pi-space-4); border-bottom: 1px solid var(--pi-border-muted); }
  .workspace-menu-actions button.danger { color: var(--pi-danger); }
  .workspace-menu-actions button.danger:focus { background: color-mix(in srgb, var(--pi-danger) 14%, transparent); }
  @media (hover: hover) { .workspace-menu-actions button.danger:hover { background: color-mix(in srgb, var(--pi-danger) 14%, transparent); } }
  .workspace-menu-details { display: grid; gap: var(--pi-space-3); margin: 0; }
  .workspace-detail-row { display: grid; grid-template-columns: minmax(58px, max-content) minmax(0, 1fr); gap: var(--pi-space-4); align-items: baseline; }
  .workspace-detail-row dt { color: var(--pi-muted); font-size: var(--pi-text-xs); white-space: normal; }
  .workspace-detail-row dd { min-width: 0; margin: 0; overflow-wrap: anywhere; white-space: normal; }
  .action-menu-panel .detail-copy { box-sizing: border-box; display: inline-grid; place-items: center; width: 24px; height: 24px; margin-left: var(--pi-space-3); padding: 0; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-sm); background: transparent; color: var(--pi-muted); font-size: var(--pi-text-2xs); line-height: 1; cursor: pointer; vertical-align: middle; }
  @media (pointer: coarse) { .action-menu-panel .detail-copy { width: 24px; height: 24px; } }
  .action-menu-panel .detail-copy:focus { color: var(--pi-text); border-color: var(--pi-accent); background: var(--pi-surface-hover); }
  @media (hover: hover) { .action-menu-panel .detail-copy:hover { color: var(--pi-text); border-color: var(--pi-accent); background: var(--pi-surface-hover); } }
  .tree-marker { color: var(--pi-muted); margin-right: var(--pi-space-3); }
  .badge { display: inline-block; margin-left: var(--pi-space-3); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-pill); color: var(--pi-muted); padding: 0 var(--pi-space-3); font-size: var(--pi-text-2xs); font-weight: var(--pi-weight-regular); }
  /* In a row the menu is its own column beside the content, so this mark cannot
     share its centre line: it is centred vertically in the content and sits at
     the content edge. The tile variant, where the menu overlays the card, does
     share the centre line and states that for itself below. */
  .action-activity { position: absolute; top: 50%; transform: translateY(-50%); right: var(--pi-space-3); z-index: 1; display: grid; place-items: center; width: var(--pi-dot-md); height: var(--pi-dot-md); }
  /* Persistent wrapper, hidden when idle: same cascade trap as every other
     persistent mark - the author display rule would beat the UA [hidden]
     rule without this companion. */
  .action-activity[hidden] { display: none; }
  .action-activity .activity-indicator { margin: 0; vertical-align: 0; }
  .activity-indicator { flex: 0 0 auto; display: inline-block; width: var(--pi-dot-sm); height: var(--pi-dot-sm); margin-right: var(--pi-space-3); background: var(--pi-success); animation: pulse 1s ease-in-out infinite; vertical-align: 1px; }
  .activity-indicator.idle { background: var(--pi-dim); animation: none; }
  /*
   * The state rail.
   *
   * A list of thirty sessions is read by scanning, not by inspecting, and an
   * 8px dot in the far corner of each row does not survive a scan. Each row
   * carries a coloured edge instead, taking its colour from the state the row
   * already reports - and from no other table: the rail wears the very colour
   * the row's own dot wears (running accent, asking warning, unread purple),
   * so a row never reads as one thing up close and another at scanning
   * distance. The dot keeps the detail; the rail is what the eye follows down
   * the list, and it is the one place this design spends colour on identity.
   */
  .action-row { border-left: var(--pi-rail-width) solid transparent; transition: border-left-color var(--pi-motion-fast) var(--pi-ease); }
  /* :where() inside :has() keeps these rules at class specificity, so the
     row-state rules below can override them; a bare :has() outranks every
     single-class rule forever, which is how a selected row kept the work
     colour no matter what the later rules said. The colour sits on the row -
     the row owns the border width; an earlier draft put it on the borderless
     .action-main, which painted nothing at all. Session rows speak .session-state,
     not .activity-indicator, so the rail names both vocabularies or the
     largest list on screen never gets a rail. */
  /* Within a vocabulary the arbiter renders exactly one state dot per row;
     the ring wrapper (unread + work on machine rows) is the composite that can
     make two rules match, which the ring's omission above resolves. All
     :has() rules are (0,1,0) - :where() contributes nothing - and the
     row-class rules below (archived/selected) are (0,2,0), so they win on
     specificity regardless of order. The unread CLASS is unconditional on
     a session row even when the arbiter's dot shows running or asking, which
     is why round-18 removed the (0,2,0) unread rail rule: it would paint
     those rows purple against a blue or amber dot; the dot rules above are
     the only unread painters. Machine and
     workspace rows speak activity-indicator.session and stay success, the
     colour their working dots wear. The row-class override set has one more
     member living with the rows themselves: SessionList's .bulk-selected
     (accent), which this sheet cannot see - the override rows are co-owned,
     not table-exhaustive here. */
  /* A machine row that is unread and working wears the ring around its work
     dot; no node in that row matches an unread selector, so the work rule
     alone paints - the dot the ring wraps decides the rail, which is what
     "the rail wears the dot's colour" means for a composite. The arbiter's
     one-dot guarantee holds within each vocabulary; no row renders session
     and terminal dots together today, so their order is unexercised. */
  .action-row:has(:where(.activity-indicator.unread, .session-state.unread, .session-state.busy)) { border-left-color: var(--pi-purple); }
  /* The vocabulary split is exact: machine/workspace working rows speak
     .activity-indicator.session and paint success; session running rows
     speak .session-state.running and paint accent. A previous draft put
     .session-state.running in both rules; the later accent rule then
     overpainted every row the success membership matched, so the membership
     never decided a colour and the table read as two colours for one state. */
  .action-row:has(:where(.activity-indicator.session)) { border-left-color: var(--pi-success); }
  .action-row:has(:where(.session-state.running)) { border-left-color: var(--pi-accent); }
  .action-row:has(:where(.session-state.asking)) { border-left-color: var(--pi-warning); }
  .action-row:has(:where(.activity-indicator.terminal)) { border-left-color: var(--pi-accent); }
  .action-row:has(:where(.session-state.error)) { border-left-color: var(--pi-danger); }
  /* The machine rows' own status vocabulary joins here: offline and error
     wear the danger dot in the plugin, so the rail wears it too - the
     scanning edge is the sidebar's only peripheral cue, and a down machine
     must not scan like a healthy idle one. Placed after the unread rule:
     health outranks unread on a row that is both. */
  .action-row:has(:where(.machine-status.offline, .machine-status.error)) { border-left-color: var(--pi-danger); }
  .action-row.archived { border-left-color: var(--pi-border); }
  .action-row.selected { border-left-color: var(--pi-accent); }
  .activity-indicator.session { border-radius: 50%; background: var(--pi-success); }
  .activity-indicator.terminal { border-radius: var(--pi-radius-xs); background: var(--pi-accent); }
  /* Client-side sending (a session starting); distinct from server activity, which propagates to workspace/machine rows. Painted on the pending-session row, which has no rail. */
  .activity-indicator.sending { border-radius: 50%; background: var(--pi-warning); }
  /* Unread is a stable state, not ongoing work: keep it static and purple,
     the same turn-ended colour the session dot wears. */
  /* The unread halo is the same motif as the session vocabulary's
     (.session-state.unread): a purple core with a purple 22% halo. The
     accent mix here was a second colour for one semantic. */
  .activity-indicator.unread { border-radius: 50%; background: var(--pi-purple); animation: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--pi-purple) 22%, transparent); }
  /* Unread + ongoing work: a static purple ring wraps the still-pulsing
     work dot. The ring is the composite's unread half, so it wears the
     unread colour; the accent it wore before is the running colour, which
     made "unread + terminal" render identically to "terminal". */
  .unread-ring { flex: 0 0 auto; box-sizing: border-box; display: inline-grid; place-items: center; width: var(--pi-dot-md); height: var(--pi-dot-md); margin-right: var(--pi-space-3); border: 1.5px solid var(--pi-purple); border-radius: 50%; vertical-align: 1px; }
  .unread-ring .activity-indicator { width: var(--pi-dot-xs); height: var(--pi-dot-xs); margin: 0; vertical-align: 0; }
  .action-activity .unread-ring { margin: 0; vertical-align: 0; }
  ${actionMenuStyles}
  button.selected { border-color: var(--pi-accent); background: var(--pi-selection-bg); }
  button:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
  small { display: block; white-space: normal; color: var(--pi-muted); font-size: var(--pi-text-2xs); overflow: hidden; }
  .workspace-label { min-width: 0; display: inline-flex; align-items: center; gap: var(--pi-space-3); max-width: 100%; overflow: hidden; white-space: nowrap; }
  .workspace-label-item, .workspace-label-render { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .workspace-label-item, .workspace-label-render, .workspace-label-separator { color: var(--pi-muted); }
  .workspace-label-link { color: var(--pi-accent); text-decoration: none; }
  .workspace-label-link:focus { text-decoration: underline; }
  @media (hover: hover) { .workspace-label-link:hover { text-decoration: underline; } }
  .workspace-detail-row .workspace-label { overflow: visible; white-space: normal; flex-wrap: wrap; }
  .workspace-detail-row .workspace-label-item, .workspace-detail-row .workspace-label-render { overflow: visible; text-overflow: clip; overflow-wrap: anywhere; white-space: normal; }
  @keyframes pulse { 0%, 100% { transform: scale(.75); opacity: .55; } 50% { transform: scale(1.2); opacity: 1; } }
`;

export const formattedTextStyles = css`
  :host { display: block; }
  .formatted { white-space: normal; overflow-wrap: anywhere; line-height: 1.45; text-align: start; unicode-bidi: plaintext; }
  p, ul, ol, pre, blockquote, .table-scroll, .code-block-wrapper { margin: 0 0 var(--pi-space-5); }
  :is(p, ul, ol, pre, blockquote, .table-scroll, .code-block-wrapper):last-child { margin-bottom: 0; }
  ul, ol { padding-left: var(--pi-space-9); }
  li + li { margin-top: var(--pi-space-2); }
  code { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-xs); background: var(--pi-bg); padding: var(--pi-space-1) var(--pi-space-2); font: var(--pi-text-sm) var(--pi-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); line-height: inherit; direction: ltr; text-align: left; unicode-bidi: isolate; }
  .code-block-wrapper { position: relative; }
  /* A drawn fence shows the drawing; the source stays in the DOM for the
     copy button and comes back the moment the claim is released or fails,
     so the reader never sees a diagram and its text twice. */
  .code-fence-render { margin: 0; overflow-x: auto; }
  .code-fence-render > svg { display: block; max-width: 100%; height: auto; }
  .code-block-wrapper.code-fence-claimed > pre { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .code-block-wrapper pre { margin: 0; padding-right: calc(var(--pi-space-3) * 2 + var(--pi-control-height-touch) / 2 + var(--pi-space-4)); }
  pre { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-bg); padding: var(--pi-space-5); overflow-x: auto; overflow-y: hidden; direction: ltr; text-align: left; unicode-bidi: isolate; }
  pre code { border: 0; padding: 0; background: transparent; }
  .code-copy-button { box-sizing: border-box; position: absolute; top: var(--pi-space-3); right: var(--pi-space-3); z-index: 1; display: inline-grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-sm); background: var(--pi-surface); color: var(--pi-muted); padding: 0; font: var(--pi-text-base) var(--pi-font-ui); line-height: 1; cursor: pointer; }
  /* The icon carries the class the shared icon sheet sizes, and that sheet is
     not adopted here: without a size of its own the mark drew nothing and the
     button read as an empty square on the phone. */
  .code-copy-button .ui-icon, .code-copy-button svg { display: block; width: 14px; height: 14px; pointer-events: none; }
  .code-copy-button:focus { color: var(--pi-text); border-color: var(--pi-accent); }
  @media (hover: hover) { .code-copy-button:hover { color: var(--pi-text); border-color: var(--pi-accent); } }
  blockquote { border-left: 3px solid var(--pi-border); padding-left: var(--pi-space-5); color: var(--pi-muted); }
  a { color: var(--pi-accent); }
  h1, h2, h3, h4 { margin: var(--pi-space-7) 0 var(--pi-space-4); line-height: 1.2; }
  h1:first-child, h2:first-child, h3:first-child, h4:first-child { margin-top: 0; }
  h1 { font-size: var(--pi-text-xl); }
  h2 { font-size: var(--pi-text-lg); }
  h3 { font-size: var(--pi-text-md); }
  h4 { font-size: var(--pi-text-base); }
  .table-scroll { max-width: 100%; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; }
  .table-scroll:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset); }
  table { border-collapse: collapse; width: max-content; min-width: 100%; max-width: none; }
  th, td { border: 1px solid var(--pi-border); padding: var(--pi-space-2) var(--pi-space-4); max-width: 48ch; overflow-wrap: anywhere; }
  th { background: var(--pi-surface); }
`;





