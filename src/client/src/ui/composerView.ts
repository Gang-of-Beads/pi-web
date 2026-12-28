import { html } from "lit";
import type { ConversationSnapshot } from "../../../core.js";
import type { ComposerDelivery, PromptEditor } from "../components/PromptEditor";
import "../components/PromptEditor";
import { deferredImagePath } from "../api/urls";
import { rowedClientMessageIds } from "../messageDelivery";
import type { PromptHistoryEntry } from "../promptHistory";
import { sentPromptOf } from "../resendMessage";

type ComposerControls = Pick<PromptEditor, "onLocalCommand" | "onPluginNotice" | "onSelectModel" | "onSelectThinking"> & {
  delivery: ComposerDelivery;
  location?: { cwd: string | undefined; projectId: string | undefined; workspaceId: string | undefined };
  composerContributions?: PromptEditor["composerContributions"];
};

const PROMPT_HISTORY_PROP_LIMIT = 50;
const history = new WeakMap<ConversationSnapshot["messages"], { machineId: string; sessionId: string; cwd: string; prompts: PromptHistoryEntry[] }>();

/** A transcript image is fetched only on recall. Its path belongs to the machine, session and working directory that produced the row. */
function sessionPrompts({ messages, machineId, sessionId, cwd }: ConversationSnapshot): PromptHistoryEntry[] {
  const previous = history.get(messages);
  if (previous?.machineId === machineId && previous.sessionId === sessionId && previous.cwd === cwd) return previous.prompts;
  const prompts: PromptHistoryEntry[] = [];
  const seen = new Set<string>();
  const session = { id: sessionId, cwd };
  for (let index = messages.length - 1; index >= 0 && prompts.length < PROMPT_HISTORY_PROP_LIMIT; index -= 1) {
    const line = messages[index];
    if (line?.role !== "user" || line.meta?.echo === true) continue;
    const text = (line.parts.find(part => part.type === "text")?.text ?? "").trim();
    const images = sentPromptOf(line, ref => deferredImagePath(session, ref, machineId))?.images ?? [];
    if (images.length > 0) {
      prompts.push({ text, attachments: { kept: "transcript", images } });
      continue;
    }
    if (text === "" || seen.has(text)) continue;
    seen.add(text);
    prompts.push({ text });
  }
  history.set(messages, { machineId, sessionId, cwd, prompts });
  return prompts;
}

export function composerView(view: ConversationSnapshot, controls: ComposerControls) {
  const location = controls.location ?? view;
  return html`<prompt-editor
    .rowedMessageIds=${rowedClientMessageIds(view.messages, view.status?.queuedMessages ?? [])}
    .sessionId=${view.sessionId} .cwd=${location.cwd} .sessionPrompts=${sessionPrompts(view)}
    .machineId=${view.machineId} .projectId=${location.projectId} .workspaceId=${location.workspaceId}
    .canSteer=${view.status?.isStreaming === true} .isCompacting=${view.status?.isCompacting === true}
    .canStop=${view.active} .status=${view.status} .statusArrival=${view.statusArrival}
    .availableThinkingLevels=${view.thinkingLevels} .sending=${view.sending}
    .onLocalCommand=${controls.onLocalCommand} .delivery=${controls.delivery}
    .onSelectModel=${controls.onSelectModel} .onSelectThinking=${controls.onSelectThinking}
    .composerContributions=${controls.composerContributions ?? []} .onPluginNotice=${controls.onPluginNotice}
  ></prompt-editor>`;
}
