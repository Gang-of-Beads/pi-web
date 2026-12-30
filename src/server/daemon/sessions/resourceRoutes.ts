import type { FastifyInstance } from "fastify";
import { parsePackageSources, parseResourceTargets } from "../../../shared/resourceSessions.js";
import { errorMessage, isRecord } from "../../../shared/unknownValues.js";
import type { LiveResources } from "./liveResources.js";
import { normalizeRequestCwd } from "../workingDirectory.js";

/** Only the local web process may supply an already resolved workspace root. */
export function registerResourceRoutes(app: FastifyInstance, resources: LiveResources): void {
  app.post<{ Body: unknown }>("/session-resources", async (request, reply) => {
    try {
      const body = request.body;
      if (!isRecord(body)) throw new Error("Expected reload request.");
      const cwd = body["cwd"] === undefined ? undefined : normalizeRequestCwd(body["cwd"]);
      const action = body["action"];
      if (action === "changed") {
        const source = body["source"];
        if (source !== undefined && typeof source !== "string") throw new Error("Invalid package source.");
        const sources = body["sources"];
        await resources.changed(cwd, sources !== undefined ? parsePackageSources(sources) : source === undefined ? undefined : [source]);
      } else if (action === "reload" || action === "cancel") {
        await resources.request(cwd, parseResourceTargets(body["targets"]), action === "cancel");
      } else if (action !== "list") throw new Error("Unknown reload action.");
      return { sessions: resources.list(cwd) };
    } catch (error) {
      return reply.code(409).send({ error: errorMessage(error) });
    }
  });
}
