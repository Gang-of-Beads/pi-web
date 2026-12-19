import { effectiveWorkspaceUploadFolder, workspaceEffectiveUploadFolder, workspacesApi, type Workspace } from "../api";
import { selectedMachineId } from "../controllers/types";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { machineCommandRuns } from "../runtime/machineCommandRuns";
import { createPluginWorkspaceBackend } from "../runtime/workspaceBackend";
import { createWorkspaceFiles } from "../runtime/workspaceFiles";
import { workspaceTerminalSessions } from "../runtime/workspaceTerminalSessions";
import { workspaceTargetKey } from "../runtime/workspaceVisits";
import { pageHost, type PageHostPorts } from "./pageHost";
import { WORKSPACE_FILES_SLOT, WORKSPACE_TERMINAL_SLOT } from "./pageSlots";
import type { PluginHost } from "./pluginHost";
import { pluginMachineOf } from "./pluginMachine";
import type { PluginSessions } from "./pluginSessions";
import { installWorkspaceLabelScope, installWorkspacePanelScope } from "./registry";
import type { PluginPromptEditor, QualifiedContributionId, TerminalCommandRunsInternalRuntime, WorkspaceFiles, WorkspaceLabelContext, WorkspacePanelContext, WorkspacePluginBinding, WorkspaceTask } from "./types";

type TerminalChoice = { terminalId?: string | undefined } | undefined;

/** Which of a workspace's terminals the frontend has on screen, where the frontend keeps that itself (its address, its memory). */
export interface WorkspaceTerminalSelectionPort {
  selectedId(workspace: Workspace): string | undefined;
  select(workspace: Workspace, terminalId: string | undefined, options?: { replace?: boolean | undefined }): void;
}

/**
 * What a workspace's pages ask of the frontend they are drawn in, beyond `PageHostPorts`. The
 * members declared here are optional: a frontend with no composer or no terminal routing of its own
 * leaves them out, and a page is handed what the client and the frontend's `openPage` can do.
 */
export interface WorkspacePagePorts extends PageHostPorts {
  /** The composer's editor as a page inserts into it and reads it. Without it a page inserts nowhere and reads an empty prompt, as with no editor mounted. */
  prompt?(): PluginPromptEditor;
  /** Show this workspace's terminals, on `terminalId` when given, going to the workspace first if another is on screen. Without it the terminal is chosen and the page claiming the workspace terminal slot is opened through the frontend's `openPage` (`PluginHostPorts`). */
  openTerminal?(machineId: string, workspace: Workspace | undefined, options?: TerminalChoice): void;
  /** Without it the choice is kept by `WorkspacePageContexts`, per machine, project and workspace, for as long as that object lives. A frontend that answers `openTerminal` answers this too, or the terminal it opened is not the one a page is told. */
  terminalSelection?: WorkspaceTerminalSelectionPort;
  /** Whether the Terminal page opened for this workspace starts a shell at once. */
  terminalAutoStart?(workspace: Workspace): boolean;
  /** The upload folder of a workspace whose machine resolved none for it: the frontend's configured default. Without it, the built-in default. */
  uploadFolderFallback?(): string;
}

const NO_PROMPT: PluginPromptEditor = Object.freeze({ insertText: () => undefined, getText: () => "", getSelection: () => null });

/** The binding of the frontend's own context, before the registry asks for each plugin's. */
const CORE_BINDING: WorkspacePluginBinding = Object.freeze({ registrationPluginId: "core", sourcePluginId: "core" });

/**
 * What a workspace's page, label or task is handed (`WorkspacePanelContext`, `WorkspaceLabelContext`,
 * `WorkspaceTask`): the client's services for that machine, project and workspace, bound to the
 * workspace visit and to the activation of the plugin each contribution belongs to, with what the
 * frontend answers for the rest. One context is made per draw and acquires nothing.
 */
export class WorkspacePageContexts {
  /** The terminal chosen in each workspace, where no frontend keeps the choice. */
  private readonly chosenTerminals = new Map<string, string>();

  constructor(
    private readonly client: ClientRuntime,
    private readonly host: Pick<PluginHost, "registry" | "openPage">,
    private readonly sessions: PluginSessions,
    private readonly ports: WorkspacePagePorts,
  ) {}

  /** What the pages of the workspace on screen are handed; none with no workspace on screen. A page is drawn for that workspace only. */
  page(): WorkspacePanelContext | undefined {
    const workspace = this.client.state.selectedWorkspace;
    if (workspace === undefined) return undefined;
    const machine = pluginMachineOf(this.client.state);
    const machineId = machine.id;
    const panel = this.client.workspaceVisits.capture(workspace, "panel");
    const createContext = (binding: WorkspacePluginBinding): WorkspacePanelContext => {
      const owner = this.host.registry.lifetime(binding);
      const visit = panel.bind(owner);
      const terminalCommandRuns = this.commandRuns(binding.registrationPluginId, machineId, visit, owner, true);
      const backend = createPluginWorkspaceBackend(binding, workspace, machineId, undefined, visit);
      const session = this.sessions.ofPage(binding, workspace, machineId, visit);
      const composer = this.sessions.composer(binding, visit);
      const state = this.client.state;
      const selectedId = this.selectedTerminal(workspace);
      const autoStart = this.ports.terminalAutoStart?.(workspace) ?? false;
      const select = (terminalId: string | undefined, options?: { replace?: boolean | undefined }): void => { if (!visit.aborted) this.selectTerminal(workspace, terminalId, options); };
      return installWorkspacePanelScope({
        machine,
        workspace,
        state,
        files: this.files(workspace, machineId, visit, owner),
        ...(backend === undefined ? {} : { backend }),
        ...(session === undefined ? {} : { session }),
        ...(composer === undefined ? {} : { composer }),
        prompt: this.ports.prompt?.() ?? NO_PROMPT,
        terminal: {
          open: (options) => { if (!visit.aborted) this.openTerminal(machineId, workspace, options); },
          runCommand: (input) => terminalCommandRuns.runCommand({ ...input, workspace }),
          sessions: workspaceTerminalSessions(workspace, machineId, visit),
          activeCount: state.activeTerminalCount,
          selectedId,
          autoStart,
          select,
        },
        host: pageHost(visit, this.ports),
        task: () => this.task(binding, workspace, machineId, owner),
        piWebUnstable: { terminalCommandRuns },
        activeTerminalCount: state.activeTerminalCount,
        selectedTerminalId: selectedId,
        terminalAutoStart: autoStart,
        onSelectTerminal: select,
      }, createContext);
    };
    return createContext(CORE_BINDING);
  }

  /** What a label beside `workspace` in the workspace list is handed; `workspace` is one the machine on screen lists. */
  label(workspace: Workspace): WorkspaceLabelContext {
    const machine = pluginMachineOf(this.client.state);
    const row = this.client.workspaceVisits.capture(workspace, "label");
    const createContext = (binding: WorkspacePluginBinding): WorkspaceLabelContext => {
      const owner = this.host.registry.lifetime(binding);
      const visit = row.bind(owner);
      const backend = createPluginWorkspaceBackend(binding, workspace, machine.id, undefined, visit);
      return installWorkspaceLabelScope({
        machine,
        workspace,
        state: this.client.state,
        files: this.files(workspace, machine.id, visit, owner),
        ...(backend === undefined ? {} : { backend }),
        host: pageHost(visit, this.ports),
      }, createContext);
    };
    return createContext(CORE_BINDING);
  }

  /** Tell the pages of the workspace on screen, or one of them, that their data may have changed. */
  invalidate(pageId?: QualifiedContributionId): Promise<void> {
    const context = this.page();
    return context === undefined ? Promise.resolve() : this.host.registry.invalidateWorkspacePanels(context, pageId);
  }

  /** Refresh the page that claims the workspace files slot; with no such page there is nothing to refresh. */
  async refreshFilesPage(): Promise<void> {
    const page = this.host.registry.resolveWorkspacePanelRouteId(WORKSPACE_FILES_SLOT, selectedMachineId(this.client.state));
    if (page !== undefined) await this.invalidate(page);
  }

  /**
   * The workspace's services for work a plugin goes on with after its page (docs/plugin-api.md,
   * "Work that goes on after a page"): bound to this machine, project and workspace like the page's,
   * but ended by the plugin, the client or the machine going away instead of by the reader leaving.
   */
  private task(binding: WorkspacePluginBinding, workspace: Workspace, machineId: string, owner: AbortSignal | undefined): WorkspaceTask {
    const ended = this.client.workspaceVisits.task(machineId, owner);
    const backend = createPluginWorkspaceBackend(binding, workspace, machineId, undefined, ended);
    const commands = this.commandRuns(binding.registrationPluginId, machineId, ended, ended, false);
    /** A task outlives the visit it was made in, so its writes refresh the Files page whenever the reader is looking at that workspace. */
    const shown = (): boolean => {
      const selected = this.client.state.selectedWorkspace;
      return selectedMachineId(this.client.state) === machineId && selected?.id === workspace.id && selected.projectId === workspace.projectId && selected.path === workspace.path;
    };
    return {
      ended,
      files: this.files(workspace, machineId, ended, ended, shown),
      ...(backend === undefined ? {} : { backend }),
      terminal: {
        runCommand: (input) => commands.runCommand({ ...input, workspace }),
        sessions: workspaceTerminalSessions(workspace, machineId, ended),
      },
    };
  }

  /** `shown` says whether the workspace's Files page is the one to refresh after a write: by default while the visit the files were made in lasts. */
  private files(workspace: Workspace, machineId: string, visit: AbortSignal, owner: AbortSignal | undefined, shown?: () => boolean): WorkspaceFiles {
    const selected = this.client.workspaceVisits.capture(workspace, "panel").bind();
    return createWorkspaceFiles(
      workspacesApi,
      workspace,
      machineId,
      () => { if (shown?.() ?? !selected.aborted) void this.refreshFilesPage(); },
      workspaceEffectiveUploadFolder(workspace.effectiveConfig, this.ports.uploadFolderFallback?.() ?? effectiveWorkspaceUploadFolder(undefined)),
      visit,
      owner,
    );
  }

  /** `presents` is false for a task's commands: work that goes on after its view never opens a terminal page. */
  private commandRuns(origin: string, machineId: string, visit: AbortSignal, owner: AbortSignal | undefined, presents: boolean): TerminalCommandRunsInternalRuntime {
    return machineCommandRuns(this.client, origin, machineId, { visit, owner, open: presents ? (workspace, options) => { this.openTerminal(machineId, workspace, options); } : undefined });
  }

  /** Show a workspace's terminals the way this frontend does, or, where it answers no `openTerminal`, by choosing the terminal and opening the page that claims the workspace terminal slot. */
  openTerminal(machineId: string, workspace: Workspace | undefined, options: TerminalChoice): void {
    if (this.ports.openTerminal !== undefined) {
      this.ports.openTerminal(machineId, workspace, options);
      return;
    }
    if (workspace !== undefined && options?.terminalId !== undefined) this.selectTerminal(workspace, options.terminalId, { replace: true });
    const page = this.host.registry.resolveWorkspacePanelRouteId(WORKSPACE_TERMINAL_SLOT, machineId);
    if (page !== undefined) this.host.openPage(page);
  }

  private selectedTerminal(workspace: Workspace): string | undefined {
    const selection = this.ports.terminalSelection;
    return selection === undefined ? this.chosenTerminals.get(workspaceTargetKey(this.client.state, workspace)) : selection.selectedId(workspace);
  }

  private selectTerminal(workspace: Workspace, terminalId: string | undefined, options?: { replace?: boolean | undefined }): void {
    const selection = this.ports.terminalSelection;
    if (selection !== undefined) {
      selection.select(workspace, terminalId, options);
      return;
    }
    const key = workspaceTargetKey(this.client.state, workspace);
    if (terminalId === undefined) this.chosenTerminals.delete(key);
    else this.chosenTerminals.set(key, terminalId);
    this.ports.requestRender();
  }
}
