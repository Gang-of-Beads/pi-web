import type { DeferredImageRef, SessionRef } from "../../../shared/apiTypes";
import { APPLICATION_BUS_READER } from "../../../shared/extensionBusFrames";
import { resolveAppUrl } from "../appUrl";

type SessionLookup = SessionRef | string;

function sessionId(session: SessionLookup): string {
  return typeof session === "string" ? session : session.id;
}

function sessionCwd(session: SessionLookup): string | undefined {
  return typeof session === "string" ? undefined : session.cwd;
}

export function messagePath(session: SessionLookup, options?: { limit?: number; before?: number }, machineId = "local"): string {
  const params = new URLSearchParams();
  const cwd = sessionCwd(session);
  if (cwd !== undefined && cwd !== "") params.set("cwd", cwd);
  if (options?.limit !== undefined) params.set("limit", String(options.limit));
  if (options?.before !== undefined) params.set("before", String(options.before));
  const query = params.toString();
  return `api/machines/${encodeURIComponent(machineId)}/sessions/${encodeURIComponent(sessionId(session))}/messages${query === "" ? "" : `?${query}`}`;
}

export function workspaceFileWriteUrl(projectId: string, workspaceId: string, path: string, options?: { createDirs?: boolean; overwrite?: boolean; machineId?: string }): string {
  const params = new URLSearchParams({ path });
  if (options?.createDirs === false) params.set("createDirs", "false");
  if (options?.overwrite === false) params.set("overwrite", "false");
  const prefix = `api/machines/${encodeURIComponent(options?.machineId ?? "local")}`;
  return resolveAppUrl(`${prefix}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/file?${params.toString()}`);
}

export interface WorkspaceFilePreviewUrlOptions {
  modifiedAt?: string;
  machineId?: string;
  download?: boolean;
}

export function workspaceFilePreviewPath(projectId: string, workspaceId: string, path: string, options?: WorkspaceFilePreviewUrlOptions): string {
  const params = new URLSearchParams();
  params.set("path", path);
  if (options?.modifiedAt !== undefined) params.set("v", options.modifiedAt);
  if (options?.download === true) params.set("download", "1");
  const prefix = `api/machines/${encodeURIComponent(options?.machineId ?? "local")}`;
  return `${prefix}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/file/preview?${params.toString()}`;
}

export function workspaceFilePreviewUrl(projectId: string, workspaceId: string, path: string, options?: WorkspaceFilePreviewUrlOptions): string {
  return resolveAppUrl(workspaceFilePreviewPath(projectId, workspaceId, path, options));
}

/** One preview stage of a workspace file at `version`, its `<size>-<ms of modifiedAt>`, which a changed file does not match. */
export function workspaceFileStagePath(projectId: string, workspaceId: string, path: string, stage: string, version: string, machineId = "local"): string {
  const params = new URLSearchParams({ path, stage, v: version });
  return `api/machines/${encodeURIComponent(machineId)}/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/file/stage?${params.toString()}`;
}

export function workspaceFileStageUrl(projectId: string, workspaceId: string, path: string, stage: string, version: string, machineId = "local"): string {
  return resolveAppUrl(workspaceFileStagePath(projectId, workspaceId, path, stage, version, machineId));
}

/** Where the file a session's extension names on a `resource` channel is loaded from. */
export function busResourcePath(session: SessionRef, channel: string, input: unknown, pluginId: string, machineId: string, options?: { download?: boolean }): string {
  const params = new URLSearchParams({ cwd: session.cwd, channel });
  if (pluginId === APPLICATION_BUS_READER) params.set("public", "1");
  else params.set("pluginId", pluginId);
  if (input !== undefined) params.set("input", JSON.stringify(input));
  if (options?.download === true) params.set("download", "1");
  return `api/machines/${encodeURIComponent(machineId)}/sessions/${encodeURIComponent(session.id)}/bus/resource?${params.toString()}`;
}

export function busResourceUrl(session: SessionRef, channel: string, input: unknown, pluginId: string, machineId: string, options?: { download?: boolean }): string {
  return resolveAppUrl(busResourcePath(session, channel, input, pluginId, machineId, options));
}

/** Where a deferred image's bytes are fetched: a tool result's under its call, one the reader sent under its session entry. */
export function deferredImagePath(session: SessionLookup, ref: DeferredImageRef, machineId = "local"): string {
  const params = new URLSearchParams();
  const cwd = sessionCwd(session);
  if (cwd !== undefined && cwd !== "") params.set("cwd", cwd);
  const query = params.toString();
  const owner = "toolCallId" in ref ? `tool-results/${encodeURIComponent(ref.toolCallId)}` : `entries/${encodeURIComponent(ref.entryId)}`;
  return `api/machines/${encodeURIComponent(machineId)}/sessions/${encodeURIComponent(sessionId(session))}/${owner}/images/${String(ref.index)}${query === "" ? "" : `?${query}`}`;
}

/**
 * The access gate's sign-in page at the app's base (docs/install.md, "Require an access token").
 * `next` is the app's query to come back to: the app routes by query at its base, so a query is all
 * the page needs to return to, and the server accepts nothing else.
 */
export function signInPageUrl(next = ""): string {
  const query = new URLSearchParams(next).toString();
  return resolveAppUrl(query === "" ? "access" : `access?${new URLSearchParams({ next: query }).toString()}`);
}
