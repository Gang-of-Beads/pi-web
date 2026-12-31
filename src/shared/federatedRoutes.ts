import {
  PLUGIN_BACKEND_FEDERATION_TIMEOUT_MS,
  PLUGIN_BACKEND_REQUEST_BODY_MAX_BYTES,
  PLUGIN_BACKEND_RESPONSE_BODY_MAX_BYTES,
} from "./pluginBackendProtocol.js";
import { WORKSPACE_REMOVAL_FEDERATION_TIMEOUT_MS } from "./workspaceRemovalProtocol.js";
import { MAX_INLINE_PREVIEW_BYTES } from "./workspaceFiles.js";
import { PROJECT_RENAME_GATEWAY_TIMEOUT_MS } from "./projectRenameProtocol.js";

export { PLUGIN_BACKEND_FEDERATION_TIMEOUT_MS } from "./pluginBackendProtocol.js";
export { WORKSPACE_REMOVAL_FEDERATION_TIMEOUT_MS } from "./workspaceRemovalProtocol.js";

export type FederatedHttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export const PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS = 5 * 60_000;
export const SESSION_TREE_NAVIGATION_PROXY_TIMEOUT_MS = 5 * 60_000;
export const SESSION_TREE_FORK_PROXY_TIMEOUT_MS = 5 * 60_000;
/** Above the 20 s the session daemon waits for an extension's answer, so its own `timeout` arrives instead of the gateway's. */
export const EXTENSION_BUS_REQUEST_PROXY_TIMEOUT_MS = 25_000;
/**
 * The file a session's extension names on a `resource` channel. The gateway relays it as it relays a
 * workspace file preview: byte ranges through, streamed under the limit for its type, headers its own.
 */
export const SESSION_BUS_RESOURCE_ROUTE_PATH = "/sessions/:sessionId/bus/resource";
/**
 * The leaf name of the file a resource answer serves, percent-encoded. A remote machine's answer is
 * shown under the policy the gateway derives from this name, never under the remote's own headers.
 */
export const BUS_RESOURCE_NAME_HEADER = "x-pi-web-resource-name";
export const WORKSPACE_FILE_PREVIEW_ROUTE_PATH = "/projects/:projectId/workspaces/:workspaceId/file/preview";
export const WORKSPACE_FILE_STAGE_ROUTE_PATH = "/projects/:projectId/workspaces/:workspaceId/file/stage";
/** A preview stage is a thumbnail, a cover or a small JSON of facts; a remote's longer answer is refused. */
const WORKSPACE_FILE_STAGE_RESPONSE_BODY_MAX_BYTES = 1024 * 1024;
export const WORKSPACE_LISTING_ROUTE_PATH = "/projects/:projectId/workspaces";
/**
 * A remote workspace listing is buffered so the gateway can leave private plugin settings out of it;
 * this bounds that buffer. It is far above any real listing and is not an upload limit.
 */
const WORKSPACE_LISTING_RESPONSE_BODY_MAX_BYTES = 64 * 1024 * 1024;

export interface FederatedHttpRouteSpec {
  method: FederatedHttpMethod;
  path: string;
  timeoutMs?: number;
  bodyLimit?: number;
  /**
   * Bound the proxied response body, which the gateway then reads whole. The
   * workspace file preview route applies it to its error answers only: a
   * preview streams through under the local limit for its type, and an
   * attachment download streams unbounded, as on the local path.
   */
  responseBodyLimit?: number;
  /** Propagate an inbound disconnect through the remote request. */
  propagateCancellation?: boolean;
}

export const FEDERATED_HTTP_ROUTES = [
  { method: "GET", path: "/pi-web/status" },
  { method: "POST", path: "/pi-web/update/apply", timeoutMs: 15_000 },
  { method: "GET", path: "/pi-web/update/offer" },
  { method: "POST", path: "/pi-web/update/offer" },
  { method: "POST", path: "/pi-web/restart", timeoutMs: 15_000 },
  { method: "GET", path: "/config" },
  { method: "PUT", path: "/config" },
  { method: "GET", path: "/plugins" },
  { method: "POST", path: "/plugins/:pluginId/:operation", propagateCancellation: true },
  { method: "GET", path: "/session-pins" },
  { method: "GET", path: "/session-board" },
  { method: "POST", path: "/session-pins" },
  { method: "GET", path: "/session-resources" },
  { method: "POST", path: "/session-resources", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/session-resources" },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/workspace-plugins" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/workspace-plugins" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/session-resources", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "GET", path: "/pi-packages" },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/pi-packages" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/pi-packages", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/pi-packages/install", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/pi-packages/remove", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/pi-packages/update", timeoutMs: PI_PACKAGE_MUTATION_PROXY_TIMEOUT_MS },
  { method: "GET", path: "/projects" },
  { method: "POST", path: "/projects" },
  { method: "POST", path: "/projects/order" },
  { method: "DELETE", path: "/projects/:projectId" },
  { method: "GET", path: "/projects/:projectId/rename" },
  { method: "POST", path: "/projects/:projectId/rename", timeoutMs: PROJECT_RENAME_GATEWAY_TIMEOUT_MS },
  { method: "GET", path: "/project-directories" },
  { method: "GET", path: "/project-folder", propagateCancellation: true },
  {
    method: "GET",
    path: WORKSPACE_LISTING_ROUTE_PATH,
    responseBodyLimit: WORKSPACE_LISTING_RESPONSE_BODY_MAX_BYTES,
    propagateCancellation: true,
  },
  {
    method: "POST",
    path: "/plugin-backends/:pluginId/projects/:projectId/workspaces/:workspaceId/:operation",
    timeoutMs: PLUGIN_BACKEND_FEDERATION_TIMEOUT_MS,
    bodyLimit: PLUGIN_BACKEND_REQUEST_BODY_MAX_BYTES,
    responseBodyLimit: PLUGIN_BACKEND_RESPONSE_BODY_MAX_BYTES,
  },
  {
    method: "DELETE",
    path: "/projects/:projectId/workspaces/:workspaceId",
    timeoutMs: WORKSPACE_REMOVAL_FEDERATION_TIMEOUT_MS,
    propagateCancellation: true,
  },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/tree" },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/file" },
  { method: "PUT", path: "/projects/:projectId/workspaces/:workspaceId/file" },
  { method: "DELETE", path: "/projects/:projectId/workspaces/:workspaceId/file" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/file/move" },
  {
    method: "GET",
    path: WORKSPACE_FILE_PREVIEW_ROUTE_PATH,
    responseBodyLimit: MAX_INLINE_PREVIEW_BYTES,
    propagateCancellation: true,
  },
  {
    method: "GET",
    path: WORKSPACE_FILE_STAGE_ROUTE_PATH,
    responseBodyLimit: WORKSPACE_FILE_STAGE_RESPONSE_BODY_MAX_BYTES,
    propagateCancellation: true,
  },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/files" },
  // Path-driven existing-decision lookup for the add-project dialog; the
  // server resolves the path before reading through ProjectTrustStore.
  { method: "GET", path: "/projects/trust" },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/trust" },
  { method: "PUT", path: "/projects/:projectId/workspaces/:workspaceId/trust" },
  { method: "GET", path: "/projects/:projectId/workspaces/:workspaceId/terminals" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/terminals" },
  { method: "DELETE", path: "/projects/:projectId/workspaces/:workspaceId/terminals" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/terminals/:terminalId/continue" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/terminals/:terminalId/rename" },
  { method: "DELETE", path: "/projects/:projectId/workspaces/:workspaceId/terminals/:terminalId" },
  { method: "POST", path: "/projects/:projectId/workspaces/:workspaceId/terminal-command-runs" },
  { method: "GET", path: "/terminals" },
  { method: "POST", path: "/terminals" },
  { method: "DELETE", path: "/terminals" },
  { method: "POST", path: "/terminals/:terminalId/continue" },
  { method: "POST", path: "/terminals/:terminalId/rename" },
  { method: "DELETE", path: "/terminals/:terminalId" },
  { method: "GET", path: "/terminal-command-runs" },
  { method: "GET", path: "/terminal-command-runs/:runId" },
  { method: "POST", path: "/terminal-command-runs/:runId/cancel" },
  { method: "GET", path: "/status" },
  { method: "GET", path: "/sessions" },
  { method: "POST", path: "/sessions" },
  { method: "GET", path: "/sessions/unread" },
  { method: "GET", path: "/sessions/statuses" },
  { method: "GET", path: "/sessions/notifications" },
  { method: "GET", path: "/sessions/interrupted" },
  { method: "POST", path: "/sessions/cleanup/preview" },
  { method: "POST", path: "/sessions/cleanup" },
  { method: "POST", path: "/sessions/bulk/archive" },
  { method: "POST", path: "/sessions/bulk/delete-archived" },
  { method: "GET", path: "/sessions/:sessionId/messages" },
  // The remote machine's own web edge decodes the session-file image block
  // into bytes; this side relays them with their content-type and cache
  // headers, bounded like a file preview.
  {
    method: "GET",
    path: "/sessions/:sessionId/tool-results/:toolCallId/images/:index",
    responseBodyLimit: MAX_INLINE_PREVIEW_BYTES,
    propagateCancellation: true,
  },
  {
    method: "GET",
    path: "/sessions/:sessionId/entries/:entryId/images/:index",
    responseBodyLimit: MAX_INLINE_PREVIEW_BYTES,
    propagateCancellation: true,
  },
  { method: "GET", path: "/sessions/:sessionId/notifications" },
  { method: "POST", path: "/sessions/:sessionId/notifications/dismiss" },
  { method: "POST", path: "/sessions/:sessionId/notifications/dismiss-all" },
  { method: "POST", path: "/sessions/:sessionId/unread/acknowledge" },
  { method: "GET", path: "/sessions/:sessionId/status" },
  { method: "GET", path: "/sessions/:sessionId/stream-snapshot" },
  { method: "GET", path: "/sessions/:sessionId/locate" },
  { method: "GET", path: "/sessions/:sessionId/transcript-tail" },
  { method: "GET", path: "/sessions/:sessionId/models" },
  { method: "GET", path: "/sessions/:sessionId/models/catalog" },
  { method: "POST", path: "/sessions/:sessionId/models/enabled" },
  { method: "POST", path: "/sessions/:sessionId/model" },
  { method: "POST", path: "/sessions/:sessionId/model/session" },
  { method: "POST", path: "/sessions/:sessionId/model/cycle" },
  { method: "GET", path: "/sessions/:sessionId/thinking-levels" },
  { method: "POST", path: "/sessions/:sessionId/thinking-level" },
  { method: "POST", path: "/sessions/:sessionId/thinking-level/session" },
  { method: "POST", path: "/sessions/:sessionId/thinking-level/cycle" },
  { method: "GET", path: "/sessions/:sessionId/commands" },
  { method: "POST", path: "/sessions/:sessionId/operations/apply" },
  { method: "GET", path: "/sessions/:sessionId/commands/result" },
  { method: "POST", path: "/sessions/:sessionId/queue/clear" },
  { method: "POST", path: "/sessions/:sessionId/dialogs/answer" },
  { method: "POST", path: "/sessions/:sessionId/dialogs/cancel" },
  { method: "POST", path: "/sessions/:sessionId/dialog/key" },
  { method: "POST", path: "/sessions/:sessionId/operations" },
  { method: "POST", path: "/sessions/:sessionId/warnings/dismiss" },
  { method: "POST", path: "/sessions/:sessionId/attachments" },
  { method: "POST", path: "/sessions/:sessionId/commands/run" },
  { method: "GET", path: "/sessions/:sessionId/bus" },
  { method: "POST", path: "/sessions/:sessionId/bus/request", timeoutMs: EXTENSION_BUS_REQUEST_PROXY_TIMEOUT_MS },
  { method: "GET", path: SESSION_BUS_RESOURCE_ROUTE_PATH, timeoutMs: EXTENSION_BUS_REQUEST_PROXY_TIMEOUT_MS, propagateCancellation: true },
  { method: "POST", path: "/sessions/:sessionId/commands/respond" },
  { method: "POST", path: "/sessions/:sessionId/extension-shortcuts/run" },
  { method: "POST", path: "/sessions/:sessionId/extension-completions" },
  { method: "POST", path: "/sessions/:sessionId/extension-completions/apply" },
  { method: "POST", path: "/sessions/:sessionId/terminal-input" },
  { method: "POST", path: "/sessions/:sessionId/tree/navigate", timeoutMs: SESSION_TREE_NAVIGATION_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/sessions/:sessionId/tree/fork", timeoutMs: SESSION_TREE_FORK_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/sessions/:sessionId/continue", timeoutMs: SESSION_TREE_FORK_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/sessions/:sessionId/continue-in-folder", timeoutMs: SESSION_TREE_FORK_PROXY_TIMEOUT_MS },
  { method: "POST", path: "/sessions/:sessionId/abort" },
  { method: "POST", path: "/sessions/:sessionId/stop" },
  { method: "POST", path: "/sessions/:sessionId/archive" },
  { method: "POST", path: "/sessions/:sessionId/archive-tree" },
  { method: "POST", path: "/sessions/:sessionId/restore" },
  { method: "POST", path: "/sessions/:sessionId/reload" },
  { method: "POST", path: "/sessions/:sessionId/detach-parent" },
  { method: "POST", path: "/sessions/:sessionId/spawn" },
  { method: "GET", path: "/sessions/:sessionId/subsessions" },
  { method: "POST", path: "/sessions/:sessionId/subsessions" },
  { method: "GET", path: "/sessions/:sessionId/subsessions/:childId" },
  { method: "GET", path: "/sessions/:sessionId/subsessions/:childId/transcript" },
  { method: "GET", path: "/auth/providers" },
  { method: "POST", path: "/auth/api-key/interactive" },
  { method: "POST", path: "/auth/logout" },
  { method: "POST", path: "/auth/oauth" },
  { method: "GET", path: "/auth/oauth/:flowId" },
  { method: "POST", path: "/auth/oauth/:flowId/respond" },
  { method: "POST", path: "/auth/oauth/:flowId/cancel" },
] as const satisfies readonly FederatedHttpRouteSpec[];

export const FEDERATED_WEBSOCKET_ROUTES = [
  "/events",
  "/sessions/:sessionId/events",
  "/projects/:projectId/workspaces/:workspaceId/terminals/:terminalId/socket",
  "/terminals/:terminalId/socket",
] as const satisfies readonly string[];
