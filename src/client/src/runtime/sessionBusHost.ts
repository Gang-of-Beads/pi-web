import { APPLICATION_BUS_READER, busReadableBy, type BusRequestAnswer, type BusStateEntry, type ExtensionBusFrame, type ExtensionBusSnapshot } from "../../../shared/extensionBusFrames";
import type { PluginBusState, PluginSessionBus } from "../../../shared/pluginApiTypes";

/** The session a bus belongs to. */
export interface SessionBusScope {
  readonly machineId: string;
  readonly sessionId: string;
  readonly cwd: string;
}

export interface SessionBusHostDependencies {
  /** The session on screen now, or none. */
  current(): SessionBusScope | undefined;
  /**
   * The bus's retained states; undefined when the session's runtime is not open or its machine
   * carries no bus. Rejects when the machine did not answer: that is no answer, and nothing held is
   * changed by it.
   */
  read(scope: SessionBusScope): Promise<ExtensionBusSnapshot | undefined>;
  ask(scope: SessionBusScope, channel: string, input: unknown, pluginId: string): Promise<BusRequestAnswer>;
  /** Where the file a `resource` channel names is loaded from; absent where the host serves none. */
  readonly resourceUrl?: (scope: SessionBusScope, channel: string, input: unknown, pluginId: string, options?: { readonly download?: boolean }) => string;
  /** A state a page may be drawing changed. */
  changed(): void;
}

interface Listener {
  readonly owner: AbortSignal;
  readonly pluginId: string;
  readonly channel: string;
  readonly state?: (state: PluginBusState) => void;
  readonly event?: (value: unknown, dropped: number) => void;
}

const UNKNOWN: PluginBusState = Object.freeze({ known: false });
const READ_RETRY_MS = 5_000;

function sameScope(a: SessionBusScope, b: SessionBusScope | undefined): boolean {
  return a.machineId === b?.machineId && a.sessionId === b.sessionId && a.cwd === b.cwd;
}

/** What a request rejects with: `code` is the daemon's, or `session-changed` when another session is on screen. */
export class SessionBusRequestError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "SessionBusRequestError";
  }
}

/**
 * The extension bus of the session on screen, for the page's plugins (docs/design/extension-bus.md,
 * "The page side").
 *
 * It holds one session's states at a time, the one on screen, with the scope they were read for: a
 * handle made for another session reads unknown, hears nothing and may not ask. States arrive as a
 * snapshot and then as numbered frames; a frame that does not follow the last one means frames were
 * missed, and the snapshot is read again instead of applying it on top of a hole.
 */
export class SessionBusHost {
  private visit: SessionBusScope | undefined;
  private disposed = false;
  private readonly root = new AbortController().signal;
  private application: AbortController | undefined;
  private readonly owners = new Map<AbortSignal, () => void>();
  private epoch: string | undefined;
  private revision = 0;
  private states = new Map<string, BusStateEntry>();
  private readonly listeners = new Set<Listener>();
  /** One read at a time: `again` says something arrived that the read in flight may not show. */
  private reading: { again: boolean } | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: SessionBusHostDependencies) {}

  /** Selection publishers call this synchronously, including when no plugin draws in between. */
  changed(archived = false): void {
    if (this.visit !== undefined && !sameScope(this.visit, this.deps.current())) this.retire();
    if (archived) {
      this.application?.abort();
      this.application = undefined;
    }
  }

  /** A package can still serve a reader of an archived session. Retire the application independently. */
  publicChannels(target: SessionBusScope): PluginSessionBus {
    this.changed();
    this.application ??= new AbortController();
    return this.handle(target, APPLICATION_BUS_READER, this.application.signal);
  }

  dispose(): void {
    this.disposed = true;
    this.retire();
  }

  /** A bus frame from a session's stream. */
  frame(machineId: string, sessionId: string, frame: ExtensionBusFrame): void {
    this.changed();
    const scope = this.visit;
    if (scope?.machineId !== machineId || scope.sessionId !== sessionId) return;
    if (frame.kind === "event") {
      this.tell(frame.channel, (listener) => {
        if (busReadableBy(frame, listener.pluginId)) listener.event?.(frame.value, frame.dropped ?? 0);
      });
      return;
    }
    if (frame.kind === "reset" || this.reading !== undefined || this.epoch !== frame.epoch || frame.revision !== this.revision + 1) { this.read(scope); return; }
    const before = this.states.get(frame.channel);
    this.revision = frame.revision;
    if ("value" in frame) this.states.set(frame.channel, { channel: frame.channel, value: frame.value, ...(frame.plugins === undefined ? {} : { plugins: frame.plugins }) });
    else this.states.delete(frame.channel);
    this.tellState(frame.channel, before);
  }

  /** A cold session's first bus read can finish before the status read opens its runtime. */
  sessionReady(machineId: string, sessionId: string): void {
    if (this.epoch === undefined) this.refresh(machineId, sessionId);
  }

  /** The page stopped hearing the session's stream: what it holds may be behind, so it is read again. */
  refresh(machineId: string, sessionId: string): void {
    this.changed();
    const scope = this.visit;
    if (scope?.machineId === machineId && scope.sessionId === sessionId) this.read(scope);
  }

  /** The bus of one session for one plugin; it answers only while that session is the one on screen. */
  handle(target: SessionBusScope, pluginId: string, owner: AbortSignal = this.root): PluginSessionBus {
    const scope = { ...target };
    this.changed();
    const visit = !this.disposed && !owner.aborted && sameScope(scope, this.deps.current()) ? this.acquire(scope, owner) : undefined;
    const onScreen = (): boolean => {
      this.changed();
      return visit !== undefined && this.visit === visit && !owner.aborted;
    };
    const requireVisit = () => {
      if (!onScreen()) throw new SessionBusRequestError("session-changed", "Another session is on screen now.");
    };
    const listen = (channel: string, calls: Pick<Listener, "state" | "event">): (() => void) => {
      if (!onScreen()) return () => undefined;
      const listener: Listener = { owner, pluginId, channel, ...calls };
      this.listeners.add(listener);
      return () => { this.listeners.delete(listener); };
    };
    const resourceUrl = this.deps.resourceUrl;
    return {
      state: (channel) => (onScreen() ? this.stateOf(channel, pluginId) : UNKNOWN),
      onState: (channel, listener) => listen(channel, { state: listener }),
      on: (channel, listener) => listen(channel, { event: listener }),
      request: async (channel, input) => {
        requireVisit();
        const answer = await this.deps.ask(scope, channel, input, pluginId).catch((error: unknown) => {
          throw new SessionBusRequestError("unreachable", error instanceof Error ? error.message : "The session's machine did not answer.");
        });
        if ("error" in answer) throw new SessionBusRequestError(answer.error.code, answer.error.message);
        return answer.result;
      },
      ...(resourceUrl === undefined ? {} : { resourceUrl: (channel: string, input?: unknown, options?: { readonly download?: boolean }) => {
        if (pluginId === APPLICATION_BUS_READER) requireVisit();
        return resourceUrl(scope, channel, input, pluginId, options);
      } }),
    };
  }

  private acquire(scope: SessionBusScope, owner: AbortSignal): SessionBusScope {
    if (!this.owners.has(owner)) {
      const release = () => {
        this.owners.delete(owner);
        for (const listener of this.listeners) if (listener.owner === owner) this.listeners.delete(listener);
        if (this.owners.size === 0) this.retire();
      };
      this.owners.set(owner, release);
      owner.addEventListener("abort", release, { once: true });
    }
    if (this.visit !== undefined) return this.visit;
    this.visit = scope;
    this.read(scope);
    return scope;
  }

  private retire(): void {
    this.application = undefined;
    this.visit = undefined;
    for (const [owner, release] of this.owners) owner.removeEventListener("abort", release);
    this.owners.clear();
    this.epoch = undefined;
    this.revision = 0;
    this.states.clear();
    this.listeners.clear();
    this.reading = undefined;
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  private read(scope: SessionBusScope): void {
    if (scope !== this.visit) return;
    if (this.reading !== undefined) { this.reading.again = true; return; }
    const reading = { again: false };
    this.reading = reading;
    clearTimeout(this.retry);
    const settled = (): boolean => {
      this.changed();
      if (this.reading !== reading) return false;
      this.reading = undefined;
      return true;
    };
    void this.deps.read(scope).then((snapshot) => {
      if (!settled()) return;
      this.hold(snapshot);
      if (reading.again) this.read(scope);
    }, () => {
      if (settled()) this.retry = setTimeout(() => { this.changed(); this.read(scope); }, READ_RETRY_MS);
    });
  }

  private hold(snapshot: ExtensionBusSnapshot | undefined): void {
    const before = this.states;
    this.epoch = snapshot?.epoch;
    this.revision = snapshot?.revision ?? 0;
    this.states = new Map((snapshot?.states ?? []).map((entry) => [entry.channel, entry]));
    const visit = this.visit;
    for (const channel of new Set([...before.keys(), ...this.states.keys()])) {
      if (this.visit !== visit) return;
      if (JSON.stringify(before.get(channel)) !== JSON.stringify(this.states.get(channel))) this.tellState(channel, before.get(channel));
    }
  }

  private stateOf(channel: string, pluginId: string): PluginBusState {
    const entry = this.states.get(channel);
    if (entry === undefined || !busReadableBy(entry, pluginId)) return UNKNOWN;
    return { known: true, value: entry.value };
  }

  private tellState(channel: string, before: BusStateEntry | undefined): void {
    const visit = this.visit;
    this.tell(channel, (listener) => {
      const state = this.stateOf(channel, listener.pluginId);
      if (state.known || (before !== undefined && busReadableBy(before, listener.pluginId))) listener.state?.(state);
    });
    if (this.visit === visit) this.deps.changed();
  }

  private tell(channel: string, call: (listener: Listener) => void): void {
    for (const listener of [...this.listeners]) {
      if (listener.channel !== channel || !this.listeners.has(listener)) continue;
      try {
        call(listener);
      } catch (error) {
        console.error(`[plugin] ${listener.pluginId} threw in its ${channel} listener`, error);
      }
    }
  }
}
