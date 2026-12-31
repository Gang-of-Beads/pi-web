import type { ClientRuntime } from "../runtime/clientRuntime";
import { machineTerminalSessions, runInNewMachineTerminal, RunInNewTerminalFailure, startCommandRuntime, startCommandTypist, type NewTerminalCommand, type RunInNewTerminalReport } from "../runtime/machineTerminalSessions";
import { machineTarget } from "../runtime/workspaceVisits";
import { pageHost, type PageHostPorts } from "./pageHost";
import { GLOBAL_TERMINAL_SLOT } from "./pageSlots";
import type { PluginHost } from "./pluginHost";
import { pluginMachineOf } from "./pluginMachine";
import { installGlobalPanelScope } from "./registry";
import type { GlobalPanelContext } from "./types";

/** Which of a machine's home-folder terminals the frontend has on screen, where the frontend keeps that itself. */
export interface MachineTerminalSelectionPort {
  selectedId(machineId: string): string | undefined;
  select(machineId: string, terminalId: string | undefined): void;
}

/**
 * What a global page asks of the frontend it is drawn in, beyond `PageHostPorts`. The members
 * declared here are optional: a page is handed what the client and the frontend's `openPage` can do
 * for the rest, and no `checkForPiWebUpdates` or `openUpdateCommandSetting` where none is answered.
 */
export interface GlobalPagePorts extends PageHostPorts {
  /** Without it the choice is kept by `GlobalPageContexts`, per machine as it is reached, for as long as that object lives. A frontend that answers `openTerminal` answers this too. */
  terminalSelection?: MachineTerminalSelectionPort;
  /** Show the machine's Terminal page, on `terminalId` when given. Without it the terminal is chosen and the page claiming the global terminal slot is opened through the frontend's `openPage` (`PluginHostPorts`); where no page claims it, nothing is shown. */
  openTerminal?(machineId: string, terminalId: string | undefined): void;
  /** Tell the reader what became of a command that did not run as asked. The page's own call rejects with those words either way; without this port the rejection is all that says so. */
  commandNotRun?(machineId: string, report: RunInNewTerminalReport): void;
  /** Check the machine on screen for a PI WEB release now, bypassing the cached answer. */
  checkForPiWebUpdates?(): Promise<void>;
  /** Open the frontend's settings at the field where the machine on screen saves its update command. */
  openUpdateCommandSetting?(): void;
}

/**
 * What a global page is handed (`GlobalPanelContext`): the machine on screen, never a project. Its
 * terminals are the machine's, in the home folder, bound to the visit of that machine and to the
 * activation of the plugin the page belongs to. One context is made per draw and acquires nothing.
 */
export class GlobalPageContexts {
  /** The home-folder terminal chosen on each machine, where no frontend keeps the choice. */
  private readonly chosenTerminals = new Map<string, string>();

  constructor(
    private readonly client: ClientRuntime,
    private readonly host: Pick<PluginHost, "registry" | "openPage">,
    private readonly ports: GlobalPagePorts,
  ) {}

  /** What the global pages of the machine on screen are handed. */
  page(): GlobalPanelContext {
    const machine = pluginMachineOf(this.client.state);
    const scope = this.client.workspaceVisits.machineVisit();
    const checkForPiWebUpdates = this.ports.checkForPiWebUpdates === undefined ? undefined : () => this.ports.checkForPiWebUpdates?.() ?? Promise.resolve();
    const openUpdateCommandSetting = this.ports.openUpdateCommandSetting === undefined ? undefined : () => { this.ports.openUpdateCommandSetting?.(); };
    const createContext = (owner?: AbortSignal): GlobalPanelContext => {
      const visit = scope.bind(owner);
      return installGlobalPanelScope({
        machine,
        state: this.client.state,
        host: pageHost(visit, this.ports),
        terminal: {
          sessions: machineTerminalSessions(machine.id, visit),
          selectedId: this.selectedTerminal(machine.id),
          autoStart: true,
          select: (terminalId) => { if (!visit.aborted) this.selectTerminal(machine.id, terminalId); },
          open: (options) => { if (!visit.aborted) this.openTerminal(machine.id, options?.terminalId); },
          runInNewTerminal: async (input) => { await this.runInNewTerminal(machine.id, input, visit); },
        },
        ...(checkForPiWebUpdates === undefined ? {} : { checkForPiWebUpdates }),
        ...(openUpdateCommandSetting === undefined ? {} : { openUpdateCommandSetting }),
      }, createContext);
    };
    return createContext();
  }

  /**
   * A global page's command in a new home-folder shell: the page opens as soon as the shell exists,
   * so the tap answers at once. The machine's session daemon types the command when it can
   * (startCommandTypist, startCommandRuntime); what became of a command that did not run as asked
   * is told through the frontend's `commandNotRun` where it answers one (review triage,
   * go-to-global-pages: Run used to stay silent), and the call rejects with it.
   * The Terminal page opens only while the command's machine is still the one on screen: a reader
   * who moved on stays where they are (D8), and another machine's page is never shown for it.
   */
  private async runInNewTerminal(machineId: string, input: NewTerminalCommand, visit: AbortSignal): Promise<void> {
    visit.throwIfAborted();
    const intent = this.client.navigation.latest();
    const runtime = await startCommandRuntime(this.client, machineId);
    visit.throwIfAborted();
    const openIfStillHere = (terminalId: string | undefined): void => {
      if (!visit.aborted && this.client.navigation.isCurrent(intent)) this.openTerminal(machineId, terminalId);
    };
    try {
      await runInNewMachineTerminal(machineId, input, startCommandTypist(runtime), openIfStillHere);
    } catch (error) {
      const report: RunInNewTerminalReport = error instanceof RunInNewTerminalFailure ? error.report : { kind: "row", text: `${input.title} did not run: ${error instanceof Error ? error.message : "the terminal failed"}` };
      if (!visit.aborted) this.ports.commandNotRun?.(machineId, report);
      throw error;
    }
  }

  private openTerminal(machineId: string, terminalId: string | undefined): void {
    if (this.ports.openTerminal !== undefined) {
      this.ports.openTerminal(machineId, terminalId);
      return;
    }
    if (terminalId !== undefined) this.selectTerminal(machineId, terminalId);
    const page = this.host.registry.resolveGlobalPanelRouteId(GLOBAL_TERMINAL_SLOT, machineId);
    if (page !== undefined) this.host.openPage(page);
  }

  private selectedTerminal(machineId: string): string | undefined {
    const selection = this.ports.terminalSelection;
    return selection === undefined ? this.chosenTerminals.get(machineTarget(this.client.state, machineId)) : selection.selectedId(machineId);
  }

  private selectTerminal(machineId: string, terminalId: string | undefined): void {
    const selection = this.ports.terminalSelection;
    if (selection !== undefined) {
      selection.select(machineId, terminalId);
      return;
    }
    const key = machineTarget(this.client.state, machineId);
    if (terminalId === undefined) this.chosenTerminals.delete(key);
    else this.chosenTerminals.set(key, terminalId);
    this.ports.requestRender();
  }
}
