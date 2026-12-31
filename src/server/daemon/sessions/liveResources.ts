import { randomUUID } from "node:crypto";
import { errorMessage } from "../../../shared/unknownValues.js";
import type { ReloadPhase, ResourceSession, ResourceTarget } from "../../../shared/resourceSessions.js";
import type { PiAgentSession } from "./piSessionService.js";
import type { SessionCommandService } from "./sessionCommandService.js";
import { cwdPathsEqual } from "../workingDirectory.js";

interface Selection {
  instance: string;
  generation: string;
  phase: ReloadPhase;
  resources?: number;
  detail?: string;
  guard?: Promise<{ verify: () => Promise<void> } | { error: string }>;
}

/** Session ids survive a reopen. Selections and outstanding updates must not. */
export class LiveResources {
  private readonly sessions = new WeakMap<PiAgentSession, Selection>();

  constructor(
    private readonly held: () => PiAgentSession[],
    private readonly commands: SessionCommandService<PiAgentSession>,
    private readonly busy: (session: PiAgentSession) => boolean,
    private readonly title: (session: PiAgentSession) => string,
  ) {}

  private selection(session: PiAgentSession): Selection {
    const prior = this.sessions.get(session);
    if (prior !== undefined) return prior;
    const initial: Selection = { instance: randomUUID(), generation: randomUUID(), phase: "ready" };
    this.sessions.set(session, initial);
    return initial;
  }

  private retired?: (sessionId: string) => void;

  onRetire(listener: (sessionId: string) => void): void {
    this.retired = listener;
  }

  retire(session: PiAgentSession): void {
    this.sessions.delete(session);
    this.retired?.(session.sessionId);
  }

  workspace(cwd: string, sessionId: string) {
    return this.matching(cwd).find((s) => s.sessionId === sessionId)?.resourceVersions?.workspace;
  }

  generation(cwd: string, sessionId: string): string | undefined {
    const session = this.matching(cwd).find((s) => s.sessionId === sessionId);
    return session && this.selection(session).generation;
  }

  private matching(cwd?: string): PiAgentSession[] {
    return this.held().filter((session) => cwd === undefined || cwdPathsEqual(session.sessionManager.getCwd(), cwd));
  }

  list(cwd?: string): ResourceSession[] {
    return this.matching(cwd).map((session) => {
      const { instance, phase, detail = session.resourceVersions?.stagingFailure } = this.selection(session);
      const scope = cwd === undefined ? "user" : "project";
      const versions = session.resourceVersions?.list().filter((item) => item.scope === scope)
        .map(({ source, version }) => ({ source, ...(version === undefined ? {} : { version }) })) ?? [];
      return {
        id: session.sessionId, instance, phase, versions, busy: this.busy(session),
        cwd: session.sessionManager.getCwd(), title: this.title(session),
        ...(detail === undefined ? {} : { detail }),
      };
    });
  }

  async request(cwd: string | undefined, targets: ResourceTarget[], cancel: boolean): Promise<void> {
    const held = this.matching(cwd);
    const selected = targets.map(({ id, instance }) => {
      const session = held.find((s) => s.sessionId === id);
      if (!session || this.selection(session).instance !== instance) throw new Error("This session changed or closed. Refresh the list.");
      if (cancel && this.selection(session).phase !== "waiting") throw new Error("This reload is no longer queued.");
      return { session, instance };
    });
    for (const { session, instance } of selected) {
      if (!this.matching(cwd).includes(session) || this.selection(session).instance !== instance) throw new Error("This session changed or closed. Refresh the list.");
      if (cancel) this.commands.cancelQueuedReload(session.sessionId);
      else {
        await this.commands.reload(session);
        await this.selection(session).guard;
      }
    }
  }

  async changed(cwd: string | undefined, sources: readonly string[] | undefined): Promise<void> {
    const scope = cwd === undefined ? "user" : "project";
    for (const session of this.matching(cwd)) {
      const selection = this.selection(session);
      if (selection.phase === "waiting" || selection.phase === "reloading" || !session.resourceVersions) continue;
      const changed = await session.resourceVersions.change(scope, sources);
      if (!changed || !this.matching(cwd).includes(session) || this.selection(session) !== selection) continue;
      await this.commands.reload(session);
      await this.selection(session).guard;
    }
  }

  mark(session: PiAgentSession, phase: ReloadPhase, detail?: string): boolean {
    const previous = this.selection(session);
    if (phase === "waiting" && previous.phase === phase) return false;
    const selected: Selection = { instance: randomUUID(), phase, generation: previous.generation };
    if (detail !== undefined) selected.detail = detail;
    if (phase === "waiting" && session.resourceVersions) {
      selected.guard = session.resourceVersions.guard().then((verify) => ({ verify }), (error: unknown) => ({ error: errorMessage(error) }));
    }
    if (phase === "reloading" && previous.guard) selected.guard = previous.guard;
    if (phase === "reloading" && session.resourceVersions) selected.resources = session.resourceVersions.epoch;
    const advanced = phase === "applied" || (phase === "failed" && previous.resources !== session.resourceVersions?.epoch);
    if (advanced) {
      selected.generation = randomUUID();
      this.retired?.(session.sessionId);
    }
    this.sessions.set(session, selected);
    return advanced;
  }

  async check(session: PiAgentSession) {
    const selected = this.selection(session);
    const guard = await selected.guard;
    if (guard && "error" in guard) throw new Error(guard.error);
    if (guard) await guard.verify();
    if (!this.held().includes(session) || selected !== this.selection(session)) throw new Error("The selected session is no longer open.");
    return guard?.verify;
  }
}
