import type { TerminalUiEvent } from "../../../shared/apiTypes";
import type { Workspace } from "../api";
import { selectedMachineId } from "../controllers/types";
import { errorNoticePatch } from "../errorNotice";
import type { ClientRuntime } from "./clientRuntime";
import { workspaceTerminalSessions } from "./workspaceTerminalSessions";

/**
 * How many shells run in the folder on screen (`state.activeTerminalCount`), kept for whichever
 * frontend owns the page: a page's `terminal.activeCount` and the Terminal page's badge read it.
 * It follows the folder's terminal announcements and is read whole when the folder comes on screen
 * or announcements were lost; another folder's terminals are never counted.
 */
export class ActiveTerminals {
  private readonly ids = new Set<string>();

  constructor(private readonly client: Pick<ClientRuntime, "state" | "setState" | "workspaceVisits">) {}

  /**
   * Take in one terminal announcement the machine on screen made. False when no folder is on screen
   * or it is about another one, which changes nothing. True means it was about this folder and the
   * count is not written yet: the owner calls `publish` next, and one that keeps more about a
   * closed terminal (its selection) settles that between the two.
   */
  note(event: TerminalUiEvent): boolean {
    const workspace = this.client.state.selectedWorkspace;
    if (workspace === undefined) return false;
    const cwd = event.type === "terminal.closed" ? event.cwd : event.terminal.cwd;
    if (cwd !== workspace.path) return false;
    if (event.type === "terminal.created" && !event.terminal.exited) this.ids.add(event.terminal.id);
    else this.ids.delete(event.type === "terminal.closed" ? event.terminalId : event.terminal.id);
    return true;
  }

  /** Write the count. Owed after every `note` that answered true: nothing else counts again before the next `refresh`. */
  publish(): void {
    this.client.setState({ activeTerminalCount: this.ids.size });
  }

  /**
   * The folder on screen is another one, or its machine is: nothing is known of its shells yet.
   * Only the set is emptied. The count is the owner's to write where the folder changes, with what
   * else it writes then (0, and a `refresh` of the new folder follows); entering a machine changes
   * the folder too, so the count is settled there.
   */
  clear(): void {
    this.ids.clear();
  }

  /**
   * Read the folder's shells whole. A read that outlives the visit to the folder writes nothing and
   * reports no failure: a late background failure must not paint one machine's complaint onto the
   * machine the reader has since moved to, the rule the health, runtime and project reads follow.
   */
  async refresh(workspace: Workspace): Promise<void> {
    const machineId = selectedMachineId(this.client.state);
    const visit = this.client.workspaceVisits.capture(workspace, "panel").bind();
    try {
      const terminals = await workspaceTerminalSessions(workspace, machineId, visit).list();
      if (visit.aborted) return;
      this.ids.clear();
      for (const terminal of terminals) {
        if (!terminal.exited) this.ids.add(terminal.id);
      }
      this.publish();
    } catch (error) {
      if (visit.aborted) return;
      this.client.setState(errorNoticePatch(error));
    }
  }
}
