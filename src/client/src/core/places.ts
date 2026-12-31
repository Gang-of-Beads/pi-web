import type { Place, PlaceSnapshot, Workspace } from "../../../core.js";
import type { AppState } from "../appState";
import { selectedMachineId } from "../controllers/types";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { deepFrozen } from "../runtime/deepFrozen";
import { notifyAll } from "../runtime/notifyAll";

const INPUTS = ["selectedMachine", "projects", "projectsLoad", "selectedProject", "workspaces", "isLoadingWorkspaces", "selectedWorkspace"] as const satisfies readonly (keyof AppState)[];

type Inputs = Pick<AppState, typeof INPUTS[number]>;

function publicWorkspace(workspace: AppState["workspaces"][number]): Workspace {
  return Object.freeze({
    id: workspace.id,
    projectId: workspace.projectId,
    path: workspace.path,
    label: workspace.label,
    isMain: workspace.isMain,
    ...(workspace.provider === undefined ? {} : { provider: deepFrozen(structuredClone(workspace.provider)) }),
    ...(workspace.removal === undefined ? {} : { removal: Object.freeze({ actionLabel: workspace.removal.actionLabel, confirmation: workspace.removal.confirmation }) }),
    ...(workspace.cwdMissing === undefined ? {} : { cwdMissing: workspace.cwdMissing }),
  });
}

/** A listing that has not answered is unknown, not empty (absence is not negation). */
function placeOf(state: Inputs): PlaceSnapshot {
  const listed = state.selectedProject !== undefined && !state.isLoadingWorkspaces;
  return Object.freeze({
    machineId: selectedMachineId(state),
    projects: state.projectsLoad === "loaded" ? Object.freeze(state.projects.map(({ id, name, path }) => Object.freeze({ id, name, path }))) : undefined,
    projectId: state.selectedProject?.id,
    workspaces: listed ? Object.freeze(state.workspaces.map(publicWorkspace)) : undefined,
    workspaceId: state.selectedWorkspace?.id,
  });
}

/**
 * The place a frontend is handed (`Place`): the client's one selection of machine, project
 * and folder, read as a frozen snapshot that is replaced only when one of them or a listing
 * changed, and moved through the client's own selection so every service under it follows.
 * A move never opens a session: which conversation is on screen stays the frontend's decision.
 * The three moves keep one rule: to where the place already is nothing changes, and the
 * conversation stays; anywhere else the conversation is left; a move another one overtook
 * answers false.
 */
export class ClientPlaces {
  private disposed = false;
  private readonly listeners = new Set<(place: PlaceSnapshot) => void>();
  private read: { readonly inputs: Inputs; readonly place: PlaceSnapshot } | undefined;

  constructor(private readonly client: Pick<ClientRuntime, "state" | "workspaces" | "openMachine">) {}

  private live(): boolean { return !this.disposed; }

  dispose(): void {
    this.disposed = true;
    this.listeners.clear();
  }

  readonly api: Place = Object.freeze({
    read: () => this.place(),
    onDidChange: (listener: (place: PlaceSnapshot) => void) => {
      if (this.disposed) return () => undefined;
      const told = (place: PlaceSnapshot): void => { listener(place); };
      this.listeners.add(told);
      return () => { this.listeners.delete(told); };
    },
    openMachine: async (machineId: string) => !this.disposed && (await this.client.openMachine(machineId)) && this.live() && selectedMachineId(this.client.state) === machineId,
    openProject: async (projectId: string) => {
      if (this.disposed) return false;
      if (this.client.state.selectedProject?.id === projectId) return true;
      const project = this.client.state.projectsLoad === "loaded" ? this.client.state.projects.find((candidate) => candidate.id === projectId) : undefined;
      return project !== undefined && await this.client.workspaces.selectProject(project, { updateUrl: false }) && this.live();
    },
    openWorkspace: async (workspaceId: string) => {
      if (this.disposed) return false;
      if (this.client.state.selectedWorkspace?.id === workspaceId) return true;
      const machineId = selectedMachineId(this.client.state);
      const workspace = this.place().workspaces === undefined ? undefined : this.client.state.workspaces.find((candidate) => candidate.id === workspaceId);
      if (workspace === undefined) return false;
      await this.client.workspaces.selectWorkspace(workspace, { updateUrl: false });
      return this.live() && selectedMachineId(this.client.state) === machineId && this.client.state.selectedWorkspace?.id === workspaceId;
    },
  });

  /** The client's state changed: listeners hear the place only when it is another one. */
  changed(): void {
    const before = this.read?.place;
    const place = this.place();
    if (place !== before) notifyAll(this.listeners, place, "frontend place");
  }

  private place(): PlaceSnapshot {
    const state = this.client.state;
    const known = this.read;
    if (known !== undefined && INPUTS.every((key) => known.inputs[key] === state[key])) return known.place;
    const inputs: Inputs = { selectedMachine: state.selectedMachine, projects: state.projects, projectsLoad: state.projectsLoad, selectedProject: state.selectedProject, workspaces: state.workspaces, isLoadingWorkspaces: state.isLoadingWorkspaces, selectedWorkspace: state.selectedWorkspace };
    this.read = { inputs, place: placeOf(inputs) };
    return this.read.place;
  }
}
