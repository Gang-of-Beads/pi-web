import type { PluginPanelSession } from "../../../shared/pluginApiTypes";
import { toolExecutionDisplayStatus, type ChatLine, type ChatPart, type ToolExecutionPart } from "../components/shared";
import type { FollowingCustomRow, MessageRendererViewModel, ToolRendererViewModel } from "./types";

type CustomPart = Extract<ChatPart, { type: "custom" }>;

/** What follows a custom row in one transcript, asked by the row's own part. */
export interface FollowingIndex {
  /** The texts of the user messages after the row, oldest first; none for a part this transcript does not hold. */
  userTexts(part: ChatPart): readonly string[];
  /** The custom rows after the row, oldest first. */
  rows(part: ChatPart): readonly FollowingCustomRow[];
}

/**
 * What follows each custom row of a transcript as loaded. A row is found by the part itself,
 * because a frontend hands a renderer the part it draws, not a position. Build it over the very
 * rows whose parts the frontend later asks about: a copy of a part is another object, misses, and
 * reads as nothing after it. One pass over the rows: every custom card asks on every draw, so the
 * frontend keeps the index for as long as it holds the same rows.
 */
export function followingIndex(rows: readonly ChatLine[]): FollowingIndex {
  const rowOfPart = new Map<ChatPart, number>();
  const userTexts: { row: number; text: string }[] = [];
  const customRows: { row: number; custom: FollowingCustomRow }[] = [];
  rows.forEach((line, row) => {
    for (const part of line.parts) {
      if (part.type !== "custom") continue;
      rowOfPart.set(part, row);
      customRows.push({ row, custom: { tag: part.tag, kind: part.kind, payload: part.payload } });
    }
    if (line.role === "user") userTexts.push({ row, text: line.parts.map((part) => (part.type === "text" ? part.text : "")).join("") });
  });
  return {
    userTexts: (part) => {
      const at = rowOfPart.get(part);
      return at === undefined ? [] : userTexts.filter((entry) => entry.row > at).map((entry) => entry.text);
    },
    rows: (part) => {
      const at = rowOfPart.get(part);
      return at === undefined ? [] : customRows.filter((entry) => entry.row > at).map((entry) => entry.custom);
    },
  };
}

/** The conversation a row is drawn in, as far as a renderer is told of it. */
export interface MessageRendererScope {
  readonly sessionId: string;
  readonly streaming: boolean;
  readonly following: FollowingIndex;
  /** The session read as the renderer's plugin; absent where the frontend binds none. */
  readonly session: PluginPanelSession | undefined;
  readonly insertIntoComposer: ((text: string) => void) | undefined;
  readonly sendMessage: ((text: string) => void | Promise<void>) | undefined;
}

/** What a message renderer is handed for one custom row, the same from every frontend. */
export function messageRendererView(part: CustomPart, scope: MessageRendererScope): MessageRendererViewModel {
  return {
    sessionId: scope.sessionId,
    messageId: "",
    tag: part.tag,
    payload: part.payload,
    streaming: scope.streaming,
    createdAt: undefined,
    insertIntoComposer: scope.insertIntoComposer,
    sendMessage: scope.sendMessage,
    followingUserTexts: scope.following.userTexts(part),
    followingRows: scope.following.rows(part),
    kind: part.kind,
    ...(part.drawn === undefined ? {} : { drawn: part.drawn }),
    ...(scope.session === undefined ? {} : { session: scope.session }),
  };
}

/** What a tool renderer is handed for one tool call, the same from every frontend. */
export function toolRendererView(part: ToolExecutionPart, scope: Pick<MessageRendererScope, "streaming" | "session">): ToolRendererViewModel {
  return {
    toolName: part.toolName,
    status: toolExecutionDisplayStatus(part.status, scope.streaming),
    args: part.args,
    details: part.details,
    resultText: part.resultText,
    ...(scope.session === undefined ? {} : { session: scope.session }),
  };
}
