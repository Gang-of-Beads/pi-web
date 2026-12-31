import { html } from "lit";
import type { MachineCreateInput, PluginMachineConnection, PluginRuntimeContext } from "@gang-of-beads/pi-web/plugin-api";
import { machinesHostUi } from "./hostUi";
import "./MachineDialog.js";

/**
 * The machine dialogs, opened through the host's dialog seam: the one that adds a machine and the one
 * that changes how a listed machine is reached.
 *
 * The shell owns the modal surface - focus, escape, backdrop, layer order -
 * so the plugin only hands in the form and a close callback. A submit that
 * resolves without a failure reason closed the deal; the dialog closes. The
 * call that saves comes from the action's context, so the dialog never calls
 * a PI WEB API and never spells a URL.
 */

let activeDialog: { close(): void } | undefined;

export function openAddMachineDialog(context: PluginRuntimeContext): void {
  openDialog("Add machine", (input) => context.createMachine?.(input) ?? Promise.resolve("This host offers no machine creation."));
}

export function openMachineConnectionDialog(connection: PluginMachineConnection): void {
  openDialog(`Connection to ${connection.name}`, ({ connectFrom = "server", serverFallback = false, token }) => connection.save({ connectFrom, serverFallback, ...(token === undefined ? {} : { token }) }), connection);
}

function openDialog(label: string, save: (input: MachineCreateInput) => Promise<string | undefined>, existing?: PluginMachineConnection): void {
  if (activeDialog !== undefined) return;
  const ui = machinesHostUi();
  if (ui === undefined) return;
  const dialog = ui.showDialog({
    label,
    content: html`<machine-dialog
      .existing=${existing}
      .onSubmit=${(input: MachineCreateInput) => save(input).then((failure) => {
        if (failure === undefined) dialog.close();
        return failure;
      })}
      .onCancel=${() => { dialog.close(); }}
    ></machine-dialog>`,
    onClose: () => { activeDialog = undefined; },
  });
  activeDialog = dialog;
}
