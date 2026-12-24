import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { ConversationVisit, ConversationWords } from "../../../core.js";
import type * as Kit from "../../../ui/composer.js";
import type { ComposerDelivery, PromptEditor } from "../components/PromptEditor";
import { describeError } from "../notice";
import { composerView } from "./composerView";

interface Binding {
  visit: ConversationVisit;
  delivery: ComposerDelivery;
  release: () => void;
}

/** The editor and its callbacks have the same lifetime. A reconnect needs a new editor because the old one released its document. */
@customElement("pi-web-composer")
class ComposerElement extends LitElement {
  @property({ attribute: false }) visit: ConversationVisit | undefined;
  @property({ attribute: false }) attachmentDelivery: Kit.Composer["attachmentDelivery"];
  @property({ attribute: false }) onLocalCommand?: (text: string) => boolean;
  @property({ attribute: false }) onSelectModel?: () => void;
  @property({ attribute: false }) onSelectThinking?: () => void;
  @query("prompt-editor") private editor?: PromptEditor;
  @state() private failure = "";
  private feedbackRevision = 0;
  private binding: Binding | undefined;
  private stopWatching: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.leave();
    super.disconnectedCallback();
  }

  private feedback(message = ""): number {
    this.failure = message;
    return ++this.feedbackRevision;
  }

  private leave(): void {
    this.feedback();
    this.stopWatching?.();
    this.stopWatching = undefined;
    this.binding?.release();
    this.binding = undefined;
  }

  protected override willUpdate(changes: PropertyValues<this>): void {
    if (changes.has("visit")) this.leave();
    const visit = this.visit;
    if (!this.isConnected || visit === undefined) return;
    this.stopWatching ??= visit.onDidChange(() => { this.requestUpdate(); });
    if (visit.snapshot()?.archived !== false) {
      this.binding?.release();
      this.binding = undefined;
      this.feedback();
      return;
    }
    this.binding ??= this.bind(visit);
  }

  private current(visit: ConversationVisit | undefined): PromptEditor | undefined {
    if (!this.isConnected || visit === undefined || visit !== this.visit || visit !== this.binding?.visit) return undefined;
    const view = visit.snapshot();
    if (view === undefined || view.archived || this.editor?.showsScope(view) !== true) return undefined;
    return this.editor;
  }

  focusInput(): boolean {
    const editor = this.current(this.visit);
    if (editor === undefined) return false;
    editor.focusInput();
    return true;
  }

  pasteText(text: string): boolean {
    const editor = this.current(this.visit);
    if (editor === undefined || typeof text !== "string") return false;
    editor.pasteText(text);
    return true;
  }

  private receive(visit: ConversationVisit, words: ConversationWords): boolean {
    const editor = this.current(visit);
    if (editor?.showsScope(words) !== true) return false;
    if (words.reason === "insert") editor.pasteText(words.text);
    else if (words.reason === "replace") editor.replaceText(words.text);
    else editor.takeBack({ ...words, attachments: words.attachments ?? [] });
    return true;
  }

  private bind(visit: ConversationVisit): Binding | undefined {
    const release = visit.draft.attach(words => this.receive(visit, words));
    if (release === undefined) return undefined;
    const live = () => this.binding?.delivery === delivery && this.current(visit) !== undefined;
    const delivery: ComposerDelivery = {
      send: async ({ text, files, behavior }) => {
        if (!live()) return { kind: "left" };
        this.feedback();
        const join = behavior === undefined ? {} : { behavior };
        if (files === undefined) return visit.send({ text, ...join });
        const mode = this.attachmentDelivery;
        if (mode !== "inline" && mode !== "folder") return { kind: "invalidFiles", reason: "Choose inline or folder delivery before sending attachments." };
        return visit.send({ text, ...join, files: { delivery: mode, attachments: files.attachments } });
      },
      takeBack: async id => live() ? visit.takeBack(id) : "left",
      stop: async () => {
        if (!live()) return;
        const revision = this.feedback();
        try {
          await visit.stop();
        } catch (error) {
          if (live() && this.feedbackRevision === revision) this.feedback(describeError(error));
        }
      },
    };
    return { visit, delivery, release };
  }

  override render() {
    const binding = this.binding;
    const view = this.visit?.snapshot();
    if (view === undefined || view.archived) return nothing;
    if (binding === undefined) return html`<div role="alert">Another editor has this draft.</div>`;
    const live = () => this.binding === binding && this.current(binding.visit) !== undefined;
    const editor = composerView(view, {
      delivery: binding.delivery,
      onLocalCommand: text => {
        if (!live() || this.onLocalCommand?.(text) !== true) return false;
        this.feedback();
        return true;
      },
      onPluginNotice: message => { if (live()) this.feedback(message); },
      ...(this.onSelectModel === undefined ? {} : { onSelectModel: () => { if (live()) this.onSelectModel?.(); } }),
      ...(this.onSelectThinking === undefined ? {} : { onSelectThinking: () => { if (live()) this.onSelectThinking?.(); } }),
    });
    return html`${this.failure ? html`<div role="alert">${this.failure}</div>` : nothing}${keyed(binding, editor)}`;
  }

  static override styles = css`
    :host { display: block; min-width: 0; color: var(--pi-text); line-height: var(--pi-leading-tight); }
    [role="alert"] { color: var(--pi-danger); }
  `;
}

export const Composer: typeof Kit.Composer = ComposerElement;
