import { html } from "lit";
import type { ConversationSnapshot } from "../../../core.js";
import { machineSessionKey } from "../machineKeys";
import type { ChatView } from "../components/ChatView";
import "../components/ChatView";

type Controls = Pick<ChatView, "onLoadMore" | "onLoadNewer" | "onJumpToNewest" | "onAnswerDialog" | "onCancelDialog" |
  "onDialogKey" | "onDialogLine" | "onDialogWidth" | "onClearServerQueue" | "onTakeBack" | "deferredImageUrl">;
type Extras = Partial<Pick<ChatView, "startsIn" | "messageNotes" | "activityNotes" | "isPluginCommand" | "onFocusComposer" |
  "onQuoteSelection" | "onResendMessage" | "onSendMessage" | "onInsertIntoComposer" | "findMessageRenderer" | "pluginsIncomplete" |
  "findCodeFenceRenderer" | "findToolRenderer" | "rendererSession" | "messageActions" | "pluginName" | "onMessageActionFailed" | "machineSocketConnecting">>;

const noPluginCommand = () => false;

/** A host chooses its controls and extension points, not a second projection of the conversation. */
export function transcriptView(view: ConversationSnapshot, controls: Controls, extras: Extras) {
  return html`<chat-view
    .machineId=${view.machineId} .sessionId=${view.sessionId} .sessionCwd=${view.cwd}
    .messages=${view.messages} .messageStart=${view.start} .messageEnd=${view.end} .messageTotal=${view.total}
    .hasMore=${view.start > 0} .hasNewer=${view.end < view.total} .newerCount=${view.newerCount}
    .loadingMore=${view.reading !== undefined} .loadingNewer=${view.reading === "newer"}
    .transcriptLoading=${view.opening} .transcriptFailed=${view.transcriptFailed} .isSendingPrompt=${view.sending}
    .isCompacting=${view.status?.isCompacting === true} .pendingMessageCount=${view.status?.pendingMessageCount ?? 0}
    .status=${view.status} .activity=${view.activity} .pendingDialogs=${view.pendingDialogs} .commandLedger=${view.commandReceipts}
    .cardDraftSessionId=${machineSessionKey(view.machineId, view.sessionId)} .deferredImageUrl=${controls.deferredImageUrl}
    .onLoadMore=${controls.onLoadMore} .onLoadNewer=${controls.onLoadNewer} .onJumpToNewest=${controls.onJumpToNewest}
    .onAnswerDialog=${controls.onAnswerDialog} .onCancelDialog=${controls.onCancelDialog}
    .onDialogKey=${controls.onDialogKey} .onDialogLine=${controls.onDialogLine} .onDialogWidth=${controls.onDialogWidth}
    .onClearServerQueue=${controls.onClearServerQueue} .onTakeBack=${controls.onTakeBack}
    .startsIn=${extras.startsIn} .messageNotes=${extras.messageNotes ?? []} .activityNotes=${extras.activityNotes ?? []}
    .onResendMessage=${extras.onResendMessage} .isPluginCommand=${extras.isPluginCommand ?? noPluginCommand}
    .onFocusComposer=${extras.onFocusComposer} .onQuoteSelection=${extras.onQuoteSelection}
    .onSendMessage=${extras.onSendMessage} .onInsertIntoComposer=${extras.onInsertIntoComposer}
    .findMessageRenderer=${extras.findMessageRenderer} ?pluginsIncomplete=${extras.pluginsIncomplete}
    .findCodeFenceRenderer=${extras.findCodeFenceRenderer} .findToolRenderer=${extras.findToolRenderer}
    .rendererSession=${extras.rendererSession} .messageActions=${extras.messageActions ?? []} .pluginName=${extras.pluginName}
    .onMessageActionFailed=${extras.onMessageActionFailed} ?machineSocketConnecting=${extras.machineSocketConnecting}
  ></chat-view>`;
}
