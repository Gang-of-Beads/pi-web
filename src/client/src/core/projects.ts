import type { Place, Project, Projects, RemovalRun, Workspace } from "../../../core.js";
import type { TerminalCommandRun } from "../api";
import { projectsApi, sessionPinsApi, terminalsApi, trustApi, workspacesApi } from "../api/clients";
import { getString } from "../../../shared/unknownValues";
import { InstantRefusal } from "../instantActions";
import type { ClientRuntime } from "../runtime/clientRuntime";
import { deepFrozen } from "../runtime/deepFrozen";
import { canDeleteWorkspace, isWorkspaceDeletionRunPending, targetWorkspaceIdForRun, workspaceDeleteOperation, workspaceDeleteOperationMetadataKey, workspaceDeletionRunFilter } from "../workspaceDeletion";
import { nonblank, perform } from "./operation";

function publicProject({ id, name, path }: Project): Project {
  return Object.freeze({ id, name, path });
}

function removalTarget(run: TerminalCommandRun): string | undefined {
  return run.origin === "core" && run.metadata[workspaceDeleteOperationMetadataKey] === workspaceDeleteOperation ? targetWorkspaceIdForRun(run) : undefined;
}

function removal(machineId: string, run: TerminalCommandRun): RemovalRun {
  const workspaceId = removalTarget(run);
  if (!nonblank(workspaceId)) throw new Error("Workspace removal did not name its target.");
  return Object.freeze({ id: run.id, machineId, projectId: run.projectId, workspaceId, terminalId: run.terminalId, status: run.status,
    ...(run.exitCode === undefined ? {} : { exitCode: run.exitCode }) });
}

/** An identity from a previous listing is never a substitute for the owner state the reader saw. */
export function projectActions(client: ClientRuntime, place: Place, signal: AbortSignal): Projects {
  const modes = new Set<unknown>(["existing", "create"]);
  const listed = (id: string) => nonblank(id) && client.directory.membership(id) === "listed";
  const current = (project: Project) => place.read().projects?.includes(project) === true;
  const folder = (workspace: Workspace) => place.read().workspaces?.includes(workspace) === true;
  const refresh = (id: string) => {
    if (!signal.aborted && listed(id)) void client.sessionBoards.read(id, { force: true }).catch(() => undefined);
  };
  const removing = new Set<string>();
  const removals = async (machineId: string, projectId: string) => {
    const runs = await terminalsApi.listCommandRuns(workspaceDeletionRunFilter(projectId), machineId);
    return runs.filter(run => run.projectId === projectId && nonblank(removalTarget(run)));
  };
  return Object.freeze<Projects>({
    browse: (id, request) => perform(signal, listed(id) && getString(request, "path") !== undefined, async () => deepFrozen(await projectsApi.projectFolder(request, id, { signal }))),
    add: (id, path, mode) => perform(signal, listed(id) && nonblank(path) && modes.has(mode), async () => {
      const project = await client.projects.registerProject(path, mode === "create", id);
      refresh(id);
      return publicProject(project);
    }),
    close: project => perform(signal, current(project), async () => {
      const { machineId } = place.read();
      await projectsApi.closeProject(project.id, machineId);
      if (!signal.aborted) client.projects.applyClosedProject(project.id, machineId);
      refresh(machineId);
    }),
    reorder: projects => {
      const shown = place.read().projects;
      const valid = shown !== undefined && Array.isArray(projects) && shown.length === projects.length && new Set(projects).size === shown.length && projects.every(current);
      return perform(signal, valid, () => client.projects.saveOrder(projects.map(row => row.id)));
    },
    previewMove: (project, name) => perform(signal, current(project) && nonblank(name), async () => {
      const { machineId } = place.read();
      const proposedName = name.trim();
      const view = await projectsApi.renamePreview(project.id, proposedName, machineId, { signal });
      let asked = false;
      return deepFrozen({ ...view, proposedName, commit: () => perform(signal, !asked && current(project) && view.nameProblem === undefined && view.blockers.length === 0, async () => {
        asked = true;
        const moved = await projectsApi.renameProject(project.id, proposedName, machineId, project.path);
        if (moved.project.id !== project.id || moved.from !== project.path) throw new Error("The project move did not match its preview.");
        if (!signal.aborted && client.projects.applyRenamedProject(moved, machineId) !== undefined) client.workspaces.clearSelection({ updateUrl: false });
        refresh(machineId);
        return publicProject(moved.project);
      }) });
    }),
    setPinned: async (project, pinned) => {
      const { machineId } = place.read();
      if (!signal.aborted && current(project) && client.pins.fresh(machineId) && client.pins.known(machineId)?.pinnedProjects === undefined) return { kind: "unsupported" };
      return perform(signal, current(project) && typeof pinned === "boolean" && client.pins.fresh(machineId), async () => {
        const answer = await client.pins.write(machineId, () => sessionPinsApi.setProjectPinnedFlag(project.id, pinned, machineId));
        if (answer.pinnedProjects?.includes(project.id) !== pinned) throw new Error("The project pin was not confirmed.");
      });
    },
    trust: workspace => perform(signal, folder(workspace), async () => deepFrozen(await trustApi.workspaceTrust(workspace.projectId, workspace.id, place.read().machineId))),
    setTrust: (workspace, trusted) => perform(signal, folder(workspace) && typeof trusted === "boolean", async () => {
      const answer = await trustApi.setWorkspaceTrust(workspace.projectId, workspace.id, trusted, place.read().machineId);
      if (answer.trusted !== trusted) throw new Error("The workspace trust decision was not confirmed.");
      return deepFrozen(answer);
    }),
    removeWorkspace: workspace => perform(signal, folder(workspace), async () => {
      const { machineId } = place.read();
      const owner = client.state.workspaces.find(w => w.projectId === workspace.projectId && w.id === workspace.id && w.path === workspace.path);
      if (!canDeleteWorkspace(owner) || owner?.removal === undefined) throw new InstantRefusal("Workspace removal is not available.");
      const key = JSON.stringify([machineId, owner.projectId, owner.id]);
      if (removing.has(key)) throw new InstantRefusal("Workspace removal is already in progress.");
      removing.add(key);
      try {
        const active = await removals(machineId, owner.projectId);
        if (active.some(run => targetWorkspaceIdForRun(run) === owner.id && isWorkspaceDeletionRunPending(run))) throw new InstantRefusal("Workspace removal is already running.");
        if (signal.aborted || !folder(workspace)) throw new InstantRefusal("The workspace changed. Check its removal details again.");
        const run = removal(machineId, await workspacesApi.deleteWorkspace(owner.projectId, owner.id, owner.removal.precondition, machineId));
        if (run.projectId !== owner.projectId || run.workspaceId !== owner.id) throw new Error("The removal did not match its workspace.");
        return run;
      } finally {
        removing.delete(key);
      }
    }),
    removals: project => perform(signal, current(project), async () => {
      const { machineId } = place.read();
      const runs = await removals(machineId, project.id);
      return Object.freeze(runs.map(run => removal(machineId, run)));
    }),
    refreshWorkspaces: project => perform(signal, current(project), async () => { await client.workspaces.refreshProjectWorkspaces(project.id); }),
  });
}
