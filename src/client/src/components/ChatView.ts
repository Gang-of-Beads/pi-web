import { css, LitElement, html, nothing, type TemplateResult, unsafeCSS } from "lit";
import { disclosureIconStyle, renderDisclosureIcon } from "./disclosureIcon";
import { renderCheckIcon, renderCopyIcon, renderCrossIcon, renderDoubleCheckIcon, renderPendingRingIcon, renderRecallIcon, renderResendIcon, renderRunIcon, uiIconStyle } from "./uiIcons.js";
import { deferredImagePath } from "../api/urls";
import { resolveAppUrl } from "../appUrl";
import type { DeferredImageRef, FoldedMarkdown, SessionRef } from "../../../shared/apiTypes";
import { showsJumpToBottom } from "../chatScrollPosition";
import { ScrollFollowGate, TOUCH_SETTLE_MS } from "../scrollFollowGate";
import { drawnWaitingCards, shownWaitingCards, type ShownWaiting } from "../waitingSlotHold";
import { customElement, property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { ChatDisclosureController } from "../chatDisclosure";
import { groupChatMessages, replyBeingWrittenRow, summarizeChatGroup, tryAppendGroupChatMessage, unpagedTailIndex, type ChatGroup } from "../chatGroups";
import { groupEventKey, groupMarkerKey, groupRowKey, positionalRowKey, rowKeys } from "../rowIdentity";
import { extensionNoticeOf, NOTICE_PREFIX, noticeSegments, type ExtensionNoticePart } from "../extensionNotices";
import { writeClipboardText } from "../clipboard";
import { messageCopyText } from "../chatMessages";
import { followScrollVerdict } from "../followScrollAdoption.js";
import { pushPastEnd, readerScrollDirection, viewportDecision, followsAfterRowsChange, followsAfterScroll, isRestoring, readerCanTakeOver } from "../chatViewport/viewportDecision.js";
import type { PageWant, ViewportAction, ViewportEvent, ViewportMetrics, ViewportState } from "../chatViewport/viewportDecision.js";
import { holdAfterFailure, isHeld, owedAfter, PAGE_RETRY_OPEN, readerMoved, releaseHold, releasePush, type PageRetry } from "../chatViewport/pageRetry.js";
import { machineSessionKey } from "../machineKeys.js";
import { anchorAfterReaderScroll, capturePrependScrollAnchor, captureWaitingAnchor, PREPEND_RESTORE_SETTLE_FRAMES, restorePrependScrollAnchor, type PrependScrollAnchor } from "../chatScrollAnchoring";
import { doesNotFillViewport } from "../chatHistoryLoading";
import { bufferedEntry } from "../chatViewport/bufferedEntry";
import { TRANSCRIPT_SPAN_CAP, type ReadingFence, type TrimSide } from "../chatTranscriptStore";
import { ChatScrollController, distanceFromScrollBottom, findFirstVisibleArticle, isNearScrollBottom, type ChatAnchorScrollPosition, type ChatScrollRestoreResult } from "../chatScrollPosition";
import type { PendingExtensionDialog, QueuedSessionMessage, SessionActivity, SessionStatus } from "../api";
import { deliveryGraceEndsAt, deliveryMark, deliveryWords, type DeliveryMarkFacts } from "../deliveryWords";
import { commandDeliveryPresentation, commandResultLine, type CommandLedgerEntry } from "../commandLedger";
import type { MessageNote } from "../messageNotes";
import { placeCommands, type CommandPlacement } from "../commandPlacement";
import { IDENTITY_ZOOM, pinchZoom, panZoom, wheelZoom, type PinchPoint, type PinchStart, type ZoomTransform } from "../imageZoomGesture";
import { isScrollKey, keyReachesScroller, wheelReachesScroller } from "../readerScrollInput";

/** How long after a scroll key, a release, a touch move or focus that moved the transcript up a movement still counts as the reader's. */
const READER_INPUT_WINDOW_MS = 500;
/** One wheel notch, as a scale factor: exp(-deltaY / this). */
const WHEEL_ZOOM_STEP = 300;
import { isResendableLine, sentPromptOf, type SentPrompt } from "../resendMessage";
import { sessionActivityCategory, type SessionActivityCategory } from "../../../shared/sessionActivityState";
import { openingMarkStyles, renderOpeningSpinner } from "./openingMark";
import { isSessionActive } from "../../../shared/activity";
import type { ChatLine, ChatPart, MessageDelivery, SkillReadResult, ToolExecutionPart } from "./shared";
import { attachmentZoomStyles, pageScrollerStyles, visibleViewportDialogBox } from "./shared";
import { fixedContainingBox } from "../fixedContainingBox";
import type { PluginPanelSession } from "../../../shared/pluginApiTypes";
import type { QualifiedActivityNoteContribution, QualifiedMessageActionContribution, QualifiedMessageRendererContribution, QualifiedCodeFenceRendererContribution, QualifiedToolRendererContribution } from "../plugins/types";
import { messageActionRole, renderPluginMessageActions } from "./pluginMessageActions";
import { askPlugin, askPluginOr } from "../plugins/pluginContainment";
import { followingIndex, messageRendererView, toolRendererView, type FollowingIndex } from "../plugins/rendererViews";
import { ExtensionDialogCard } from "./ExtensionDialogCard";
import type { ExtensionDialogAnswerCallback, ExtensionDialogCancelCallback, ExtensionDialogKeyCallback, ExtensionDialogLineCallback, ExtensionDialogWidthCallback } from "./ExtensionDialogCard";
import { deliveryTaken, sessionWorking, takeBackTarget } from "../messageDelivery";
import { queuedUserLine, registerUserMessages } from "../userMessageRegister";
import { placeUserRows } from "../userRowPlacement";
import { stepStatusText, stepWaitingText } from "../sessionStepWords";
import { activityDockWords } from "../activityDockWords";
import { composedContains, deepActiveElement, registerRenderedModal, type RenderedModalRegistration } from "./modalLayerRegistry";
import "./FormattedText";
import type { ToolDisclosureSurface } from "./ToolExecutionView";
import "./ToolExecutionView";
import { sessionStateBadgeStyles as SessionStateBadgeStyles } from "./sessionStateBadgeStyles";
import { readingAnchorDecision, readingScrollCorrection, shouldHoldReadingPosition } from "../readingAnchor";
import { imageLoadScrollCorrection } from "../imageLoadScroll";
import { DEFERRED_IMAGE_VIEWS, deferredImageKey, deferredImageState, FIRST_IMAGE_ATTEMPT, imageFetchFailed, imageFetchLoaded, imageRetried, imageRetryDelayMs, RETRY_ON_LINK_RETURN, type DeferredImageAttempt } from "../deferredImageLoad";
import { quotedPrompt } from "../selectionComposer";
import { bottomAnchorAction } from "../bottomAnchor";
import { streamingBottomHold, BOTTOM_SLACK_PX } from "../streamingBottomHold";

/** A line's time in milliseconds, or undefined when it carries none it can be ordered by. */
function lineTimestamp(line: ChatLine): number | undefined {
  const at = Date.parse(line.meta?.timestamp ?? "");
  return Number.isFinite(at) ? at : undefined;
}

export const chatStyles = css`${unsafeCSS(uiIconStyle)}
  ${unsafeCSS(disclosureIconStyle)}
  ${SessionStateBadgeStyles}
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
  :host { position: relative; z-index: 0; display: flex; flex-direction: column; min-height: 0; overflow: hidden; color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; }
  .chat-wrap { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
  /* Sits over the transcript's bottom-right corner, clear of the reading
     column, and only while the newest message is out of reach. 40px keeps it
     above the 24px minimum target without becoming a second composer. */
  /* Bottom right, the corner a reader scrolling down already watches.

     It was moved to the top once, because the bottom edge was where the
     composer controls and a full-width activity dock all lived and one more
     round control there read as one of them. Two of those three reasons are
     gone: the dock is a row of its own now and the quiet states hug their
     words, so the corner is free. The third is answered by shape - this is a
     square panel affordance, not another pill.

     What it must not do is land on the dock, which changes height with its
     state and grows on a touch screen. CSS cannot measure that, so the row it
     has to clear is measured and spent as a length.

     Its edges come from the conversation rather than from the panel: the
     measure is the full column, so the gutter alone put the button's right
     edge exactly on the message's own right border: two edges on one line,
     reading as a button welded to the card rather than one floating over it.
     It is inset by a step of the scale so the border stays visible. */
  .jump-icon { width: 16px; height: 16px; }
  .jump-to-bottom { box-sizing: border-box;
    position: absolute;
    right: calc(var(--pi-chat-gutter) + var(--pi-space-4));
    bottom: calc(var(--pi-chat-dock-room, 0px) + var(--pi-space-4)); z-index: var(--pi-layer-sticky);
    display: flex; align-items: center; justify-content: center;
    width: var(--pi-control-height-comfort); height: var(--pi-control-height-comfort); padding: 0;
    border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md);
    background: var(--pi-surface-raised); color: var(--pi-text);
    font-size: var(--pi-text-lg); line-height: 1; cursor: pointer;
    box-shadow: var(--pi-elevation-2);
  }
  /* The drawn box stays 36 like every floating control; the coarse floor is
     met by an invisible reach, the same pattern the message actions use. */
  @media (pointer: coarse) { .jump-to-bottom::after { content: ""; position: absolute; inset: -4px; } }
  .jump-to-bottom:focus-visible { border-color: var(--pi-accent); }
  @media (hover: hover) { .jump-to-bottom:hover { border-color: var(--pi-accent); } }
  .quote-chip { position: fixed; z-index: var(--pi-layer-popover); box-sizing: border-box; min-height: var(--pi-control-height-comfort); padding: 0 var(--pi-space-4); border: 1px solid var(--pi-accent-border); border-radius: var(--pi-radius-md); background: var(--pi-surface-raised); color: var(--pi-text); font: var(--pi-text-xs) var(--pi-font-ui); cursor: pointer; box-shadow: var(--pi-elevation-2); }
  /* The 64px bottom padding was the reservation for the activity dock back when
     it floated over the scroller's bottom edge (both arrived in the commit that
     added the dock); measured at 393x850 the last message sat 80px above the
     dock - its own 16px message-gap margin plus 64px of dead reservation on top
     of an in-flow dock that already carries its own margin. The dock is a row
     below the scroller now, so the transcript ends with the room it had before
     the dock existed: one space-7 of padding on top of the message rhythm's own
     16px margin, i.e. 32px from the last message to the dock. */
  /* Every row kind insets its text by the same gutter and separates by the same
     rhythm: the transcript read as a table of unrelated widths before, with the
     events row flush left against an inset message. Desktop and phone differ only in
     how much room the gutter gets, never in whether the rows line up. */
  .chat { --pi-row-gutter: var(--pi-space-6); --pi-row-inset: var(--pi-space-6); --pi-row-rhythm: var(--pi-space-7); flex: 1 1 auto; --pi-chat-sticky-top: calc(-1 * var(--pi-space-9)); height: 100%; min-height: 0; overflow: auto; overflow-anchor: none; padding: var(--pi-space-9) var(--pi-chat-gutter) var(--pi-space-7); box-sizing: border-box;
  /* The top edge cuts scrolled lines mid-glyph with no card boundary to the
     left or right (assistant surfaces are border-less), which read as stray
     text. A short fade makes the same clip read as intentional depth. */
  mask-image: linear-gradient(to bottom, transparent 0, #000 14px);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 14px); }
  .scroll-marker { display: block; height: 0; overflow: hidden; pointer-events: none; }
  /* Its own row of the column, so the transcript above can grow all it likes
     without moving a control the reader is aiming at. Tall questions scroll
     inside the slot rather than pushing the composer off the screen. */
  /* The geometry contract lives HERE, once. The slot owns the height budget
     (60vh, with a hard pixel ceiling for very tall displays where 60vh alone
     would grow a question past one glance); every waiting card fills it as a
     flex column whose body is the
     one scroller and whose action row never scrolls away. Cards opt in by
     stretching to the slot — a new waiting card needs no cap of its own.
     The flat version capped each card separately and missed one: the tall
     ask-user card pushed its submit below the fold. */
  /* Last in the transcript, in normal flow, the way a queued message is: with
     nothing appended after it while it waits, it is what scrolling to the
     bottom reaches, and once answered the replies that follow push it up on
     their own. Nothing is pinned, so the transcript scrolls at any card
     height and the card covers none of its own rows. */
  .waiting-slot { display: flex; flex-direction: column; gap: var(--pi-space-4); margin: 0 0 var(--pi-space-4); }
  /* One margin rule per row group: a card (.msg) draws its own box and its padding is the
     inset; a bare row (no box) adds the same inset; a holder (.waiting-slot, .group-msg)
     adds nothing, because what it holds or what holds it already pays the inset - paying it
     twice narrows the held card. Every kind of row starts its text on the same edge. */
  .msg.event-group > summary, .session-activity, .msg-notice { padding-inline: var(--pi-row-inset); }
  .waiting-slot, .group-msg { padding-inline: 0; }
  .activity-dock { overflow: hidden; flex: 0 0 auto; margin: 0 var(--pi-chat-gutter) var(--pi-space-3); margin-top: calc(-1 * var(--pi-space-4)); z-index: var(--pi-layer-sticky); display: flex; align-items: center; gap: var(--pi-space-4); min-width: 0; box-sizing: border-box; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-bg-overlay); color: var(--pi-muted); padding: var(--pi-space-4) var(--pi-space-6); font-size: var(--pi-text-sm); pointer-events: none; box-shadow: var(--pi-elevation-2); backdrop-filter: blur(6px); }
  /* Idle is the state nobody needs a full-width banner for: keep the signal,
     drop the bar that looked like an empty card above the composer.

     Setting the right edge to auto was how that worked while the dock was
     placed by coordinates: an absolute box with a free edge shrinks to fit.
     The dock is a row in the column now, and a row stretches, so the rule
     stopped hugging and started drawing a fixed 240px stub with one word in
     its left corner - the empty card again, only narrower. A row hugs when it
     is told to. */
  /* Quiet through colour, not opacity: the .75 layer put 12px muted text at
     3.96:1 on the dock, under the AA floor it reads at full strength. */
  .activity-dock.idle { width: fit-content; max-width: min(60%, 240px); padding: var(--pi-space-2) var(--pi-space-5); font-size: var(--pi-text-xs); }
  /* Waiting on an answer is often one short phrase, and a phrase stretched over
     1223px of empty bar is the same empty card in a different colour: the dock
     hugs its words. Only the working state keeps the full row, because it
     carries the elapsed clock at the far end and needs the distance between the
     two. A long step ("Running ask_user: context: …") grows to the column's
     width before it is cut: a 420px ceiling cut it at half a desktop chat
     (owner, 2026-11-30). */
  .activity-dock.asking { width: fit-content; max-width: calc(100% - 2 * var(--pi-chat-gutter)); }
  .activity-dock.opening { width: fit-content; max-width: calc(100% - 2 * var(--pi-chat-gutter)); color: var(--pi-muted); }
  /* Idle turn, live children: readable as "waiting on something", not as the
     assistant working. */
  /* The named work has no drawer page to open: the pill states it and stays a
     state line - no pointer affordance, because a control that looks
     actionable and is inert is worse than a sentence. */
  .activity-dock.busy { width: fit-content; max-width: calc(100% - 2 * var(--pi-chat-gutter)); border-color: var(--pi-purple-border); color: var(--pi-purple); padding: var(--pi-space-2) var(--pi-space-5); font: inherit; font-size: var(--pi-text-xs); }
  .activity-dock { transition: color var(--pi-motion-base) var(--pi-ease), background-color var(--pi-motion-base) var(--pi-ease), border-color var(--pi-motion-base) var(--pi-ease); }
  .activity-dock.busy .dot { background: currentColor; opacity: 1; animation: pulse 1s ease-in-out infinite; }
  .activity-elapsed { flex: 0 0 auto; margin-left: auto; color: inherit; font-size: var(--pi-text-2xs); font-variant-numeric: tabular-nums; opacity: .85; }
  /* A turn that has run for ten minutes without finishing is worth a second
     look; the reader has no other way to tell it from one that just started. */
  .activity-dock.long-running { border-color: var(--pi-warning-border); color: var(--pi-warning); }
  .activity-dock.working { border-color: var(--pi-success-border); color: var(--pi-success); background: var(--pi-success-bg-overlay); }
  .activity-dock.sending { border-color: var(--pi-warning-border); color: var(--pi-warning); background: var(--pi-warning-surface); }
  .activity-dock.asking { border-color: var(--pi-warning-border); color: var(--pi-warning); background: var(--pi-warning-surface); }
  .activity-dock.error { border-color: var(--pi-danger); color: var(--pi-danger); background: color-mix(in srgb, var(--pi-danger) 12%, transparent); }
  .activity-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .activity-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A state mark carries meaning: it is drawn at full strength and the state's
     own colour says which state it is. An opacity layer put idle, asking and
     error under the 3:1 non-text floor while working and background were not. */
  .dot { width: var(--pi-dot-md); height: var(--pi-dot-md); border-radius: 50%; background: currentColor; flex: 0 0 auto; }
  .activity-dock.working .dot { animation: pulse 1s ease-in-out infinite; opacity: 1; }
  .activity-dock .state-dot { background: currentColor; }
  .activity-dock.working .state-dot { opacity: 1; }
  /* One column, shared by the transcript, the composer and the status dock.
     A wide screen is bought to be used, so the column takes the width it is
     given and keeps only a gutter at each edge. Everything that belongs to
     the conversation measures from this one value, so the three surfaces line
     up on a single left edge at every window size. */
  .chat > * { margin-inline: auto; }
  /* overflow: clip, not hidden: clip does not create a scroll container, so
     the sticky header keeps sticking to the transcript scroller. The card is
     the only owner of its corner geometry - a child that replicates the curve
     (the five reports of broken corners) is wrong at some device pixel ratio
     no matter which radius it picks, because two rasterizations of "the same"
     arc need not agree. The parent clips; children paint square. */
  .msg { max-width: var(--pi-chat-measure); min-width: 0; box-sizing: border-box; margin: 0 auto var(--pi-row-rhythm); padding: var(--pi-row-gutter); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface-card); overflow: hidden; overflow: clip; }
  /* The phone was already right: its rows sit on their own insets, so the aligning
     inset is a desktop-only addition rather than a loosening of the phone. */
  @media (max-width: 640px) { .chat { --pi-row-gutter: var(--pi-space-5); --pi-row-inset: var(--pi-space-5); --pi-row-rhythm: var(--pi-space-5); } }
  .msg.assistant, .msg.tool-image-output { border-color: var(--pi-msg-assistant-border); background: var(--pi-msg-assistant-bg); }
  .custom-card { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); padding: var(--pi-space-5); background: var(--pi-surface); overflow: hidden; overflow: clip; display: grid; gap: var(--pi-space-3); }
  .custom-type { color: var(--pi-muted); font-family: var(--pi-font-mono); font-size: var(--pi-text-xs); }
  .custom-waiting, .part > small, .skill-read small { color: var(--pi-muted); font-size: var(--pi-text-2xs); }
  .custom-drawn pre { margin: 0; overflow-x: auto; color: var(--pi-text); font: var(--pi-text-xs) var(--pi-font-mono); line-height: 1.45; white-space: pre; }
  .msg.user { border-color: var(--pi-msg-user-border); background: var(--pi-msg-user-bg); }
  .msg.tool { border-color: var(--pi-warning-border); background: var(--pi-warning-surface); color: var(--pi-warning); }
  .msg.tool-execution-shell, .msg.ask-user-record-shell { padding: 0; border: 0; background: transparent; color: var(--pi-text); }
  /* An extension's notify (extensionNotices.ts): a line, not a card, as pi's terminal draws it.
     Three lines at most until tapped, since a phone has no hover title. The row keeps the
     conversation's measure, rhythm and inset (the bare row group above), and the cards' 1px border as a
     transparent one, so its text starts where theirs does; the line pads nothing itself. */
  .msg-notice { max-width: var(--pi-chat-measure); min-width: 0; box-sizing: border-box; margin: 0 auto var(--pi-row-rhythm); border-inline: 1px solid transparent; }
  .extension-notice { box-sizing: border-box; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; width: 100%; min-height: var(--pi-control-height-compact, 24px); margin: 0; padding: 0; color: var(--pi-muted); font-size: var(--pi-text-xs); line-height: 1.45; text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .extension-notice a { color: var(--pi-accent); text-decoration: underline; text-underline-offset: 2px; }
  .notice-toggle { box-sizing: border-box; margin: 0; padding: 0; border: 0; background: none; color: var(--pi-accent); font: inherit; font-size: var(--pi-text-xs); line-height: 1.45; cursor: pointer; }
  @media (pointer: coarse) { .notice-toggle { display: flex; align-items: center; min-width: var(--pi-control-height-touch, 44px); min-height: var(--pi-control-height-touch, 44px); } }
  .extension-notice.expanded { display: block; -webkit-line-clamp: unset; }
  .extension-notice.warning { color: var(--pi-warning); }
  .extension-notice.error { color: var(--pi-danger); }
  /* An extension's working mark (setWorkingIndicator): a fixed slot, so a long frame cannot push the words out. */
  .working-mark { flex: 0 0 auto; max-width: 8ch; overflow: hidden; white-space: pre; }
  /* A system line reports whatever the runtime has to say - a background task
     that finished with exit 0 as often as a failure - so it is not coloured as
     a fault. A genuine error arrives as an error line and keeps the red. */
  .msg.system { border-color: var(--pi-msg-system-border); background: var(--pi-msg-system-bg); color: var(--pi-text-secondary); }
  .msg.system > .msg-header { background: var(--pi-msg-system-header-bg); box-shadow: none; }
  .msg.system > .msg-header .label { color: var(--pi-text-secondary); }
  .msg.bash { border-color: var(--pi-success); background: var(--pi-success-bg); }
  .msg.skill { border-color: var(--pi-purple-border); background: var(--pi-purple-surface); }
  /* Its own summary carries the inset, so the row itself must not double it - but the
     summary's inset is the same gutter, or this row's text sat 12px left of every
     other row on the screen. */
  .msg.event-group { padding: 0; border-color: var(--pi-border); background: var(--pi-bg); color: var(--pi-muted); }
  .msg.event-group.live { border-color: var(--pi-success-border); background: var(--pi-success-bg); }
  .msg.event-group > summary { position: sticky; top: var(--pi-chat-sticky-top); z-index: 5; display: flex; align-items: center; gap: var(--pi-space-4); padding-block: var(--pi-space-4); border-bottom: 1px solid var(--pi-border-muted); background: var(--pi-bg); color: var(--pi-muted); }
  .msg.event-group.live > summary { border-bottom-color: var(--pi-success-border); background: var(--pi-success-bg); color: var(--pi-success); }
  .msg.event-group > summary .label { margin: 0; }
  .group-body { padding: 0 var(--pi-space-6) var(--pi-space-6); }
  .chat-image { display: block; max-width: 100%; max-height: 320px; margin: var(--pi-space-4) 0 0; border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-md); object-fit: contain; cursor: zoom-in; }
  /* A deferred image has no bytes until it scrolls into view, and an image
     with no bytes has no box - which is exactly what keeps it from ever
     scrolling into view. The placeholder box breaks that deadlock and holds
     the transcript's layout while the bytes arrive. */
  .chat-image.deferred { min-width: 120px; min-height: 90px; background: var(--pi-surface); }
  .chat-image-frame { box-sizing: border-box; position: relative; display: flex; width: 120px; height: 90px; margin: var(--pi-space-4) 0 0; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); }
  .part.chat-image-frame { overflow: hidden; }
  .chat-image-frame.loaded { display: contents; }
  .part + .chat-image-frame.loaded > .chat-image { margin-top: var(--pi-space-5); }
  .chat-image-frame:not(.loaded) > .chat-image { position: absolute; inset: 0; width: 100%; height: 100%; min-width: 0; min-height: 0; margin: 0; border: 0; opacity: 0; pointer-events: none; }
  .chat-image-state { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; margin: 0; padding: var(--pi-space-3); border: 0; border-radius: inherit; background: transparent; color: var(--pi-muted); font: inherit; font-size: var(--pi-text-xs); line-height: 1.35; text-align: center; overflow-wrap: anywhere; }
  .chat-image-state[aria-disabled="false"] { cursor: pointer; }
  .chat-image-state:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent, var(--pi-success-border)); outline-offset: var(--pi-focus-ring-offset-inset); }
  .chat-image:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent, var(--pi-success-border)); outline-offset: var(--pi-focus-ring-offset); }
  dialog.image-zoom { box-sizing: border-box; position: fixed; ${visibleViewportDialogBox} margin: auto; width: fit-content; height: fit-content; padding: 0; border: none; background: transparent; overflow: visible; }
  dialog.image-zoom[open] { display: flex; }
  dialog.image-zoom::backdrop { background: rgba(0, 0, 0, 0.8); }
  /* Pinch owns the gesture: without this the browser scrolls and page-zooms
     under the fingers. */
  dialog.image-zoom { touch-action: none; }
  .image-zoom-full { will-change: transform; }
  .image-zoom-full { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; border-radius: var(--pi-radius-md); object-fit: contain; cursor: zoom-out; }
  /* A child's conversation, over the parent's. It borrows the output viewer's
     frame because it is the same kind of thing - something opened from an
     activity row - but its body is a message list rather than a log. */
  .group-msg { max-width: 100%; min-width: 0; box-sizing: border-box; padding-block: var(--pi-space-5); border-top: 1px solid var(--pi-border-muted); color: var(--pi-text); overflow: visible; }
  .group-msg.tool { color: var(--pi-warning); }
  .group-msg.tool-execution-shell { color: var(--pi-text); }
  .group-msg.system { color: var(--pi-muted); }
  .group-msg.bash { color: var(--pi-success); }
  .history-boundary { position: relative; z-index: 5; display: grid; gap: var(--pi-space-2); justify-items: center; margin: 0 auto var(--pi-space-7); color: var(--pi-muted); font-size: var(--pi-text-xs); text-align: center; }
  /* One line with one action: the owner read the bordered block as a card in
     its own right, which is more weight than "the queue can be cleared". */
  .queued-strip { display: flex; align-items: center; justify-content: flex-end; gap: var(--pi-space-3); margin: 0 0 var(--pi-space-4); padding: 0; color: var(--pi-warning); font-size: var(--pi-text-xs); border: 0; background: transparent; }
  /* A command bubble is a user bubble in the browser's own record, not
     server history; only its result line and mark tell it apart. */
  .msg.command { font-family: var(--pi-font-mono); }
  .msg.command .command-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .msg.command .command-result { margin: var(--pi-space-3) 0 0; font-family: var(--pi-font-ui); font-size: var(--pi-text-sm); color: var(--pi-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
  .msg.command.failed .command-result { color: var(--pi-danger); }
  .msg.command .command-result.markdown { display: block; white-space: normal; }
  .msg.command .command-result.folded { display: grid; gap: var(--pi-space-2); white-space: normal; }
  .command-fold > summary { display: flex; align-items: center; gap: var(--pi-space-4); min-height: var(--pi-control-height-compact, 24px); color: var(--pi-text); font-weight: var(--pi-weight-semibold); }
  .command-fold > summary .disclosure-icon, .skill-read > summary .disclosure-icon { margin-inline-start: auto; color: var(--pi-muted); }
  @media (pointer: coarse) { .command-fold > summary { min-height: var(--pi-control-height-touch); } }
  .command-fold > formatted-text { display: block; }
  .command-fold-footer { margin: 0; }
  .queued-clear-button { box-sizing: border-box; flex: 0 0 auto; min-height: var(--pi-control-height); border: 1px solid var(--pi-warning-border); border-radius: var(--pi-radius-md); background: transparent; color: var(--pi-warning); padding: var(--pi-space-1) var(--pi-space-3); font: inherit; cursor: pointer; }
  @media (pointer: coarse) {
    /* The drawn control keeps the bar template's height; the thumb gets its
       floor through reach, as the message actions do. */
    .queued-clear-button { position: relative; min-height: var(--pi-control-height-comfort); }
    .queued-clear-button::after { content: ""; position: absolute; inset: calc((var(--pi-control-height-comfort) - var(--pi-control-height-touch, 44px)) / 2) 0; }
  }
  .queued-clear-button:focus { border-color: var(--pi-warning); color: var(--pi-text-bright); }
  @media (hover: hover) { .queued-clear-button:hover { border-color: var(--pi-warning); color: var(--pi-text-bright); } }
  /* Delivery mark: bottom-right of the sender's own bubble, quiet enough to
     ignore while reading and specific enough to answer "did that send?". */
  .delivery-mark { display: flex; align-items: center; justify-content: flex-end; gap: var(--pi-space-3); margin: var(--pi-space-3) calc(-1 * var(--pi-space-1)) calc(-1 * var(--pi-space-2)) 0; color: var(--pi-dim); font: var(--pi-text-2xs) var(--pi-font-ui); line-height: inherit; }
  .delivery-mark .delivery-glyph { display: inline-flex; line-height: 1; }
  .message-note { margin: var(--pi-space-2) 0 0; color: var(--pi-muted); font: var(--pi-text-2xs) var(--pi-font-ui); text-align: right; }
  .message-note.rowless { margin: var(--pi-space-2) var(--pi-space-4); }
  .delivery-mark.pending, .delivery-mark.received { color: var(--pi-text-secondary); }
  .delivery-mark.pending .delivery-glyph { animation: pulse 1.4s ease-in-out infinite; }
  .delivery-mark.delivered { color: var(--pi-success); }
  .delivery-mark.failed { color: var(--pi-danger); font-weight: var(--pi-weight-semibold); }
  .session-activity { max-width: 100%; min-width: 0; box-sizing: border-box; display: grid; gap: var(--pi-space-2); margin: 0 auto var(--pi-space-7); padding-block: var(--pi-space-6); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); color: var(--pi-text); overflow: hidden; }
  .session-activity.compacting { border-color: var(--pi-purple-border); background: var(--pi-purple-surface); }
  .session-activity strong { color: var(--pi-purple); }
  .session-activity span, .session-activity small { color: var(--pi-muted); }
  .history-boundary small { font-size: inherit; color: var(--pi-muted); }
  /* Centred in the room the transcript is not using, so the words land where
     the reader is already looking rather than clinging to the top edge. */
  .empty-session { display: grid; box-sizing: border-box; justify-items: center; align-content: center; gap: var(--pi-space-5); margin: auto; min-height: 100%; max-width: var(--pi-chat-measure); padding: var(--pi-space-7); color: var(--pi-muted); text-align: center; }
  .empty-session p { margin: 0; }
  .empty-session button { box-sizing: border-box; min-height: var(--pi-control-height-touch); padding: var(--pi-space-3) var(--pi-space-6); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); cursor: pointer; }
  .empty-session.transcript-failed .failure-detail { color: var(--pi-muted); font-size: var(--pi-text-sm); white-space: pre-wrap; overflow-wrap: anywhere; }
  .empty-session button:focus-visible { border-color: var(--pi-accent); }
  @media (hover: hover) { .empty-session button:hover { border-color: var(--pi-accent); } }
  @media (pointer: coarse) { .empty-session button { min-height: var(--pi-control-height-touch); } }
  .msg-header { display: flex; align-items: center; justify-content: space-between; gap: var(--pi-space-5); min-height: 22px; margin-bottom: var(--pi-space-3); }
  /* Square by design: the card's overflow: clip rounds this against the same
     arc the border uses, in one rasterization. Every previous fix had this
     element guess the card's inner curve, and the guess broke at the phone's
     fractional device pixel ratio - five reports of the same corners. */
  .msg > .msg-header { position: sticky; top: calc(var(--pi-chat-sticky-top) + 6px); z-index: 4; margin: calc(-1 * var(--pi-space-6)) calc(-1 * var(--pi-space-6)) var(--pi-space-3); padding: 1px var(--pi-space-4); border-bottom: 1px solid var(--pi-border-muted); background: var(--pi-surface-card); box-shadow: var(--pi-elevation-2); }
  /* Colour marks what is rare, not what is constant (owner). The reader's own
     messages are the landmarks in a transcript, so they keep the accent tint;
     the assistant answers on almost every turn, so its card is the ordinary
     surface and carries no hue at all; system lines keep their own quiet
     colour because they are the exception worth spotting. The user header has no
     rail: it was half of a pair with the assistant's purple rail, and once that went it
     stood alone as a heavy gold stub on the card's corner (owner, 2026-10-09). The
     tint, now the default of --pi-msg-user-header-bg, is the accent border over the hover surface: the accent itself is a dark brown on
     the light side, and mixing it into white gave a grey khaki that read like the
     assistant's card (owner, 2026-10-09). On the dark side this lands within a shade of
     the old accent-over-surface tint (rgb 76,64,45 -> 75,65,45), which the owner keeps. */
  .msg.user > .msg-header { border-bottom-color: var(--pi-border-muted); background: var(--pi-msg-user-header-bg); box-shadow: none; }
  /* The sticky header rides above the card's border while the message scrolls
     under it; without an opaque fill the scrolled text shows through the gap
     (the clipped "…dden." line the owner screenshotted). Same fill as the
     card so the header reads as the card's own top strip. */
  .msg.assistant > .msg-header, .msg.tool-image-output > .msg-header { background: var(--pi-msg-assistant-header-bg); box-shadow: none; }
  /* Inside a group the row is not a card of its own: the header inherits the group's fill
     so it reads as the group's top strip instead of an opaque band in its middle. */
  .msg.event-group .msg-header { background: inherit; box-shadow: none; }
  .msg.assistant > .msg-header .label, .msg.tool-image-output > .msg-header .label { color: var(--pi-text-secondary); }
  /* The role label sits on the selection fill; accent-on-selection measured
     3.93:1, the weakest of the three roles, on the one that says "you". */
  .msg.user > .msg-header .label { color: var(--pi-text); font-weight: var(--pi-weight-semibold); }
  .msg.tool > .msg-header { border-bottom-color: var(--pi-border-muted); background: var(--pi-warning-surface); }
  .msg.bash > .msg-header { border-bottom-color: var(--pi-border-muted); background: var(--pi-success-bg); }
  .msg.skill > .msg-header { border-bottom-color: var(--pi-border-muted); background: var(--pi-purple-surface); }
  .group-msg > .msg-header { position: sticky; top: var(--pi-chat-sticky-top); z-index: 4; margin: calc(-1 * var(--pi-space-5)) 0 var(--pi-space-4); padding: var(--pi-space-4) 0 var(--pi-space-3); border-bottom: 1px solid var(--pi-border-muted); background: var(--pi-bg); }
  /* The last control used to end on the card's inner edge, which reads as
     stuck to the border on a phone where the card is the screen. */
  .msg-header-trailing { min-width: 0; flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: flex-end; gap: var(--pi-space-4); padding-right: var(--pi-space-2); }
  .msg-actions { flex: 0 0 auto; display: inline-flex; gap: var(--pi-space-3); opacity: 0; transition: opacity var(--pi-motion-fast) var(--pi-ease); }  .msg.user .msg-action, .msg.user .msg-meta { color: var(--pi-text-secondary, var(--pi-text)); }
  /* One bordered box per control, every control the same box: the ghost
     glyphs read as stray marks and sat at different heights between the
     role headers (owner). */
  .msg-action { position: relative; display: inline-grid; place-items: center; width: 22px; height: 22px; box-sizing: border-box; border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-sm); background: var(--pi-surface); color: var(--pi-muted); padding: 0; line-height: 1; cursor: pointer; }
  .msg-action .ui-icon { width: 14px; height: 14px; }
  .msg-action-icon { display: inline-grid; place-items: center; width: 14px; height: 14px; overflow: hidden; }
  .msg-action-icon > svg { width: 14px; height: 14px; }
  .msg-action[aria-pressed="true"] { background: var(--pi-selection-bg); color: var(--pi-text); border-color: var(--pi-accent); }
  /* A fingertip is wider than the drawn button, so the reach grows, not the
     icon - but only as far as the gap allows: a symmetric 10px expansion over
     a 6px gap made each button's right edge belong to its neighbour. */
  .msg-action::after { content: ""; position: absolute; inset: calc(-1 * var(--pi-space-5)) calc(-1 * var(--pi-space-1)); }
  /* The row is icons and one text control: the meta button sits at the end of
     the same flex row, so the expansion must clear it too - a symmetric 10px
     bleed put 2px of the info control inside the copy button. */
  /* Touch has no hover: the actions are always visible, which also ends the
     streaming flicker - a hidden-until-focus cluster on a surface that
     re-renders every chunk blinked as focus was lost and restored. */
  @media (pointer: coarse) {
    .msg-header-trailing { gap: var(--pi-space-4); }
    .msg-actions { gap: var(--pi-space-4); opacity: 1; }
    .msg-action::after { inset: calc(-1 * var(--pi-space-3)) calc(-1 * var(--pi-space-1)); }
  }
  .msg-action:focus { color: var(--pi-text); border-color: var(--pi-accent); }
  @media (pointer: coarse) { .msg-action:active, .activity-dock button:active { background: var(--pi-surface-hover); } }
  @media (hover: hover) { .msg-action:hover { color: var(--pi-text); border-color: var(--pi-accent); } }
  .msg:focus-within > .msg-header .msg-actions, .group-msg:focus-within > .msg-header .msg-actions { opacity: 1; }
  @media (hover: hover) { .msg:hover > .msg-header .msg-actions, .group-msg:hover > .msg-header .msg-actions { opacity: 1; } }
  .msg-actions:has(.msg-action[data-action="retry"]), .msg-actions:has(.msg-action[data-action="discard"]) { opacity: 1; }
  .msg.user .msg-action[data-action="retry"] { color: var(--pi-accent); border-color: var(--pi-accent); }
  .label { display: block; color: var(--pi-muted); font: var(--pi-text-xs) var(--pi-font-mono); line-height: inherit; }
  .msg-header .label { margin: 0; }
  /* Quiet, but never below the non-text contrast floor: .28 measured 1.37:1
     at rest, and the round-four remedy had only reached the coarse branch. */
  .msg-meta { min-width: 0; border: 0; background: transparent; color: var(--pi-muted); padding: 0; font: var(--pi-text-2xs) var(--pi-font-ui); line-height: inherit; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: opacity var(--pi-motion-fast) var(--pi-ease); cursor: pointer; user-select: text; -webkit-user-select: text; }
  .msg:focus-within > .msg-header .msg-meta, .group-msg:focus-within > .msg-header .msg-meta, .msg-meta:focus, .msg-meta.expanded { opacity: 1; }
  @media (hover: hover) { .msg:hover > .msg-header .msg-meta, .group-msg:hover > .msg-header .msg-meta { opacity: 1; } }
  .msg-meta.expanded { flex: 1 1 auto; max-width: 100%; white-space: normal; overflow: visible; overflow-wrap: anywhere; text-overflow: clip; }
  .msg-meta:focus-visible { outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset); border-radius: var(--pi-radius-xs); }
  @media (hover: none) {
    .msg-actions { opacity: 1; }
    .msg-meta { opacity: 1; color: var(--pi-muted); max-width: var(--pi-space-9); }
    /* The same box its siblings wear: a borderless glyph beside two bordered
       ones read as a stray mark, and the inherited line-height plus the
       right-aligned text nudged the ink off centre (owner). */
    .msg-meta:not(.expanded) { position: relative; display: inline-grid; box-sizing: border-box; width: 22px; height: 22px; place-items: center; padding: 0; line-height: 0; font-size: 0; text-align: center; text-overflow: clip; border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-sm); background: var(--pi-surface); }
    /* The same reach its siblings get: without it the info control was a 24px
       target beside 44px ones, and a thumb aiming at it landed on copy. */
    .msg-meta:not(.expanded)::after { content: ""; position: absolute; inset: calc(-1 * var(--pi-space-5)) calc(-1 * var(--pi-space-4)); }
    /* Drawn, not typed: the character's ink ran about a third larger than the
       icons it stands beside, and it took whatever font resolved it. */
    .msg-meta::before { content: ""; width: 14px; height: 14px; background: currentColor; -webkit-mask: var(--pi-info-mask) center / contain no-repeat; mask: var(--pi-info-mask) center / contain no-repeat; }
    .msg-meta.expanded { opacity: 1; max-width: 100%; }
    .msg-meta.expanded::before { content: ""; }
  }
  formatted-text.part { display: block; }
  formatted-text.part { text-align: start; unicode-bidi: plaintext; }
  .part { max-width: 100%; min-width: 0; box-sizing: border-box; overflow: visible; }
  .part + .part { margin-top: var(--pi-space-5); }
  .tool-line { color: var(--pi-warning); }
  .summary { color: var(--pi-muted); margin-left: var(--pi-space-3); }
  .part:is(details) { border-top: 1px solid var(--pi-border); padding-top: var(--pi-space-4); }
  .part > formatted-text { display: block; max-width: 100%; min-width: 0; overflow: visible; }
  .skill-invocation, .skill-read { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); padding: var(--pi-space-4) var(--pi-space-5); overflow-wrap: anywhere; }
  .skill-invocation > summary, .skill-read strong { color: var(--pi-purple); }
  .skill-read > summary { display: flex; align-items: center; gap: var(--pi-space-4); min-height: var(--pi-control-height-compact, 24px); }
  .skill-read-call { flex: 1 1 auto; min-width: 0; }
  .skill-read.failed strong { color: var(--pi-danger); }
  @media (pointer: coarse) { .skill-read > summary { min-height: var(--pi-control-height-touch); } }
  .skill-invocation > small, .skill-read small { display: block; margin: var(--pi-space-3) 0 0; color: var(--pi-muted); }
  summary { cursor: pointer; color: var(--pi-muted); }
  /* Thinking is the quietest thing in a turn: it is the model talking to
     itself, and it sat in the same ink as the answer right before a tool card,
     which read as an abrupt second voice. */
  .part.thinking { border-top-color: var(--pi-border-muted); }
  .part.thinking > summary { color: var(--pi-dim); }
  .part.thinking > formatted-text { color: var(--pi-muted); }
  .part.failure-detail > summary { display: flex; align-items: center; min-height: var(--pi-control-height-compact, 24px); }
  @media (pointer: coarse) { .part.failure-detail > summary { min-height: var(--pi-control-height-touch); } }
  .part.failure-detail > pre { color: var(--pi-muted); }
  pre { margin: var(--pi-space-3) 0 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; direction: ltr; text-align: left; unicode-bidi: isolate; }
  .shell-output, .tool-text { color: var(--pi-text); font: var(--pi-text-sm) var(--pi-font-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); line-height: 1.45; direction: ltr; text-align: left; unicode-bidi: isolate; }
  @keyframes pulse { 0%, 100% { transform: scale(.75); opacity: .55; } 50% { transform: scale(1.2); opacity: 1; } }
`;

/** Gap between the activity dock and the control that floats above it. */
const DOCK_CLEARANCE_PX = 8;

const messageTimestampFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

/** Narrow the previous-status slot of a change to the one field queueGrew reads. */
function recordWithQueuedMessages(value: unknown): { queuedMessages?: readonly QueuedSessionMessage[] } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const queued: unknown = Reflect.get(value, "queuedMessages");
  if (!Array.isArray(queued)) return undefined;
  return { queuedMessages: queued };
}



/**
 * Whether two queues are the same list for the reply index. The app hands a fresh `[]` on every
 * render when nothing is queued, so identity alone rebuilt the index on every streamed frame.
 */
function sameQueue(known: readonly unknown[] | undefined, now: readonly unknown[] | undefined): boolean {
  return known === now || ((known?.length ?? 0) === 0 && (now?.length ?? 0) === 0);
}


export type DeliveryGlyph = "pending" | "failed" | "single" | "double";

export interface DeliveryPresentation {
  glyph: DeliveryGlyph;
  text: string;
  label: string;
  tone: "pending" | "received" | "delivered" | "failed";
}

/**
 * How one delivery state reads on a bubble. The glyph carries the state at a
 * glance and the words carry it for anyone who cannot tell one tick from two -
 * both are needed, so neither is decoration.
 */
/**
 * A marker reports an outcome that is not settled yet. Messages read back from
 * the transcript carry no delivery record and showed nothing, while messages
 * sent this session kept a double tick forever, so the same settled message
 * looked one way before a reload and another way after.
 */
export function chatDeliveryMarkerVisible(delivery: MessageDelivery | undefined): boolean {
  return delivery !== undefined && !deliveryTaken(delivery.state);
}

/**
 * The receipt language stays - one tick sent, two ticks read - but the marks
 * are drawn. The double tick used to be two characters squeezed with
 * letter-spacing: -1px, which is a font's opinion pushed around by hand.
 */
function renderDeliveryGlyph(kind: DeliveryGlyph): TemplateResult {
  if (kind === "pending") return renderPendingRingIcon();
  if (kind === "failed") return renderCrossIcon();
  if (kind === "double") return renderDoubleCheckIcon();
  return renderCheckIcon();
}

/**
 * The bubble's words for a delivery now, from the one classifier every surface reads
 * (`deliveryMark`); none when it reads as an ordinary message - delivered, said, or still inside
 * the grace with nothing to say.
 */
export function chatDeliveryPresentation(facts: DeliveryMarkFacts, queuePosition?: number): DeliveryPresentation | undefined {
  const key = deliveryMark(facts);
  if (key === undefined) return undefined;
  const words = deliveryWords(key);
  const place = key === "queued" && queuePosition !== undefined ? ` · ${String(queuePosition)}` : "";
  return { glyph: words.glyph, text: `${words.text}${place}`, label: words.label, tone: words.tone };
}

export type ChatImagePart = Extract<ChatPart, { type: "image" }>;

/** The same address, made distinct from the cached failure when a retry is asked for. */
export function withRetryNonce(url: string, retries: number): string {
  if (retries === 0) return url;
  return `${url}${url.includes("?") ? "&" : "?"}retry=${String(retries)}`;
}

/** Derive the `<img>` source URL and alt text for a rendered image part. */
/**
 * The image source as an app reference: a data URI for inline bytes, or the
 * app-relative fetch path for a deferred image (a tool result's, or one the
 * reader sent). The render site resolves the path once at the browser boundary.
 */
export function chatImagePartSource(part: ChatImagePart, scope?: { session: SessionRef; machineId: string }): { src: string; alt: string; appPath: boolean } {
  if ("data" in part) return { src: `data:${part.mimeType};base64,${part.data}`, alt: "attached image", appPath: false };
  const alt = "toolCallId" in part.ref ? "tool result image" : "attached image";
  if (scope === undefined) return { src: "", alt: `${alt} (session scope missing)`, appPath: false };
  return { src: deferredImagePath(scope.session, part.ref, scope.machineId), alt, appPath: true };
}

/** The message-header label used when a tool message renders as an image output. */
export function chatToolOutputLabel(toolName?: string): string {
  return toolName === undefined || toolName === "" ? "tool output" : `${toolName} output`;
}

/** How a skill file's read stands: `called` until it returns, then what it returned. */
export type SkillReadOutcome = "called" | "loaded" | "failed";

export function skillReadOutcome(result: SkillReadResult | undefined): SkillReadOutcome {
  if (result === undefined) return "called";
  return result.isError ? "failed" : "loaded";
}

/** The row's title. A call that has not returned reads as it always did: the row appears with the call. */
export const SKILL_READ_TITLE: Readonly<Record<SkillReadOutcome, (name: string) => string>> = {
  called: (name) => `Loaded ${name}`,
  loaded: (name) => `Loaded ${name}`,
  failed: (name) => `Could not load ${name}`,
};

/** The CSS class list for an event-group `<details>`, distinguishing the live tail. */
export function chatMessageGroupClassName(defaultOpen: boolean): string {
  return defaultOpen ? "msg event-group live" : "msg event-group";
}

/** The disclosure summary label for an event group, distinguishing the live tail. */
export function chatMessageGroupLabel(defaultOpen: boolean): string {
  return defaultOpen ? "live events" : "events";
}

/**
 * A message's time is when the agent got it (docs/design/message-states.md, "Time"): one still on
 * its way or queued shows no clock, and the committed copy carries the handoff time.
 */
export function chatMessageMetadataLabel(message: ChatLine): string {
  const delivery = message.meta?.delivery;
  const timestamp = delivery !== undefined && !deliveryTaken(delivery.state) ? undefined : message.meta?.timestamp;
  const time = timestamp === undefined ? undefined : formatMessageTimestamp(timestamp);
  const model = chatMessageModelLabel(message);
  const parts = [time, model, message.meta?.thinkingLevel].filter((part): part is string => part !== undefined && part !== "");
  return parts.join(" · ");
}

/** A message a plugin's composer control sent, by the name it declares here, or by its id when it is not loaded. */
function sentViaLabel(pluginId: string, name: string | undefined): string {
  return name === undefined ? `Sent by a plugin (${pluginId})` : `Sent with ${name}`;
}

/** Said under a custom row a plugin may draw its own way once it loads (R19: a failed module load is retried). */
function pluginNotLoadedWords(tag: string): string {
  return `A plugin did not load in this tab, so "${tag}" may not be drawn its own way yet. PI WEB will try again; reloading the page tries now.`;
}

function formatMessageTimestamp(timestamp: string): string | undefined {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return undefined;
  return messageTimestampFormatter.format(date);
}

function chatMessageModelLabel(message: ChatLine): string | undefined {
  const model = message.meta?.model;
  if (model === undefined) return undefined;
  const id = model.responseId ?? model.id;
  if (id === undefined || id === "") return model.provider;
  return model.provider !== undefined && model.provider !== "" ? `${model.provider}/${id}` : id;
}

const NON_FIELD_INPUT_TYPES: ReadonlySet<string> = new Set(["button", "submit", "reset", "image", "hidden"]);

/** A control the reader edits or chooses in: a text field, a choice, a picker; not a button, link or summary. */
function isFormField(element: HTMLElement): boolean {
  if (element.isContentEditable || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  return element instanceof HTMLInputElement && !NON_FIELD_INPUT_TYPES.has(element.type);
}

@customElement("chat-view")
export class ChatView extends LitElement {
  @property({ attribute: false }) messages: ChatLine[] = [];
  @property() sessionId = "";
  @property({ type: Number }) messageStart = 0;
  @property({ type: Number }) messageEnd = 0;
  @property({ type: Number }) messageTotal = 0;
  @property({ type: Boolean }) hasMore = false;
  /** True when the in-memory span is trimmed at the bottom: the tail lives beyond it. */
  @property({ type: Boolean }) hasNewer = false;
  /** One newer fetch in flight; cleared when the loaded range moves. */
  @state() private newerRequested = false;
  /** Notify lines the reader opened past their three-line cut, by the moment each arrived. */
  @state() private expandedNotices: ReadonlySet<string> = new Set();
  /** Notice lines the three-line clamp cuts, measured after each render; only they offer Show all. */
  @state() private clampedNotices: ReadonlySet<string> = new Set();
  @property({ type: Number }) newerCount = 0;
  /** A page read is on its way, at either end (one at a time, `pageReadEnd`). */
  @property({ type: Boolean }) loadingMore = false;
  /**
   * The page read `loadingMore` reports is the newer one. A newer read in flight
   * is not the earlier page a window with rows above it still wants, and a
   * window with rows below it is not loading them until the reader asks, so the
   * boundaries say "loading" only for the page they are waiting on.
   */
  @property({ type: Boolean }) loadingNewer = false;
  /** True while this session's transcript is being read for the first time. */
  @property({ type: Boolean }) transcriptLoading = false;
  @property({ attribute: false }) transcriptFailed?: string;
  /** Activity notes contributed by plugins; see `ActivityNoteContribution`. */
  @property({ attribute: false }) activityNotes: readonly QualifiedActivityNoteContribution[] = [];
  @property({ attribute: false }) findMessageRenderer?: (tag: string) => QualifiedMessageRendererContribution | undefined;
  /** A plugin failed to load in this tab, so a message nothing draws may be one of its own. */
  @property({ type: Boolean }) pluginsIncomplete = false;
  @property({ attribute: false }) findCodeFenceRenderer?: (language: string) => QualifiedCodeFenceRendererContribution | undefined;
  /** The plugin that draws a tool's rows, by tool name; the host's tool card otherwise. */
  @property({ attribute: false }) findToolRenderer?: (toolName: string) => QualifiedToolRendererContribution | undefined;
  /** The session on screen as a renderer of the plugin named sees it; absent on a host that offers none. */
  @property({ attribute: false }) rendererSession?: (pluginId: string, renderer: object) => PluginPanelSession | undefined;
  /** Plugin buttons drawn beside Copy; see `MessageActionContribution`. */
  @property({ attribute: false }) messageActions: readonly QualifiedMessageActionContribution[] = [];
  /** A plugin button's run threw or rejected: the reader is told. */
  @property({ attribute: false }) onMessageActionFailed?: (title: string, error: unknown) => void;
  /** The name a plugin declares on the selected machine, by its id; undefined when none loaded here. */
  @property({ attribute: false }) pluginName?: (pluginId: string) => string | undefined;
  @property({ type: Boolean }) isSendingPrompt = false;
  /** Set while the page is not known to hold the whole transcript: the dock says so instead of the status. */
  @property({ type: Boolean }) isCompacting = false;
  @property({ type: Number }) pendingMessageCount = 0;
  @property({ attribute: false }) status?: SessionStatus;
  @property({ attribute: false }) activity?: SessionActivity;
  @property({ attribute: false }) cardDraftSessionId = "";
  @property({ attribute: false }) pendingDialogs: PendingExtensionDialog[] = [];
  /** The browser's own receipts for commands it issued in this session. */
  @property({ attribute: false }) commandLedger: CommandLedgerEntry[] = [];
  /** Notes about this session's messages (messageNotes.ts): under the message, or after the waiting messages when its row is gone. */
  @property({ attribute: false }) messageNotes: readonly MessageNote[] = [];
  @property({ attribute: false }) onAnswerDialog?: ExtensionDialogAnswerCallback;
  @property({ attribute: false }) onCancelDialog?: ExtensionDialogCancelCallback;
  @property({ attribute: false }) onDialogKey?: ExtensionDialogKeyCallback;
  @property({ attribute: false }) onDialogLine?: ExtensionDialogLineCallback;
  @property({ attribute: false }) onDialogWidth?: ExtensionDialogWidthCallback;
  /**
   * Put a sent prompt back in the composer, images included. Offered on user
   * messages because a turn that fails after delivery leaves the transcript as
   * the only remaining copy of what was sent.
   */
  @property({ attribute: false }) onResendMessage?: (prompt: SentPrompt) => void | Promise<void>;
  @property({ attribute: false }) onClearServerQueue?: (queued: QueuedSessionMessage[]) => void | Promise<void>;
  /** Whether a queued command is one this page sent for a plugin, which is not the reader's message. */
  @property({ attribute: false }) isPluginCommand: (commandClientMessageId: string | undefined) => boolean = () => false;
  /**
   * Take one message that has not reached the agent back - on its way or queued, from this device
   * or another; its words come back to the composer once the machine confirms.
   */
  @property({ attribute: false }) onTakeBack?: (clientMessageId: string, queued: QueuedSessionMessage | undefined) => void;
  @property({ attribute: false }) onLoadMore?: () => void;
  /** Reads the page after the window when the span is trimmed at the bottom: the window grows forward, never replaced. */
  @property({ attribute: false }) onLoadNewer?: () => void;
  /** The reader asked for the live tail itself: the newest page replaces the window, or extends it when the two touch. Without it the jump control and the back-to-newest key do nothing. */
  @property({ attribute: false }) onJumpToNewest?: () => void;
  /** Puts the cursor in the composer, for the empty session's way forward. */
  @property({ attribute: false }) onFocusComposer?: () => void;
  /** Where a session not yet started will start, said in its empty state; undefined once it has started. */
  @property({ attribute: false }) startsIn: { readonly project: string; readonly machine: string } | undefined;
  /** Seams a message renderer may act through; see `MessageRendererViewModel`. */
  @property({ attribute: false }) onInsertIntoComposer?: (text: string) => void;
  @property({ attribute: false }) onSendMessage?: (text: string) => void | Promise<void>;
  /** The reader selected transcript text and asked to continue from it. */
  @property({ attribute: false }) onQuoteSelection?: (quoted: string) => void;
  @query(".chat") private chat?: HTMLDivElement;
  @query("dialog.image-zoom") private imageZoomDialog?: HTMLDialogElement;
  @state() private pinnedToBottom = true;
  /** True while a touch gesture is moving the scroller; see onTouchStart. */
  private userScrollInFlight = false;
  private readonly followGate = new ScrollFollowGate();
  /** Whether the newest message is far enough away to be worth a button. */
  @state() private jumpToBottomVisible = false;
  @state() private zoomedImage: { src: string; alt: string } | undefined = undefined;
  @state() private zoomTransform: ZoomTransform = IDENTITY_ZOOM;
  @state() private expandedMetaKey: string | undefined;
  @state() private copiedMessageKey: string | undefined;
  @property() machineId = "local";
  @property() sessionCwd?: string;
  @property({ attribute: false }) deferredImageUrl?: (ref: DeferredImageRef) => string | undefined;
  /** When this browser first saw the current turn working, and a clock to age it. */
  @state() private turnStartedAtMs: number | undefined;
  @state() private turnNowMs = 0;
  private turnClockTimer: number | undefined;
  private deliveryGraceTimer: number | undefined;
  private deliveryGraceDue: number | undefined;
  private imageZoomModalRegistration: RenderedModalRegistration | undefined;
  private readonly disclosures = new ChatDisclosureController();
  private readonly scrollController = new ChatScrollController();
  private suppressScrollSave = false;
  private suppressLoadMoreRequests = false;
  private loadMoreCheckFrame: number | undefined;
  private scrollToBottomFrame: number | undefined;
  private catchUpFollowTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The cards the waiting row last drew, kept so a card that closes under a
   * standing finger keeps its place (`waitingSlotHold`). Cleared when the slot
   * empties or the session changes: it belongs to this session only.
   */
  private drawnWaiting: ShownWaiting | undefined;
  private drawnWaitingClearTimer: ReturnType<typeof setTimeout> | undefined;
  private groupedMessagesInput?: ChatLine[];
  private groupedMessagesStart = 0;
  private groupedMessagesCache: ChatGroup[] = [];
  private unpagedStart: number | undefined;
  /** The row of the reply still being written, found by the render under way before any row is drawn. */
  private replyBeingWritten: ChatLine | undefined;
  private readonly messageMetaCache = new WeakMap<ChatLine, string>();
  private readonly messageCopyTextCache = new WeakMap<ChatLine, string>();
  private lastScrollTop = 0;
  private lastClientHeight = 0;
  /**
   * The scroller is on screen but has no box: the view is switched away from (navigation, a phone's
   * back stack) or the window is minimised. A zero height reads as "the viewport is not filled" and
   * pulls an earlier page, so while hidden the viewport asks for nothing and the place is kept for
   * the return (owner, 2026-11-23: switching pages must not reload the transcript).
   */
  private viewportHidden = false;
  /** Where the reader was when the box went, and in which session: a place is only ever put back into its own. */
  private hiddenPlace: { readonly sessionId: string; readonly scrollTop: number; readonly pinned: boolean } | undefined;
  private touchStartY: number | undefined;
  private pendingScrollRestoreSessionId: string | undefined;
  private pendingScrollRestorePosition: ChatAnchorScrollPosition | undefined;
  private restoreScrollFrame: number | undefined;
  private prependRestoreToken = 0;
  /**
   * Where the running prepend settle last left the scroll. A compensation of ours (`holdThePlace`:
   * an image that loaded above the reader, the reading anchor) moves it too, or the settle took that
   * move for the reader's scroll and applied the compensation a second time: 230-747 px with the
   * reader still, on a session with images (2026-10-27).
   */
  private prependSettleWritten: number | undefined;
  @state() private loadMoreRequested = false;
  /**
   * The keyboard opening, the composer growing, the window turning: the scroller gets shorter and
   * the bottom moves out from under a follower. This is a layout fact, not content moving, so it
   * lands at once instead of through the frame a scroll takes and instead of the press grace that
   * protects a finger from the ground shifting - a reader who just tapped the composer still wants
   * the last message above the keys. Left to the frame, the follow gate dropped it while the
   * pointer was still down and the transcript stayed hundreds of pixels short of the bottom, which
   * then read as near-the-bottom and pulled a newer page in on the next keystroke (owner,
   * 2026-11-23).
   */
  private readonly onViewportResize = () => {
    const chat = this.chat;
    if (chat === undefined) return;
    if (this.followBoxVisibility(chat)) return;
    if (!this.shouldHoldBottom()) {
      this.syncScrollMetrics();
      return;
    }
    this.snapBottomNow(chat);
  };

  /**
   * A scroller that lost its box is hidden, not short: remember where it was and keep the viewport
   * quiet until it has a box again, then put the reader back (a follower back at the bottom, a
   * reader on their place). Answers whether the caller should stand down for this change.
   *
   * Hidden lasts until the box is back, however long that takes: a reader may sit on another view
   * for minutes, and waking early wrote a place into an element with no box and let the viewport
   * ask for pages again (review, 2026-11-24). A view that leaves the document forgets it instead
   * (`disconnectedCallback`).
   */
  private followBoxVisibility(chat: HTMLElement): boolean {
    const hasBox = chat.clientHeight > 0;
    if (hasBox === !this.viewportHidden) return false;
    if (!hasBox) {
      this.viewportHidden = true;
      this.hiddenPlace = { sessionId: this.sessionId, scrollTop: this.lastScrollTop, pinned: this.pinnedToBottom };
      return true;
    }
    this.revealViewport(chat);
    return true;
  }

  /**
   * The box is back. A place taken in another session is dropped and that session's own landing is
   * run again: the one it tried while hidden could not measure anything and was skipped. Whatever
   * arrived meanwhile is then looked at again: a page that landed hidden had its arrival swallowed,
   * and without this the viewport sat idle with history left to load.
   */
  private revealViewport(chat: HTMLElement): void {
    this.viewportHidden = false;
    const place = this.hiddenPlace;
    this.hiddenPlace = undefined;
    if (place?.sessionId !== this.sessionId) {
      this.restoreScrollPosition();
      return;
    }
    if (place.pinned) this.snapBottomNow(chat);
    else {
      chat.scrollTop = place.scrollTop;
      this.syncScrollMetrics();
    }
    this.continuePendingScrollRestore();
    if (!this.suppressLoadMoreRequests) this.requestPages("layout");
  }

  /**
   * Whether a height change should put the reader back on the bottom. The question is where they
   * are, not whether the follow is on: in a window that still has newer rows the follow is off by
   * design, and keying on it left exactly that window with no hold at all (review of this change,
   * 2026-11-23). A finger that is dragging keeps its own position.
   */
  private shouldHoldBottom(): boolean {
    if (this.userScrollInFlight) return false;
    if (this.pinnedToBottom) return true;
    const chat = this.chat;
    if (chat === undefined || !this.hasNewer) return false;
    const wasAtTheEnd = isNearScrollBottom({ scrollHeight: chat.scrollHeight, scrollTop: chat.scrollTop, clientHeight: this.lastClientHeight || chat.clientHeight });
    return wasAtTheEnd;
  }
  /**
   * A picture that finishes loading takes up room it was not taking before.
   *
   * At the bottom that just means following it down. Anywhere else it matters
   * which side of the reader it landed on: attachments are lazy, so scrolling
   * back through a session decodes them as they appear, and one completing
   * above the reader carries what they were reading downwards. The scroller
   * sets overflow-anchor: none, so the browser will not hold their place, and
   * the render-time gate never sees this because a load is not a render.
   *
   * The correction is the height the document gained, not a re-measurement:
   * by the time a load is reported the shift has already happened.
   */
  /**
   * A deferred image is a network fetch, and a fetch can fail: the daemon
   * restarted mid-scroll, the PWA opened offline, cleanup archived the
   * session. An <img> never re-requests after an error, so a failed image
   * keeps its box and retries on a backoff (`deferredImageLoad`); each retry
   * re-addresses the same block with a nonce the immutable cache cannot
   * answer from. The <img> is lazy, which defers only its first fetch:
   * Chromium fetches a changed src at once even far off-screen (measured
   * 5764 px away), so an off-screen image runs its backoff for real.
   */
  @state() private deferredImageAttempts = new Map<string, DeferredImageAttempt>();
  private readonly imageRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The page knows the machine's live link is down, so a failed image waits for it instead of retrying. */
  @property({ type: Boolean }) machineSocketConnecting = false;
  /** A transcript selection, anchored near its end; undefined while collapsed. */
  private quoteChip: { quoted: string; top: number; left: number } | undefined;
  /**
   * Until when a movement of the transcript is the reader's: a mouse or pen press holds it open until
   * released; each move of a touch, a scroll key, and focus that moved the transcript up open it briefly.
   */
  private readerInputUntil = 0;
  /** True for the task in which the window regains focus, whose `focusin` on the parked control is not the reader's. */
  private windowRefocusing = false;

  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (!isScrollKey(event)) return;
    this.readerInputUntil = Math.max(this.readerInputUntil, Date.now() + READER_INPUT_WINDOW_MS);
    if (event.defaultPrevented || event.shiftKey || !this.hasNewer || this.drawnWaiting === undefined || this.viewportHidden) return;
    const chat = this.chat;
    const path = event.composedPath();
    if (!chat || !this.isAtBottom() || !keyReachesScroller(path, chat)) return;
    if (event.key === "End") this.jumpToNewest();
    else if (event.key === "PageDown" || event.key === "ArrowDown") this.askPastEnd(chat, 1);
  };

  /**
   * A press released outside the transcript (a selection drag let go over the composer), or never
   * released where the page could see it (a context menu taking the release, the window losing
   * focus), still ends: left open, every later move of the layout read as the reader's and a burst
   * of rows ended the follow again (review of the follow fix).
   */
  private readonly onDocumentPointerEnd = (): void => {
    if (this.readerInputUntil === Number.POSITIVE_INFINITY) this.releasePointer();
  };

  /**
   * The browser focuses the control focus was parked on again when the window regains focus; that
   * `focusin` is no move of the reader's, and it lands as the reconnect's catch-up rows do.
   */
  private readonly onWindowFocus = (): void => {
    this.windowRefocusing = true;
    setTimeout(() => { this.windowRefocusing = false; }, 0);
  };

  /**
   * The browser scrolls a focused row into view before `focusin` fires, so focus that moved the
   * transcript up, above where the view last saw or put it, is the reader moving up (Shift+Tab, a
   * screen reader that moves focus): it ends a follow rather than being pulled back (review of the
   * follow fix; on the 8505 preview the row was already 315 px into view when `focusin` ran, so a
   * test of the row's place never matched). Focus that lands in view or moves the transcript down
   * opens nothing; neither does the browser focusing the parked control again when the window
   * regains focus, nor an image taking focus from its loading control (`keepFocusInImageFrame`
   * focuses without scrolling, since an image load never moves the reader).
   */
  private noteReaderFocus(): void {
    const chat = this.chat;
    if (!chat || this.windowRefocusing || chat.scrollTop >= this.lastScrollTop) return;
    this.readerInputUntil = Math.max(this.readerInputUntil, Date.now() + READER_INPUT_WINDOW_MS);
  }

  private readonly onDocumentSelectionChange = (): void => {
    queueMicrotask(() => { this.readSelectionForQuote(); });
  };

  private readSelectionForQuote(): void {
    const selection = document.getSelection();
    const chat = this.chat;
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0 || chat === undefined || selection.anchorNode === null || !composedContains(chat, selection.anchorNode)) {
      if (this.quoteChip !== undefined) { this.quoteChip = undefined; this.requestUpdate(); }
      return;
    }
    const text = selection.toString();
    if (text.trim() === "") {
      if (this.quoteChip !== undefined) { this.quoteChip = undefined; this.requestUpdate(); }
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const box = fixedContainingBox(this.renderRoot);
    this.quoteChip = { quoted: quotedPrompt(text), top: Math.min(Math.round(rect.bottom - box.top) + 8, box.height - 60), left: Math.max(8, Math.round(rect.left - box.left)) };
    this.requestUpdate();
  };
  private stepDeferredImage(key: string, step: (attempt: DeferredImageAttempt) => DeferredImageAttempt): void {
    this.clearImageRetryTimer(key);
    const focusedFrame = this.focusedImageFrame();
    const next = new Map(this.deferredImageAttempts);
    next.set(key, step(this.deferredImageAttempts.get(key) ?? FIRST_IMAGE_ATTEMPT));
    this.deferredImageAttempts = next;
    if (focusedFrame !== undefined) void this.updateComplete.then(() => { this.keepFocusInImageFrame(focusedFrame); });
  }

  /** The image box holding keyboard focus, if any: its control is replaced by the picture when it loads. */
  private focusedImageFrame(): Element | undefined {
    return this.shadowRoot?.activeElement?.closest(".chat-image-frame") ?? undefined;
  }

  /** Focus that was inside an image box stays there: when the picture replaces the state control, the picture takes it. */
  private keepFocusInImageFrame(frame: Element): void {
    const active = this.shadowRoot?.activeElement ?? null;
    if (!frame.isConnected || (active !== null && frame.contains(active))) return;
    const target = frame.querySelector("button.chat-image-state, img[tabindex='0']");
    if (target instanceof HTMLElement) target.focus({ preventScroll: true });
  }

  private clearImageRetryTimer(key: string): void {
    const timer = this.imageRetryTimers.get(key);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.imageRetryTimers.delete(key);
  }

  private forgetDeferredImages(): void {
    for (const timer of this.imageRetryTimers.values()) clearTimeout(timer);
    this.imageRetryTimers.clear();
    if (this.deferredImageAttempts.size > 0) this.deferredImageAttempts = new Map();
  }

  /** Each retrying image of a connected view holds one timer for its next fetch; any other state holds none. */
  private syncImageRetryTimers(): void {
    if (!this.isConnected) return;
    for (const [key, attempt] of this.deferredImageAttempts) {
      const retrying = deferredImageState(attempt, this.machineSocketConnecting) === "retrying";
      if (!retrying) { this.clearImageRetryTimer(key); continue; }
      if (this.imageRetryTimers.has(key)) continue;
      this.imageRetryTimers.set(key, setTimeout(() => {
        this.imageRetryTimers.delete(key);
        this.stepDeferredImage(key, imageRetried);
      }, imageRetryDelayMs(attempt)));
    }
  }

  /** The machine's link came back: every image that did not load tries once now (`RETRY_ON_LINK_RETURN`). */
  private retryImagesAfterLinkReturn(): void {
    const next = new Map(this.deferredImageAttempts);
    for (const [key, attempt] of this.deferredImageAttempts) {
      const step = RETRY_ON_LINK_RETURN[deferredImageState(attempt, false)];
      if (step === undefined) continue;
      this.clearImageRetryTimer(key);
      next.set(key, step(attempt));
    }
    this.deferredImageAttempts = next;
  }

  /** A deferred image becomes visible only by the render after its load, so its growth is measured across that render. */
  private onDeferredImageLoad(key: string, event: Event): void {
    const heightBefore = this.chat?.scrollHeight;
    this.stepDeferredImage(key, imageFetchLoaded);
    void this.updateComplete.then(() => { this.correctForImageGrowth(event.target, heightBefore); });
  }

  private readonly onImageLoad = (event: Event): void => {
    this.correctForImageGrowth(event.target, this.lastScrollHeight);
  };

  private correctForImageGrowth(target: EventTarget | null, previousHeight: number | undefined): void {
    if (this.pinnedToBottom) { this.scrollToBottom(); return; }
    const chat = this.chat;
    if (chat) this.lastScrollHeight = chat.scrollHeight;
    if (!chat || !(target instanceof Element)) return;
    const outcome = imageLoadScrollCorrection({
      pinnedToBottom: false,
      userScrolling: this.userScrollInFlight,
      imageEndsAboveViewport: target.getBoundingClientRect().bottom <= chat.getBoundingClientRect().top,
      heightGained: previousHeight === undefined ? 0 : chat.scrollHeight - previousHeight,
    });
    if (outcome.action === "compensate") this.holdThePlace(chat, outcome.pixels);
  }

  /** The scroller's height as of the last render, so a lazy image can report
   *  how much it grew the document rather than have it re-measured after. */
  /** The scroller's height as of the last completed render.
   *
   *  One writer only, in updated(): a second writer earlier in the same cycle
   *  recorded the new height before growth could be noticed, which silently
   *  disabled the bottom hold. A lazy image reads it to report how much it grew
   *  the document since that render. */
  private lastScrollHeight: number | undefined;
  private heightAtLastBottomHold: number | undefined;
  private readonly openImageZoom = (src: string, alt: string): void => {
    this.zoomTransform = IDENTITY_ZOOM;
    this.zoomedImage = { src, alt };
  };
  private readonly closeImageZoom = (): void => {
    this.zoomTransform = IDENTITY_ZOOM;
    this.zoomPointers.clear();
    this.zoomPinch = undefined;
    this.zoomPan = undefined;
    if (this.zoomedImage !== undefined) this.zoomedImage = undefined;
  };

  /**
   * The picture is opened at fit size, so a screenshot's small print is
   * unreadable on a phone; pinch and pan are the gestures that fix it. Both are
   * measured against the dialog's centre, which is where the untransformed
   * picture sits, so the maths does not chase the transform it is producing.
   */
  private readonly zoomPointers = new Map<number, { x: number; y: number }>();
  private zoomPinch: PinchStart | undefined;
  private zoomPan: { from: { x: number; y: number }; transform: ZoomTransform } | undefined;

  private zoomPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const box = this.imageZoomDialog?.getBoundingClientRect();
    const centreX = box === undefined ? 0 : box.left + box.width / 2;
    const centreY = box === undefined ? 0 : box.top + box.height / 2;
    return { x: event.clientX - centreX, y: event.clientY - centreY };
  }

  private pinchPoint(): PinchPoint | undefined {
    const [first, second] = [...this.zoomPointers.values()];
    if (first === undefined || second === undefined) return undefined;
    return {
      distance: Math.hypot(second.x - first.x, second.y - first.y),
      midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    };
  }

  private readonly onImageZoomPointerDown = (event: PointerEvent): void => {
    this.zoomPointers.set(event.pointerId, this.zoomPoint(event));
    if (this.zoomPointers.size >= 2) {
      const pinch = this.pinchPoint();
      this.zoomPinch = pinch === undefined ? undefined : { ...pinch, transform: this.zoomTransform };
      this.zoomPan = undefined;
      return;
    }
    this.zoomPan = { from: this.zoomPoint(event), transform: this.zoomTransform };
  };

  private readonly onImageZoomPointerMove = (event: PointerEvent): void => {
    if (!this.zoomPointers.has(event.pointerId)) return;
    const point = this.zoomPoint(event);
    this.zoomPointers.set(event.pointerId, point);
    if (this.zoomPinch !== undefined && this.zoomPointers.size >= 2) {
      const pinch = this.pinchPoint();
      if (pinch !== undefined) this.zoomTransform = pinchZoom(this.zoomPinch, pinch);
      return;
    }
    const pan = this.zoomPan;
    if (pan === undefined || this.zoomPointers.size !== 1) return;
    this.zoomTransform = panZoom(pan.from, point, pan.transform);
  };

  private readonly onImageZoomPointerUp = (event: PointerEvent): void => {
    this.zoomPointers.delete(event.pointerId);
    if (this.zoomPointers.size < 2) this.zoomPinch = undefined;
    if (this.zoomPointers.size === 0) this.zoomPan = undefined;
  };

  private readonly onImageZoomWheel = (event: WheelEvent): void => {
    if (this.zoomedImage === undefined) return;
    event.preventDefault();
    this.zoomTransform = wheelZoom(this.zoomTransform, Math.exp(-event.deltaY / WHEEL_ZOOM_STEP), this.zoomPoint(event));
  };
  /**
   * A tap anywhere closes the picture, the image included: the owner asked for
   * the corner cross to go, because looking at a photo and tapping it again is
   * the gesture people already have.
   */
  private readonly onImageZoomDialogClick = (): void => {
    this.closeImageZoom();
  };
  private readonly onPageHide = () => {
    this.scrollController.flushScheduledSave();
  };
  private readonly handleClearServerQueue = (): void => {
    void this.onClearServerQueue?.(this.status?.queuedMessages ?? []);
  };
  override connectedCallback(): void {
    super.connectedCallback();
    this.syncImageRetryTimers();
    this.syncDeliveryGraceTimer();
    document.addEventListener("selectionchange", this.onDocumentSelectionChange);
    document.addEventListener("keydown", this.onDocumentKeydown);
    document.addEventListener("pointerup", this.onDocumentPointerEnd);
    document.addEventListener("pointercancel", this.onDocumentPointerEnd);
    window.addEventListener("resize", this.onViewportResize);
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("blur", this.onDocumentPointerEnd);
    window.addEventListener("focus", this.onWindowFocus);
    document.addEventListener("contextmenu", this.onDocumentPointerEnd);
    window.visualViewport?.addEventListener("resize", this.onViewportResize);
    this.observeStreamingContent();
  }

  protected override firstUpdated(): void {
    this.lastClientHeight = this.chat?.clientHeight ?? 0;
  }


  override disconnectedCallback(): void {
    this.windowRefocusing = false;
    this.viewportHidden = false;
    this.hiddenPlace = undefined;
    document.removeEventListener("selectionchange", this.onDocumentSelectionChange);
    document.removeEventListener("keydown", this.onDocumentKeydown);
    document.removeEventListener("pointerup", this.onDocumentPointerEnd);
    document.removeEventListener("pointercancel", this.onDocumentPointerEnd);
    for (const timer of this.imageRetryTimers.values()) clearTimeout(timer);
    this.imageRetryTimers.clear();
    this.stopTurnClock();
    window.clearTimeout(this.deliveryGraceTimer);
    this.deliveryGraceTimer = undefined;
    this.deliveryGraceDue = undefined;
    this.saveScrollPosition();
    this.scrollController.dispose();
    this.dockResizeObserver?.disconnect();
    this.dockResizeObserver = undefined;
    this.observedDock = undefined;
    this.contentResizeObserver?.disconnect();
    this.contentResizeObserver = undefined;
    this.contentRowsWatch?.disconnect();
    this.contentRowsWatch = undefined;
    this.observedContent = undefined;
    this.chatResizeObserver?.disconnect();
    this.chatResizeObserver = undefined;
    this.observedChat = undefined;
    this.releaseImageZoomModal();
    this.cancelPrependRestore();
    if (this.restoreScrollFrame !== undefined) cancelAnimationFrame(this.restoreScrollFrame);
    if (this.loadMoreCheckFrame !== undefined) {
      cancelAnimationFrame(this.loadMoreCheckFrame);
      this.loadMoreCheckFrame = undefined;
    }
    if (this.scrollToBottomFrame !== undefined) cancelAnimationFrame(this.scrollToBottomFrame);
    this.stopWatchingStreamingGrowth();
    if (this.catchUpFollowTimer !== undefined) {
      clearTimeout(this.catchUpFollowTimer);
      this.catchUpFollowTimer = undefined;
    }
    this.clearPageRetryTimer();
    this.pageRetry = releaseHold(this.pageRetry);
    window.removeEventListener("resize", this.onViewportResize);
    window.removeEventListener("pagehide", this.onPageHide);
    window.removeEventListener("blur", this.onDocumentPointerEnd);
    window.removeEventListener("focus", this.onWindowFocus);
    document.removeEventListener("contextmenu", this.onDocumentPointerEnd);
    window.visualViewport?.removeEventListener("resize", this.onViewportResize);
    super.disconnectedCallback();
  }

  private savePreviousSessionScrollPosition(previous: { sessionId: unknown; machineId: unknown; cwd: unknown; endedBeforeNewest: boolean }): void {
    const { sessionId } = previous;
    if (typeof sessionId !== "string" || sessionId === "" || sessionId === this.sessionId) return;
    const machineId = typeof previous.machineId === "string" && previous.machineId !== "" ? previous.machineId : this.machineId;
    this.saveScrollPosition(machineSessionKey(machineId, sessionId), previous.endedBeforeNewest, typeof previous.cwd === "string" ? previous.cwd : undefined);
  }

  /**
   * A session opens with its own pin: following when it was left at the bottom (or nothing was stored),
   * reading when it was left at a spot. The pin carried over from the previous session (or the page's
   * first value) decided whether a spot above the loaded window was fetched or dropped for the bottom.
   */
  private prepareSessionUiState(): void {
    this.lastScrollDirection = "none";
    this.lastMoveDirection = "none";
    this.readerInputUntil = 0;
    this.pinnedToBottom = this.openViewportEvent() !== "anchor";
    this.lastScrollTop = this.chat?.scrollTop ?? 0;
    this.turnStartedAtMs = undefined;
    this.disclosures.syncSession(this.sessionId);
    this.scrollController.clearScheduledSave();
    this.suppressScrollSave = false;
    this.suppressLoadMoreRequests = false;
    this.pendingScrollRestoreSessionId = undefined;
    this.pendingScrollRestorePosition = undefined;
    this.drawnWaiting = undefined;
    this.quoteChip = undefined;
    if (this.drawnWaitingClearTimer !== undefined) {
      clearTimeout(this.drawnWaitingClearTimer);
      this.drawnWaitingClearTimer = undefined;
    }
    this.prependRestoreToken += 1;
    if (this.restoreScrollFrame !== undefined) {
      cancelAnimationFrame(this.restoreScrollFrame);
      this.restoreScrollFrame = undefined;
    }
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("sessionId")) {
      this.savePreviousSessionScrollPosition({
        sessionId: changed.get("sessionId"),
        machineId: changed.get("machineId"),
        cwd: changed.has("sessionCwd") ? changed.get("sessionCwd") : this.sessionCwd,
        endedBeforeNewest: changed.has("hasNewer") ? changed.get("hasNewer") === true : this.hasNewer,
      });
      this.prepareSessionUiState();
    }
    if (changed.has("sessionId") || changed.has("machineId")) {
      this.loadMoreRequested = false;
      this.newerRequested = false;
      this.forgetDeferredImages();
    } else if (changed.get("machineSocketConnecting") === true && !this.machineSocketConnecting) this.retryImagesAfterLinkReturn();
    if ((changed.has("messages") || changed.has("pendingDialogs")) && this.pinnedToBottom) {
      this.pinnedToBottom = followsAfterRowsChange({
        wasFollowing: this.pinnedToBottom,
        heightChanged: this.didChatHeightChange(),
        nearBottom: this.isNearBottom(),
        scrolledUnseen: this.scrolledUnseen(),
        byReader: Date.now() <= this.readerInputUntil,
      });
    }
  }

  protected override update(changed: Map<string, unknown>): void {
    this.drawnWaiting = this.waitingForThisFrame();
    const waiting = this.waitingAnchorForPage(changed);
    const decision = readingAnchorDecision({
      prepending: waiting !== undefined || this.isPrependingMessages(changed),
      pinnedToBottom: this.pinnedToBottom,
    });
    const prependAnchor = decision === "prepend" ? waiting ?? this.capturePrependScrollAnchor() : undefined;
    const readingAnchor = decision === "hold-reading-position" && shouldHoldReadingPosition({
      pinnedToBottom: this.pinnedToBottom,
      contentAboveChanged: this.didContentAboveChange(changed),
      userScrolling: this.userScrollInFlight,
      rowsLeftAbove: this.isTrimmingAbove(changed),
    })
      ? this.captureReadingAnchor()
      : undefined;
    super.update(changed);
    if (prependAnchor !== undefined) this.restorePrependScrollAnchor(prependAnchor);
    if (readingAnchor !== undefined) this.restoreReadingAnchor(readingAnchor);
  }

  private waitingAnchorForPage(changed: Map<string, unknown>): PrependScrollAnchor | undefined {
    if (this.drawnWaiting === undefined || this.pinnedToBottom || !this.chat || changed.has("sessionId") || changed.has("machineId")) return undefined;
    if (this.viewportState.kind !== "awaitingPage" || this.viewportState.resume.kind !== "holding") return undefined;
    if (!changed.has("messageStart") && !changed.has("messageEnd")) return undefined;
    const remaining = new Set(this.drawnWaiting.dialogs.map(({ card }) => card.dialogId));
    return captureWaitingAnchor(this.chat, card => card instanceof ExtensionDialogCard && card.dialog !== undefined && remaining.has(card.dialog.dialogId));
  }

  /** Where the topmost readable row sits, so an update can put it back. */
  private captureReadingAnchor(): { element: Element; offset: number } | undefined {
    const chat = this.chat;
    if (!chat) return undefined;
    const element = this.firstVisibleArticle();
    if (element === undefined) return undefined;
    return { element, offset: element.getBoundingClientRect().top - chat.getBoundingClientRect().top };
  }

  private restoreReadingAnchor(anchor: { element: Element; offset: number }): void {
    const chat = this.chat;
    if (!chat || !anchor.element.isConnected) return;
    const offset = anchor.element.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    this.holdThePlace(chat, readingScrollCorrection(anchor.offset, offset));
  }

  /**
   * Move the transcript to keep the reader on the same row, and say it was ours: every sibling
   * writer resyncs `lastScrollTop`, and these two did not, so their scroll read as the reader's and
   * dropped a failed jump's debt (review bbe5adc9).
   */
  private holdThePlace(chat: HTMLElement, pixels: number): void {
    const before = chat.scrollTop;
    chat.scrollTop += pixels;
    this.lastScrollTop = chat.scrollTop;
    if (this.prependSettleWritten !== undefined) this.prependSettleWritten += chat.scrollTop - before;
  }

  protected override updated(changed: Map<string, unknown>): void {
    this.syncImageRetryTimers();
    this.holdBottomEdge();
    this.watchStreamingGrowth();
    this.observeStreamingContent();
    if (changed.has("loadingMore") && !this.loadingMore) {
      this.loadMoreRequested = false;
      this.newerRequested = false;
      if (!changed.has("sessionId")) this.settlePageRead(changed.has("messages") ? "landed" : "failed");
    }
    const rescued = this.waitRescuedByTheNewest(changed);
    if (rescued !== undefined) {
      this.openPages();
      this.pageArrived(rescued);
    }
    if (changed.has("hasMore") && !this.hasMore) this.loadMoreRequested = false;
    if (changed.has("sessionId")) {
      this.openPages();
      this.restoreScrollPosition();
    } else if (!changed.has("sessionId") && (changed.has("messages") || this.queueGrew(changed.get("status")) || changed.has("pendingDialogs")) && this.pinnedToBottom) this.scrollToBottom();
    if (changed.has("messages") || changed.has("messageStart") || changed.has("hasMore") || changed.has("loadingMore") || changed.has("transcriptLoading") || changed.has("pendingDialogs")) this.continuePendingScrollRestore();
    if (changed.has("messages") || changed.has("hasMore") || changed.has("loadingMore") || changed.has("transcriptLoading")) this.requestPages("layout");
    if (changed.has("messages") || changed.has("messageEnd") || changed.has("hasNewer")) this.newerRequested = false;
    this.observeDock();
    this.observeChatSize();
    const chat = this.chat;
    if (chat !== undefined) this.setJumpToBottomVisible(showsJumpToBottom(chat));
    if (changed.has("status") || changed.has("activity") || changed.has("isSendingPrompt")) this.syncTurnClock();
    if (changed.has("zoomedImage")) this.syncImageZoomDialog();
    this.syncDeliveryGraceTimer();
    this.measureClampedNotices();
  }

  private observedDock: HTMLElement | undefined;
  private dockResizeObserver: ResizeObserver | undefined;
  private observedChat: HTMLDivElement | undefined;
  private chatResizeObserver: ResizeObserver | undefined;

  /**
   * A restore that met a scroller with no height (a chat mounted hidden) waits for it to get one: no
   * render happens then, so only the scroller's own size says the spot can now be found (review
   * 754821b2 row 9: the pending restore was dropped and the session opened wherever it fell).
   */
  private observeChatSize(): void {
    const chat = this.chat ?? undefined;
    if (this.observedChat === chat || typeof ResizeObserver === "undefined") return;
    this.chatResizeObserver?.disconnect();
    this.observedChat = chat;
    this.chatResizeObserver = undefined;
    if (chat === undefined) return;
    this.chatResizeObserver = new ResizeObserver(() => {
      const followed = this.chat;
      if (followed !== undefined && this.followBoxVisibility(followed)) return;
      this.continuePendingScrollRestore();
      if (followed !== undefined && this.shouldHoldBottom()) this.snapBottomNow(followed);
    });
    this.chatResizeObserver.observe(chat);
  }
  /**
   * Where our own follow-scroll is aiming, so the scroll event it causes is not
   * mistaken for the reader moving.
   *
   * A follow lands 240px lower while the answer grows 551px, so the next scroll
   * event sees a reader 311px above the bottom - and the old rule read that as
   * "they are not at the bottom any more" and stopped following for the rest of
   * the answer. The move was ours; only a move the reader made may unpin.
   */
  private followScrollTarget: number | undefined;
  private followScrollTargetAt = 0;
  /**
   * Which way the reader last moved, because the two ends load for different
   * reasons: history answers an upward scroll, the forward end answers a downward
   * one. A predicate that ignored direction fetched history at the bottom, where
   * nothing above had changed - the owner's jitter.
   */
  private lastScrollDirection: "up" | "down" | "none" = "none";
  /** The reader's last movement, kept across the moves that are not one; a render's evaluation inherits it. */
  private lastMoveDirection: "up" | "down" | "none" = "none";
  /**
   * Where the reader is and which page is owed, per the one policy table. Every writer
   * below reports an event and executes the action it answers, so the decision lives in
   * one place instead of being re-derived at each call site.
   */
  private viewportState: ViewportState = { kind: "holding" };
  /** A failed page read holds both ends on the read ladder; a page that lands opens them (D4, review ca45d6ed). */
  private pageRetry: PageRetry = PAGE_RETRY_OPEN;
  private pageRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly viewportExecutors: Record<ViewportAction, () => boolean> = {
    idle: () => true,
    "snap-bottom": () => { this.scrollToBottom(); return true; },
    "load-older": () => this.requestLoadMore(),
    "load-newest-page": () => this.startNewestPage(),
    "load-newer-page": () => this.startNewerPage(),
    "stop-following": () => { this.pinnedToBottom = false; return true; },
  };
  private contentResizeObserver: ResizeObserver | undefined;
  private contentRowsWatch: MutationObserver | undefined;
  private observedContent: HTMLElement | undefined;

  /**
   * Every row, watched so its growth is corrected before the paint.
   *
   * `updated()` holds the bottom for this component's own renders, and the frame
   * loop covers everything else - but only on the next frame, so a big one-shot
   * growth (a tool result filling in, a whole answer landing) paints one frame
   * 988px short of the bottom in the probe's worst case. A ResizeObserver fires
   * after layout and before paint, which is the one hook that can correct it in
   * time. Every row of the transcript is watched, and a row is watched from the
   * moment it is added: re-pointing the watch on a render whose row count and row
   * ids had not changed left a row that replaced another unwatched (rows carry no
   * ids), and each line it grew painted pushed down for a frame (owner report,
   * phone, 2026-12-17: from the second reply of a turn on).
   */
  private observeStreamingContent(): void {
    if (typeof ResizeObserver === "undefined") return;
    const chat = this.chat ?? undefined;
    if (chat === undefined || this.observedContent === chat) return;
    this.observedContent = chat;
    this.contentResizeObserver?.disconnect();
    this.contentRowsWatch?.disconnect();
    this.contentRowsWatch = undefined;
    const resize = new ResizeObserver(() => { this.holdBottomEdge(); });
    for (const row of chat.children) resize.observe(row);
    this.contentResizeObserver = resize;
    if (typeof MutationObserver === "undefined") return;
    this.contentRowsWatch = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) if (node instanceof Element) resize.unobserve(node);
        for (const node of record.addedNodes) if (node instanceof Element) resize.observe(node);
      }
    });
    this.contentRowsWatch.observe(chat, { childList: true });
  }


  /**
   * Assign only on a change.
   *
   * `updated()` runs after every render, and a bare assignment to a @state
   * re-enters the render cycle even when the value is identical - so the clock's
   * one-second tick cost a cascade of renders, and on a sixteen-thousand-message
   * transcript that is the pulse the page was visibly doing.
   */
  private setJumpToBottomVisible(next: boolean): void {
    if (this.jumpToBottomVisible === next) return;
    this.jumpToBottomVisible = next;
  }

  private observeDock(): void {
    const dock = this.renderRoot.querySelector(".activity-dock");
    const dockEl = dock instanceof HTMLElement ? dock : undefined;
    if (this.observedDock === dockEl) return;
    this.dockResizeObserver?.disconnect();
    this.observedDock = dockEl;
    this.dockResizeObserver = undefined;
    if (dockEl === undefined) {
      this.publishDockRoom();
      return;
    }
    if (typeof ResizeObserver === "undefined") return;
    this.dockResizeObserver = new ResizeObserver(() => {
      this.publishDockRoom();
    });
    this.dockResizeObserver.observe(dockEl);
  }

  /**
   * How much of the bottom edge the activity dock has taken.
   *
   * The way back to the newest message sits in that same corner, and the dock
   * is not one height: it is a hugging pill when the turn is quiet, a full row
   * while the assistant works, and taller again on a touch screen. A guessed
   * offset is therefore wrong in most states - the guess this repository made
   * for a different floating control was out by 62px on three buttons. The row
   * is measured instead, and the button is placed above whatever it turns out
   * to be.
   */
  private publishDockRoom(): void {
    const dock = this.renderRoot.querySelector(".activity-dock");
    const room = dock === null ? 0 : Math.ceil(dock.getBoundingClientRect().height) + DOCK_CLEARANCE_PX;
    this.style.setProperty("--pi-chat-dock-room", `${String(room)}px`);
  }


  private syncImageZoomDialog(): void {
    const dialog = this.imageZoomDialog;
    if (dialog === undefined) return;
    if (this.zoomedImage !== undefined) {
      if (this.imageZoomModalRegistration === undefined) {
        const registration = registerRenderedModal({
          element: dialog,
          nativeTopLayer: true,
          focus: () => {
            dialog.focus();
          },
        });
        this.imageZoomModalRegistration = registration;
        try {
          if (!dialog.open) dialog.showModal();
        } catch (error) {
          this.imageZoomModalRegistration = undefined;
          registration.unregister();
          throw error;
        }
      }
      this.imageZoomModalRegistration.focus();
      return;
    }
    if (dialog.open) dialog.close();
    this.releaseImageZoomModal();
  }

  private releaseImageZoomModal(): void {
    const registration = this.imageZoomModalRegistration;
    this.imageZoomModalRegistration = undefined;
    registration?.unregister();
  }

  override render() {
    const split = this.transcriptSplit();
    const previousGroups = this.groupedMessagesCache;
    const groups = this.groupedMessages(split.settled);
    if (previousGroups !== groups) this.unpagedStart = unpagedTailIndex(groups);
    this.replyBeingWritten = this.replyMayGrow() ? replyBeingWrittenRow(groups, split.settled, this.messageStart) : undefined;
    const pendingStart = this.messageStart + this.messages.length;
    const [settledKeys = [], pendingKeys = []] = rowKeys([{ lines: split.settled, firstIndex: this.messageStart }, { lines: split.pending, firstIndex: pendingStart }]);
    const keyOf = (index: number) => settledKeys[index - this.messageStart] ?? positionalRowKey(index);
    const pendingRows = split.pending.map((line, index) => ({ line, key: pendingKeys[index] ?? positionalRowKey(pendingStart + index) }));
    const groupKeys = groups.map((group) => group.kind === "group" ? group.messages.map((_, offset) => keyOf(group.startIndex + offset)) : [keyOf(group.index)]);
    const commands = placeCommands(
      this.commandLedger,
      [...groups.map((group) => this.groupTimestamp(group)), ...split.pending.map((line) => lineTimestamp(line))],
      [...groupKeys, ...pendingRows.map((row) => [row.key])],
    );
    return html`
      ${this.renderQuoteChip()}
      <div class="chat-wrap">
        <div class="chat page-scroller" @scroll=${() => { this.onScroll(); }} @wheel=${(event: WheelEvent) => { this.onWheel(event); }} @touchend=${() => { this.onTouchEnd(); }} @touchcancel=${() => { this.onTouchEnd(); }} @pointerdown=${(event: PointerEvent) => { this.notePressStart(event.pointerType); }} @pointerup=${() => { this.releasePointer(); }} @pointercancel=${() => { this.releasePointer(); }} @focusin=${() => { this.noteReaderFocus(); }} @touchstart=${(event: TouchEvent) => { this.onTouchStart(event); }} @touchmove=${(event: TouchEvent) => { this.onTouchMove(event); }}>
          ${this.renderHistoryBoundary()}
          ${repeat(
            groups,
            (group) => group.kind === "group" ? groupRowKey(keyOf(group.startIndex)) : keyOf(group.index),
            (group, index) => {
              const before = this.renderCommandRows(commands.before.get(index) ?? []);
              if (group.kind === "group") return html`${before}${this.renderMessageGroup(group, groupKeys[index] ?? [], this.isLiveTailGroup(groups, index))}`;
              if (group.kind === "tool-image") return html`${before}${this.renderToolImageOutput(group.message, group.index, keyOf(group.index), group.toolName)}`;
              return html`${before}${this.renderMessage(group.message, group.index, keyOf(group.index))}`;
            },
          )}
          ${this.renderNewerBoundary()}
          ${this.renderSessionActivity()}
          ${this.renderPendingMessages(commands, groups.length, pendingRows, pendingStart)}
          ${this.renderRowlessNotes()}
          ${this.renderQueuedMessages(split.pending)}
          ${this.drawnWaiting === undefined ? null : this.renderWaitingSlot(this.drawnWaiting)}
        </div>
        ${this.renderJumpToBottom()}
        ${this.renderActivityDock()}
      </div>
      ${this.renderImageZoom()}
    `;
  }

  /**
   * A way back to the newest message, offered only while it is out of reach.
   *
   * A long transcript can be thousands of messages deep, so returning to the
   * newest one otherwise means dragging the whole way back. Near the bottom
   * the button would be covering the transcript to offer a scroll the reader
   * can make by flicking once, so it is not shown there.
   */
  /**
   * The reader asked for the newest: ask for the newest page itself rather than landing
   * on the boundary of the loaded window, and ask again while what lands still ends short
   * of the newest. Each step is one page, so nothing ever holds a half-loaded transcript.
   */
  private jumpToNewest(): void {
    this.pinnedToBottom = true;
    this.jumpToBottomVisible = false;
    const action = this.dispatchViewport({ kind: "jumpNewest" });
    if (action !== "load-newest-page") {
      this.scrollToBottom();
      return;
    }
    if (!this.startNewestPage()) this.dispatchViewport({ kind: "pageFailed" });
  }

  private renderJumpToBottom() {
    if (!this.jumpToBottomVisible) return null;
    return html`
      <button
        class="jump-to-bottom"
        type="button"
        title="Jump to the newest message"
        aria-label="Jump to the newest message"
        @click=${() => { this.jumpToNewest(); }}
      ><svg class="jump-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"></path><path d="m6 13 6 6 6-6"></path></svg></button>
    `;
  }


  private renderImageZoom() {
    return html`
      <dialog class="image-zoom" tabindex="-1" aria-label="Image, tap to close" @click=${this.onImageZoomDialogClick} @close=${this.closeImageZoom} @cancel=${this.closeImageZoom} @pointerdown=${this.onImageZoomPointerDown} @pointermove=${this.onImageZoomPointerMove} @pointerup=${this.onImageZoomPointerUp} @pointercancel=${this.onImageZoomPointerUp} @wheel=${this.onImageZoomWheel}>
        ${this.zoomedImage === undefined ? null : html`
          <img
            class="image-zoom-full"
            style=${`transform: translate(${String(this.zoomTransform.x)}px, ${String(this.zoomTransform.y)}px) scale(${String(this.zoomTransform.scale)})`}
            src=${this.zoomedImage.src}
            alt=${this.zoomedImage.alt}
          />
        `}
      </dialog>
    `;
  }

  /**
   * Messages the server is still holding are not part of the conversation yet,
   * so they are kept out of the transcript and rendered in the pinned dock
   * instead. Once the agent takes one, the queue stops listing it, the bubble
   * loses its queued state here, and it joins the history in place - which is
   * the moment it actually became part of the conversation.
   */
  /**
   * The transcript renders every message it has, queued ones included.
   *
   * 1.202608.5-.7 kept queued messages out of it and showed them in a panel
   * pinned above the composer. On a phone that panel covered the conversation
   * it was supposed to annotate, and the version before that hid messages
   * outright when the state driving it went stale. A queued message is
   * therefore drawn where it always was - in place, marked - and the panel is
   * back to listing only what has no bubble here.
   */
  private transcriptMessages(): ChatLine[] {
    return this.transcriptSplit().settled;
  }

  /**
   * Every user message, once.
   *
   * The settled transcript, the bubbles this browser is still sending, and the
   * queue the daemon reports are three descriptions of one population. They
   * used to be reconciled pairwise, so any disagreement produced a second row -
   * the duplicate reported through ten separate fixes. They are now collected
   * into one register keyed by message identity, where a key holds one row by
   * construction. Settled and pending are two slices of that single population
   * rather than two lists that have to agree with each other. A queued command this browser sent
   * is drawn as its command row, so it is not drawn again as a queued message; one it sent for a
   * plugin is the plugin's, not the reader's, and is not drawn at all (design B3/S3 v2, 4.2).
   */
  private transcriptSplit(): { settled: ChatLine[]; pending: ChatLine[] } {
    const rows = registerUserMessages({
      transcript: this.messages,
      queued: (this.status?.queuedMessages ?? []).filter((message) => !this.commandLedger.some((row) => row.id === message.commandClientMessageId) && !this.isPluginCommand(message.commandClientMessageId)),
      synthesise: (message, position) => queuedUserLine(message, position),
    });
    const { settled, pending } = placeUserRows(rows);
    return { settled, pending };
  }

  /**
   * Whether a status refresh added queued messages to the transcript.
   *
   * A message queued from another client shows up first in the status, and the
   * transcript row for it is drawn below the fold. Only a growth (or a change
   * while the queue is empty) should pull the view down after it; a status
   * polling tick that just re-reports the same queue must not.
   */
  private queueGrew(previousStatus: unknown): boolean {
    const previous = recordWithQueuedMessages(previousStatus);
    const was = previous?.queuedMessages?.length ?? 0;
    const now = (this.status?.queuedMessages ?? []).length;
    return now > was;
  }

  private groupedMessages(source: ChatLine[]): ChatGroup[] {
    if (this.groupedMessagesInput === source && this.groupedMessagesStart === this.messageStart) return this.groupedMessagesCache;
    const previous = this.groupedMessagesInput;
    if (this.groupedMessagesStart === this.messageStart && previous !== undefined) {
      const appended = tryAppendGroupChatMessage(previous, this.groupedMessagesCache, source);
      if (appended !== undefined) {
        this.groupedMessagesInput = source;
        this.groupedMessagesCache = appended;
        return appended;
      }
    }
    this.groupedMessagesInput = source;
    this.groupedMessagesStart = this.messageStart;
    this.groupedMessagesCache = groupChatMessages(source, this.messageStart);
    return this.groupedMessagesCache;
  }

  private isLiveTailGroup(groups: ChatGroup[], index: number): boolean {
    return !this.hasNewer && index === groups.length - 1 && this.isSessionLive();
  }

  private isSessionLive(): boolean {
    return this.isSendingPrompt
      || this.status?.isStreaming === true
      || this.status?.isCompacting === true
      || this.status?.isBashRunning === true
      || this.activity?.phase === "active";
  }

  /**
   * Keep the turn clock in step with the session's own state: it starts when
   * work starts, stops when the session goes quiet, and ticks only while the
   * dock is showing an elapsed time.
   *
   * The anchor is the daemon's own turn start (the transcript's last input
   * boundary) whenever the status carries one, so a tab that joins a working
   * session mid-turn continues the clock instead of restarting it from the
   * moment it happened to look - which made a turn that had been running for
   * minutes read as freshly started, and made "is this stuck?" unanswerable.
   * A daemon that does not publish the field degrades to the first-sighting
   * anchor, which is an honest lower bound.
   */
  private syncTurnClock(): void {
    const working = this.isSessionLive();
    if (!working) {
      this.turnStartedAtMs = undefined;
      this.stopTurnClock();
      return;
    }
    const daemonAnchor = Date.parse(this.status?.turnStartedAt ?? "");
    if (Number.isFinite(daemonAnchor)) this.turnStartedAtMs = daemonAnchor;
    else this.turnStartedAtMs ??= Date.now();
    this.turnNowMs = Date.now();
    if (this.turnClockTimer !== undefined) return;
    // Surface backed up: the turn clock, which nothing else ticks while a turn runs.
    this.turnClockTimer = window.setInterval(() => { this.turnNowMs = Date.now(); }, 1000);
  }

  private stopTurnClock(): void {
    if (this.turnClockTimer === undefined) return;
    window.clearInterval(this.turnClockTimer);
    this.turnClockTimer = undefined;
  }

  private renderActivityDock() {
    if (this.isSendingPrompt) {
      return html`
        <div class="activity-dock sending" aria-live="polite">
          <span class="state-dots"><span class="state-dot"></span><span class="state-dot"></span><span class="state-dot"></span></span>
          <span class="activity-text">Sending your message…</span>
          ${renderActivityNote(this.contributedActivityNote(this.turnIdle()))}
        </div>
      `;
    }
    const category = sessionActivityCategory(this.status, this.activity);
    if (category === undefined) return null;
    const notes = this.contributedActivityNote(this.turnIdle());
    const elapsed = category === "working" ? turnElapsedLabel(this.turnStartedAtMs, this.turnNowMs) : undefined;
    const activity = this.activity;
    const narrated = activity === undefined ? undefined : this.narratedStep(activity);
    const standing = this.status?.extensionUi;
    if (category === "working" && standing?.workingHidden === true) return this.renderHiddenWorkingDock(notes, elapsed);
    const ownWords = activityDockWords(category, { ...(narrated === undefined ? {} : { narrated }), ...(activity === undefined ? {} : { activity }), ...(this.status === undefined ? {} : { status: this.status }), stoppable: isSessionActive(this.status, activity) });
    const words = category === "working" ? standing?.workingMessage ?? ownWords : ownWords;
    return html`
      <div class=${`activity-dock ${category}${elapsed?.long === true ? " long-running" : ""}`} aria-live="polite">
        ${dockMark(category, standing?.workingFrames)}
        <span class="activity-text" title=${words}>${words}</span>
        ${renderActivityNote(notes)}
        ${elapsed === undefined ? null : html`<span class="activity-elapsed" aria-hidden="true">${elapsed.text}</span>`}
      </div>
    `;
  }

  /**
   * Whether the assistant's turn is over, the fact a plugin note is told as
   * `idle`: the classifier says idle, background, or does not know yet.
   */
  private turnIdle(): boolean {
    const category = sessionActivityCategory(this.status, this.activity);
    return category === undefined || category === "idle" || category === "busy";
  }

  /**
   * The working row an extension hid with `setWorkingVisible(false)`: pi hides only its spinner and
   * words, so the turn clock and the plugin notes, which live nowhere else, stay.
   */
  private renderHiddenWorkingDock(notes: string | undefined, elapsed: { text: string; long: boolean } | undefined) {
    if (notes === undefined && elapsed === undefined) return null;
    return html`
      <div class=${`activity-dock working${elapsed?.long === true ? " long-running" : ""}`} aria-live="polite">
        ${notes === undefined ? null : html`<span class="activity-note">${notes}</span>`}
        ${elapsed === undefined ? null : html`<span class="activity-elapsed" aria-hidden="true">${elapsed.text}</span>`}
      </div>
    `;
  }

  /**
   * While a question card holds the reader, the card is the session's state; what else is
   * running still has to be said somewhere, and the dock is the only place allowed to say it.
   */
  private renderNotesDock(notes: string | undefined) {
    if (notes === undefined) return null;
    return html`
      <div class="activity-dock busy" aria-live="polite">
        <span class="dot"></span>
        <span class="activity-note">${notes}</span>
      </div>
    `;
  }

  /**
   * Delivery mark for a message this browser sent, in the corner of its own
   * bubble the way a messaging app reports a send. Messages loaded from history
   * carry no delivery state and stay unmarked: they arrived long ago, and a
   * transcript of check marks would be noise. A message the agent has taken
   * looks the same, so a bubble does not change appearance across a reload.
   */
  private renderDeliveryMark(message: ChatLine) {
    const presentation = this.deliveryMarkPresentation(message);
    if (presentation === undefined) return null;
    return html`
      <div class=${`delivery-mark ${presentation.tone}`} role="status" aria-label=${presentation.label}>
        <span class="delivery-glyph" aria-hidden="true">${renderDeliveryGlyph(presentation.glyph)}</span>
        <span class="delivery-text">${presentation.text}</span>
      </div>
    `;
  }

  private renderMessageNote(message: ChatLine) {
    const id = message.meta?.delivery?.clientMessageId;
    const note = id === undefined ? undefined : this.messageNotes.find((entry) => entry.clientMessageId === id);
    return note === undefined ? null : html`<div class="message-note" role="status">${note.text}</div>`;
  }

  /** A note whose message has no row any more - it was not sent, or it came too late for a message pi consumed or one taken back locally - shows after the waiting messages. */
  private renderRowlessNotes() {
    const rowed = new Set(this.messages.flatMap((message) => message.meta?.delivery?.clientMessageId ?? []));
    const rowless = this.messageNotes.filter((note) => !rowed.has(note.clientMessageId));
    return rowless.map((note) => html`<div class="message-note rowless" role="status">${note.text}</div>`);
  }

  /**
   * The mark for a message this browser sent. A mark appears only past the grace or when the
   * message waits, so its `role="status"` announces "Sending" once, past the grace, and nothing
   * inside it.
   */
  private deliveryMarkPresentation(message: ChatLine): DeliveryPresentation | undefined {
    const delivery = message.meta?.delivery;
    if (!chatDeliveryMarkerVisible(delivery) || delivery === undefined) return undefined;
    const queued = this.status?.queuedMessages ?? [];
    const index = queued.findIndex((entry) => entry.clientMessageId === delivery.clientMessageId);
    const facts = { state: delivery.state, writtenAt: Date.parse(message.meta?.timestamp ?? ""), now: Date.now(), working: sessionWorking(this.status), shell: delivery.shell === true };
    return chatDeliveryPresentation(facts, index === -1 ? undefined : index + 1);
  }

  /**
   * Draw again when the earliest grace of a message on its way runs out, so its "Not confirmed yet" shows
   * then: one timer for the soonest, none while no message waits on one.
   */
  private syncDeliveryGraceTimer(): void {
    const now = Date.now();
    const ends = this.messages.flatMap((message) => {
      const delivery = message.meta?.delivery;
      return delivery === undefined ? [] : deliveryGraceEndsAt(delivery, Date.parse(message.meta?.timestamp ?? ""), now) ?? [];
    });
    const soonest = ends.length === 0 ? undefined : Math.min(...ends);
    if (soonest === this.deliveryGraceDue) return;
    window.clearTimeout(this.deliveryGraceTimer);
    this.deliveryGraceTimer = undefined;
    this.deliveryGraceDue = soonest;
    if (soonest === undefined) return;
    this.deliveryGraceTimer = window.setTimeout(() => {
      this.deliveryGraceTimer = undefined;
      this.deliveryGraceDue = undefined;
      this.requestUpdate();
    }, soonest - now);
  }

  /**
   * The waiting messages. They follow the settled groups in the one sequence the command rows are
   * placed in (`slotOffset` slots before them), so a command issued after a waiting message stands
   * after it, not above the whole block (B2 review 1b6f1553, #226).
   */
  private renderPendingMessages(commands: CommandPlacement, slotOffset: number, rows: readonly { line: ChatLine; key: string }[], base: number) {
    return html`${repeat(rows, (row) => row.key, (row, index) => html`${this.renderCommandRows(commands.before.get(slotOffset + index) ?? [])}${this.renderMessage(row.line, base + index, row.key)}`)}${this.renderCommandRows(commands.tail)}`;
  }

  /**
   * Reserve the row with the first waiting bubble. Adding it only when the
   * machine lists that bubble pushed the transcript up a second time.
   */
  private renderQueuedMessages(pending: readonly ChatLine[] = []) {
    if (!sessionWorking(this.status) || this.onClearServerQueue === undefined) return null;
    const serverQueued = this.status?.queuedMessages ?? [];
    const waiting = pending.some((line) => {
      const delivery = line.meta?.delivery;
      return delivery?.shell !== true && (delivery?.state === "sending" || delivery?.state === "queued" || delivery?.state === "takingBack");
    });
    if (serverQueued.length === 0 && !waiting) return null;
    return html`
      <div class="queued-strip">
        <button type="button" class="queued-clear-button" ?disabled=${serverQueued.length === 0} title="Clear queued messages without stopping active work" @click=${() => { void this.onClearServerQueue?.(serverQueued); }}>Clear queue</button>
      </div>
    `;
  }

  /**
   * What the session is waiting on the reader for, held outside the transcript.
   *
   * A question drawn at the end of the transcript is pushed down by everything
   * that arrives after it - a streaming reply, tool rows, an injected
   * continuation, a notification, a queued strip - so on a phone the option the
   * reader aimed at has moved by the time the tap lands, and the click is
   * delivered to whatever slid underneath. The owner reported that as "I have
   * to tap twice" six times before the movement, rather than the tap, was
   * identified as the cause.
   *
   * This is a real row of the layout, not an overlay: the transcript gives up
   * the height, so nothing is covered and no tap is intercepted.
   */
  private waitingForThisFrame(): ShownWaiting | undefined {
    const previous = this.drawnWaiting === undefined ? undefined : drawnWaitingCards(this.drawnWaiting);
    const shown = shownWaitingCards(previous, { dialogs: this.pendingDialogs }, this.followGate.holdsOrSettling(Date.now()));
    return shown.dialogs.length === 0 ? undefined : shown;
  }

  /**
   * The note a plugin adds beside the session's own state. The shell keeps the
   * dock and the idle rule; what else is running, and what to call it, belongs
   * to whoever owns that work.
   */
  private contributedActivityNote(idle: boolean): string | undefined {
    const notes = this.activityNotes
      .map((contribution) => askPlugin(contribution, "note", "its note is left out of the activity dock", () => contribution.note({
        sessionId: this.sessionId,
        machineId: this.machineId,
        sessionCwd: this.sessionCwd,
        status: this.status,
        idle,
      })))
      .filter((note): note is string => note !== undefined && note !== "");
    if (notes.length === 0) return undefined;
    return notes.join(" · ");
  }

  /**
   * Every open card, oldest first (state-diagram D2). Only the oldest dialog
   * used to draw, with "N more extension dialogs queued" under it, so a native
   * card waited unseen behind a terminal screen until the reader closed that
   * screen (owner screenshots, 2026-10-02). Each card answers, keys and
   * cancels its own dialog by id. A held card (closed under a standing finger,
   * `waitingSlotHold`) keeps its place inert, with nothing bound, so a tap that
   * lands after it closed answers nothing (B22).
   */
  private renderWaitingSlot(shown: ShownWaiting) {
    return html`
      <div class="waiting-slot" role="region" aria-label="Waiting for your answer">
        ${repeat(shown.dialogs, ({ card }) => card.dialogId, ({ card, presence }) => html`
          <extension-dialog-card
            class="open-dialog-card"
            ?inert=${presence === "held"}
            .dialog=${card}
            .onAnswer=${presence === "live" ? this.onAnswerDialog : undefined}
            .onCancel=${presence === "live" ? this.onCancelDialog : undefined}
            .onKey=${presence === "live" ? this.onDialogKey : undefined}
            .onLine=${presence === "live" ? this.onDialogLine : undefined}
            .onWidth=${presence === "live" ? this.onDialogWidth : undefined}
            .draftSessionId=${this.cardDraftSessionId}
          ></extension-dialog-card>
        `)}
      </div>
    `;
  }

  /**
   * The browser's own record of the commands it issued this page-life: a
   * user bubble per command, its result beneath, and the delivery mark a
   * sent message wears. Rows come before the queued messages because the
   * daemon takes a command before whatever the reader queued after it.
   */
  /** The moment a group happened, for placing commands around it. */
  private groupTimestamp(group: ChatGroup): number | undefined {
    const lines = group.kind === "group" ? group.messages : [group.message];
    return lines.map(lineTimestamp).find((at) => at !== undefined);
  }

  private renderCommandRows(rows: readonly CommandLedgerEntry[]) {
    if (rows.length === 0) return null;
    const streaming = this.status?.isStreaming === true;
    return html`
      ${rows.map((entry) => {
        const presentation = commandDeliveryPresentation(entry, streaming);
        const result = commandResultLine(entry);
        return html`
          <article class=${`msg user command ${entry.state}`} data-command-id=${entry.id}>
            <p class="command-text">${entry.text}</p>
            ${this.renderCommandResult(entry, result)}
            ${presentation === undefined ? null : html`<div class=${`delivery-mark ${presentation.tone}`} role="status" aria-label=${presentation.label}>
              <span class="delivery-glyph" aria-hidden="true">${renderDeliveryGlyph(presentation.glyph)}</span>
              <span class="delivery-text">${presentation.text}</span>
            </div>`}
          </article>
        `;
      })}
    `;
  }

  /**
   * A successful result the daemon marked markdown is drawn as a reply is, and folded when the
   * daemon sent its sections (`/changelog`: each version closed under its heading, the closing line
   * kept, owner 2026-10-20); any other result is a plain line.
   */
  private renderCommandResult(entry: CommandLedgerEntry, result: string | undefined) {
    if (entry.state === "ok" && entry.resultFolded !== undefined) return this.renderFoldedCommandResult(entry.id, entry.resultFolded);
    if (result === undefined) return null;
    if (entry.state === "ok" && entry.resultFormat === "markdown") return html`<formatted-text class="command-result markdown" .text=${result}></formatted-text>`;
    return html`<p class="command-result">${result}</p>`;
  }

  /**
   * Each section opens and closes like the transcript's own disclosures, through
   * `this.disclosures` under the row's id, so an opened version stays open when the row moves
   * into a newer slot and Lit draws it again. The chevron is the shared disclosure icon.
   */
  private renderFoldedCommandResult(rowId: string, folded: FoldedMarkdown) {
    return html`<div class="command-result folded">
      ${folded.sections.map((section, index) => {
        const key = `command-fold:${rowId}:${String(index)}`;
        const open = this.disclosures.isOpen(key, false);
        return html`<details class="command-fold" ?open=${open} @toggle=${(event: Event) => { this.onGroupToggle(key, event, false); }}><summary>${section.title}${renderDisclosureIcon(!open)}</summary><formatted-text .text=${section.markdown}></formatted-text></details>`;
      })}
      ${folded.footer === undefined ? null : html`<p class="command-fold-footer">${folded.footer}</p>`}
    </div>`;
  }

  private renderSessionActivity() {
    if (!this.isCompacting) return null;
    return html`
      <aside class="session-activity compacting" aria-live="polite">
        <strong>Compacting history…</strong>
        <span>The agent is summarizing earlier context. New prompts will be queued until compaction finishes.</span>
        ${this.pendingMessageCount > 0 ? html`<small>${this.pendingMessageCount} queued ${this.pendingMessageCount === 1 ? "message" : "messages"}</small>` : null}
      </aside>
    `;
  }

  /**
   * The agent's step, how long it has run, and when what waits for it is read
   * (B25, `sessionStepWords.ts`). Only a daemon that publishes steps sends
   * one; an idle step or a failure says the activity's own words instead.
   * The turn clock's tick redraws it; the time is read at render, so the
   * first frame of a step is not measured against the previous turn's tick.
   */
  private narratedStep(activity: SessionActivity): string | undefined {
    const step = activity.step;
    if (step === undefined || step.kind === "idle" || activity.phase === "error" || !this.isSessionLive()) return undefined;
    const since = Date.parse(activity.stepSince ?? "");
    const text = stepStatusText(step, Number.isFinite(since) ? since : undefined, Date.now());
    const queued = this.status?.queuedMessages ?? [];
    const followUps = queued.filter((message) => message.kind === "followUp").length;
    const waiting = stepWaitingText(step, { messages: queued.length - followUps, followUps }, this.status?.isStopping === true);
    return waiting === undefined ? text : `${text} · ${waiting}`;
  }

  /**
   * "Ask here": the reader selected transcript text and wants to continue
   * from exactly that line. The chip carries the quoted prompt ready-made;
   * one tap drops it into the composer at the cursor.
   */
  private renderQuoteChip() {
    const chip = this.quoteChip;
    if (chip === undefined || this.onQuoteSelection === undefined) return null;
    return html`
      <button
        type="button"
        class="quote-chip"
        style=${`top: ${String(chip.top)}px; left: ${String(chip.left)}px;`}
        @click=${() => { this.onQuoteSelection?.(chip.quoted); this.quoteChip = undefined; this.requestUpdate(); }}
      >Ask here</button>
    `;
  }


  /**
   * The transcript loads itself at both ends. It used to stop at a button the
   * reader had to find and press; the reader asked for scrolling to be the
   * only gesture, so the boundary states what it is doing and the fetch starts
   * a screen and a half early. Below the window the count says what is there,
   * and says it is loading once the newer page is on its way. Only that is a
   * live region: the count changes with every message the agent commits while
   * the reader is parked above, and announcing each one is noise.
   */
  private renderNewerBoundary() {
    if (!this.hasNewer || this.newerCount <= 0) return undefined;
    const count = `${String(this.newerCount)} newer message${this.newerCount === 1 ? "" : "s"}`;
    return html`
      <div class="history-boundary">
        ${this.loadingNewer ? html`<span role="status">Loading ${count}…</span>` : html`<span>${count} below</span>`}
      </div>
    `;
  }

  /**
   * Above the window: loading only while the earlier page is on its way, which a newer read in flight
   * is not. One live region whose words change at a page boundary, so a screen reader hears it.
   */
  private renderHistoryBoundary() {
    const range = this.historyRangeLabel();
    const loadingEarlier = this.loadingMore && !this.loadingNewer;
    if (loadingEarlier || this.hasMore) return html`
      <div class="history-boundary">
        <span role="status">${loadingEarlier ? "Loading earlier messages…" : "Earlier messages load as you scroll up"}</span>
        ${range}
      </div>
    `;
    if (this.messages.length) return html`<div class="history-boundary"><span>Beginning of session</span>${range}</div>`;
    return this.renderEmptySession();
  }

  /**
   * What a session with nothing in it says for itself.
   *
   * Rendering nothing left roughly 1160px of blank screen between the header
   * and the composer, which reads the same as a session that failed to load.
   * An empty session is a normal state with an obvious next step, so it says
   * which one it is and points at the composer.
   *
   * An empty transcript is two different states, and only one of them is this
   * one: a session still being read looks identical until its history lands.
   * Claiming emptiness then invited the reader to write the first message and
   * dropped the history on top of it a moment later, so the loading case says
   * so and offers nothing.
   */
  private renderEmptySession() {
    if (this.loadingMore) return null;
    if (this.transcriptLoading) {
      return html`
        <div class="empty-session" role="status">
          <p>Loading this session…</p>
        </div>
      `;
    }
    if (this.transcriptFailed !== undefined) {
      return html`
        <div class="empty-session transcript-failed" role="alert">
          <p>Couldn't load this session.</p>
          <p class="failure-detail">${this.transcriptFailed}</p>
        </div>
      `;
    }
    return html`
      <div class="empty-session" role="status">
        <p>${this.startsIn === undefined ? "This session is empty. Send a message to start it." : `New session in ${this.startsIn.project} on ${this.startsIn.machine}. Send a message to start it.`}</p>
        ${this.onFocusComposer === undefined
          ? null
          : html`<button type="button" @click=${() => { this.onFocusComposer?.(); }}>Write the first message</button>`}
      </div>
    `;
  }

  private historyRangeLabel() {
    if (!this.messages.length || this.messageTotal <= 0) return null;
    const from = this.messageStart + 1;
    const to = this.loadedRawMessageEnd();
    const total = Math.max(this.messageTotal, to);
    return html`<small>Showing messages ${from}–${to} of ${total}</small>`;
  }

  private loadedRawMessageEnd(): number {
    return Math.max(this.messageEnd, this.messageStart + this.messages.length);
  }

  /**
   * The runtime keeps the card chrome and a plugin supplies only the body, so
   * a plugin card cannot opt out of the corner and settled-outcome contracts.
   * A tag nobody claims renders as unknown rather than as nothing: absence of
   * a renderer is not evidence that the message is empty.
   */
  private imageScope(): { session: SessionRef; machineId: string } | undefined {
    if (this.sessionId === "" || this.sessionCwd === undefined || this.sessionCwd === "") return undefined;
    return { session: { id: this.sessionId, cwd: this.sessionCwd }, machineId: this.machineId };
  }

  private followingMemo: { messages: ChatLine[]; queued: readonly unknown[] | undefined; index: FollowingIndex } | undefined;

  /**
   * What follows each custom row in the settled transcript as loaded (plugins/rendererViews.ts).
   * A row is found by the part itself: grouping and the one-row register hand the renderer
   * copies of the line, never the object in `messages`. The index is built once per transcript:
   * every custom card asks on every render, and rebuilding the register for each of them cost a
   * sort per card while a reply streamed.
   */
  private following(): FollowingIndex {
    const known = this.followingMemo;
    const queued = this.status?.queuedMessages;
    if (known?.messages === this.messages && sameQueue(known.queued, queued)) return known.index;
    this.followingMemo = { messages: this.messages, queued, index: followingIndex(this.transcriptMessages()) };
    return this.followingMemo.index;
  }

  /**
   * A custom row, drawn by the first that can (docs/design/pi-insertion-points.md): a PI WEB
   * plugin's renderer for its tag, the lines the extension's own pi renderer drew, then pi's
   * default for a message (its type and its content). A plugin that has not loaded yet says so
   * under whichever of the last two draws.
   */
  private renderCustomPart(part: Extract<ChatPart, { type: "custom" }>) {
    const renderer = this.findMessageRenderer?.(part.tag);
    if (renderer !== undefined) return html`<div class="part custom-card">${this.renderCustomBody(renderer, part)}</div>`;
    const waiting = this.pluginsIncomplete ? html`<small class="custom-waiting">${pluginNotLoadedWords(part.tag)}</small>` : null;
    if (part.drawn !== undefined) return html`<div class="part custom-card custom-drawn"><pre>${part.drawn.join("\n")}</pre>${waiting}</div>`;
    return html`<div class="part custom-card custom-card-default">
      <strong class="custom-type">[${part.tag}]</strong>
      ${part.text === undefined ? null : html`<formatted-text .text=${part.text} .findCodeFenceRenderer=${this.findCodeFenceRenderer}></formatted-text>`}
      ${waiting}
    </div>`;
  }

  /** A tool's row: a plugin that claims the tool draws it, the host's tool card otherwise or when the plugin throws. */
  private renderToolExecution(part: ToolExecutionPart, key: string, index: number) {
    const streaming = this.status?.isStreaming === true;
    const expanded = this.status?.extensionUi?.toolsExpanded === true;
    const textKey = this.partDisclosureKey(key, index, "toolText");
    const diffKey = this.partDisclosureKey(key, index, "toolDiff");
    const card = html`<tool-execution-view
      class="part"
      .execution=${part}
      .streaming=${streaming}
      .textOpen=${this.disclosures.isOpen(textKey, part.status === "error" || expanded)}
      .diffOpen=${this.disclosures.isOpen(diffKey, true)}
      .onDisclosureToggle=${(surface: ToolDisclosureSurface, open: boolean) => {
        this.onPartToggle(surface === "toolText" ? textKey : diffKey, open, surface === "toolText" ? part.status === "error" || expanded : true);
      }}
    ></tool-execution-view>`;
    const renderer = this.findToolRenderer?.(part.toolName);
    if (renderer === undefined) return card;
    const session = this.rendererSessionFor(renderer);
    const drawn = askPlugin(renderer, "render", "the host's card draws the row", () => renderer.render(toolRendererView(part, { streaming, session })));
    return drawn === undefined ? card : html`<div class="part tool-claimed">${drawn}</div>`;
  }

  /** A renderer reads the bus as its package's plugin, the identity its channels are declared for. */
  private rendererSessionFor(renderer: { readonly pluginId: string; readonly sourcePluginId?: string | undefined }): PluginPanelSession | undefined {
    return this.rendererSession?.(renderer.sourcePluginId ?? renderer.pluginId, renderer);
  }

  private renderCustomBody(renderer: QualifiedMessageRendererContribution, part: Extract<ChatPart, { type: "custom" }>) {
    const readable = part.drawn !== undefined && part.drawn.length > 0 ? html`<pre>${part.drawn.join("\n")}</pre>`
      : part.text === undefined ? null : html`<formatted-text .text=${part.text}></formatted-text>`;
    const failed = () => html`<strong>This message could not be rendered</strong><small>${renderer.pluginId} failed while drawing "${part.tag}".</small>${readable}`;
    return askPluginOr(renderer, "render", "the row says it could not be rendered", () => renderer.render(messageRendererView(part, {
      sessionId: this.sessionId,
      streaming: this.status?.isStreaming === true,
      following: this.following(),
      session: this.rendererSessionFor(renderer),
      insertIntoComposer: this.onInsertIntoComposer,
      sendMessage: this.onSendMessage,
    })), failed);
  }

  private renderMessage(message: ChatLine, index: number, key: string) {
    const notice = extensionNoticeOf(message);
    if (notice !== undefined) return html`${this.renderScrollMarker(key)}<div class="msg-notice" data-index=${index} data-scroll-anchor-id=${key}>${this.renderExtensionNotice(notice)}</div>`;
    const toolOnly = this.isToolExecutionOnlyMessage(message);
    const queuedClass = this.isQueuedLine(message) ? " queued" : "";
    return html`
      ${this.renderScrollMarker(key)}
      <article class=${toolOnly ? "msg tool-execution-shell" : `msg ${message.role}${queuedClass}`} data-index=${index} data-scroll-anchor-id=${key}>
        ${toolOnly ? null : this.renderMessageHeader(message, key)}
        ${message.parts.map((part, index) => this.renderPart(part, message, key, index))}
        ${this.renderFailureDetail(message, key)}
        ${this.renderDeliveryMark(message)}
        ${this.renderMessageNote(message)}
      </article>
    `;
  }

  private renderToolImageOutput(message: ChatLine, index: number, key: string, toolName?: string) {
    const label = chatToolOutputLabel(toolName);
    return html`
      ${this.renderScrollMarker(key)}
      <article class="msg tool-image-output" data-index=${index} data-scroll-anchor-id=${key}>
        ${this.renderMessageHeader(message, key, label)}
        ${message.parts.map((part, index) => this.renderPart(part, message, key, index))}
      </article>
    `;
  }

  private isToolExecutionOnlyMessage(message: ChatLine): boolean {
    return message.role === "tool" && message.parts.length > 0 && message.parts.every((part) => part.type === "toolExecution");
  }

  private renderMessageGroup(group: Extract<ChatGroup, { kind: "group" }>, memberKeys: readonly string[], defaultOpen: boolean) {
    const { messages, startIndex } = group;
    const firstKey = memberKeys[0] ?? positionalRowKey(startIndex);
    const lastKey = memberKeys.at(-1) ?? positionalRowKey(group.endIndex);
    const disclosureKey = this.groupDisclosureKey(firstKey, lastKey, defaultOpen);
    const open = defaultOpen ? this.disclosures.isLiveGroupOpen() : this.disclosures.isOpen(disclosureKey, false);
    return html`
      ${this.renderScrollMarker(groupMarkerKey(lastKey))}
      <details class=${chatMessageGroupClassName(defaultOpen)} data-index=${startIndex} data-scroll-anchor-id=${groupRowKey(firstKey)} ?open=${open} @toggle=${(event: Event) => { this.onGroupToggle(disclosureKey, event, defaultOpen); }}>
        <summary>
          <b class="label">${chatMessageGroupLabel(defaultOpen)}</b>
          <span>${summarizeChatGroup(messages)}</span>
        </summary>
        ${open ? this.renderMessageGroupBody(messages, startIndex, memberKeys) : null}
      </details>
    `;
  }

  /**
   * Each member of an open group carries its own scroll marker. The group's one marker sits above
   * its `<details>`, so rows an earlier page adds at the top of an open group land below it and above
   * the reader: the prepend settle anchored on that marker saw nothing move and the reader dropped by
   * the joined rows (4,725 px measured, 2026-10-29). With a marker per member the settle anchors on
   * the row just above the reader.
   */
  private renderMessageGroupBody(messages: ChatLine[], startIndex: number, memberKeys: readonly string[]) {
    return html`
      <div class="group-body">
        ${messages.map((message, offset) => {
          const toolOnly = this.isToolExecutionOnlyMessage(message);
          const key = groupEventKey(memberKeys[offset] ?? positionalRowKey(startIndex + offset));
          return html`
            ${this.renderScrollMarker(key)}
            <section class=${toolOnly ? "group-msg tool-execution-shell" : `group-msg ${message.role}`} data-index=${startIndex + offset} data-scroll-anchor-id=${key}>
              ${toolOnly ? null : this.renderMessageHeader(message, key)}
              ${message.parts.map((part, index) => this.renderPart(part, message, key, index))}
              ${this.renderFailureDetail(message, key)}
            </section>
          `;
        })}
      </div>
    `;
  }

  private renderScrollMarker(markerId: string) {
    return html`<span class="scroll-marker" data-marker-id=${markerId} aria-hidden="true"></span>`;
  }

  private renderMessageHeader(message: ChatLine, key: string, label: string = message.role) {
    const meta = this.messageMetaLabel(message);
    const expanded = this.expandedMetaKey === key;
    return html`
      <div class="msg-header">
        <b class="label">${label}</b>
        <div class="msg-header-trailing">
          ${this.renderMessageActions(message, key)}
          ${meta === "" ? null : html`<span class=${expanded ? "msg-meta expanded" : "msg-meta"} role="button" tabindex="0" title=${meta} aria-label=${meta} aria-expanded=${String(expanded)} @click=${() => { this.expandedMetaKey = expanded ? undefined : key; }} @keydown=${(event: KeyboardEvent) => { this.onMetaKeydown(event, key, expanded); }}>${meta}</span>`}
        </div>
      </div>
    `;
  }

  /**
   * The queue entry for a bubble, when the server still has one.
   *
   * Queue snapshots and delivery receipts can arrive independently, so membership
   * is resolved from the current status rather than inferred from a bubble's receipt.
   */
  private queueEntryFor(line: ChatLine): QueuedSessionMessage | undefined {
    const clientMessageId = line.meta?.delivery?.clientMessageId;
    if (clientMessageId === undefined) return undefined;
    const queued = this.status?.queuedMessages ?? [];
    const byId = queued.find((message) => message.clientMessageId === clientMessageId);
    if (byId !== undefined) return byId;
    const fallback = /^queued:([^:]+):(.*)$/.exec(clientMessageId);
    if (fallback === null) return undefined;
    const [, kind, text] = fallback;
    return queued.find((message) => message.kind === kind && message.text === text);
  }

  private isQueuedLine(line: ChatLine): boolean {
    return this.queueEntryFor(line) !== undefined || line.meta?.delivery?.state === "queued";
  }

  /**
   * One Take back for every message that has not reached the agent, the same key whether it is
   * still on its way or already queued (docs/design/message-states.md). A queued row with no
   * identity of its own (an older sender's) has none: it could only be named by its text.
   */
  private renderTakeBack(line: ChatLine) {
    if (this.onTakeBack === undefined) return null;
    const clientMessageId = takeBackTarget(line);
    if (clientMessageId === undefined || clientMessageId.startsWith("queued:")) return null;
    const queued = this.queueEntryFor(line);
    return html`<button type="button" class="msg-action" data-action="take-back" title="Take back: return this message to the composer" aria-label="Take this message back into the composer" @click=${(event: MouseEvent) => { event.stopPropagation(); this.onTakeBack?.(clientMessageId, queued); }}>
      ${renderRecallIcon()}
    </button>`;
  }

  /**
   * A row's keys. A message that has not reached the agent offers Take back, never "Edit and send
   * again": that copies a message still waiting to go, so taking it up there sent it twice (B36,
   * audit P2-5).
   */
  private renderMessageActions(message: ChatLine, key: string) {
    const state = message.meta?.delivery?.state;
    const resendable = this.onResendMessage !== undefined && isResendableLine(message) && (state === undefined || deliveryTaken(state)) && !this.isQueuedLine(message);
    const takeBack = this.renderTakeBack(message);
    if (!this.isCopyableMessage(message) && !resendable && takeBack === null) return null;
    const copied = this.copiedMessageKey === key;
    return html`
      <div class="msg-actions" aria-label="Message actions">
        ${takeBack}
        ${resendable
          ? html`<button type="button" class="msg-action" title="Edit and send again" aria-label="Put this message back in the composer to send again" @click=${(event: MouseEvent) => { this.resendMessage(message, event); }}>
              ${renderResendIcon()}
            </button>`
          : null}
        ${this.renderPluginActions(message, key)}
        ${this.isCopyableMessage(message)
          ? html`<button type="button" class="msg-action" title=${copied ? "Copied" : "Copy message"} aria-label=${`${copied ? "Copied" : "Copy"} ${message.role} message`} @click=${(event: MouseEvent) => { void this.copyMessage(message, key, event); }}>
              <span aria-hidden="true">${copied ? renderCheckIcon() : renderCopyIcon()}</span>
            </button>`
          : null}
      </div>
    `;
  }

  /**
   * Hand the prompt back to the composer rather than sending it straight away:
   * the previous attempt failed, and the user usually wants to change the model
   * or the wording before trying again.
   */
  private resendMessage(message: ChatLine, event: MouseEvent): void {
    event.stopPropagation();
    const scope = this.imageScope();
    const sent = sentPromptOf(message, (ref) => (scope === undefined ? undefined : deferredImagePath(scope.session, ref, scope.machineId)));
    if (sent === undefined) return;
    void this.onResendMessage?.(sent);
  }

  private onMetaKeydown(event: KeyboardEvent, key: string, expanded: boolean) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    this.expandedMetaKey = expanded ? undefined : key;
  }

  /** Plugin buttons, only where Copy is offered: a row with no words gives an action nothing to act on. */
  private renderPluginActions(message: ChatLine, key: string) {
    const role = messageActionRole(message);
    if (role === undefined || this.messageActions.length === 0 || !this.isCopyableMessage(message)) return null;
    const row = {
      machineId: this.machineId,
      sessionId: this.sessionId,
      cwd: this.sessionCwd,
      messageId: key,
      role,
      text: this.messageCopyText(message),
      streaming: role === "assistant" && this.isReplyBeingWritten(message),
      requestUpdate: () => { this.requestUpdate(); },
    };
    return renderPluginMessageActions(this.messageActions, row, (action, error) => {
      console.error(`[plugin] ${action.id} failed`, error);
      this.onMessageActionFailed?.(action.title, error);
    });
  }

  /**
   * Whether this row is the reply still being written. Every earlier row is settled, however long
   * the turn runs: reading the session's flag for every row kept plugin-drawn code fences in replies
   * finished hours earlier as plain code until the turn ended (issue #60).
   */
  private isReplyBeingWritten(message: ChatLine | undefined): boolean {
    return message !== undefined && message === this.replyBeingWritten;
  }

  /**
   * Whether a loaded reply can still grow: the session streams and the loaded transcript reaches its
   * end. Scrolled back past dropped newer rows, live text is parked, so no loaded row receives it.
   */
  private replyMayGrow(): boolean {
    return this.status?.isStreaming === true && !this.hasNewer;
  }

  private isCopyableMessage(message: ChatLine): boolean {
    return (message.role === "user" || message.role === "assistant") && this.messageCopyText(message) !== "";
  }

  private messageCopyText(message: ChatLine): string {
    const cached = this.messageCopyTextCache.get(message);
    if (cached !== undefined) return cached;
    const text = messageCopyText(message);
    this.messageCopyTextCache.set(message, text);
    return text;
  }

  private async copyMessage(message: ChatLine, key: string, event: MouseEvent): Promise<void> {
    event.stopPropagation();
    const copied = await writeClipboardText(this.messageCopyText(message));
    if (!copied) return;
    this.copiedMessageKey = key;
    window.setTimeout(() => {
      if (this.copiedMessageKey === key) this.copiedMessageKey = undefined;
    }, 1200);
  }


  /** The row's details; who sent it is read live, because the plugin that did may load after the row is drawn. */
  private messageMetaLabel(message: ChatLine): string {
    const sentVia = message.meta?.sentVia;
    const sender = sentVia === undefined ? undefined : sentViaLabel(sentVia, this.pluginName?.(sentVia));
    const cached = this.messageMetaCache.get(message);
    const label = cached ?? chatMessageMetadataLabel(message);
    if (cached === undefined) this.messageMetaCache.set(message, label);
    return [label, sender].filter((part) => part !== undefined && part !== "").join(" · ");
  }

  /**
   * One notify line, selectable text with its addresses as links (owner, 2026-10-13: a login URL
   * could be neither opened nor copied from the old whole-line button). A line the clamp cuts at
   * three lines ends with Show all, and Show less folds it again.
   */
  private renderExtensionNotice(part: ExtensionNoticePart) {
    const key = part.id;
    const expanded = this.expandedNotices.has(key);
    const count = part.count > 1 ? ` ×${String(part.count)}` : "";
    const text = noticeSegments(part.text).map((segment) => (segment.kind === "link"
      ? html`<a href=${segment.text} target="_blank" rel="noopener noreferrer">${segment.text}</a>`
      : segment.text));
    const toggle = expanded || this.clampedNotices.has(key)
      ? html`<button type="button" class="notice-toggle" aria-expanded=${expanded ? "true" : "false"} @click=${() => { this.toggleNotice(key); }}>${expanded ? "Show less" : "Show all"}</button>`
      : null;
    return html`<div class=${`extension-notice ${part.level}${expanded ? " expanded" : ""}`} data-notice-id=${key}>${NOTICE_PREFIX[part.level]}${text}${count}</div>${toggle}`;
  }

  private measureClampedNotices(): void {
    const clamped = new Set<string>();
    for (const line of this.renderRoot.querySelectorAll<HTMLElement>(".extension-notice[data-notice-id]")) {
      const id = line.dataset["noticeId"];
      if (id === undefined) continue;
      if (this.expandedNotices.has(id) ? this.clampedNotices.has(id) : line.scrollHeight > line.clientHeight + 1) clamped.add(id);
    }
    if (clamped.size === this.clampedNotices.size && [...clamped].every((id) => this.clampedNotices.has(id))) return;
    this.clampedNotices = clamped;
  }

  private toggleNotice(key: string): void {
    const next = new Set(this.expandedNotices);
    if (!next.delete(key)) next.add(key);
    this.expandedNotices = next;
  }

  /** A model error's provider text, whole and unparsed, behind Details (B34): the sentence above says what happened. */
  private renderFailureDetail(message: ChatLine, key: string) {
    const detail = message.meta?.failureDetail;
    if (detail === undefined) return null;
    const open = this.renderPartDisclosure(key, -1, "failureDetail", false);
    return html`<details class="part failure-detail" ?open=${open.value} @toggle=${open.onToggle}><summary>Details</summary><pre>${detail}</pre></details>`;
  }

  /**
   * A part's disclosure is owned by `this.disclosures`, never by the rendered element or by a
   * template expression: reading earlier rows rebuilds them, and a state kept on the element died
   * with it (a diff re-opened itself, an opened output closed). The default only applies to a part
   * the reader has never touched (r218).
   */
  private renderPartDisclosure(key: string, index: number, surface: string, defaultOpen: boolean): { value: boolean; onToggle: (event: Event) => void } {
    const disclosureKey = this.partDisclosureKey(key, index, surface);
    return {
      value: this.disclosures.isOpen(disclosureKey, defaultOpen),
      onToggle: (event: Event) => {
        const details = event.currentTarget;
        if (details instanceof HTMLDetailsElement) this.onPartToggle(disclosureKey, details.open, defaultOpen);
      },
    };
  }

  /**
   * One box for every state of a deferred image: the <img> loads hidden inside the placeholder
   * box, which says what is happening, and the picture replaces the box only once it has loaded.
   */
  private renderDeferredImage(key: string, url: string, alt: string) {
    const attempt = this.deferredImageAttempts.get(key) ?? FIRST_IMAGE_ATTEMPT;
    const state = deferredImageState(attempt, this.machineSocketConnecting);
    const { lines, tap } = DEFERRED_IMAGE_VIEWS[state];
    const src = withRetryNonce(url, attempt.nonce);
    const loaded = state === "loaded";
    const zoom = () => { if (loaded) this.openImageZoom(src, alt); };
    return html`<span class=${loaded ? "part chat-image-frame loaded" : "part chat-image-frame"} data-image-state=${state}>
      <img class=${loaded ? "part chat-image deferred" : "chat-image deferred"} src=${src} alt=${alt} loading="lazy" decoding="async" role="button" tabindex=${loaded ? "0" : "-1"} aria-hidden=${loaded ? "false" : "true"} title="Click to enlarge" @load=${(event: Event) => { this.onDeferredImageLoad(key, event); }} @error=${() => { this.stepDeferredImage(key, imageFetchFailed); }} @click=${zoom} @keydown=${(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); zoom(); } }} />
      ${loaded ? nothing : html`<button type="button" class="chat-image-state" aria-live="polite" aria-atomic="true" aria-disabled=${tap === undefined ? "true" : "false"} @click=${() => { if (tap !== undefined) this.stepDeferredImage(key, tap); }}>${lines.map((line) => html`<span>${line}</span>`)}</button>`}
    </span>`;
  }

  private partDisclosureKey(key: string, index: number, surface: string): string {
    return `${this.sessionId}:${key}:${String(index)}:${surface}`;
  }

  private renderPart(part: ChatPart, message: ChatLine | undefined, key: string, index: number) {
    if (part.type === "extensionNotice") return this.renderExtensionNotice(part);
    if (part.type === "text" && message?.role === "bash") return html`<pre class="part shell-output">${part.text}</pre>`;
    if (part.type === "text") return html`<formatted-text class="part" .text=${part.display ?? part.text} .findCodeFenceRenderer=${this.findCodeFenceRenderer} .streaming=${this.isReplyBeingWritten(message)}></formatted-text>`;
    if (part.type === "thinking") {
      const open = this.renderPartDisclosure(key, index, "thinking", false);
      return html`<details class="part thinking" ?open=${open.value} @toggle=${open.onToggle}><summary>${this.status?.extensionUi?.hiddenThinkingLabel ?? "thinking"}</summary><formatted-text .text=${part.display ?? part.text}></formatted-text></details>`;
    }
    if (part.type === "skillInvocation") {
      const open = this.renderPartDisclosure(key, index, "skill", false);
      return html`
      <details class="part skill-invocation" ?open=${open.value} @toggle=${open.onToggle}>
        <summary><b>[skill]</b> ${part.name}</summary>
        <small>${part.location}</small>
        <formatted-text .text=${part.content}></formatted-text>
      </details>
    `;
    }
    if (part.type === "skillRead") return this.renderSkillRead(part, key, index);
    if (part.type === "image") {
      const source = chatImagePartSource(part, this.imageScope());
      if ("ref" in part && source.appPath) {
        const url = this.deferredImageUrl === undefined ? resolveAppUrl(source.src) : this.deferredImageUrl(part.ref);
        return url === undefined ? nothing : this.renderDeferredImage(deferredImageKey(part.ref), url, source.alt);
      }
      const { src, alt } = source;
      return html`<img class="part chat-image" src=${src} alt=${alt} loading="lazy" decoding="async" role="button" tabindex="0" title="Click to enlarge" @load=${this.onImageLoad} @click=${() => { this.openImageZoom(src, alt); }} @keydown=${(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); this.openImageZoom(src, alt); } }} />`;
    }
    if (part.type === "custom") return this.renderCustomPart(part);
    if (part.type === "toolCall") return html`<div class="part tool-line">${renderRunIcon()} ${part.toolName}<span class="summary">${part.summary}</span></div>`;
    if (part.type === "toolExecution") return this.renderToolExecution(part, key, index);
    if (part.type === "toolResult") {
      const open = this.renderPartDisclosure(key, index, "toolResult", part.isError);
      return html`
      <details class="part" ?open=${open.value} @toggle=${open.onToggle}>
        <summary>${part.isError ? renderCrossIcon() : renderCheckIcon()} ${part.toolName} result</summary>
        <pre class="tool-text">${part.text}</pre>
      </details>
    `;
    }
    return null;
  }

  /**
   * The one row of a skill file's read (owner report, 2026-12-22): its call and, behind the
   * disclosure, the text the model was given. That text is a file, so it is drawn as written;
   * a read that failed says so and opens on the tool's error.
   */
  private renderSkillRead(part: Extract<ChatPart, { type: "skillRead" }>, key: string, index: number) {
    const outcome = skillReadOutcome(part.result);
    const title = SKILL_READ_TITLE[outcome](part.name);
    const call = html`<strong>${title}</strong><small>read ${part.path}</small>`;
    if (part.result === undefined) return html`<div class="part skill-read">${call}</div>`;
    /** The read's own identity, where it has one: the row it is drawn in differs between a reply still arriving and the same reply read from history. */
    const open = part.toolCallId === undefined
      ? this.renderPartDisclosure(key, index, "skillRead", outcome === "failed")
      : this.renderPartDisclosure(`t:${part.toolCallId}`, 0, "skillRead", outcome === "failed");
    return html`
      <details class=${outcome === "failed" ? "part skill-read failed" : "part skill-read"} ?open=${open.value} @toggle=${open.onToggle}>
        <summary><span class="skill-read-call">${call}</span>${renderDisclosureIcon(!open.value)}</summary>
        <pre class="tool-text">${part.result.text}</pre>
      </details>
    `;
  }

  private onPartToggle(key: string, open: boolean, defaultOpen: boolean): void {
    if (this.disclosures.applyToggle(key, open, defaultOpen)) this.requestUpdate();
  }

  private onGroupToggle(key: string, event: Event, defaultOpen: boolean) {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement)) return;
    const changed = defaultOpen ? this.disclosures.applyLiveGroupToggle(key, details.open) : this.disclosures.applyToggle(key, details.open, false);
    if (changed) this.requestUpdate();
  }

  private onScroll() {
    if (this.quoteChip !== undefined) { this.quoteChip = undefined; this.requestUpdate(); }
    this.updatePinnedToBottomFromScroll();
    this.requestPages("scroll");
    if (!this.suppressScrollSave) this.scheduleScrollPositionSave();
  }

  /**
   * A wheel spent by a nested scroller (a long tool output, a wide code block) leaves the transcript
   * where it is, so it releases neither a restore nor the follow: releasing the follow there left a
   * reader at the bottom unpinned, and the next burst of rows piled up below them (review of the
   * follow fix, 2026-10-31).
   */
  private onWheel(event: WheelEvent) {
    const chat = this.chat ?? undefined;
    if (chat === undefined || !wheelReachesScroller(event.composedPath(), chat, event.deltaY)) return;
    this.releasePrependHolds();
    this.readerTookTheScroll();
    this.askPastEnd(chat, event.deltaY);
    if (event.deltaY < 0 && this.canScrollUp()) this.pinnedToBottom = false;
  }

  /** A push against an end the transcript is already at asks as the scroll it would have been (`pushPastEnd`). */
  private askPastEnd(chat: HTMLElement, deltaY: number): void {
    const direction = pushPastEnd(scrollMetrics(chat), deltaY, { hasOlder: this.hasMore, hasNewer: this.hasNewer });
    if (direction === undefined) return;
    this.lastScrollDirection = direction;
    this.lastMoveDirection = direction;
    if (this.drawnWaiting !== undefined && direction === "down" && this.pageRetry.kind === "held") {
      this.pageRetry = { ...this.pageRetry, owes: "newer-edge" };
      return;
    }
    this.requestPages(this.drawnWaiting === undefined ? "scroll" : "edge");
  }

  private onTouchStart(event: TouchEvent) {
    this.touchStartY = firstTouchY(event);
    this.notePressStart("touch");
  }

  private onTouchEnd(): void {
    this.userScrollInFlight = false;
    this.releasePointer();
  }

  /**
   * Every way a press can end routes here, including the pointercancel a phone
   * fires instead of pointerup once a press turns into a scroll gesture. A
   * release path that did not run would leave the gate holding and the
   * transcript frozen, which is worse than the movement it prevents.
   */
  private releasePointer(): void {
    if (this.readerInputUntil === Number.POSITIVE_INFINITY) this.readerInputUntil = Date.now() + READER_INPUT_WINDOW_MS;
    this.followGate.notePointerUp(Date.now());
    if (this.drawnWaiting !== undefined) {
      if (this.drawnWaitingClearTimer !== undefined) clearTimeout(this.drawnWaitingClearTimer);
      this.drawnWaitingClearTimer = setTimeout(() => {
        this.drawnWaitingClearTimer = undefined;
        this.requestUpdate();
      }, TOUCH_SETTLE_MS + 1);
    }
    if (!this.followGate.takeSuppressedFollow() || !this.pinnedToBottom) return;
    if (this.catchUpFollowTimer !== undefined) clearTimeout(this.catchUpFollowTimer);
    this.catchUpFollowTimer = setTimeout(() => {
      this.catchUpFollowTimer = undefined;
      if (!this.pinnedToBottom) return;
      this.scrollToBottom();
    }, TOUCH_SETTLE_MS);
  }

  /**
   * A mouse or pen press is the reader's input at once: a selection drag moves the transcript with no
   * other event of its own. A touch is not until it moves, and then only briefly after each move
   * (`onTouchMove`): a touch that does not move is not intent (D4), a resting thumb that counted as
   * input let a row swapped within a frame end the follow, and a touch whose end landed on a row
   * replaced mid-drag never closed a window held open for it (review of the follow fix).
   */
  private notePressStart(pointerType: string): void {
    if (pointerType !== "touch") this.readerInputUntil = Number.POSITIVE_INFINITY;
    if (this.catchUpFollowTimer !== undefined) {
      clearTimeout(this.catchUpFollowTimer);
      this.catchUpFollowTimer = undefined;
    }
    this.followGate.notePointerDown(Date.now());
  }

  /**
   * A gesture owns the scroll; a stationary press does not. Setting the
   * in-flight flag at touchstart made every finger press read as scrolling,
   * which routed the bottom hold to leave-alone and let streamed growth slide
   * the ask card out from under the standing finger - the round-2 reviewers
   * proved the phone path was byte-identical to the pre-fix behavior. The
   * flag now arms on the first actual movement.
   */
  private onTouchMove(event: TouchEvent) {
    this.readerInputUntil = Math.max(this.readerInputUntil, Date.now() + READER_INPUT_WINDOW_MS);
    this.userScrollInFlight = true;
    this.releasePrependHolds();
    this.readerTookTheScroll();
    const y = firstTouchY(event);
    if (this.touchStartY !== undefined && y !== undefined && y > this.touchStartY && this.canScrollUp()) this.pinnedToBottom = false;
    if (this.chat !== undefined && this.touchStartY !== undefined && y !== undefined) this.askPastEnd(this.chat, this.touchStartY - y);
  }

  /**
   * D4: a reader who moves the transcript during a restore or a jump takes the scroll; the restore
   * stops where it is. A wheel or a touch takes it at once, before a restore already queued for the
   * next frame can move them (review 754821b2), unless a nested scroller spends the wheel. A key or a
   * selection drag has no such event, so a movement shortly after a scroll key or during a press takes
   * it (review 9f8186d0 rows 6-7); a movement with no input is the browser's (readerScrollInput.ts).
   */
  private readerTookTheScroll(): void {
    this.pageRetry = readerMoved(this.pageRetry);
    if (readerCanTakeOver(this.viewportState)) this.runViewport({ kind: "readerTookOver" });
  }

  private updatePinnedToBottomFromScroll() {
    const chat = this.chat;
    if (!chat) return;
    const byReader = Date.now() <= this.readerInputUntil;
    this.lastScrollDirection = readerScrollDirection({ previousTop: this.lastScrollTop, scrollTop: chat.scrollTop, atBottom: this.isAtBottom(), layoutMove: this.pinnedToBottom && !byReader });
    if (this.lastScrollDirection !== "none") this.lastMoveDirection = this.lastScrollDirection;
    const verdict = followScrollVerdict({
      target: this.followScrollTarget,
      scrollTop: chat.scrollTop,
      ageMs: Date.now() - this.followScrollTargetAt,
    });
    if (verdict === "our-scroll" && this.pinnedToBottom) {
      this.followScrollTarget = undefined;
      this.pinnedToBottom = true;
      this.setJumpToBottomVisible(showsJumpToBottom(chat));
      this.lastScrollTop = chat.scrollTop;
      this.lastClientHeight = chat.clientHeight;
      return;
    }
    this.followScrollTarget = undefined;
    const heightChanged = this.didChatHeightChange();
    const wasPinnedToBottom = this.pinnedToBottom;
    const moved = chat.scrollTop !== this.lastScrollTop;
    if (moved) {
      this.pageRetry = readerMoved(this.pageRetry);
      this.viewportState = releasePush(this.viewportState);
    }
    if (moved && byReader) {
      this.releasePrependHolds();
      this.readerTookTheScroll();
    }
    const scrollingUp = chat.scrollTop < this.lastScrollTop;
    if (heightChanged && wasPinnedToBottom) {
      this.lastClientHeight = chat.clientHeight;
      this.scrollToBottom();
      return;
    }
    this.pinnedToBottom = followsAfterScroll({ hasNewer: this.hasNewer, atBottom: this.isAtBottom(), moved, scrollingUp, nearBottom: this.isNearBottom(), wasFollowing: wasPinnedToBottom, byReader });
    if (moved && wasPinnedToBottom && !byReader && this.pinnedToBottom && !this.isAtBottom()) this.scrollToBottom();
    this.jumpToBottomVisible = showsJumpToBottom(chat);
    this.lastScrollTop = chat.scrollTop;
    this.lastClientHeight = chat.clientHeight;
  }

  /** Whether the transcript moved since this view last wrote or saw its position: only such a move can be the reader's. */
  private scrolledUnseen(): boolean {
    const chat = this.chat;
    if (!chat) return false;
    return chat.scrollTop !== this.lastScrollTop;
  }

  private didChatHeightChange(): boolean {
    const chat = this.chat;
    return chat !== undefined && this.lastClientHeight !== 0 && chat.clientHeight !== this.lastClientHeight;
  }

  private isPrependingMessages(changed: Map<string, unknown>): boolean {
    const oldMessageStart = changed.get("messageStart");
    return typeof oldMessageStart === "number" && this.messageStart < oldMessageStart;
  }

  /** Rows left the window above the reader: its start rose within the same session (a cap trim; a replaced window leaves no anchor to hold). */
  private isTrimmingAbove(changed: Map<string, unknown>): boolean {
    const oldMessageStart = changed.get("messageStart");
    return typeof oldMessageStart === "number" && this.messageStart > oldMessageStart && !changed.has("sessionId");
  }

  /**
   * Whether anything above the reader can have moved.
   *
   * Only a change to where the window starts puts rows above them. A reply
   * streaming into the last row, an activity chip, a queued message - all of
   * that grows below, and restoring a position against it costs a full row
   * walk and a forced layout to move the scroller by zero pixels.
   */
  private didContentAboveChange(changed: Map<string, unknown>): boolean {
    return changed.has("messageStart") || changed.has("hasMore") || changed.has("loadingMore");
  }

  /** A tall form is not a buffer of history. Its position affects prefetch only, never a push past an actual end. */
  private historyMetrics(chat: HTMLElement): ViewportMetrics {
    const metrics = scrollMetrics(chat);
    const live = this.hasMore && !this.hasNewer && this.unpagedStart !== undefined
      ? chat.querySelector(`:scope > [data-index="${String(this.unpagedStart)}"]`)
      : undefined;
    const boundary = live ?? (this.drawnWaiting === undefined ? undefined : chat.querySelector(":scope > .waiting-slot"));
    const box = boundary?.getBoundingClientRect();
    if (box !== undefined && box.height > 0) metrics.unpagedTop = box.top - chat.getBoundingClientRect().top;
    return metrics;
  }

  /** Both ends answer the same event; the frame coalesces a burst of scrolls into one. */
  private requestPages(trigger: "scroll" | "layout" | "retry" | "edge"): void {
    const ask = (): void => {
      const chat = this.chat ?? undefined;
      if (chat === undefined) return;
      const direction = trigger === "retry" && this.viewportState.kind === "holding" ? this.lastMoveDirection : this.lastScrollDirection;
      const pushed = trigger === "edge";
      this.runViewport({ kind: "scrolled", direction, lastMove: this.lastMoveDirection, pushed, metrics: pushed ? scrollMetrics(chat) : this.historyMetrics(chat) });
    };
    if (trigger !== "scroll") {
      ask();
      return;
    }
    if (this.loadMoreCheckFrame !== undefined) return;
    this.loadMoreCheckFrame = requestAnimationFrame(() => {
      this.loadMoreCheckFrame = undefined;
      if (this.suppressLoadMoreRequests) return;
      ask();
    });
  }

  /**
   * A page read failed: hold both ends on the read ladder, then ask again from where the reader is.
   * The update that follows the failure must not ask sooner; it re-evaluated the reader's last
   * scroll and repeated a failing read at network pace (D4, review ca45d6ed).
   */
  private holdPagesAfterFailure(): void {
    const held = holdAfterFailure(this.pageRetry, owedAfter(this.viewportState));
    this.pageRetry = held;
    this.clearPageRetryTimer();
    this.pageRetryTimer = setTimeout(() => {
      this.pageRetryTimer = undefined;
      const owes = this.pageRetry.kind === "held" ? this.pageRetry.owes : "reevaluate";
      this.pageRetry = releaseHold(this.pageRetry);
      this.continuePendingScrollRestore();
      if (owes === "newest") this.runViewport({ kind: "jumpNewest" });
      if (owes === "newer-edge" && this.isAtBottom() && this.lastMoveDirection === "down") this.requestPages("edge");
      else this.requestPages(owes === "newest" ? "layout" : "retry");
    }, held.waitMs);
  }

  /**
   * A page read ended: with messages it is the awaited page's arrival, without them it failed. Only
   * the read's own end counts; any messages change while a page was awaited counted as its arrival
   * (review 9f8186d0). A session switch settles nothing: the read belonged to the session left.
   */
  private settlePageRead(end: "landed" | "failed"): void {
    if (this.viewportState.kind !== "awaitingPage") return;
    if (end === "landed") {
      this.openPages();
      this.pageArrived(this.viewportState.want);
      return;
    }
    const owedTheNewest = owedAfter(this.viewportState) === "newest";
    this.holdPagesAfterFailure();
    this.runViewport({ kind: "pageFailed" });
    if (owedTheNewest) this.unpinWhenReading();
  }

  /**
   * The window reached its newest end while a page was awaited and no read is out, in this session:
   * a read the host refused is rescued, and a read in flight is left to its own end (review 7b1987f0).
   * A read that ended in the same update is its own arrival and is never rescued as well: the
   * rescue answered the page the arrival had just asked for, and forgot that read (r158 review).
   */
  private waitRescuedByTheNewest(changed: Map<string, unknown>): PageWant | undefined {
    if (!changed.has("hasNewer") || this.hasNewer || this.loadingMore || changed.has("loadingMore") || changed.has("sessionId")) return undefined;
    return this.viewportState.kind === "awaitingPage" ? this.viewportState.want : undefined;
  }

  /** A failed jump leaves the reader reading; only a jump's failure unpins (review 7b1987f0). */
  private unpinWhenReading(): void {
    if (this.viewportState.kind === "holding") this.pinnedToBottom = false;
  }

  /** The awaited page landed: the policy reads where the reader is now, with the page under them. */
  private pageArrived(want: PageWant): void {
    const chat = this.chat ?? undefined;
    if (want === "older" && this.lastScrollDirection === "up") this.lastScrollDirection = "none";
    this.runViewport({ kind: "pageArrived", want, lastMove: this.lastMoveDirection, metrics: chat === undefined || chat.clientHeight === 0 ? undefined : this.historyMetrics(chat) });
  }

  private openPages(): void {
    this.pageRetry = PAGE_RETRY_OPEN;
    this.clearPageRetryTimer();
  }

  private clearPageRetryTimer(): void {
    if (this.pageRetryTimer === undefined) return;
    clearTimeout(this.pageRetryTimer);
    this.pageRetryTimer = undefined;
  }

  /**
   * The back-to-newest key asks for the newest page wherever the reader is (D4). It went through
   * the forward end's prefetch distance, so pressed mid-window in an older window it asked nothing
   * and moved nothing, and the viewport waited on a page nobody had asked for.
   */
  private startNewestPage(): boolean {
    if (!this.hasNewer || this.newerRequested || this.onJumpToNewest === undefined) return false;
    this.newerRequested = true;
    this.onJumpToNewest();
    return true;
  }

  private startNewerPage(): boolean {
    if (!this.hasNewer || this.newerRequested || this.onLoadNewer === undefined) return false;
    this.newerRequested = true;
    this.onLoadNewer();
    return true;
  }

  private requestLoadMore(): boolean {
    if (this.loadMoreRequested) return false;
    if (!this.hasMore || this.loadingMore || this.onLoadMore === undefined) return false;
    this.loadMoreRequested = true;
    this.onLoadMore();
    return true;
  }

  private isNearBottom(): boolean {
    const chat = this.chat;
    if (!chat) return true;
    return isNearScrollBottom(chat);
  }

  private isAtBottom(): boolean {
    const chat = this.chat;
    if (!chat) return true;
    return distanceFromScrollBottom(chat) < BOTTOM_SLACK_PX;
  }

  private canScrollUp(): boolean {
    const chat = this.chat;
    return chat !== undefined && chat.scrollTop > 0;
  }

  private streamingHoldFrame: number | undefined;

  /**
   * Keep the bottom edge still between renders while a turn is live.
   *
   * `holdBottomEdge` runs on this component's own updates, and the growth that
   * moved the owner's queued message was not one: a streaming reply grows
   * inside children that render on their own, so the bottom drifted away and
   * was yanked back only when the next parent update happened to arrive. That
   * is the bounce that was reported three times.
   *
   * The watch is a frame loop rather than an observer because every producer
   * has to be covered - streamed text, a tool result filling in, an extension's row
   * appearing - and they share no single element to observe. It runs only while
   * the session is live and the reader is aimed at the bottom, and it stops
   * itself the moment either stops being true.
   */
  private watchStreamingGrowth(): void {
    if (this.streamingHoldFrame !== undefined) return;
    if (!this.isSessionLive() || !this.pinnedToBottom) return;
    const tick = () => {
      this.streamingHoldFrame = undefined;
      const chat = this.chat;
      if (chat === undefined) return;
      const action = streamingBottomHold({
        sessionLive: this.isSessionLive(),
        pinnedToBottom: this.pinnedToBottom,
        userScrolling: this.userScrollInFlight,
        distanceFromBottom: chat.scrollHeight - chat.scrollTop - chat.clientHeight,
      });
      if (action === "stop-watching") return;
      if (action === "hold-bottom") {
        this.snapBottomNow(chat);
        this.heightAtLastBottomHold = chat.scrollHeight;
      }
      this.streamingHoldFrame = requestAnimationFrame(tick);
    };
    this.streamingHoldFrame = requestAnimationFrame(tick);
  }

  private stopWatchingStreamingGrowth(): void {
    if (this.streamingHoldFrame === undefined) return;
    cancelAnimationFrame(this.streamingHoldFrame);
    this.streamingHoldFrame = undefined;
  }


  /**
   * Land at the bottom now, in this turn. The layout moved without the content moving - the
   * keyboard opened, the composer grew, the window turned - and the frame a `scrollToBottom`
   * takes is a frame the reader's last message spends under the keys; the follow gate drops it
   * entirely while a pointer is down or inside its release grace, and its release catch-up has
   * already run by the time the resize arrives (owner, 2026-11-23). Aiming `followScrollTarget`
   * lets the scroll this writes be read back as ours instead of as the reader's, which would
   * otherwise unset the follow in a window that still has newer rows below it.
   */
  private snapBottomNow(chat: HTMLElement): void {
    this.withSuppressedScrollSave(() => {
      chat.scrollTop = chat.scrollHeight;
      this.followScrollTarget = chat.scrollTop;
      this.followScrollTargetAt = Date.now();
      this.syncScrollMetrics();
      this.revealFieldInTranscript();
    });
  }

  /**
   * The transcript's own last row can be a dialog card taller than the screen. Landing on the
   * bottom puts the caret the reader just tapped back off the top, on every frame of the keyboard
   * animation, over Safari's own reveal: `nearest` moves nothing when the field is in view.
   *
   * Only a form field is revealed. A tap leaves focus on whatever it hit, a thinking block's summary
   * or a row's button, and revealing that pulled every bottom hold back up to it: while a reply
   * streamed, each new line painted pushed below the activity strip, sprang back a frame later, and
   * the jump key blinked (owner report, phone, 2026-12-17). A field is revealed in the same call as
   * the hold, growth included, so the frame that paints keeps the caret in view.
   */
  private revealFieldInTranscript(): void {
    const chat = this.chat;
    const focus = deepActiveElement(this.ownerDocument);
    if (chat === undefined || !(focus instanceof HTMLElement) || focus === chat || !composedContains(chat, focus) || !isFormField(focus)) return;
    focus.scrollIntoView({ block: "nearest" });
  }

  private holdBottomEdge(): void {
    const chat = this.chat;
    if (chat === undefined) return;
    const currentHeight = chat.scrollHeight;
    const action = bottomAnchorAction({
      pinnedToBottom: this.pinnedToBottom,
      userScrolling: this.userScrollInFlight,
      previousHeight: this.heightAtLastBottomHold,
      currentHeight,
    });
    this.heightAtLastBottomHold = currentHeight;
    if (action !== "hold-bottom") return;
    this.snapBottomNow(chat);
  }

  private scrollToBottom() {
    if (this.scrollToBottomFrame !== undefined) return;
    this.scrollToBottomFrame = requestAnimationFrame(() => {
      this.scrollToBottomFrame = undefined;
      const chat = this.chat;
      if (!chat) return;
      this.followScrollTarget = chat.scrollHeight;
      this.followScrollTargetAt = Date.now();
      if (!this.followGate.followsNewest(Date.now())) return;
      this.withSuppressedScrollSave(() => {
        chat.scrollTop = chat.scrollHeight;
        this.syncScrollMetrics();
      });
    });
  }

  /** One event in, its one action out, executed through `viewportExecutors`. */
  private dispatchViewport(event: ViewportEvent): ViewportAction {
    const chat = this.chat ?? undefined;
    const decision = viewportDecision({
      state: this.viewportState,
      event,
      window: {
        hasOlder: this.hasMore,
        hasNewer: this.hasNewer,
        loading: this.loadingMore || this.loadMoreRequested || this.newerRequested,
        held: isHeld(this.pageRetry),
        extended: this.messageEnd - this.messageStart > TRANSCRIPT_SPAN_CAP,
      },
      measured: chat !== undefined && chat.clientHeight > 0,
      fillsViewport: chat !== undefined && !doesNotFillViewport(chat),
      opening: this.transcriptLoading || this.transcriptFailed !== undefined,
    });
    const wasRestoring = isRestoring(this.viewportState);
    this.viewportState = decision.next;
    if (wasRestoring && !isRestoring(decision.next)) this.forgetPendingRestore();
    return decision.action;
  }

  /**
   * The remembered spot belongs to the restore: whatever ends the restore (a jump, the reader's
   * scroll, the spot found or given up) forgets it, so a page that lands later cannot move the
   * reader there (review 9f8186d0: a jump during a restore left the spot armed, and the reader was
   * moved to it after scrolling on).
   */
  private forgetPendingRestore(): void {
    this.pendingScrollRestoreSessionId = undefined;
    this.pendingScrollRestorePosition = undefined;
    if (this.restoreScrollFrame === undefined) return;
    cancelAnimationFrame(this.restoreScrollFrame);
    this.restoreScrollFrame = undefined;
  }

  /**
   * One event in, its one action out, executed here.
   *
   * Dispatching at a call site that only executed the action it happened to expect is
   * what stranded a page request: the policy would say "load the newer page" while the
   * history caller executed nothing, and the state sat in flight with no fetch behind it.
   */
  private runViewport(event: ViewportEvent): void {
    if (this.viewportHidden) return;
    const action = this.dispatchViewport(event);
    if (this.viewportExecutors[action]()) return;
    this.dispatchViewport({ kind: "pageFailed" });
  }

  /** Read on page arrival, not request: the reader can reverse direction while the page travels. */
  readingFence(key: string, side: TrimSide): ReadingFence | undefined {
    const chat = this.chat;
    if (!chat || key !== this.scrollScopeKey || this.messageEnd <= this.messageStart || isRestoring(this.viewportState)) return undefined;
    if (side === "top" && this.pinnedToBottom) return undefined;
    const entryId = bufferedEntry(chat, side, index => this.groupedMessagesInput?.[index - this.groupedMessagesStart]?.meta?.entryId);
    return { entryId, edge: side === "top" ? this.messageStart : this.messageEnd - 1 };
  }

  private get scrollScopeKey(): string {
    return machineSessionKey(this.machineId, this.sessionId);
  }

  /** Drop the saved places of the sessions a loaded listing of the folder `cwd` no longer holds. */
  pruneScrollPositions(sessionIds: Iterable<string>, cwd: string): number {
    const known = new Set<string>();
    for (const id of sessionIds) known.add(machineSessionKey(this.machineId, id));
    return this.scrollController.prune(known, this.machineId, cwd);
  }

  restoreScrollPosition() {
    const sessionId = this.sessionId;
    this.dispatchViewport({ kind: "opened", saved: this.openViewportEvent() });
    if (this.restoreScrollFrame !== undefined) cancelAnimationFrame(this.restoreScrollFrame);
    this.restoreScrollFrame = requestAnimationFrame(() => {
      this.restoreScrollFrame = undefined;
      if (this.sessionId !== sessionId) return;
      this.withSuppressedScrollSave(() => {
        const result = this.scrollController.restorePosition(this.scrollScopeKey, this.chat, this.scrollAnchorElements(), { fallbackToBottom: this.shouldFallbackToBottomForMissingAnchor() });
        this.handleScrollRestoreResult(sessionId, result);
      });
    });
  }

  private continuePendingScrollRestore(): void {
    const sessionId = this.pendingScrollRestoreSessionId;
    const position = this.pendingScrollRestorePosition;
    if (sessionId === undefined || position === undefined || sessionId !== this.sessionId || this.restoreScrollFrame !== undefined) return;
    this.restoreScrollFrame = requestAnimationFrame(() => {
      this.restoreScrollFrame = undefined;
      if (this.sessionId !== sessionId) return;
      this.withSuppressedScrollSave(() => {
        const result = this.scrollController.restoreExplicitPosition(position, this.chat, this.scrollAnchorElements(), { fallbackToBottom: this.shouldFallbackToBottomForMissingAnchor() });
        this.handleScrollRestoreResult(sessionId, result);
      });
    });
  }

  /**
   * A stored spot stays owed until the session's opening read has landed, like a skipped one, and the
   * transcriptLoading change in updated() restores it again then. Not restored, the restore ran on an
   * empty window, found nothing above, and would have settled at the bottom. Restored, the reader sees
   * it at once, but the read can still take the window it was found in: a cap trimming the top of a
   * longer cached window, or the newest page over a window that does not touch it. Settled, the reader
   * was left wherever that put them; owed, the spot is found again, or paged to (review of r167).
   */
  private handleScrollRestoreResult(sessionId: string, result: ChatScrollRestoreResult): void {
    this.syncScrollMetrics();
    const unresolved = result.status === "skipped" || this.transcriptLoading;
    const deferred = unresolved && isRestoring(this.viewportState) ? this.scrollController.readPosition(this.scrollScopeKey) : undefined;
    const deferredAnchor = deferred?.mode === "anchor" ? deferred : undefined;
    if (deferredAnchor !== undefined) {
      this.pendingScrollRestoreSessionId = sessionId;
      this.pendingScrollRestorePosition = deferredAnchor;
      return;
    }
    if (result.status !== "missing") {
      this.updatePinnedToBottomAfterRestore(result.status);
      this.runViewport({ kind: "restoreSettled", landed: this.pinnedToBottom ? "bottom" : "spot" });
      if (result.status === "restored" || result.status === "bottom") this.cancelPrependRestore();
      return;
    }

    const action = this.dispatchViewport({ kind: "anchorMissing" });
    if (action === "snap-bottom") {
      this.scrollToBottom();
      return;
    }
    if (!isRestoring(this.viewportState)) return;
    this.pinnedToBottom = false;
    this.pendingScrollRestoreSessionId = sessionId;
    this.pendingScrollRestorePosition = result.position;
    if (!this.viewportExecutors[action]()) this.dispatchViewport({ kind: "pageFailed" });
  }

  private shouldFallbackToBottomForMissingAnchor(): boolean {
    if (!this.hasMore) return true;
    return this.pinnedToBottom;
  }

  /** The stored mode decides the landing; the event carries it so the state is set. */
  private openViewportEvent(): "bottom" | "anchor" | "absent" {
    const stored = this.scrollController.readPosition(this.scrollScopeKey);
    if (stored === undefined) return "absent";
    return stored.mode === "bottom" ? "bottom" : "anchor";
  }

  private updatePinnedToBottomAfterRestore(status: Exclude<ChatScrollRestoreResult["status"], "missing">): void {
    if (status === "bottom") this.pinnedToBottom = !this.hasNewer;
    else if (status === "restored") this.pinnedToBottom = !this.hasNewer && this.isNearBottom();
    else this.pinnedToBottom = this.pinnedToBottom && !this.hasNewer;
  }

  private syncScrollMetrics(): void {
    const chat = this.chat;
    if (chat === undefined) return;
    this.lastScrollTop = chat.scrollTop;
    this.lastClientHeight = chat.clientHeight;
  }

  /**
   * Ends a prepend's settle and releases its holds: the settle's last frame releases them only for
   * its own token, so a settle ended early releases them here.
   */
  private cancelPrependRestore(): void {
    this.prependRestoreToken += 1;
    this.prependSettleWritten = undefined;
    this.releasePrependHolds();
  }

  /**
   * The reader's own scroll asks for pages and is saved while a settle runs. The settle keeps running:
   * it follows that scroll instead of writing it back (`anchorAfterReaderScroll`).
   */
  private releasePrependHolds(): void {
    this.suppressLoadMoreRequests = false;
    this.suppressScrollSave = false;
  }

  capturePrependScrollAnchor(): PrependScrollAnchor | undefined {
    const chat = this.chat;
    if (!chat) return undefined;
    return capturePrependScrollAnchor(chat, this.scrollMarkers());
  }

  /**
   * Holds the rows a page was prepended above in place for a few frames while late layout settles: the
   * new rows' text renders after the first restore, in their own updates. Each later frame first
   * carries the reader's scroll since its last write into the anchor (our own `holdThePlace` moves are
   * not theirs) and writes only what layout moved; after a frame the reader moved in, it re-anchors on
   * the row now at the top, so an image loading between them and the old row cannot move them.
   * It wrote the anchor back every frame, undoing the reader's wheel or swipe for half a second after
   * each earlier page; ending it at the reader's first wheel instead let the new page's text push the
   * rows under them about 15,000 px on a text-heavy session. It ends once the window it was captured for
   * is replaced (a later start: the newest page), where its bottom-distance fallback put the reader at
   * the newest page's top (2026-10-27).
   */
  restorePrependScrollAnchor(anchor: PrependScrollAnchor | undefined): void {
    if (!this.chat || !anchor) return;
    this.suppressLoadMoreRequests = true;
    this.suppressScrollSave = true;
    const token = this.prependRestoreToken + 1;
    this.prependRestoreToken = token;
    const windowStart = this.messageStart;
    let target = anchor;
    this.prependSettleWritten = undefined;
    let frames = 0;
    const settle = () => {
      const chat = this.chat;
      if (!chat || token !== this.prependRestoreToken) return;
      const card = target.waitingCard;
      if (this.messageStart > windowStart || (card !== undefined && (!chat.contains(card) || this.pinnedToBottom))) {
        this.cancelPrependRestore();
        return;
      }
      const moved = this.prependSettleWritten === undefined ? 0 : chat.scrollTop - this.prependSettleWritten;
      if (moved !== 0) target = anchorAfterReaderScroll(target, moved);
      const before = chat.scrollTop;
      const marker = target.markerId === undefined ? card : this.scrollMarkerAt(target.markerId);
      restorePrependScrollAnchor(chat, target, marker);
      if (chat.scrollTop !== before) this.lastScrollTop = chat.scrollTop;
      if (moved !== 0) target = (card === undefined ? undefined : captureWaitingAnchor(chat)) ?? this.capturePrependScrollAnchor() ?? target;
      this.prependSettleWritten = chat.scrollTop;
      frames += 1;
      if (frames < PREPEND_RESTORE_SETTLE_FRAMES) {
        requestAnimationFrame(settle);
        return;
      }
      requestAnimationFrame(() => {
        if (token !== this.prependRestoreToken) return;
        this.prependSettleWritten = undefined;
        this.releasePrependHolds();
      });
    };
    settle();
  }

  saveScrollPosition(scopeKey = this.scrollScopeKey, endsBeforeNewest = this.hasNewer, cwd = this.sessionCwd) {
    if (this.sessionId === "") return;
    this.scrollController.savePosition(scopeKey, this.chat, this.scrollAnchorElements(), { endsBeforeNewest, cwd });
  }

  private scheduleScrollPositionSave() {
    const scopeKey = this.scrollScopeKey;
    this.scrollController.scheduleSave(scopeKey, (scheduledKey) => {
      if (this.scrollScopeKey === scheduledKey) this.saveScrollPosition(scheduledKey);
    });
  }

  private scrollMarkers(): HTMLElement[] {
    return Array.from(this.renderRoot.querySelectorAll<HTMLElement>(".scroll-marker"));
  }

  private scrollMarkerAt(markerId: string): HTMLElement | undefined {
    return this.scrollMarkers().find((marker) => marker.dataset["markerId"] === markerId);
  }

  private firstVisibleArticle(): HTMLElement | undefined {
    const chat = this.chat;
    if (chat === undefined) return undefined;
    const primaryArticles = Array.from(this.renderRoot.querySelectorAll<HTMLElement>("article.msg"));
    return findFirstVisibleArticle(chat, primaryArticles) ?? findFirstVisibleArticle(chat, this.articles());
  }

  private articles(): HTMLElement[] {
    return Array.from(this.renderRoot.querySelectorAll<HTMLElement>("article.msg, details.msg"));
  }

  private scrollAnchorElements(): HTMLElement[] {
    return Array.from(this.renderRoot.querySelectorAll<HTMLElement>("[data-scroll-anchor-id]"));
  }

  private withSuppressedScrollSave(callback: () => void) {
    this.suppressScrollSave = true;
    callback();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.suppressScrollSave = false;
      });
    });
  }

  /** The live group is named by its first event, which stays put while events join; a finished group by its last, which stays put while older events join. */
  private groupDisclosureKey(firstKey: string, lastKey: string, defaultOpen: boolean): string {
    return defaultOpen ? `${this.sessionId}:live:${firstKey}` : `${this.sessionId}:${lastKey}`;
  }

  static override styles = [chatStyles, openingMarkStyles, pageScrollerStyles];
}


/** A plugin's words about what else is running, kept whole while the state label gives way. */
function renderActivityNote(notes: string | undefined): TemplateResult | null {
  return notes === undefined ? null : html`<span class="activity-note"> · ${notes}</span>`;
}




function scrollMetrics(chat: HTMLElement): ViewportMetrics {
  return { scrollTop: chat.scrollTop, scrollHeight: chat.scrollHeight, clientHeight: chat.clientHeight };
}

function firstTouchY(event: TouchEvent): number | undefined {
  const touches: unknown = event.touches;
  if (typeof TouchList !== "undefined" && touches instanceof TouchList) return touches[0]?.clientY;
  return undefined;
}


/** How long a run has been going, in the shortest form that stays readable. */
export function runDuration(elapsedMs: number): string {
  const seconds = Math.max(0, Math.round(elapsedMs / 1000));
  if (seconds < 60) return `${String(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ${String(seconds % 60)}s`;
  return `${String(Math.floor(minutes / 60))}h ${String(minutes % 60)}m`;
}

export const LONG_TURN_AFTER_MS = 10 * 60 * 1000;

export function turnElapsedLabel(startedAtMs: number | undefined, nowMs: number): { text: string; long: boolean } | undefined {
  if (startedAtMs === undefined) return undefined;
  const elapsedMs = Math.max(0, nowMs - startedAtMs);
  if (elapsedMs < 5000) return undefined;
  return { text: runDuration(elapsedMs), long: elapsedMs >= LONG_TURN_AFTER_MS };
}

/**
 * The working row's mark: PI WEB's dots, or what an extension set with `setWorkingIndicator`
 * (extension-ui-counterpart.md): no frames, no mark; otherwise its first frame stands still.
 * shortcut: frames do not animate; cycle them on a timer if an extension's mark needs motion.
 */
function workingMark(frames: readonly string[] | undefined) {
  if (frames === undefined) return html`<span class="state-dots"><span class="state-dot"></span><span class="state-dot"></span><span class="state-dot"></span></span>`;
  const frame = frames[0];
  return frame === undefined ? null : html`<span class="working-mark" aria-hidden="true">${frame}</span>`;
}

const DOCK_MARKS: Readonly<Record<SessionActivityCategory, (frames: readonly string[] | undefined) => unknown>> = {
  working: (frames) => workingMark(frames),
  opening: () => renderOpeningSpinner(),
  asking: () => html`<span class="dot"></span>`,
  error: () => html`<span class="dot"></span>`,
  busy: () => html`<span class="dot"></span>`,
  idle: () => html`<span class="dot"></span>`,
};

/** The dock's mark for a category: work in progress animates, an opening runtime wears the tap's spinner, the rest is a dot in its colour. */
function dockMark(category: SessionActivityCategory, frames: readonly string[] | undefined) {
  return DOCK_MARKS[category](frames);
}
