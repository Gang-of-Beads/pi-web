import type { PluginPanelComposer, PluginPanelSession } from "../../../shared/pluginApiTypes";
import type { SessionInfo, Workspace } from "../api";
import { composerCwd } from "../appState";
import { selectedMachineId } from "../controllers/types";
import { createPanelComposer, type MountedComposer } from "../panelComposer";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { sessionLocationVerdict } from "../sessionLocationVerdict";
import type { PluginRegistry } from "./registry";
import type { WorkspacePluginBinding } from "./types";

/** What only a frontend knows of the session on screen. */
export interface PluginSessionPorts {
  /** The composer, while the frontend draws one. Without it a page's draft and Send use the session's stored draft. */
  mountedComposer?(): MountedComposer | undefined;
}

/**
 * The session on screen as a plugin is handed it: who it is, its bus as that plugin holds it, its
 * commands for a page whose plugin declared them, and its draft and Send. Every handle belongs to
 * the conversation visit and the plugin activation it was made for.
 */
export class PluginSessions {
  constructor(
    private readonly client: Pick<ClientRuntime, "state" | "conversations" | "sessions" | "sessionBus">,
    private readonly registry: Pick<PluginRegistry, "lifetime">,
    private readonly ports: PluginSessionPorts = {},
  ) {}

  /**
   * The session on screen for every page of the workspace it belongs to (r151), so no page reads the
   * host's state for it; none with no session open or for another workspace's page. `runCommand` only
   * for a page whose plugin declared session commands.
   */
  ofPage(binding: WorkspacePluginBinding, workspace: Workspace, machineId: string, lifetime: AbortSignal): PluginPanelSession | undefined {
    const session = this.client.state.selectedSession;
    if (session === undefined || sessionLocationVerdict(session.cwd, workspace.path) !== "described") return undefined;
    if (binding.registrationPluginId === "core" || lifetime.aborted) return undefined;
    const declared = binding.sessionCommands;
    const visit = this.client.conversations.current();
    const current = () => !lifetime.aborted && visit !== undefined && visit === this.client.conversations.current() && session.id === this.client.state.selectedSession?.id;
    return {
      ...this.describe(session, machineId, binding.sourcePluginId, lifetime),
      ...(declared === undefined ? {} : { runCommand: (request) => this.client.sessions.runPluginCommand(machineId, declared, request, current) }),
    };
  }

  /**
   * The session on screen as a transcript renderer sees it: what it draws belongs to that session, so
   * it reads that session's bus as the plugin it is (r-bus-resource). No `runCommand`: a row draws,
   * a page acts.
   */
  ofRenderer(pluginId: string, renderer: object): PluginPanelSession | undefined {
    const session = this.client.state.selectedSession;
    const lifetime = this.registry.lifetime(renderer);
    if (session === undefined || lifetime === undefined || lifetime.aborted) return undefined;
    return this.describe(session, selectedMachineId(this.client.state), pluginId, lifetime);
  }

  /** The draft and Send of the session on screen for any page, bound to that session; none with no session open or an archived one, which has no composer. */
  composer(binding: WorkspacePluginBinding, lifetime: AbortSignal): PluginPanelComposer | undefined {
    const session = this.client.state.selectedSession;
    if (session === undefined || session.archived === true) return undefined;
    const visit = this.client.conversations.current();
    if (visit === undefined || binding.registrationPluginId === "core" || lifetime.aborted) return undefined;
    return createPanelComposer({
      bound: { machineId: selectedMachineId(this.client.state), sessionId: session.id },
      via: binding.sourcePluginId,
      shownScope: () => {
        if (lifetime.aborted || visit !== this.client.conversations.current()) return undefined;
        const shown = this.client.state.selectedSession;
        return shown === undefined ? undefined : { machineId: selectedMachineId(this.client.state), sessionId: shown.id };
      },
      mountedComposer: () => this.ports.mountedComposer?.(),
      sessionCwd: () => composerCwd(this.client.state),
      sessionActivity: () => this.client.state.status,
      onOutgoingWritten: (record) => { this.client.sessions.showOutgoing(record); },
    });
  }

  /** What every plugin is told of a session: who it is, and its bus as `pluginId` holds it. */
  private describe(session: SessionInfo, machineId: string, pluginId: string, lifetime: AbortSignal): PluginPanelSession {
    return {
      id: session.id,
      cwd: session.cwd,
      ...(session.path === "" ? {} : { path: session.path }),
      bus: this.client.sessionBus.handle({ machineId, sessionId: session.id, cwd: session.cwd }, pluginId, lifetime),
    };
  }
}
