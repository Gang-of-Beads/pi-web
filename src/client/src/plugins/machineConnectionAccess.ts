import type { ClientRuntime } from "../runtime/clientRuntime";
import type { PluginMachineConnection } from "./types";

/**
 * One listed machine's connection, as the dialog that changes it reads and saves it. The machine is
 * the one named when the dialog was asked for, whatever is selected by the time it is saved.
 */
export function machineConnectionAccess(client: Pick<ClientRuntime, "state" | "machines">, machineId: string): PluginMachineConnection | undefined {
  const machine = client.state.machines.find((candidate) => candidate.id === machineId);
  if (machine?.kind !== "remote" || machine.baseUrl === undefined) return undefined;
  return {
    name: machine.name,
    baseUrl: machine.baseUrl,
    saved: {
      connectFrom: machine.connectFrom ?? "server",
      ...(machine.serverFallback === undefined ? {} : { serverFallback: machine.serverFallback }),
      ...(machine.accessToken === undefined ? {} : { token: machine.accessToken }),
    },
    save: async (connection) => {
      if (await client.machines.connectMachine(machine, connection) !== undefined) return undefined;
      return client.state.error === "" ? "Saving the connection did not go through." : client.state.error;
    },
  };
}
