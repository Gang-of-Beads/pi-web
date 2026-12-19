import type { PiWebApp } from "./PiWebApp";

/** The sockets and their frames are the client's (runtime/clientRuntime.ts). */
const CLIENT_MEMBERS = new Set(["connectRealtime", "handleRealtimeEvent", "syncMachineActivitySubscriptions", "handleMachineActivityEvent", "machineRealtimeSockets"]);
/** The loading of plugins is their host's (plugins/pluginHost.ts). */
const PLUGIN_HOST_MEMBERS = new Set(["ensureGatewayPluginsLoaded", "loadPluginsForMachine", "loadPluginsForSelectedMachine", "gatewayPluginLoadPromise"]);

function part(app: PiWebApp, name: string): object {
  const value: unknown = Reflect.get(app, name);
  if (typeof value !== "object" || value === null) throw new Error(`PiWebApp.${name} is unavailable`);
  return value;
}

/** Whichever of the app, its client and its plugins' host holds the private member a test names. */
export function piWebAppMemberOwner(app: PiWebApp, name: string): object {
  if (CLIENT_MEMBERS.has(name)) return part(app, "client");
  if (PLUGIN_HOST_MEMBERS.has(name)) return part(app, "pluginHost");
  return app;
}
