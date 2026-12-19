import type { PiWebApp } from "./PiWebApp";

/** The sockets and their frames are the client's (runtime/clientRuntime.ts); the app owns the rest. */
const CLIENT_MEMBERS = new Set(["connectRealtime", "handleRealtimeEvent", "syncMachineActivitySubscriptions", "handleMachineActivityEvent", "machineRealtimeSockets"]);

/** Whichever of the app and its client holds the private member a test names. */
export function piWebAppMemberOwner(app: PiWebApp, name: string): object {
  if (!CLIENT_MEMBERS.has(name)) return app;
  const client: unknown = Reflect.get(app, "client");
  if (typeof client !== "object" || client === null) throw new Error("PiWebApp.client is unavailable");
  return client;
}
