import { open, type FileHandle } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { parseBusRequestAnswer, type BusRequestErrorCode } from "../../shared/extensionBusFrames.js";
import { BUS_RESOURCE_NAME_HEADER } from "../../shared/federatedRoutes.js";
import { workspaceFileName } from "../../shared/workspaceFiles.js";
import { isRecord } from "../../shared/unknownValues.js";
import { applyWorkspaceFilePreviewErrorResponsePolicy, applyWorkspaceFilePreviewResponsePolicy } from "../shared/workspaces/filePreviewResponseHeaders.js";
import { workspaceFilePreviewResponsePolicy } from "../shared/workspaces/filePreviewResponsePolicy.js";
import { boundDaemonRequest } from "./boundedDaemonRequest.js";
import { sendPluginFile } from "./plugins/pluginFileReply.js";
import type { SessionProxyDaemon } from "./sessionProxyRoutes.js";

/**
 * The file a session's extension names on a `resource` channel, served to the page
 * (docs/design/extension-bus.md, "Resources").
 *
 * The page asks for a URL and the browser loads it as it loads any file: an image, a video that seeks
 * with byte ranges, a download. Each load asks the extension again, through the daemon, which file
 * the input names, so what is served is always the extension's answer of now, never a path the page
 * spelled. The extension decides which file; PI WEB decides how it may be shown, by the same type
 * rules as a workspace file: a type the browser may draw is served inline with its sandbox, anything
 * else only as a download.
 */

/** An input travels in the URL; a resource is named by an id, not described at length. */
const MAX_INPUT_CHARACTERS = 8 * 1024;

const ERROR_STATUS: Readonly<Record<BusRequestErrorCode, number>> = {
  "not-declared": 404,
  "not-allowed": 403,
  "no-runtime": 503,
  "too-large": 413,
  "not-json": 400,
  timeout: 504,
  "extension-error": 422,
};

interface ResourceQuery {
  readonly cwd: string;
  readonly channel: string;
  readonly pluginId: string | null;
  readonly input: unknown;
  readonly download: boolean;
}

class ResourceRefusal extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

function text(query: Record<string, unknown>, key: string): string | undefined {
  const value = query[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

function parseQuery(query: unknown): ResourceQuery {
  const fields = isRecord(query) ? query : {};
  const cwd = text(fields, "cwd");
  const channel = text(fields, "channel");
  if (fields["public"] !== undefined && (fields["public"] !== "1" || fields["pluginId"] !== undefined)) {
    throw new ResourceRefusal(400, "Specify a public resource or a plugin, not both");
  }
  const pluginId = fields["public"] === "1" ? null : text(fields, "pluginId");
  if (cwd === undefined || channel === undefined || pluginId === undefined) throw new ResourceRefusal(400, "cwd, channel and pluginId are required");
  const raw = text(fields, "input");
  if (raw !== undefined && raw.length > MAX_INPUT_CHARACTERS) throw new ResourceRefusal(413, "The resource input is longer than 8 KiB", "too-large");
  let input: unknown = null;
  if (raw !== undefined) {
    try {
      input = JSON.parse(raw);
    } catch {
      throw new ResourceRefusal(400, "The resource input is not JSON", "not-json");
    }
  }
  const download = fields["download"] === "1" || fields["download"] === "true";
  return { cwd, channel, pluginId, input, download };
}

/** The file the extension names now, or why there is none. */
async function resolvedPath(daemon: SessionProxyDaemon, reply: FastifyReply, sessionId: string, query: ResourceQuery): Promise<string | undefined> {
  const outcome = await boundDaemonRequest(reply.raw, (signal) => daemon.request("POST", `/sessions/${encodeURIComponent(sessionId)}/bus/resolve`, {
    cwd: query.cwd,
    channel: query.channel,
    input: query.input,
    pluginId: query.pluginId,
  }, { signal }));
  if (outcome.kind === "client-gone") return undefined;
  if (outcome.kind === "deadline") throw new ResourceRefusal(504, "The session daemon did not answer in time", "timeout");
  const answered = outcome.value;
  let body: unknown;
  try {
    body = answered.body === "" ? undefined : JSON.parse(answered.body);
  } catch {
    throw new ResourceRefusal(502, `The session daemon answered ${String(answered.statusCode)} with something other than JSON`);
  }
  if (answered.statusCode < 200 || answered.statusCode >= 300) {
    const said = isRecord(body) ? body["error"] : undefined;
    throw new ResourceRefusal(answered.statusCode, typeof said === "string" && said !== "" ? said : `The session daemon answered ${String(answered.statusCode)}`);
  }
  const answer = parseBusRequestAnswer(body);
  if ("error" in answer) throw new ResourceRefusal(ERROR_STATUS[answer.error.code], answer.error.message, answer.error.code);
  const path = isRecord(answer.result) ? answer.result["path"] : undefined;
  // The daemon checks this too; an older or foreign daemon must not make this process open a path relative to its own directory.
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) throw new ResourceRefusal(502, "The session daemon answered without an absolute path");
  return path;
}

async function openRegularFile(path: string): Promise<FileHandle> {
  let file: FileHandle;
  try {
    file = await open(path, "r");
  } catch (error) {
    const code = isRecord(error) ? error["code"] : undefined;
    if (code === "ENOENT" || code === "ENOTDIR") throw new ResourceRefusal(404, "The file the extension named does not exist", "missing");
    if (code === "EACCES" || code === "EPERM") throw new ResourceRefusal(403, "The file the extension named cannot be read", "unreadable");
    throw error;
  }
  try {
    const stats = await file.stat();
    if (stats.isFile()) return file;
  } catch (error) {
    await file.close();
    throw error;
  }
  await file.close();
  throw new ResourceRefusal(422, "What the extension named is not a file", "not-a-file");
}

async function refuse(reply: FastifyReply, refusal: ResourceRefusal): Promise<void> {
  applyWorkspaceFilePreviewErrorResponsePolicy(reply);
  await reply.code(refusal.status).send({ error: refusal.message, ...(refusal.code === undefined ? {} : { code: refusal.code }) });
}

export function registerBusResourceRoutes(app: FastifyInstance, daemon: SessionProxyDaemon, prefix: string): void {
  app.get<{ Params: { sessionId: string } }>(`${prefix}/sessions/:sessionId/bus/resource`, async (request, reply): Promise<void> => {
    try {
      const query = parseQuery(request.query);
      const path = await resolvedPath(daemon, reply, request.params.sessionId, query);
      // The browser left while the extension was asked: nobody reads an answer.
      if (path === undefined) {
        await reply.code(499).send();
        return;
      }
      const name = workspaceFileName(path);
      if (name === "") throw new ResourceRefusal(422, "What the extension named is not a file", "not-a-file");
      let policy: ReturnType<typeof workspaceFilePreviewResponsePolicy>;
      try {
        policy = workspaceFilePreviewResponsePolicy(name, { download: query.download });
      } catch {
        throw new ResourceRefusal(415, `${name} is not shown in the browser; download it instead`, "download-only");
      }
      const file = await openRegularFile(path);
      applyWorkspaceFilePreviewResponsePolicy(reply, policy)
        // The same URL serves the extension's answer of now, which may be another file tomorrow.
        .header("Cache-Control", "private, no-cache")
        .header(BUS_RESOURCE_NAME_HEADER, encodeURIComponent(name));
      await sendPluginFile(reply, file);
    } catch (error) {
      if (error instanceof ResourceRefusal) {
        await refuse(reply, error);
        return;
      }
      applyWorkspaceFilePreviewErrorResponsePolicy(reply);
      await reply.code(502).send({ error: `The resource could not be served: ${error instanceof Error ? error.message : String(error)}` });
    }
  });
}
