import type { ExtensionDialogAnswer, SessionInfo } from "../../../shared/apiTypes";
import type { AppState } from "../appState";
import { isCachedNewSessionInfo } from "../cachedNewSessions";
import type { SessionController } from "../controllers/sessionController";
import { selectedMachineId } from "../controllers/types";
import { machineSessionKey } from "../machineKeys";
import { sessionLocationVerdict } from "../sessionLocationVerdict";
import { isPendingStartSessionInfo } from "../sessionPersistence";
import { deepFrozen } from "./deepFrozen";
import { notifyAll } from "./notifyAll";

const INPUTS = [
  "selectedMachine", "selectedWorkspace", "selectedSession", "messages", "messagePageStart", "messagePageEnd",
  "messagePageTotal", "newerPendingCount", "pageReadEnd", "isOpeningSession", "transcriptSync", "transcriptFailed",
  "sendingPrompts", "status", "statusArrival", "statusReadFailed", "activity", "pendingDialogs", "availableThinkingLevels",
] as const satisfies readonly (keyof AppState)[];

type Inputs = Pick<AppState, typeof INPUTS[number]>;
type Actions = Pick<SessionController, "loadEarlierMessages" | "loadNewerMessages" | "jumpToNewestMessages" | "answerDialog" | "cancelDialog" | "sendDialogKey" | "selectDialogLine" | "resizeDialogScreen">;

function conversationView(state: Inputs, session: SessionInfo) {
  const machineId = selectedMachineId(state);
  const workspace = sessionLocationVerdict(session.cwd, state.selectedWorkspace?.path) === "described" ? state.selectedWorkspace : undefined;
  return {
    machineId,
    sessionId: session.id,
    cwd: session.cwd,
    workspaceId: workspace?.id,
    projectId: workspace?.projectId,
    pending: isPendingStartSessionInfo(session),
    archived: session.archived === true,
    opening: state.isOpeningSession,
    sending: state.sendingPrompts[session.id] === true,
    messages: state.messages,
    start: state.messagePageStart,
    end: state.messagePageEnd,
    total: state.messagePageTotal,
    newerCount: state.messagePageTotal - state.messagePageEnd + state.newerPendingCount,
    reading: state.pageReadEnd,
    sync: state.transcriptSync?.key === machineSessionKey(machineId, session.id) ? state.transcriptSync : undefined,
    transcriptFailed: state.transcriptFailed,
    status: state.status?.sessionId === session.id ? state.status : undefined,
    statusArrival: state.statusArrival,
    statusReadFailed: state.statusReadFailed,
    activity: state.activity?.sessionId === session.id ? state.activity : undefined,
    pendingDialogs: state.pendingDialogs,
    thinkingLevels: state.availableThinkingLevels,
  } as const;
}

interface ConversationHandle {
  snapshot(): ReturnType<typeof conversationView> | undefined;
  earlier(): Promise<void>;
  newer(): Promise<void>;
  newest(): Promise<void>;
  answer: (id: string, value: ExtensionDialogAnswer) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  key: (id: string, key: string) => Promise<void>;
  line: (id: string, line: number, text: string) => Promise<void>;
  resize: (id: string, width: number) => Promise<void>;
}

interface Visit {
  readonly machineId: string;
  readonly handle: ConversationHandle;
  session: SessionInfo;
}

/** Only a creation receipt proves that different IDs denote the same visit. A draft carried across /new does not. */
function continues(visit: Visit, machineId: string, session: SessionInfo): boolean {
  if (visit.machineId !== machineId) return false;
  if (visit.session.id === session.id) return visit.session.cwd === session.cwd;
  return isPendingStartSessionInfo(visit.session) && isCachedNewSessionInfo(session)
    && session.machineId === machineId && session.startupToken === visit.session.id;
}

/**
 * One selected conversation, many readers. Retire visits synchronously, even for A → B → A
 * within one patch cycle, but notify readers only after the owning controller finishes its work.
 */
export class ConversationSelection {
  private visit: Visit | undefined;
  private readonly listeners = new Set<() => void>();
  private queued = false;
  private disposed = false;

  constructor(private readonly source: () => Inputs, private readonly actions: Actions) {}

  current(): ConversationHandle | undefined {
    if (this.disposed) return undefined;
    const state = this.source();
    const session = state.selectedSession;
    if (session === undefined) {
      this.visit = undefined;
      return undefined;
    }
    const machineId = selectedMachineId(state);
    if (this.visit === undefined || !continues(this.visit, machineId, session)) {
      this.visit = { machineId, session, handle: this.open() };
    } else this.visit.session = session;
    return this.visit.handle;
  }

  /** Borrow the controller's immutable-by-convention rows for Lit's identity-based rendering, never for an external reader. */
  display() {
    const handle = this.current();
    if (handle === undefined || this.visit === undefined) return undefined;
    return { handle, view: conversationView(this.source(), this.visit.session) };
  }

  changed(previous: Inputs): void {
    if (this.disposed) return;
    const next = this.source();
    if (previous.selectedSession !== next.selectedSession || previous.selectedMachine !== next.selectedMachine) this.current();
    if (this.queued || this.listeners.size === 0 || !INPUTS.some((key) => previous[key] !== next[key])) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      notifyAll(this.listeners, undefined, "conversation");
    });
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => undefined;
    const notify = () => { listener(); };
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  }

  dispose(): void {
    this.disposed = true;
    this.visit = undefined;
    this.listeners.clear();
  }

  private open(): ConversationHandle {
    const run = (action: () => Promise<void>) => this.current() === handle ? action() : Promise.resolve();
    const handle: ConversationHandle = {
      snapshot: () => {
        const shown = this.display();
        return shown?.handle === handle ? deepFrozen(structuredClone(shown.view)) : undefined;
      },
      earlier: () => run(() => this.actions.loadEarlierMessages()),
      newer: () => run(() => this.actions.loadNewerMessages()),
      newest: () => run(() => this.actions.jumpToNewestMessages()),
      answer: (id, value) => run(() => this.actions.answerDialog(id, value)),
      cancel: (id) => run(() => this.actions.cancelDialog(id)),
      key: (id, key) => run(() => this.actions.sendDialogKey(id, key)),
      line: (id, line, text) => run(() => this.actions.selectDialogLine(id, line, text)),
      resize: (id, width) => run(() => this.actions.resizeDialogScreen(id, width)),
    };
    return Object.freeze(handle);
  }
}
