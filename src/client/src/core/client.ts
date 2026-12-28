import type { Fleet, Notices, Notice, PiWebClient } from "../../../core.js";
import { observeTransportRecovery } from "../api/transportHealth";
import { selectedMachineId } from "../controllers/types";
import { clearErrorPatch, NOTICE_ON_ROW, noticeScope } from "../errorNotice";
import { RetiredBy } from "../notice";
import { ClientRuntime } from "../runtime/clientRuntime";
import { notifyAll } from "../runtime/notifyAll";
import { claimClientPage } from "../runtime/pageOwner";
import { ClientConversations } from "./conversations";
import { ClientPlaces } from "./places";
import { projectActions } from "./projects";
import { clientSettings } from "./settings";
import { ClientSessionMarks } from "./sessionMarks";

/** A browser application, not the plugin host, owns the lifetime of the connection. */
export function createPiWebClient(): PiWebClient {
  const lifetime = new AbortController();
  const release = claimClientPage();
  const dispose = () => {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    release();
  };
  try {
    return startClient(lifetime.signal, dispose);
  } catch (error) {
    dispose();
    throw error;
  }
}

function startClient(signal: AbortSignal, dispose: () => void): PiWebClient {
  const visible = () => document.visibilityState === "visible";
  const client: ClientRuntime = new ClientRuntime({
    visible,
    readFence: (key, side) => conversations.readFence(key, side),
    opensPreferredSession: () => false,
    unreadChanged: id => { marks.changed(id); },
    pinsChanged: id => { marks.changed(id); },
    fleetMachinesChanged: () => { marks.rosterChanged(); },
    machineKeepsChanged: (id, event) => { marks.announcement(id, event); },
    realtimeFirstOpen: id => { void marks.reconnect(id); },
    activityFirstOpen: id => { void marks.reconnect(id); },
    rereadAnnounced: id => [marks.reconnect(id)],
    changed: () => {
      places.changed();
      notices.changed();
    },
    returnWords: (scope, words) => { conversations.returned(scope, words); },
    returnQueuedToComposer: (scope, messages, lines) => conversations.returnQueued(scope, messages, lines),
    replacePromptEditorText: ({ machineId, sessionId, text, mode }) => {
      conversations.offer({ machineId, sessionId }, text, mode === "paste" ? "insert" : "replace");
      return Promise.resolve();
    },
  });
  /** The page may leave during an unanswered roster read. Its owner need not wait for the network. */
  const closed = new Promise<void>(resolve => {
    signal.addEventListener("abort", () => {
      resolve();
      client.dispose();
    }, { once: true });
  });
  const marks = new ClientSessionMarks(client, signal);
  const places = new ClientPlaces(client);
  const projects = projectActions(client, places.api, signal);
  const settings = clientSettings(id => client.directory.membership(id) === "listed", signal);
  const conversations = new ClientConversations(client);
  const notices = new ClientNotices(client, signal);
  const fleet = clientFleet(client, signal);
  signal.addEventListener("abort", () => {
    observeTransportRecovery(undefined);
    notices.dispose();
    conversations.dispose();
    places.dispose();
  }, { once: true });
  observeTransportRecovery(machineId => { notices.recovered(machineId); });
  window.addEventListener("online", () => { client.online(); }, { signal });
  window.addEventListener("focus", () => { client.checkLiveness(); }, { signal });
  window.addEventListener("pagehide", () => { client.machineProbes.pageHidden(); }, { signal });
  document.addEventListener("visibilitychange", () => {
    if (!visible()) return;
    client.shown();
    marks.resume();
    client.checkLiveness();
    void Promise.all([client.sessions.catchUp(), client.sessions.verifyUnansweredSends()]).catch((error: unknown) => {
      console.warn("Failed to catch up after the page came back", error);
    });
  }, { signal });
  client.start();
  const initial = client.machines.loadMachines().then(async () => {
    if (!signal.aborted) await client.projects.loadProjects();
  });
  const ready = Promise.race([initial, closed]);
  const onDidDispose = (listener: () => void) => {
    if (signal.aborted) {
      listener();
      return () => undefined;
    }
    const notify = () => { listener(); };
    signal.addEventListener("abort", notify, { once: true });
    return () => { signal.removeEventListener("abort", notify); };
  };
  return Object.freeze({ ready, fleet, projects, settings, sessions: marks.api, place: places.api, conversation: conversations.api, notices: notices.api, onDidDispose, dispose });
}

function clientFleet(client: ClientRuntime, signal: AbortSignal): Fleet {
  const { directory } = client;
  return Object.freeze<Fleet>({
    machines: () => directory.machines(),
    sessions: machineId => directory.sessions(machineId),
    onDidChangeMachines: listener => directory.onDidChangeMachines(listener),
    onDidChangeSessions: (machineId, listener) => directory.onDidChangeSessions(machineId, listener),
    refreshSessions: machineId => directory.refreshSessions(machineId, signal),
    openSession: ({ machineId, sessionId }) => client.sessionOpener.open({ machineId, sessionId }, signal),
  });
}

/** Do not surface a notification for a different machine or a conversation that is no longer open. */
class ClientNotices {
  private notice: Notice | undefined;
  private readonly listeners = new Set<(notice: Notice | undefined) => void>();

  constructor(private readonly client: ClientRuntime, private readonly signal: AbortSignal) {}

  readonly api: Notices = Object.freeze<Notices>({
    read: () => this.notice,
    onDidChange: listener => {
      if (this.signal.aborted) return () => undefined;
      this.listeners.add(listener);
      return () => { this.listeners.delete(listener); };
    },
    dismiss: () => { this.client.setState(clearErrorPatch()); },
  });

  changed(): void {
    const state = this.client.state;
    const shown = state.error !== "" && NOTICE_ON_ROW[noticeScope(state, { machineId: selectedMachineId(state), sessionId: state.selectedSession?.id })];
    const previous = this.notice;
    if (!shown) this.notice = undefined;
    else if (previous?.text !== state.error || previous.tone !== state.noticeTone) this.notice = Object.freeze({ text: state.error, tone: state.noticeTone });
    if (previous !== this.notice) notifyAll(this.listeners, this.notice, "client notice");
  }

  recovered(machineId: string | undefined): void {
    const state = this.client.state;
    if (state.error === "" || state.errorRetiredBy !== RetiredBy.reply) return;
    if (state.errorMachineId === "page" || state.errorMachineId === machineId) this.client.setState(clearErrorPatch());
  }

  dispose(): void {
    this.listeners.clear();
    this.notice = undefined;
  }
}
