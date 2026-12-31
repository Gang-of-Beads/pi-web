import type { ConversationSnapshot, ConversationVisit, ModelChoiceResult } from "../../../core.js";
import type { SessionController } from "../controllers/sessionController";
import { deepFrozen } from "../runtime/deepFrozen";

type Choices = Pick<ConversationVisit, "listCommands" | "modelCatalog" | "thinkingLevels" | "setModel" | "setThinkingLevel">;
type Sessions = Pick<SessionController, "untilStarted" | keyof Choices>;

/** Waiting for a session id must not retarget a choice to a later visit, even if the same session reopened. */
export function conversationChoices(sessions: Sessions, snapshot: () => ConversationSnapshot | undefined): Choices {
  async function request<T>(run: () => Promise<T>) {
    if (snapshot()?.pending === true) await sessions.untilStarted();
    const view = snapshot();
    if (view === undefined) return { kind: "left" } as const;
    if (view.archived || view.pending) return { kind: "unavailable" } as const;
    const result = await run();
    return snapshot() === undefined ? { kind: "left" } as const : deepFrozen(result);
  }

  async function change(scope: unknown, run: () => ReturnType<Sessions["setModel"]>): Promise<ModelChoiceResult> {
    if (snapshot() === undefined) return { kind: "left" };
    if (scope !== "session" && scope !== "remember") return { kind: "invalidScope" };
    const result = await request(run);
    if (result.kind === "failed") return { kind: "unconfirmed", reason: result.reason };
    return result.kind === "answered" ? { kind: "applied" } : result;
  }

  return {
    listCommands: () => request(() => sessions.listCommands()),
    modelCatalog: () => request(() => sessions.modelCatalog()),
    thinkingLevels: () => request(() => sessions.thinkingLevels()),
    setModel: (provider, modelId, scope) => change(scope, () => sessions.setModel(provider, modelId, scope)),
    setThinkingLevel: (level, scope) => change(scope, () => sessions.setThinkingLevel(level, scope)),
  };
}
