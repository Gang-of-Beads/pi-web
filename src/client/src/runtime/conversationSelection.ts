import { isSessionActive } from "../../../shared/activity";
import type { ExtensionDialogAnswer, SessionInfo } from "../../../shared/apiTypes";
import { composerCwd, type AppState } from "../appState";
import { commandsForSession, firstCommandChoice } from "../commandLedger";
import { isCachedNewSessionInfo } from "../cachedNewSessions";
import type { SessionController } from "../controllers/sessionController";
import { selectedMachineId } from "../controllers/types";
import { machineSessionKey } from "../machineKeys";
import { sessionLocationVerdict } from "../sessionLocationVerdict";
import { isPendingStartSessionInfo } from "../sessionPersistence";
import { conversationDelivery, type ConversationDelivery, type DeliveryActions, type RestoreWords } from "./conversationDelivery";
import { deepFrozen } from "./deepFrozen";
import { notifyAll } from "./notifyAll";

const INPUTS = [
  "selectedMachine", "selectedWorkspace", "selectedSession", "messages", "messagePageStart", "messagePageEnd",
  "messagePageTotal", "newerPendingCount", "pageReadEnd", "isOpeningSession", "transcriptSync", "transcriptFailed",
  "commandLedger", "treeDialog", "sendingPrompts", "status", "statusArrival", "statusReadFailed", "activity", "pendingDialogs", "availableThinkingLevels",
] as const satisfies readonly (keyof AppState)[];

type Inputs = Pick<AppState, typeof INPUTS[number]>;
type Actions = DeliveryActions & Pick<SessionController, "loadEarlierMessages" | "loadNewerMessages" | "jumpToNewestMessages" | "answerDialog" | "cancelDialog" | "sendDialogKey" | "selectDialogLine" | "resizeDialogScreen">;

function conversationView(state: Inputs, session: SessionInfo) {
  const machineId = selectedMachineId(state);
  const key = machineSessionKey(machineId, session.id);
  const workspace = sessionLocationVerdict(session.cwd, state.selectedWorkspace?.path) === "described" ? state.selectedWorkspace : undefined;
  const status = state.status?.sessionId === session.id ? state.status : undefined;
  const activity = state.activity?.sessionId === session.id ? state.activity : undefined;
  return {
    machineId,
    sessionId: session.id,
    active: isSessionActive(status, activity),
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
    status,
    statusArrival: state.statusArrival,
    statusReadFailed: state.statusReadFailed,
    activity,
    commandReceipts: commandsForSession(state.commandLedger, key),
    commandChoice: session.archived === true || isPendingStartSessionInfo(session) ? undefined : firstCommandChoice(state.commandLedger, key)?.choice,
    pendingDialogs: state.pendingDialogs,
    thinkingLevels: state.availableThinkingLevels,
  } as const;
}

interface ConversationHandle {
  readonly delivery: ConversationDelivery;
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

type View = ReturnType<typeof conversationView>;
type Row = View["messages"][number];
type Receipt = View["commandReceipts"][number];

/** Keep one immutable copy per source object. A new message must not look like a newly opened dialog. */
function snapshotOf<T extends object | undefined>() {
  const copies = new WeakMap<object, T>();
  return (source: T): T => {
    if (source === undefined) return source;
    const known = copies.get(source);
    if (known !== undefined) return known;
    const copy = deepFrozen(structuredClone(source));
    copies.set(source, copy);
    return copy;
  };
}

class SnapshotCache {
  private readonly row = snapshotOf<Row>();
  private readonly receipt = snapshotOf<Receipt>();
  private readonly dialogs = snapshotOf<View["pendingDialogs"]>();
  private readonly status = snapshotOf<View["status"]>();
  private readonly activity = snapshotOf<View["activity"]>();
  private readonly levels = snapshotOf<View["thinkingLevels"]>();
  private readonly choice = snapshotOf<View["commandChoice"]>();
  private detached: Row[] | undefined;
  private value: View | undefined;

  invalidate(messagesChanged: boolean): void {
    this.value = undefined;
    if (messagesChanged) this.detached = undefined;
  }

  read(state: Inputs, session: SessionInfo): View {
    if (this.value !== undefined) return this.value;
    const { messages, commandReceipts, pendingDialogs, status, activity, thinkingLevels, commandChoice, ...metadata } = conversationView(state, session);
    this.detached ??= messages.map(this.row);
    Object.freeze(this.detached);
    const commands = commandReceipts.map(this.receipt);
    Object.freeze(commands);
    this.value = Object.freeze({
      ...deepFrozen(structuredClone(metadata)),
      messages: this.detached,
      commandReceipts: commands,
      pendingDialogs: this.dialogs(pendingDialogs),
      status: this.status(status),
      activity: this.activity(activity),
      thinkingLevels: this.levels(thinkingLevels),
      commandChoice: this.choice(commandChoice),
    });
    return this.value;
  }
}

interface Visit {
  cache?: SnapshotCache;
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

  constructor(private readonly source: () => Inputs, private readonly actions: Actions, private readonly restore: RestoreWords) {}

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

  changed(previous: Inputs): void {
    if (this.disposed) return;
    const next = this.source();
    if (previous.selectedSession !== next.selectedSession || previous.selectedMachine !== next.selectedMachine) this.current();
    const cache = this.visit?.cache;
    if (cache === undefined && this.listeners.size === 0) return;
    if (!INPUTS.some((key) => previous[key] !== next[key])) return;
    cache?.invalidate(previous.messages !== next.messages);
    if (this.queued || this.listeners.size === 0) return;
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
    notifyAll(this.listeners, undefined, "conversation closed");
    this.listeners.clear();
  }

  private open(): ConversationHandle {
    const run = (action: () => Promise<void>) => this.current() === handle ? action() : Promise.resolve();
    const handle: ConversationHandle = {
      delivery: conversationDelivery(() => {
        if (this.current() !== handle) return undefined;
        const state = this.source();
        const session = state.selectedSession;
        const cwd = composerCwd(state);
        if (session === undefined || session.archived === true || cwd === undefined || session.id === "") return undefined;
        const workspace = state.selectedWorkspace;
        const uploadWorkspace = workspace !== undefined && workspace.cwdMissing !== true && sessionLocationVerdict(cwd, workspace.path) === "described"
          ? { projectId: workspace.projectId, id: workspace.id } : null;
        return { scope: { machineId: selectedMachineId(state), sessionId: session.id, cwd }, messages: state.messages, uploadWorkspace };
      }, this.actions, this.restore),
      snapshot: () => {
        if (this.current() !== handle || this.visit === undefined) return undefined;
        const cache = this.visit.cache ??= new SnapshotCache();
        return cache.read(this.source(), this.visit.session);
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
