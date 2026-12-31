import type { FastifyInstance } from "fastify";
import { errorMessage, isRecord } from "../../shared/unknownValues.js";
import type { ProjectService } from "../shared/projects/projectService.js";
import type { SessionDaemonRequestClient } from "../shared/sessiondClient/sessionDaemonClient.js";
import type { WorkspaceCatalog } from "../shared/workspaces/workspaceCatalog.js";
import { resolveWorkspaceContext } from "../shared/workspaces/workspaceContext.js";
import { parsePackageSources, parseResourceTargets } from "../../shared/resourceSessions.js";

interface WorkspaceParams {
  projectId?: string;
  workspaceId?: string;
}

export function registerResourceRoutes(app: FastifyInstance, daemon: SessionDaemonRequestClient, projects: ProjectService, workspaces: WorkspaceCatalog): void {
  for (const prefix of ["/api", "/api/machines/local"]) {
    app.route<{ Params: Required<WorkspaceParams>; Querystring: { sessionId?: string }; Body: unknown }>({
      method: ["GET", "POST"],
      url: `${prefix}/projects/:projectId/workspaces/:workspaceId/workspace-plugins`,
      handler: async (request, reply) => {
        const toggle = request.method === "POST" ? request.body : undefined;
        const answer = await daemon.request("POST", "/workspace-plugins", { ...request.params, sessionId: request.query.sessionId, toggle });
        return reply.code(answer.statusCode).type("application/json").send(answer.body);
      },
    });
    for (const target of ["", "/projects/:projectId/workspaces/:workspaceId"]) {
      app.route<{ Params: WorkspaceParams; Body: unknown }>({
        method: ["GET", "POST"],
        url: `${prefix}${target}/session-resources`,
        handler: async (request, reply) => {
          try {
            const { projectId, workspaceId } = request.params;
            const scope = target === "" ? undefined : await resolveWorkspaceContext(projects, workspaces, projectId ?? "", workspaceId ?? "");
            const body = request.body;
            const action = request.method === "GET" ? "list" : isRecord(body) ? body["action"] : undefined;
            if (action === "adopt" && scope === undefined && isRecord(body)) {
              const sources = parsePackageSources(body["sources"]);
              const result = await daemon.request("POST", "/session-resources", { action: "changed", sources });
              return await reply.code(result.statusCode).type("application/json").send(result.body);
            }
            if (action !== "list" && action !== "reload" && action !== "cancel") throw new Error("Invalid session resource action.");
            const targets = action !== "list" && isRecord(body) ? parseResourceTargets(body["targets"]) : undefined;
            const result = await daemon.request("POST", "/session-resources", { action, cwd: scope?.root, targets });
            return await reply.code(result.statusCode).type("application/json").send(result.body);
          } catch (error) {
            return reply.code(409).send({ error: errorMessage(error) });
          }
        },
      });
    }
  }
}
