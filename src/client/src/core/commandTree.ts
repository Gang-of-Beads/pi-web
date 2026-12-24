import type { ConversationTree } from "../../../core.js";
import type { SessionTreeSnapshot } from "../../../shared/apiTypes";
import type { SessionControllerDependencies } from "../controllers/sessionController";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { deepFrozen } from "../runtime/deepFrozen";

type Client = Pick<ClientRuntime, "state" | "sessions" | "conversations">;
type Handle = NonNullable<ReturnType<Client["conversations"]["current"]>>;
type ReturnQueue = NonNullable<SessionControllerDependencies["returnQueuedToComposer"]>;

/** A saved callback must not navigate a new tree in the same session, even when the leaf is unchanged. */
export function commandTree(client: Client, handle: Handle, returnQueue: ReturnQueue): () => ConversationTree | undefined {
  const trees = new WeakMap<SessionTreeSnapshot, ConversationTree>();
  return () => {
    const view = handle.snapshot();
    const tree = client.state.treeDialog;
    if (view === undefined || view.archived || view.pending || tree === undefined) return undefined;
    const known = trees.get(tree);
    if (known !== undefined) return known;
    const current = () => client.conversations.current() === handle && client.state.treeDialog === tree && client.state.selectedSession?.archived !== true;
    const requireEntry = (id: string) => {
      if (!current() || !tree.nodes.some(node => node.id === id)) throw new Error("This tree entry is no longer available.");
    };
    const result = Object.freeze<ConversationTree>({
      ...deepFrozen(structuredClone(tree)),
      navigate: async (id, summary) => {
        requireEntry(id);
        return Object.freeze(await client.sessions.navigateTree(id, summary));
      },
      fork: async id => {
        requireEntry(id);
        const answer = await client.sessions.forkFromTree(id);
        return answer.cancelled ? { cancelled: true } : { cancelled: false, sessionId: answer.session.id };
      },
      abort: async () => {
        if (!current()) return false;
        const lines = client.state.messages;
        const queued = await client.sessions.abortTreeNavigation();
        await returnQueue({ machineId: view.machineId, sessionId: view.sessionId }, queued, lines);
        return true;
      },
      close: () => { if (current()) client.sessions.closeTreeDialog(); },
    });
    trees.set(tree, result);
    return result;
  };
}
