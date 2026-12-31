import type { FastifyInstance } from "fastify";
import { errorMessage, isRecord } from "../../../shared/unknownValues.js";
import type { WorkspacePlugins } from "./workspacePlugins.js";

export function registerWorkspacePluginRoutes(app: FastifyInstance, plugins: WorkspacePlugins): void {
  app.post<{ Body: unknown }>("/workspace-plugins", async (request, reply) => {
    const body = request.body;
    if (!isRecord(body)) return reply.code(400).send({ error: "Missing workspace" });
    const projectId = body["projectId"];
    const workspaceId = body["workspaceId"];
    const sessionId = body["sessionId"];
    if (typeof projectId !== "string" || !projectId || typeof workspaceId !== "string" || !workspaceId
      || (sessionId !== undefined && (typeof sessionId !== "string" || !sessionId))) return reply.code(400).send({ error: "Invalid workspace selection" });
    try {
      const selection = { projectId, workspaceId, ...(sessionId === undefined ? {} : { sessionId }) };
      const toggle = body["toggle"];
      if (toggle !== undefined) {
        if (!isRecord(toggle) || typeof toggle["token"] !== "string" || typeof toggle["id"] !== "string" || typeof toggle["enabled"] !== "boolean") throw new Error("Invalid plugin change.");
        await plugins.toggle(selection, toggle["token"], toggle["id"], toggle["enabled"]);
      }
      return await plugins.manifest(selection);
    } catch (error) {
      return reply.code(409).send({ error: errorMessage(error) });
    }
  });

  app.post<{ Body: unknown }>("/workspace-plugins/asset", async (request, reply) => {
    const body = request.body;
    if (!isRecord(body) || typeof body["id"] !== "string" || typeof body["path"] !== "string") return reply.code(400).send({ error: "Invalid plugin asset" });
    const content = await plugins.asset(body["id"], body["path"]).catch(() => undefined);
    if (content === undefined) return reply.code(404).send({ error: "Plugin asset not available" });
    return { content };
  });
}
