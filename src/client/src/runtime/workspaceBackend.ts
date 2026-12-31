import type { JsonValue, Workspace } from "../api";
import { requestPluginBackend, type PluginBackendRequestTarget } from "../api/pluginBackends";
import type { WorkspaceBackend, WorkspacePluginBinding } from "../plugins/types";

export type PluginBackendRequester = (
  target: PluginBackendRequestTarget,
  operation: string,
  input: JsonValue,
) => Promise<JsonValue>;

export function createPluginWorkspaceBackend(
  binding: WorkspacePluginBinding,
  workspace: Pick<Workspace, "id" | "projectId">,
  machineId: string,
  request: PluginBackendRequester = requestPluginBackend,
  visit?: AbortSignal,
): WorkspaceBackend | undefined {
  const backendRevision = binding.backendRevision;
  if (backendRevision === undefined) return undefined;
  const target = Object.freeze({ pluginId: binding.sourcePluginId, backendRevision, machineId, projectId: workspace.projectId, workspaceId: workspace.id });
  return {
    request: async (operation, input) => {
      visit?.throwIfAborted();
      return request(target, operation, input);
    },
  };
}
