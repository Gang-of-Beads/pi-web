/** Optional native input. A mounted editor follows exactly one draft and does not start a client. */
import type { ConversationVisit } from "../core.js";

export interface Composer extends HTMLElement {
  visit: ConversationVisit | undefined;
  /** Required for a message with attachments. Never inferred from file type. */
  attachmentDelivery: "inline" | "folder" | undefined;
  /** Return true only if the application handled this text and the draft should clear. */
  onLocalCommand?: (text: string) => boolean;
  onSelectModel?: () => void;
  onSelectThinking?: () => void;
  /** False when the editor is not mounted for a live, writable visit. */
  focusInput(): boolean;
  pasteText(text: string): boolean;
}
export declare const Composer: new () => Composer;
