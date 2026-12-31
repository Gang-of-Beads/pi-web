import type { SessionMarks, Sessions } from "../../../core.js";
import type { ClientRuntime, ClientPorts } from "../runtime/clientRuntime";
import { deepFrozen } from "../runtime/deepFrozen";
import { notifyAll } from "../runtime/notifyAll";
import { sessionActions } from "./sessionActions";

type Listener = (marks: SessionMarks) => void;
type Keeps = Parameters<NonNullable<ClientPorts["machineKeepsChanged"]>>[1];

/** Observe a machine only while a consumer asks. Opening a conversation never implies that its content was seen. */
export class ClientSessionMarks {
  private readonly listeners = new Map<string, Set<Listener>>();
  readonly api: Sessions;

  constructor(private readonly client: ClientRuntime, private readonly signal: AbortSignal) {
    this.api = Object.freeze<Sessions>({
      ...sessionActions(client, signal),
      marks: id => this.read(id),
      refreshMarks: id => this.refresh(id),
      onDidChangeMarks: (id, listener) => this.subscribe(id, listener),
    });
    signal.addEventListener("abort", () => { this.listeners.clear(); }, { once: true });
  }

  private listed(id: string): boolean {
    return !this.signal.aborted && this.client.directory.membership(id) === "listed";
  }

  private read(machineId: string): SessionMarks {
    if (!this.listed(machineId)) return Object.freeze({ machineId });
    const unread = this.client.sessionUnread.projection(machineId);
    const pins = this.client.pins.known(machineId);
    const projects = pins?.projects;
    return deepFrozen({
      machineId,
      ...(unread === undefined ? {} : { unread }),
      ...(pins === undefined ? {} : { pins: {
        fresh: this.client.pins.fresh(machineId),
        global: [...pins.global],
        ...(projects === undefined ? {} : { projects: [...projects].map(([projectId, ids]) => ({ projectId, sessionIds: [...ids] })) }),
        ...(pins.pinnedProjects === undefined ? {} : { pinnedProjects: [...pins.pinnedProjects] }),
      } }),
    });
  }

  private subscribe(id: string, listener: Listener): () => void {
    if (this.signal.aborted) return () => undefined;
    const group = this.listeners.get(id) ?? new Set<Listener>();
    const notify: Listener = marks => { listener(marks); };
    this.listeners.set(id, group);
    group.add(notify);
    if (group.size === 1) void this.refresh(id);
    return () => {
      if (!group.delete(notify)) return;
      if (group.size === 0 && this.listeners.get(id) === group) this.listeners.delete(id);
    };
  }

  changed(id: string): void {
    const group = this.listeners.get(id);
    if (!this.signal.aborted && group !== undefined) notifyAll(group, this.read(id), "session marks");
  }

  rosterChanged(): void {
    for (const id of [...this.listeners.keys()]) {
      if (!this.listed(id)) this.changed(id);
      else if (this.client.sessionUnread.projection(id) === undefined) void this.refresh(id);
    }
  }

  async refresh(id: string): Promise<void> {
    if (!this.listed(id)) return;
    this.client.pins.invalidate(id);
    await Promise.all([this.client.pins.ensure(id), this.client.sessionUnread.refresh(id)]);
  }

  async reconnect(id: string): Promise<void> {
    if (this.listeners.has(id)) await this.refresh(id);
  }

  resume(): void {
    for (const id of this.listeners.keys()) void this.refresh(id);
  }

  announcement(id: string, event: Keeps): void {
    if (!this.listed(id)) return;
    if (event.type === "pins.changed") {
      this.client.pins.invalidate(id);
      if (this.listeners.has(id)) void this.client.pins.ensure(id);
    }
    if (event.type === "sessions.unread" && (this.listeners.has(id) || this.client.sessionUnread.projection(id) !== undefined)) this.client.sessionUnread.applyEvent(id, event);
  }
}
