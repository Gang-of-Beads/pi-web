import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { ConversationVisit } from "../../../core.js";
import type * as Kit from "../../../ui/transcript.js";
import type { ChatView } from "../components/ChatView";
import { machineSessionKey } from "../machineKeys";
import { describeError } from "../notice";
import { transcriptView } from "./transcriptView";

/** Bound to one visit: navigating the host never repurposes the controls of a previous conversation. */
@customElement("pi-web-transcript")
class TranscriptElement extends LitElement {
  @property({ attribute: false }) visit: ConversationVisit | undefined;
  @property({ attribute: false }) onFocusComposer?: () => void;
  @property({ attribute: false }) onQuoteSelection?: (text: string) => void;
  @query("chat-view") private chat?: ChatView;
  @state() private failure = "";
  private release: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.follow();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.release?.();
    this.release = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("visit")) {
      this.failure = "";
      if (this.isConnected) this.follow();
    }
  }

  private follow(): void {
    this.release?.();
    const visit = this.visit;
    if (visit === undefined) return;
    const changed = visit.onDidChange(() => {
      if (this.visit !== visit) return;
      if (visit.snapshot() === undefined) {
        this.release?.();
        this.release = undefined;
      }
      this.requestUpdate();
    });
    const protect = visit.protectHistory(side => {
      const view = visit.snapshot();
      if (view === undefined || visit !== this.visit || this.chat === undefined || this.chat.clientHeight === 0) return undefined;
      const edge = this.chat.readingFence(machineSessionKey(view.machineId, view.sessionId), side);
      return edge === undefined ? undefined : edge.entryId ?? null;
    });
    this.release = () => { changed(); protect(); };
  }

  override render() {
    const visit = this.visit;
    const view = visit?.snapshot();
    if (visit === undefined || view === undefined) return nothing;
    const live = () => this.isConnected && this.visit === visit && visit.snapshot() !== undefined;
    const perform = (action: () => Promise<void>) => {
      if (!live()) return;
      this.failure = "";
      void action().catch((error: unknown) => { if (live()) this.failure = describeError(error); });
    };
    const transcript = transcriptView(view, {
      onLoadMore: () => { perform(() => visit.earlier()); },
      onLoadNewer: () => { perform(() => visit.newer()); },
      onJumpToNewest: () => { perform(() => visit.newest()); },
      onAnswerDialog: (id, value) => live() ? visit.answerDialog(id, value) : undefined,
      onCancelDialog: id => live() ? visit.cancelDialog(id) : undefined,
      onDialogKey: (id, key) => live() ? visit.sendDialogKey(id, key) : undefined,
      onDialogLine: (id, line, text) => live() ? visit.selectDialogLine(id, line, text) : undefined,
      onDialogWidth: (id, width) => live() ? visit.resizeDialogScreen(id, width) : undefined,
      deferredImageUrl: ref => visit.imageUrl(ref),
      ...(!view.archived && {
        onClearServerQueue: () => { perform(() => visit.clearQueue()); },
        onTakeBack: (id: string) => {
          perform(async () => {
            if (await visit.takeBack(id, view) === "notWritten") throw new Error("This browser could not store the take-back, so the message was not taken back.");
          });
        },
      }),
    }, {
      ...(this.onFocusComposer !== undefined && { onFocusComposer: () => { if (live()) this.onFocusComposer?.(); } }),
      ...(this.onQuoteSelection !== undefined && { onQuoteSelection: (text: string) => { if (live()) this.onQuoteSelection?.(text); } }),
    });
    return html`${keyed(visit, transcript)}${this.failure ? html`<div role="alert">${this.failure}</div>` : nothing}`;
  }

  static override styles = css`
    :host { display: flex; flex-direction: column; min-height: 0; color: var(--pi-text); line-height: var(--pi-leading-tight); }
    chat-view { flex: 1 1 auto; min-height: 0; }
    [role="alert"] { color: var(--pi-danger); }
  `;
}

export const Transcript: typeof Kit.Transcript = TranscriptElement;
