import { isRecord } from "./unknownValues.js";

export type ReloadPhase = "ready" | "waiting" | "reloading" | "applied" | "failed" | "cancelled";
export interface ResourceTarget {
  id: string;
  instance: string;
}

export interface ResourceSession extends ResourceTarget {
  title: string;
  cwd: string;
  busy: boolean;
  phase: ReloadPhase;
  detail?: string;
  versions: { source: string; version?: string }[];
}

export function parsePackageSources(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 256) throw new Error("Choose between 1 and 256 packages.");
  return value.map((source: unknown) => {
    if (typeof source !== "string" || !source.trim()) throw new Error("Invalid package source.");
    return source;
  });
}

export function parseResourceTargets(value: unknown): ResourceTarget[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 256) throw new Error("Choose between 1 and 256 loaded sessions.");
  const ids = new Set<string>();
  return value.map((row: unknown) => {
    if (!isRecord(row)) throw new Error("Missing session target.");
    const id = row["id"];
    const instance = row["instance"];
    if (typeof id !== "string" || !id || id.length > 256 || ids.has(id) || typeof instance !== "string" || !instance || instance.length > 128) throw new Error("Invalid session target.");
    ids.add(id);
    return { id, instance };
  });
}
