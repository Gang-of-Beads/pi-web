import { terminalsApi, type Workspace } from "../api";
import type { TerminalCommandRunsInternalRuntime } from "../plugins/types";
import type { ClientRuntime } from "./clientRuntime";
import { createTerminalCommandRunsRuntime } from "./terminalRuntime";
import { machineTarget } from "./workspaceVisits";

/** Whose command runs these are, and what shows the terminal of a run that asked to be opened. */
export interface CommandRunsScope {
  readonly visit?: AbortSignal | undefined;
  readonly owner?: AbortSignal | undefined;
  /**
   * Show the terminal of a run. Absent for work that never presents: a task that goes on after its
   * page, or a frontend with no place for a workspace's terminals.
   */
  readonly open?: ((workspace: Workspace | undefined, options?: { terminalId?: string | undefined }) => void) | undefined;
}

/**
 * One origin's terminal command runs on one machine. A run is read again only while the machine is
 * still reached the way it was when these were made, and a run's terminal opens only while the
 * reader has not gone elsewhere since the command was asked for (D8).
 */
export function machineCommandRuns(client: Pick<ClientRuntime, "state" | "workspaceVisits" | "navigation">, origin: string, machineId: string, scope: CommandRunsScope = {}): TerminalCommandRunsInternalRuntime {
  const target = machineTarget(client.state, machineId);
  const open = scope.open;
  return createTerminalCommandRunsRuntime(origin, {
    visit: scope.visit,
    owner: client.workspaceVisits.taskOwner(scope.owner),
    api: {
      runTerminalCommand: (runtimeOrigin, input) => terminalsApi.runTerminalCommand(runtimeOrigin, input, machineId),
      listCommandRuns: (filter) => terminalsApi.listCommandRuns(filter, machineId),
      getCommandRun: (runId) => target === machineTarget(client.state, machineId) ? terminalsApi.getCommandRun(runId, machineId) : Promise.resolve(undefined),
    },
    openTerminal: (workspace, options) => { open?.(workspace, options); },
    stillWanted: () => {
      const intent = client.navigation.latest();
      return () => open !== undefined && client.navigation.isCurrent(intent);
    },
  });
}
