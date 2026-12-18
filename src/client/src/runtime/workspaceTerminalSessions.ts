import { terminalSocket, terminalsApi, type TerminalInfo, type Workspace } from "../api";
import type { WorkspaceTerminalSessions } from "../../../plugin-api";
import { terminalAttachment, visitSocket } from "./terminalAttachment";

/**
 * The host's side of the terminal capability handed to workspace panels.
 *
 * A panel that draws terminals should not know how a terminal is reached: the
 * routes and the socket are the host's business, and the scope every call
 * belongs to - this machine, this project, this workspace - is bound here
 * once rather than passed around and eventually passed wrong.
 */
export function workspaceTerminalSessions(workspace: Workspace, machineId: string, visit?: AbortSignal): WorkspaceTerminalSessions {
  const { projectId, id } = workspace;
  const connect: WorkspaceTerminalSessions["connect"] = (terminalId, size) => visitSocket(visit, () => terminalSocket(projectId, id, terminalId, size, machineId));
  const call = async <T>(request: () => Promise<T>): Promise<T> => {
    visit?.throwIfAborted();
    return request();
  };
  return {
    connect,
    attach: terminalAttachment(connect, visit),
    list: (): Promise<TerminalInfo[]> => call(() => terminalsApi.terminals(projectId, id, machineId)),
    start: (options) => call(() => terminalsApi.startTerminal(projectId, id, options, machineId)),
    close: async (terminalId) => { visit?.throwIfAborted(); await terminalsApi.closeTerminal(projectId, id, terminalId, machineId); },
    closeAll: async () => { visit?.throwIfAborted(); await terminalsApi.closeWorkspaceTerminals(projectId, id, machineId); },
    continue: (terminalId) => call(() => terminalsApi.continueTerminal(projectId, id, terminalId, machineId)),
    rename: (terminalId, name) => call(() => terminalsApi.renameTerminal(projectId, id, terminalId, name, machineId)),
    listCommandRuns: () => call(() => terminalsApi.listCommandRuns({ projectId, workspaceId: id }, machineId)),
    cancelCommandRun: (runId) => call(() => terminalsApi.cancelCommandRun(runId, machineId)),
  };
}
