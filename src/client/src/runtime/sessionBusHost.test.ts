import { describe, expect, it } from "vitest";
import { SessionBusHost, type SessionBusHostDependencies, type SessionBusScope } from "./sessionBusHost";

function host(onScreen: { scope: SessionBusScope | undefined }, resourceUrl?: SessionBusHostDependencies["resourceUrl"]): SessionBusHost {
  return new SessionBusHost({
    current: () => onScreen.scope,
    read: () => Promise.resolve(undefined),
    ask: () => Promise.resolve({ result: null }),
    changed: () => undefined,
    ...(resourceUrl === undefined ? {} : { resourceUrl }),
  });
}

describe("a resource URL from a session's bus", () => {
  const first: SessionBusScope = { machineId: "local", sessionId: "s1", cwd: "/repo" };

  it("names the handle's own session and plugin, and stays that session's once another is on screen", () => {
    const onScreen: { scope: SessionBusScope | undefined } = { scope: first };
    const bus = host(onScreen, (scope, channel, input, pluginId, options) => JSON.stringify([scope.sessionId, channel, input, pluginId, options?.download === true]));
    const handle = bus.handle(first, "files");

    expect(handle.resourceUrl?.("files:show", { id: "a1" })).toBe(JSON.stringify(["s1", "files:show", { id: "a1" }, "files", false]));
    onScreen.scope = { machineId: "local", sessionId: "s2", cwd: "/repo" };
    expect(handle.resourceUrl?.("files:show", { id: "a1" }, { download: true })).toBe(JSON.stringify(["s1", "files:show", { id: "a1" }, "files", true]));
  });

  it("is absent where the host serves no resources, so a plugin can tell", () => {
    expect(host({ scope: first }).handle(first, "files").resourceUrl).toBeUndefined();
  });
});
