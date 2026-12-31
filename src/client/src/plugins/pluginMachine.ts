import type { AppState } from "../appState";
import type { PluginMachine } from "./types";

/** The machine on screen as a plugin is told of it; before the machine list loads it is the machine serving the page. */
export function pluginMachineOf(state: Pick<AppState, "selectedMachine">): PluginMachine {
  const machine = state.selectedMachine;
  if (machine !== undefined) return { id: machine.id, name: machine.name, kind: machine.kind };
  return { id: "local", name: "local", kind: "local" };
}
