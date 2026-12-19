import type { Workspace } from "../../../shared/apiTypes";
import type { AppState } from "../appState";
import { selectedMachineId } from "../controllers/types";
import { LOCAL_MACHINE_ID } from "../machineKeys";

type Selection = Pick<AppState, "selectedMachine" | "selectedProject" | "selectedWorkspace" | "workspaces" | "machines">;

export function machineTarget(state: Pick<Selection, "machines" | "selectedMachine">, id = selectedMachineId(state)): string {
  const machine = state.machines.find((item) => item.id === id) ?? (state.selectedMachine?.id === id ? state.selectedMachine : undefined);
  return JSON.stringify([id, machine?.kind ?? "local", machine?.connectFrom, machine?.baseUrl]);
}

/** One workspace of one project on the selected machine as it is reached now: what a choice made for that workspace is kept under. */
export function workspaceTargetKey(state: Pick<Selection, "machines" | "selectedMachine">, workspace: Pick<Workspace, "projectId" | "id" | "path">): string {
  return JSON.stringify([machineTarget(state), workspace.projectId, workspace.id, workspace.path]);
}

/** A task's machine as it is reached now, or undefined once the machine is no longer listed; the local machine always is. */
function taskTarget(state: Pick<Selection, "machines" | "selectedMachine">, machineId: string): string | undefined {
  const listed = machineId === LOCAL_MACHINE_ID || state.selectedMachine?.id === machineId || state.machines.some((machine) => machine.id === machineId);
  return listed ? machineTarget(state, machineId) : undefined;
}

function address(workspace: Workspace): string {
  return JSON.stringify([workspace.projectId, workspace.id, workspace.path]);
}

class Visit {
  private readonly lifetime = new AbortController();
  private readonly bindings = new WeakMap<AbortSignal, AbortSignal>();

  constructor(readonly key: string) {}

  bind(owner?: AbortSignal): AbortSignal {
    if (owner === undefined) return this.lifetime.signal;
    const previous = this.bindings.get(owner);
    if (previous !== undefined) return previous;
    const controller = new AbortController();
    const retire = () => {
      this.lifetime.signal.removeEventListener("abort", retire);
      owner.removeEventListener("abort", retire);
      controller.abort();
    };
    if (this.lifetime.signal.aborted || owner.aborted) retire();
    else {
      this.lifetime.signal.addEventListener("abort", retire);
      owner.addEventListener("abort", retire);
    }
    this.bindings.set(owner, controller.signal);
    return controller.signal;
  }

  retire(): void {
    this.lifetime.abort();
  }
}

/**
 * Panels follow the selected folder. Picker labels follow their own row, which need not be selected.
 * A task follows neither: it is work a plugin chose to go on with after its view, and ends with the
 * plugin, the client, or the machine it was started on being removed or reached another way.
 */
export class WorkspaceVisits {
  private readonly client = new Visit("client");
  private readonly tasks = new Map<string, Visit>();
  private machine: Visit | undefined;
  private panel: Visit | undefined;
  private readonly labels = new Map<string, Visit>();
  private disposed = false;

  constructor(private readonly source: () => Selection) {}

  taskOwner(owner?: AbortSignal): AbortSignal {
    return this.client.bind(owner);
  }

  task(machineId: string, owner?: AbortSignal): AbortSignal {
    const key = taskTarget(this.source(), machineId);
    const previous = this.tasks.get(machineId);
    if (key !== undefined && previous?.key === key) return previous.bind(owner);
    previous?.retire();
    this.tasks.delete(machineId);
    const visit = new Visit(key ?? "gone");
    if (this.disposed || key === undefined) visit.retire();
    else this.tasks.set(machineId, visit);
    return visit.bind(owner);
  }

  machineVisit(): Visit {
    if (this.machine !== undefined) return this.machine;
    const visit = new Visit(selectedMachineId(this.source()));
    if (this.disposed) visit.retire();
    else this.machine = visit;
    return visit;
  }

  capture(workspace: Workspace, kind: "panel" | "label"): Visit {
    const state = this.source();
    const key = address(workspace);
    const previous = kind === "panel" ? this.panel : this.labels.get(key);
    if (previous?.key === key) return previous;
    const visit = new Visit(key);
    const current = kind === "panel" ? state.selectedWorkspace !== undefined && address(state.selectedWorkspace) === key
      : state.workspaces.some((row) => address(row) === key);
    if (this.disposed || !current) visit.retire();
    else if (kind === "label") this.labels.set(key, visit);
    else {
      this.panel = visit;
      previous?.retire();
    }
    return visit;
  }

  changed(previous: Selection): void {
    if (this.machine === undefined && this.panel === undefined && this.labels.size === 0 && this.tasks.size === 0) return;
    const state = this.source();
    if (previous.selectedMachine !== state.selectedMachine || previous.machines !== state.machines) {
      for (const [machineId, task] of this.tasks) {
        if (task.key === taskTarget(state, machineId)) continue;
        this.tasks.delete(machineId);
        task.retire();
      }
      if (machineTarget(previous) !== machineTarget(state)) {
        this.clearMachine();
        return;
      }
    }
    if (previous.selectedProject?.id !== state.selectedProject?.id) {
      this.clear();
      return;
    }
    if (this.panel !== undefined && previous.selectedWorkspace !== state.selectedWorkspace
      && (state.selectedWorkspace === undefined || this.panel.key !== address(state.selectedWorkspace))) {
      const old = this.panel;
      this.panel = undefined;
      old.retire();
    }
    if (previous.workspaces === state.workspaces || this.labels.size === 0) return;
    const present = new Set(state.workspaces.map(address));
    for (const [key, label] of this.labels) {
      if (present.has(key)) continue;
      this.labels.delete(key);
      label.retire();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.client.retire();
    for (const task of this.tasks.values()) task.retire();
    this.tasks.clear();
    this.clearMachine();
  }

  private clearMachine(): void {
    const machine = this.machine;
    this.machine = undefined;
    this.clear();
    machine?.retire();
  }

  private clear(): void {
    const panel = this.panel;
    const labels = [...this.labels.values()];
    this.panel = undefined;
    this.labels.clear();
    panel?.retire();
    for (const label of labels) label.retire();
  }
}
