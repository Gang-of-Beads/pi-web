import type { QualifiedContributionId } from "./plugins/types";
import { writeRouteUrl } from "./historyWrites";

interface AppRouteLocation {
  machineId: string | undefined;
  projectId: string | undefined;
  workspaceId: string | undefined;
  sessionId: string | undefined;
}

/** Route values after plugin-contributed workspace panel aliases are resolved. */
export interface AppRoute extends AppRouteLocation {
  tool: QualifiedContributionId | undefined;
  view: "chat" | QualifiedContributionId | undefined;
}

/** Raw URL route. Tool and view values remain unresolved until machine plugins load. */
export interface ParsedAppRoute extends AppRouteLocation {
  tool: string | undefined;
  view: string | undefined;
}

export type WorkspacePanelRouteResolver = (value: string) => QualifiedContributionId | undefined;

export function readRoute(): ParsedAppRoute {
  const params = new URLSearchParams(window.location.search);
  return {
    machineId: nonEmpty(params.get("machine")),
    projectId: nonEmpty(params.get("project")),
    workspaceId: nonEmpty(params.get("workspace")),
    sessionId: nonEmpty(params.get("session")),
    tool: nonEmpty(params.get("tool")),
    view: nonEmpty(params.get("view")),
  };
}

export function resolveAppRoute(route: ParsedAppRoute, resolveWorkspacePanel: WorkspacePanelRouteResolver): AppRoute {
  return {
    machineId: route.machineId,
    projectId: route.projectId,
    workspaceId: route.workspaceId,
    sessionId: route.sessionId,
    tool: route.tool === undefined ? undefined : resolveWorkspacePanelRouteValue(route.tool, resolveWorkspacePanel),
    view: route.view === "chat"
      ? "chat"
      : route.view === undefined
        ? undefined
        : resolveWorkspacePanelRouteValue(route.view, resolveWorkspacePanel),
  };
}

export function resolveWorkspacePanelRouteValue(value: string, resolveWorkspacePanel: WorkspacePanelRouteResolver): QualifiedContributionId | undefined {
  return resolveWorkspacePanel(value) ?? (isQualifiedContributionId(value) ? value : undefined);
}

/** Bare legacy names need a page-shaped state key until the reader chooses. No plugin can have an empty id. */
export function pendingPageId(name: string): QualifiedContributionId {
  return isQualifiedContributionId(name) ? name : `:${name}`;
}

export function pageAddress(value: string): string {
  return value.startsWith(":") ? value.slice(1) : value;
}

/** `forcePush` is a reader's committed intent: its entry is new even when another write landed less than 400 ms before. */
export function writeRoute(route: ParsedAppRoute, options?: { replace?: boolean | undefined; forcePush?: boolean | undefined }): void {
  const url = new URL(window.location.href);
  url.searchParams.delete("machine");
  url.searchParams.delete("project");
  url.searchParams.delete("workspace");
  url.searchParams.delete("session");
  url.searchParams.delete("tool");
  url.searchParams.delete("view");
  if (route.machineId !== undefined && route.machineId !== "" && route.machineId !== "local") url.searchParams.set("machine", route.machineId);
  if (route.projectId !== undefined && route.projectId !== "") url.searchParams.set("project", route.projectId);
  if (route.workspaceId !== undefined && route.workspaceId !== "") url.searchParams.set("workspace", route.workspaceId);
  if (route.sessionId !== undefined && route.sessionId !== "") url.searchParams.set("session", route.sessionId);
  if (route.tool !== undefined && route.tool !== "") url.searchParams.set("tool", pageAddress(route.tool));
  if (route.view !== undefined && route.view !== "") url.searchParams.set("view", pageAddress(route.view));
  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === current) return;
  writeRouteUrl(String(url), options?.replace === true, Date.now(), options?.forcePush === true);
}

function nonEmpty(value: string | null): string | undefined {
  return value === null || value === "" ? undefined : value;
}

function isQualifiedContributionId(value: string): value is QualifiedContributionId {
  return /^[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*$/u.test(value);
}
