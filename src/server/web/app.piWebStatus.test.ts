import { describe, expect, it, vi } from "vitest";
import type { PiWebStatusResponse } from "../../shared/apiTypes.js";
import { buildApp } from "./app.js";
import { noServerPlugins } from "./app.testSupport.js";

describe("PI WEB status routes", () => {
  it("forces a fresh status load when refresh is requested", async () => {
    const get = vi.fn(() => Promise.resolve(status("cached")));
    const refresh = vi.fn(() => Promise.resolve(status("forced")));
    const invalidate = vi.fn();
    const app = await buildApp({ piWebStatusCache: { get, refresh, invalidate }, clientDist: false, logger: false, serverPluginRuntime: await noServerPlugins() });

    try {
      const cachedResponse = await app.inject({ method: "GET", url: "/api/pi-web/status" });
      const forcedResponse = await app.inject({ method: "GET", url: "/api/pi-web/status?refresh=1" });

      expect(cachedResponse.json<PiWebStatusResponse>().generatedAt).toBe("cached");
      expect(forcedResponse.json<PiWebStatusResponse>().generatedAt).toBe("forced");
      expect(get).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledWith({ force: true });
    } finally {
      await app.close();
    }
  });

  it("forgets the status it keeps when a restart is asked for, on both paths, and never for a refused request", async () => {
    const invalidate = vi.fn();
    const restarted: unknown[] = [];
    const restartService = { restartSupported: () => true, restart: (target?: unknown) => { restarted.push(target); return Promise.resolve(); } };
    const app = await buildApp({ piWebStatusCache: { get: vi.fn(() => Promise.resolve(status("cached"))), refresh: vi.fn(() => Promise.resolve(status("forced"))), invalidate }, restartService, clientDist: false, logger: false, serverPluginRuntime: await noServerPlugins() });

    try {
      for (const url of ["/api/pi-web/restart", "/api/machines/local/pi-web/restart"]) await app.inject({ method: "POST", url, payload: { process: "sessiond" } });
      const refused = await app.inject({ method: "POST", url: "/api/pi-web/restart", payload: { process: "everything" } });

      expect({ invalidated: invalidate.mock.calls.length, restarted, refused: refused.statusCode }).toEqual({ invalidated: 2, restarted: ["sessiond", "sessiond"], refused: 400 });
    } finally {
      await app.close();
    }
  });
});

function status(generatedAt: string): PiWebStatusResponse {
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt,
    components: {
      web: { component: "web", label: "Web/UI", stale: false, available: true },
      sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true },
    },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false },
    commands: {},
    messages: [],
  };
}
