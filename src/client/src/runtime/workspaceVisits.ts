import type { Workspace } from "../../../shared/apiTypes";
import type { AppState } from "../appState";
import { selectedMachineId } from "../controllers/types";

type Selection = Pick<AppState, "selectedMachine" | "selectedProject" | "selectedWorkspace" | "workspaces" | "machines">;

export function machineTarget(state: Pick<Selection, "machines" | "selectedMachine">, id = selectedMachineId(state)): string {
  const machine = state.machines.find((item) => item.id === id) ?? (state.selectedMachine?.id === id ? state.selectedMachine : undefined);
  return JSON.stringify([id, machine?.kind ?? "local", machine?.connectFrom, machine?.baseUrl]);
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

/** Panels follow the selected folder. Picker labels follow their own row, which need not be selected. */
export class WorkspaceVisits {
  private readonly client = new Visit("client");
  private machine: Visit | undefined;
  private panel: Visit | undefined;
  private readonly labels = new Map<string, Visit>();
  private disposed = false;

  constructor(private readonly source: () => Selection) {}

  taskOwner(owner?: AbortSignal): AbortSignal {
    return this.client.bind(owner);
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
    if (this.machine === undefined && this.panel === undefined && this.labels.size === 0) return;
    const state = this.source();
    if (previous.selectedMachine !== state.selectedMachine || previous.machines !== state.machines) {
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
