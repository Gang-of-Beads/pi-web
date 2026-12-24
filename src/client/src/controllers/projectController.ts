import { api as defaultApi, type Project } from "../api";
import { errorNoticePatch } from "../errorNotice";
import { describeError } from "../notice";
import { HttpError } from "../api/http";
import { PROJECT_FOLDER_REFUSALS, type ProjectFolderRefusal } from "../../../shared/apiTypes";
import { QUIET_WINDOW_MS, type ReadFact } from "../sync/readPhase";
import { ScopedResource, type ResourceClock, type Unanswered } from "../sync/scopedResource";
import { selectedMachineId, type GetState, type SetState } from "./types";
import { orderedById } from "../../../shared/listOrder";
import type { WorkspaceController } from "./workspaceController";
import type { ProjectRenameResult } from "../../../shared/projectRenameProtocol";

/**
 * Trust choice the add-project dialog submits with the path. `changed` asks to
 * save `trusted` as the folder's decision: the reader changed the box, or the
 * folder had no saved decision and the box showed the checked default. A
 * folder's saved decision that the reader left alone is not saved again.
 */
export interface ProjectTrustChoice {
  trusted: boolean;
  changed: boolean;
}

/** Where the reader was in a project a rename moved, under the paths it has now. */
export interface MovedSelection {
  readonly project: Project;
  readonly workspacePath: string | undefined;
  readonly sessionId: string | undefined;
}

export interface ProjectControllerDependencies {
  api?: Pick<typeof defaultApi, "projects" | "addProject" | "reorderProjects" | "setWorkspaceTrust">;
  clock?: ResourceClock;
  /** Called whenever a listing changes phase or value, so the app row can re-decide. */
  onListingChange?: () => void;
}


/**
 * A refusal the machine stated, in the reader's words. Shown as a notice until
 * typed facts reach the app row (object model §0): a refusal is an answer, so
 * it must not read as silence.
 */
const FACT_WORDS = new Map<ReadFact["kind"], string>([
  ["signed-out", "This machine asked you to sign in before it lists its projects."],
  ["forbidden", "This machine refused to list its projects."],
]);

export class ProjectController {
  private readonly api: Pick<typeof defaultApi, "projects" | "addProject" | "reorderProjects" | "setWorkspaceTrust">;
  /** The projects of each machine, read until answered (B48). This controller is its only writer. */
  private readonly listings: ScopedResource<string, Project[]>;
  private watched: { machineId: string; release: () => void } | undefined;
  private browsed: { machineId: string; release: () => void } | undefined;
  private mirrored: Project[] | undefined;
  private noticedFact: ReadFact["kind"] = "none";

  constructor(
    private readonly getState: GetState,
    private readonly setState: SetState,
    private readonly workspaces: Pick<WorkspaceController, "selectProject" | "forgetProject" | "clearSelection">,
    deps: ProjectControllerDependencies = {},
  ) {
    this.api = deps.api ?? defaultApi;
    this.listings = new ScopedResource<string, Project[]>({
      keyId: (machineId) => machineId,
      read: (machineId) => this.api.projects(machineId),
      retryCapMs: QUIET_WINDOW_MS,
      ...(deps.clock === undefined ? {} : { clock: deps.clock }),
    });
    this.listings.subscribe(() => {
      this.mirror();
      deps.onListingChange?.();
    });
  }

  /**
   * Read the selected machine's projects. It resolves once this attempt settles;
   * an attempt that got no answer keeps being retried in the background, and
   * the rows appear when one comes. Nothing here writes an error: a lost answer
   * is reconnecting, which only the app row says (B48).
   */
  async loadProjects() {
    const machineId = selectedMachineId(this.getState());
    this.watch(machineId);
    this.mirror();
    await this.listings.refresh(machineId);
  }

  /**
   * A machine's projects once it answers, for a reader that needs them before
   * it can act (placing a session opened from another project). Undefined when
   * the reader stopped wanting them first, or the machine refused.
   */
  async answeredProjects(machineId: string, wanted: () => boolean): Promise<readonly Project[] | undefined> {
    const view = await this.listings.whenAnswered(machineId, wanted);
    return view?.data;
  }

  /**
   * Read the projects of a machine a list browses without selecting it (the Navigate page's machine
   * pick), and keep reading them while it is browsed, which outlives the page closing: the page
   * reopens on it. Browsing the machine selected at the call releases the browsed machine's watch,
   * since the selected machine's listing is watched already.
   */
  browse(machineId: string): void {
    const target = machineId === selectedMachineId(this.getState()) ? undefined : machineId;
    if (this.browsed?.machineId === target) return;
    this.browsed?.release();
    this.browsed = target === undefined ? undefined : { machineId: target, release: this.listings.watch(target) };
    if (target !== undefined) void this.listings.refresh(target);
  }

  /** Read a machine's projects once without browsing it: quick open names the projects of every machine. */
  read(machineId: string): Promise<void> {
    return this.listings.refresh(machineId);
  }

  /** Keep a machine's projects read again by themselves while they lack an answer, until the returned release is called. */
  keepReading(machineId: string): () => void {
    return this.listings.watch(machineId);
  }

  /** A machine's projects as it last answered; undefined until it has. */
  listed(machineId: string): readonly Project[] | undefined {
    return this.listings.entry(machineId).data;
  }

  /** The projects a machine listed last: the selected machine's own list, or the one read while browsing it. */
  listedOn(machineId: string): readonly Project[] {
    const state = this.getState();
    return machineId === selectedMachineId(state) ? state.projects : this.listed(machineId) ?? [];
  }

  /** A sign of life: retry a lost projects read now instead of waiting out the backoff. */
  wake(): void {
    this.listings.wake();
  }

  dispose(): void {
    this.listings.dispose();
  }

  /**
   * Why a machine's projects are not listed, when a server said so (a remote whose access gate refused
   * this server's token, say); undefined while a read is pending or has had no answer at all, which
   * the app row speaks for.
   */
  refusal(machineId: string): string | undefined {
    const miss = this.listings.unanswered([machineId])?.miss;
    return miss?.kind === "server-error" ? miss.reason : undefined;
  }

  /** Since when the selected machine's projects have gone without an answer, and why, for the app row. */
  unanswered(): Unanswered | undefined {
    return this.listings.unanswered([selectedMachineId(this.getState())]);
  }

  private watch(machineId: string): void {
    if (this.watched?.machineId === machineId) return;
    this.watched?.release();
    this.watched = { machineId, release: this.listings.watch(machineId) };
    this.mirrored = undefined;
  }

  /** Show the selected machine's listing as it stands: rows only from its own answer, and never a "failed". */
  private mirror(): void {
    const machineId = selectedMachineId(this.getState());
    const entry = this.listings.entry(machineId);
    this.noticeFact(entry.fact.kind);
    const projectsLoad = entry.known ? "loaded" as const : "loading" as const;
    if (!entry.known || entry.data === undefined || entry.data === this.mirrored) {
      if (this.getState().projectsLoad !== projectsLoad) this.setState({ projectsLoad });
      return;
    }
    const projects = entry.data;
    this.mirrored = projects;
    const projectIds = new Set(projects.map((project) => project.id));
    const workspacesByProjectId = Object.fromEntries(Object.entries(this.getState().workspacesByProjectId).filter(([projectId]) => projectIds.has(projectId)));
    this.setState({ projects, workspacesByProjectId, projectsLoad });
  }

  private noticeFact(kind: ReadFact["kind"]): void {
    if (kind === this.noticedFact) return;
    this.noticedFact = kind;
    const words = FACT_WORDS.get(kind);
    if (words !== undefined) this.setState(errorNoticePatch(new Error(words)));
  }

  /** Add to the listing only. Whether adding a project also opens it belongs to the application. */
  async registerProject(path: string, create: boolean | undefined, machineId: string): Promise<Project> {
    const project = await this.api.addProject(path.trim(), undefined, create, machineId);
    this.listings.update(machineId, listed => withAddedProject(listed, project));
    if (selectedMachineId(this.getState()) === machineId) this.setState({ projects: withAddedProject(this.getState().projects, project) });
    return project;
  }

  /**
   * Add a project, reporting failure to the caller rather than to the global
   * banner: the dialog stays open on failure, and a message rendered behind it
   * is a message nobody reads - the submit looked like it did nothing.
   */
  async addProject(path: string, create?: boolean, trustChoice?: ProjectTrustChoice, machineId = selectedMachineId(this.getState())): Promise<string | undefined> {
    if (path.trim() === "") return undefined;
    let project: Project;
    try {
      project = await this.registerProject(path, create, machineId);
      if (selectedMachineId(this.getState()) !== machineId) return undefined;
      await this.workspaces.selectProject(project);
    } catch (error) {
      return addProjectFailureMessage(error);
    }
    return trustChoice?.changed === true ? this.applyTrustChoice(project, trustChoice.trusted, machineId) : undefined;
  }

  /**
   * Save the dialog's trust choice for the added project's main workspace,
   * through the id-based trust route (server-resolved path), never a
   * client-chosen path. The project is added either way, so a write that
   * fails, or a main workspace not listed, says the trust was not saved instead
   * of reading as a failed add (review of the project trust menus).
   */
  private async applyTrustChoice(project: Project, trusted: boolean, machineId: string): Promise<string | undefined> {
    const mainWorkspace = this.getState().workspaces.find((workspace) => workspace.projectId === project.id && workspace.isMain);
    try {
      if (mainWorkspace === undefined) throw new Error("its main workspace is not listed");
      await this.api.setWorkspaceTrust(project.id, mainWorkspace.id, trusted, machineId);
      return undefined;
    } catch (error) {
      return `Added ${project.name}, but its trust was not saved: ${addProjectFailureMessage(error)}`;
    }
  }

  /** The projects in the order the reader dragged them into (R11): on the page at once, then the machine's answer. */
  async reorderProjects(order: readonly string[]): Promise<void> {
    await this.saveOrder(order).catch(() => undefined);
  }

  async saveOrder(order: readonly string[]): Promise<void> {
    const machineId = selectedMachineId(this.getState());
    const before = this.getState().projects.map((project) => project.id);
    this.listings.update(machineId, (listed) => orderedById(listed, order));
    this.setState({ projects: orderedById(this.getState().projects, order) });
    try {
      const answered = await this.api.reorderProjects(order, machineId);
      if (selectedMachineId(this.getState()) !== machineId) return;
      this.listings.update(machineId, () => answered);
      this.setState({ projects: answered });
    } catch (error) {
      if (selectedMachineId(this.getState()) === machineId) {
        this.listings.update(machineId, (listed) => orderedById(listed, before));
        this.setState({ projects: orderedById(this.getState().projects, before), ...errorNoticePatch(error) });
      }
      throw error;
    }
  }

  /**
   * Carry a project the machine renamed into its listing and the app (owner, 2026-11-04). Its name
   * and folder changed, and every path inside the folder with it: a project inside it moved too, and
   * workspace ids, which follow the path, changed. Answers where the reader was when the shown
   * project or workspace is one that moved, for the caller to open again under the new paths: a
   * workspace outside the folder (a linked worktree elsewhere) keeps its path, and one inside it
   * moved even when it is shown under another project.
   */
  applyRenamedProject(result: ProjectRenameResult, machineId: string): MovedSelection | undefined {
    const renamed = (projects: readonly Project[]): Project[] => projects.map((project) => project.id === result.project.id ? result.project : movedProject(project, result));
    this.listings.update(machineId, renamed);
    void this.listings.refresh(machineId);
    if (selectedMachineId(this.getState()) !== machineId) return undefined;
    const state = this.getState();
    this.setState({ projects: renamed(state.projects) });
    const shown = state.selectedProject;
    if (shown === undefined) return undefined;
    const project = renamed([shown])[0] ?? shown;
    const workspace = state.selectedWorkspace?.path;
    const workspacePath = workspace === undefined ? undefined : movedFolderPath(workspace, result) ?? workspace;
    if (project.path === shown.path && workspacePath === workspace) return undefined;
    return { project, workspacePath, sessionId: state.selectedSession?.id };
  }

  /** Carry a project the machine closed into its listing, and into the app when it is the machine shown. */
  applyClosedProject(projectId: string, machineId: string): void {
    this.listings.update(machineId, (listed) => listed.filter((p) => p.id !== projectId));
    if (selectedMachineId(this.getState()) !== machineId) return;
    this.workspaces.forgetProject(projectId);
    const state = this.getState();
    this.setState({ projects: state.projects.filter((p) => p.id !== projectId) });
    if (state.selectedProject?.id === projectId) this.workspaces.clearSelection();
  }
}

/** A project inside a renamed folder, at its path after the move. */
function movedProject(project: Project, move: { from: string; to: string }): Project {
  const path = movedFolderPath(project.path, move);
  return path === undefined ? project : { ...project, path };
}

/** Where a path is after its folder moved, or undefined when it was not inside; the machine's own separator, either kind. */
function movedFolderPath(path: string, move: { from: string; to: string }): string | undefined {
  if (path === move.from) return move.to;
  const inside = ["/", "\\"].some((separator) => path.startsWith(`${move.from}${separator}`));
  return inside ? `${move.to}${path.slice(move.from.length)}` : undefined;
}

/**
 * The list after the machine answered an add: a project it already had keeps its place, as it does
 * on the machine (r170); a new one goes at the end.
 */
function withAddedProject(projects: readonly Project[], project: Project): Project[] {
  if (!projects.some((p) => p.id === project.id)) return [...projects, project];
  return projects.map((p) => (p.id === project.id ? project : p));
}

const FOLDER_REFUSAL_WORDS: Readonly<Record<ProjectFolderRefusal, string>> = {
  "folder-missing": "That folder does not exist. Tick \u201cCreate the folder if it does not exist\u201d to make it, or correct the path.",
  "not-a-folder": "That path is a file, not a folder.",
  "folder-unreadable": "That folder cannot be read with this account's permissions.",
  "folder-not-created": "That folder could not be created there. Check the path and this account's permissions.",
};

/**
 * What went wrong, in words that name the next action.
 *
 * The machine answers a folder it cannot add with a typed code (B16): the folder is not there (and
 * the dialog has a checkbox that would create it), it is a file, this account cannot read it, or the
 * folder could not be created. Any other failure keeps its own words.
 */
export function addProjectFailureMessage(error: unknown): string {
  const refusal = folderRefusalOf(error);
  if (refusal !== undefined) return FOLDER_REFUSAL_WORDS[refusal];
  return describeError(error).replace(/^Error:\s*/u, "");
}

function folderRefusalOf(error: unknown): ProjectFolderRefusal | undefined {
  if (!(error instanceof HttpError)) return undefined;
  return PROJECT_FOLDER_REFUSALS.find((refusal) => refusal === error.code);
}
