import { createHash } from "node:crypto";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import type { PiPackageInfo } from "../../shared/apiTypes.js";
import { errorMessage, isRecord } from "../../shared/unknownValues.js";
import { DefaultPiPackageProvider } from "../shared/piWebPluginCatalog.js";
import { readProjectTrust } from "../shared/plugins/projectTrustReader.js";
import type { ProjectService } from "../shared/projects/projectService.js";
import type { WorkspaceCatalog } from "../shared/workspaces/workspaceCatalog.js";
import { isNodeErrorWithCode } from "../shared/workspaces/pathSafety.js";
import { resolveWorkspaceContext } from "../shared/workspaces/workspaceContext.js";
import { requireActiveAgentProfile, type ActiveAgentProfileProvider } from "./activeAgentProfileProvider.js";
import { createDefaultPiPackageService } from "./piPackageService.js";
import { createPiPackageUpdateCheck, packageVersionReaders, piPackageSourceFacts, type PiPackageUpdateCheck } from "./piPackageUpdateCheck.js";

interface Target {
  projectId: string;
  workspaceId: string;
}

interface WorkspacePackages {
  projects: ProjectService;
  workspaces: WorkspaceCatalog;
  profile: ActiveAgentProfileProvider;
  changed: (cwd: string, source: string | undefined, adopt: boolean) => Promise<void>;
}

async function stamp(cwd: string, agentDir: string, packages: PiPackageInfo[]): Promise<string> {
  const hash = createHash("sha256").update(JSON.stringify([cwd, agentDir, packages]));
  const settings = await readFile(join(cwd, ".pi", "settings.json")).catch((error: unknown) => {
    if (!isNodeErrorWithCode(error, "ENOENT")) throw error;
    return "";
  });
  return hash.update(settings).digest("hex");
}

/** Project package writes use Pi's local installer. Never let a request supply the directory
 * or a project update fall through to an identically named user package. */
export function registerWorkspacePackages(app: FastifyInstance, deps: WorkspacePackages): () => boolean {
  const checks = new Map<string, PiPackageUpdateCheck>();
  let writes = 0;
  let tail = Promise.resolve();

  const resolve = async ({ projectId, workspaceId }: Target) => {
    const { root } = await resolveWorkspaceContext(deps.projects, deps.workspaces, projectId, workspaceId);
    const { dir } = await requireActiveAgentProfile(deps.profile);
    const trust = readProjectTrust(root, dir);
    if (!trust.trusted) throw new Error("Trust this workspace before managing its Pi packages.");
    const service = createDefaultPiPackageService(root, dir, "project");
    const { packages } = await service.list();
    return { root, dir, packages, service, stamp: await stamp(root, dir, packages) };
  };

  const list = async (target: Target, force: boolean) => {
    const { root, dir, packages, stamp } = await resolve(target);
    const key = JSON.stringify([dir, target.projectId, target.workspaceId, root]);
    let check = checks.get(key);
    if (check === undefined) {
      const trusted = () => {
        if (!readProjectTrust(root, dir).trusted) throw new Error("Workspace trust was revoked.");
      };
      const readers = packageVersionReaders({ root, check: trusted });
      check = createPiPackageUpdateCheck({
        readers: {
          ...readers,
          configuredUserPackages: () => {
            trusted();
            return new DefaultPiPackageProvider(root, dir, "project").listPackages();
          },
          settingsStamp: () => readers.settingsStamp(join(root, ".pi")),
        },
      });
      checks.set(key, check);
      const oldest = checks.keys().next().value;
      if (checks.size > 64 && oldest !== undefined) checks.delete(oldest);
    }
    const updates = await check.status(dir, { force });
    if ((await resolve(target)).stamp !== stamp) throw new Error("Workspace packages changed. Refresh the list.");
    return { ...target, stamp, packages, updates };
  };

  const mutate = async (target: Target, body: unknown) => {
    if (!isRecord(body) || typeof body["source"] !== "string" || !body["source"].trim() || typeof body["stamp"] !== "string") throw new Error("Choose a package from the current workspace.");
    const source = body["source"].trim();
    const action = body["action"];
    const { service, root, packages, stamp } = await resolve(target);
    if (stamp !== body["stamp"]) throw new Error("Workspace packages changed. Refresh the list.");
    if (action !== "install" && !packages.some((item) => item.source === source)) throw new Error("Package is not registered in this workspace.");
    let storedSource: string | undefined = source;
    if (action === "update") {
      const facts = piPackageSourceFacts(source);
      if (facts.kind === "local" || facts.pinned) throw new Error("This source does not follow updates.");
      await service.update(source);
    } else if (action === "remove") {
      const result = await service.remove(source, "project");
      if (result.removed !== true) throw new Error("The package was not removed.");
    } else if (action === "install") {
      const installed = await service.install(source);
      if (piPackageSourceFacts(source).kind === "local") {
        storedSource = installed.packages.find((item) => !packages.some((prior) => prior.source === item.source))?.source;
      }
    } else throw new Error("Unknown package action.");
    checks.clear();
    await deps.changed(root, storedSource, body["adopt"] !== false);
    return { changed: true };
  };

  for (const prefix of ["/api", "/api/machines/local"]) {
    const path = `${prefix}/projects/:projectId/workspaces/:workspaceId/pi-packages`;
    app.get<{ Params: Target; Querystring: { refresh?: string } }>(path, async (request, reply) => {
      try {
        return await list(request.params, request.query.refresh === "1");
      } catch (error) {
        return reply.code(409).send({ error: errorMessage(error) });
      }
    });
    app.post<{ Params: Target; Body: unknown }>(path, async (request, reply) => {
      writes += 1;
      try {
        const next = tail.then(() => mutate(request.params, request.body));
        tail = next.then(() => undefined, () => undefined);
        return await next;
      } catch (error) {
        return await reply.code(409).send({ error: errorMessage(error) });
      } finally {
        writes -= 1;
      }
    });
  }
  return () => writes > 0;
}
