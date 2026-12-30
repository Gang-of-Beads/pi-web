import type { PiPackageInfo, PiPackageUpdates } from "../../../shared/apiTypes";
import type { ReloadPhase, ResourceSession } from "../../../shared/resourceSessions";
import { lenientPiPackageUpdates, parsePiPackagesResponse, requireRecord, requireString } from "./parsers";

export interface ResourceWorkspace {
  id: string;
  projectId: string;
  path: string;
  label: string;
}

export interface WorkspacePackages {
  stamp: string;
  packages: PiPackageInfo[];
  updates: PiPackageUpdates;
}

export function resourcePath(machine: string, workspace?: ResourceWorkspace): string {
  const base = `api/machines/${encodeURIComponent(machine)}`;
  return workspace ? `${base}/projects/${encodeURIComponent(workspace.projectId)}/workspaces/${encodeURIComponent(workspace.id)}` : base;
}

const phases: readonly ReloadPhase[] = ["ready", "waiting", "reloading", "applied", "failed", "cancelled"];

export function parseResourceSessions(value: unknown): ResourceSession[] {
  const rows = requireRecord(value)["sessions"];
  if (!Array.isArray(rows)) throw new Error("Missing loaded sessions.");
  return rows.map((entry: unknown) => {
    const row = requireRecord(entry);
    const phase = phases.find((item) => item === row["phase"]);
    const busy = row["busy"];
    const versions = row["versions"];
    if (phase === undefined || typeof busy !== "boolean" || !Array.isArray(versions)) throw new Error("Invalid session reload status.");
    return {
      id: requireString(row, "id"), instance: requireString(row, "instance"),
      title: requireString(row, "title"), cwd: requireString(row, "cwd"), phase, busy,
      ...(typeof row["detail"] === "string" ? { detail: row["detail"] } : {}),
      versions: versions.map((v: unknown) => {
        const item = requireRecord(v);
        return { source: requireString(item, "source"), ...(typeof item["version"] === "string" ? { version: item["version"] } : {}) };
      }),
    };
  });
}

export function parseWorkspacePackages(value: unknown, workspace: ResourceWorkspace): WorkspacePackages {
  const record = requireRecord(value);
  const updates = lenientPiPackageUpdates(record["updates"]);
  const { packages } = parsePiPackagesResponse(record);
  if (!updates || record["workspaceId"] !== workspace.id || record["projectId"] !== workspace.projectId || packages.some((p) => p.scope !== "project")) throw new Error("Workspace package scope changed.");
  return { packages, updates, stamp: requireString(record, "stamp") };
}
