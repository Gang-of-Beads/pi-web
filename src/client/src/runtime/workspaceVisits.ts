import type { Machine, Workspace } from "../../../shared/apiTypes";
import type { AppState } from "../appState";
import { selectedMachineId } from "../controllers/types";

type Selection = Pick<AppState, "selectedMachine" | "selectedProject" | "selectedWorkspace" | "workspaces" | "machines">;

function target(machine: Machine | undefined): string {
  return JSON.stringify([machine?.kind ?? "local", machine?.connectFrom, machine?.baseUrl]);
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
  private panel: Visit | undefined;
  private readonly labels = new Map<string, Visit>();
  private disposed = false;

  constructor(private readonly source: () => Selection) {}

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
    if (this.panel === undefined && this.labels.size === 0) return;
    const state = this.source();
    if (previous.selectedMachine !== state.selectedMachine || previous.machines !== state.machines) {
      const id = selectedMachineId(state);
      const endpoint = (s: Selection) => target(s.machines.find((m) => m.id === id) ?? s.selectedMachine);
      if (selectedMachineId(previous) !== id || endpoint(previous) !== endpoint(state)) {
        this.clear();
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
    this.clear();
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
