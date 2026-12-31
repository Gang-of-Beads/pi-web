import { api, projectsApi, trustApi, type Machine } from "../api";
import { machineConnectionAccess } from "./machineConnectionAccess";
import { selectedMachineId } from "../controllers/types";
import { errorNoticePatch } from "../errorNotice";
import { reloadAddress } from "../reloadMarker";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { machineCommandRuns } from "../runtime/machineCommandRuns";
import type { SettingsSection } from "../settingsRoute";
import type { PluginHost } from "./pluginHost";
import { projectFolderAccess } from "./projectFolderAccess";
import { installPluginRuntimeScope } from "./registry";
import type { PluginProjectCreateInput, PluginPromptEditor, PluginRuntimeContext, ReservedActionId } from "./types";
import type { WorkspacePageContexts } from "./workspacePageContexts";

/** The members of an action's context that are a frontend's own surfaces and steps; a frontend answers each as the context member of the same name. */
type FrontendCommands = "openActionPalette" | "focusPrompt" | "addProject" | "configureAuth" | "logoutAuth" | "openThemePicker" | "openModelPicker" | "openThinkingLevelPicker" | "selectMainView" | "selectWorkspaceTool" | "openTerminal" | "refreshAppData" | "checkForPiWebUpdates" | "reloadPage" | "deleteWorkspace" | "startSession" | "archiveSession";

/**
 * What an action's context asks of the frontend: its commands (`FrontendCommands`) and the four
 * members declared here. Every member is optional. Unanswered, a page or a terminal is shown
 * through the frontend's `openPage`, a session is started, the catalog read again and the page
 * reloaded by the client, a project is added through the action a plugin registered as
 * `add-project`, an action is handed no release check and no settings, and the frontend's own
 * surfaces (its palette, pickers, sign-in dialogs, removal with Undo) do nothing.
 */
export interface ActionPorts extends Partial<Pick<PluginRuntimeContext, FrontendCommands>> {
  /** The composer's editor as an action inserts into it and reads it. */
  prompt?(): PluginPromptEditor;
  /** Open the frontend's settings, at `section` when given. */
  openSettings?(section?: SettingsSection): void;
  /** Add a project on `machineId` with what the frontend does around it. Without it the client adds it. */
  createProject?(machineId: string, input: PluginProjectCreateInput): Promise<string | undefined>;
  /** An action added a machine. */
  machineAdded?(): void;
}

const NO_PROMPT: PluginPromptEditor = Object.freeze({ insertText: () => undefined, getText: () => "", getSelection: () => null });

/**
 * What an action is handed (`PluginRuntimeContext`): the client's services for the machine on
 * screen, the frontend's machine dialogs where it has them (`PluginHost.management`), and what the
 * frontend answers in `ActionPorts`. One context is made per ask and acquires nothing beyond the
 * machine's visit. Its command runs belong to that visit; every other member reads the machine on
 * screen when it is called, and `projectFolders()` keeps the machine it was called on.
 */
export class ActionContexts {
  constructor(
    private readonly client: ClientRuntime,
    private readonly host: Pick<PluginHost, "management" | "openPage" | "registry">,
    private readonly pages: Pick<WorkspacePageContexts, "invalidate" | "refreshFilesPage" | "openTerminal">,
    private readonly ports: ActionPorts = {},
  ) {}

  /** `machineId` names the machine an action was asked for from its row; without it the action is about the selected one. */
  context(machineId?: string): PluginRuntimeContext {
    const scope = this.client.workspaceVisits.machineVisit();
    const createContext = (origin: string, owner?: AbortSignal): PluginRuntimeContext => installPluginRuntimeScope({
      state: this.client.state,
      prompt: this.ports.prompt?.() ?? NO_PROMPT,
      piWebUnstable: {
        terminalCommandRuns: machineCommandRuns(this.client, origin, scope.key, { visit: scope.bind(owner), owner, open: (workspace, options) => { this.pages.openTerminal(scope.key, workspace, options); } }),
        ...(this.ports.openSettings === undefined ? {} : { openSettings: (section?: SettingsSection) => { this.ports.openSettings?.(section); } }),
      },
      ...this.projectMembers(),
      ...this.machineMembers(),
      machineConnection: () => machineConnectionAccess(this.client, machineId ?? selectedMachineId(this.client.state)),
      ...this.frontendMembers(),
      refreshFiles: () => this.pages.refreshFilesPage(),
      refreshWorkspacePanels: (panelId) => this.pages.invalidate(panelId),
      reloadSession: () => this.client.sessions.reloadSession(),
      deleteCachedNewSession: () => this.client.sessions.deleteCachedNewSession(),
      stopActiveWork: () => this.client.conversations.current()?.delivery.stop() ?? Promise.resolve(),
    }, createContext);
    return createContext("core");
  }

  private projectMembers(): Pick<PluginRuntimeContext, "createProject" | "projectDirectories" | "projectTrust" | "projectFolders"> {
    const client = this.client;
    return {
      createProject: (input) => this.createProject(selectedMachineId(client.state), input),
      projectDirectories: (query, signal) => api.projectDirectories(query, selectedMachineId(client.state), { signal }),
      projectTrust: async (path) => await trustApi.projectTrust(path, selectedMachineId(client.state)),
      projectFolders: () => {
        const machineId = selectedMachineId(client.state);
        return projectFolderAccess({
          machine: { id: machineId, name: client.state.selectedMachine?.name },
          projects: projectsApi,
          trust: trustApi,
          create: (boundMachineId, input) => this.createProject(boundMachineId, input),
          listedProjects: () => client.projects.listedOn(machineId),
        });
      },
    };
  }

  /**
   * A machine dialog is offered only where the frontend has one; adding and refreshing are the
   * client's. `refreshMachine` here goes to the machine and checks it, as the palette's entry always
   * did; the fleet's `refreshMachine` checks without going there.
   */
  private machineMembers(): Pick<PluginRuntimeContext, "createMachine" | "removeMachine" | "refreshMachine" | "renameMachine" | "openMachine"> {
    const client = this.client;
    const management = this.host.management;
    return {
      createMachine: async (input) => {
        const machine = await client.machines.addMachine(input);
        if (machine === undefined) return client.state.error !== "" ? client.state.error : "Adding the machine did not go through.";
        this.ports.machineAdded?.();
        return undefined;
      },
      ...(management.removeMachine === undefined ? {} : { removeMachine: (machineId: string) => { this.onListed(machineId, (machine) => { management.removeMachine?.(machine); }); } }),
      refreshMachine: (machineId) => {
        this.onListed(machineId, (machine) => {
          const intent = client.navigation.begin();
          void (async () => {
            client.machineProbes.refresh(machine);
            if (!client.navigation.isCurrent(intent)) return;
            await client.machines.selectMachine(machine);
            if (!client.navigation.isCurrent(intent)) return;
            await Promise.all([client.machines.refreshMachineHealth(undefined, true), client.machines.refreshMachineRuntime()]);
          })();
        });
      },
      ...(management.renameMachine === undefined ? {} : { renameMachine: (machineId: string) => { this.onListed(machineId, (machine) => { management.renameMachine?.(machine); }); } }),
      ...(management.openMachine === undefined ? {} : { openMachine: (machineId: string) => { this.onListed(machineId, (machine) => { management.openMachine?.(machine); }, (machine) => machine.kind === "remote" && machine.baseUrl !== undefined); } }),
    };
  }

  private frontendMembers(): Pick<PluginRuntimeContext, FrontendCommands> {
    const { client, ports } = this;
    const check = ports.checkForPiWebUpdates;
    return {
      openActionPalette: () => { ports.openActionPalette?.(); },
      focusPrompt: () => { ports.focusPrompt?.(); },
      addProject: () => (ports.addProject === undefined ? this.runReserved("add-project") : ports.addProject()),
      configureAuth: () => ports.configureAuth?.(),
      logoutAuth: () => ports.logoutAuth?.(),
      openThemePicker: () => { ports.openThemePicker?.(); },
      openModelPicker: () => ports.openModelPicker?.(),
      openThinkingLevelPicker: () => ports.openThinkingLevelPicker?.(),
      selectMainView: (view) => {
        if (ports.selectMainView !== undefined) ports.selectMainView(view);
        else if (view !== "chat" && view !== "navigation") this.host.openPage(view);
      },
      selectWorkspaceTool: (tool) => {
        if (ports.selectWorkspaceTool !== undefined) ports.selectWorkspaceTool(tool);
        else this.host.openPage(tool);
      },
      openTerminal: (options) => {
        if (ports.openTerminal !== undefined) ports.openTerminal(options);
        else this.pages.openTerminal(selectedMachineId(client.state), client.state.selectedWorkspace, options);
      },
      refreshAppData: () => (ports.refreshAppData === undefined ? client.workspaces.refreshSelectedProjectTopology() : ports.refreshAppData()),
      ...(check === undefined ? {} : { checkForPiWebUpdates: check }),
      reloadPage: ports.reloadPage ?? (() => { window.location.replace(reloadAddress(window.location.href, Date.now())); }),
      deleteWorkspace: (workspace) => ports.deleteWorkspace?.(workspace),
      startSession: ports.startSession ?? (() => { client.sessions.startSession(); }),
      archiveSession: () => ports.archiveSession?.(),
    };
  }

  /** The action a plugin registered under a reserved id, run as the default frontend's own keys run it. */
  private runReserved(id: ReservedActionId): void | Promise<void> {
    return this.host.registry.getReservedAction(this.context(), id)?.run();
  }

  private createProject(machineId: string, input: PluginProjectCreateInput): Promise<string | undefined> {
    return this.ports.createProject === undefined ? this.client.projects.addProject(input.path, input.create, input.trust, machineId) : this.ports.createProject(machineId, input);
  }

  /** A machine command decides from the machine list as it is now: one no longer listed, or one `fits` refuses, is said so on the client's notice. */
  private onListed(machineId: string, act: (machine: Machine) => void, fits: (machine: Machine) => boolean = () => true): void {
    const machine = this.client.state.machines.find((candidate) => candidate.id === machineId);
    if (machine === undefined || !fits(machine)) {
      this.client.setState(errorNoticePatch(new Error("This machine is no longer listed.")));
      return;
    }
    act(machine);
  }
}
