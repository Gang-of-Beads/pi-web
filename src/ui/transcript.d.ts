/** The official transcript without application navigation or a composer. Assign a live visit and give the element a height. */
import type { ConversationVisit } from "../core.js";

export interface Transcript extends HTMLElement {
  /** Leaving the visit clears the view. Assigning another visit is an application decision. */
  visit: ConversationVisit | undefined;
  onFocusComposer?: () => void;
  onQuoteSelection?: (text: string) => void;
}
export declare const Transcript: new () => Transcript;
