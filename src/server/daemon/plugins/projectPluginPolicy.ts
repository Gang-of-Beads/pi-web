import { existsSync, lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parsePiWebConfig, readExistingConfigObject, type PiWebConfig } from "../../../config.js";
import { isRecord } from "../../../shared/unknownValues.js";

/** A workspace can configure its own pages, not grant itself models or inherit
 * a machine plugin's private settings just by taking its name. */
export function workspacePolicy(root: string): PiWebConfig {
  const path = join(root, ".pi-web", "config.json");
  const raw = readExistingConfigObject(path);
  const { plugins = {} } = parsePiWebConfig({ plugins: raw["plugins"] }, path);
  return { plugins: Object.fromEntries(Object.entries(plugins).map(([id, { enabled, settings }]) => [
    id, { ...(enabled === undefined ? {} : { enabled }), ...(settings === undefined ? {} : { settings }) },
  ])) };
}

export function setWorkspacePlugin(root: string, id: string, enabled: boolean): void {
  const dir = join(root, ".pi-web");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "config.json");
  if (lstatSync(dir).isSymbolicLink() || (existsSync(path) && !lstatSync(path).isFile())) throw new Error("Edit the linked project configuration directly.");
  const previous = readExistingConfigObject(path);
  const plugins = previous["plugins"] ?? {};
  if (!isRecord(plugins)) throw new Error("Invalid project plugin settings.");
  const entry = Object.hasOwn(plugins, id) ? plugins[id] : {};
  if (!isRecord(entry)) throw new Error("Invalid project plugin settings.");
  const updated = { ...previous, plugins: { ...plugins, [id]: { ...entry, enabled } } };
  const temp = join(dir, `.config-${randomUUID()}.tmp`);
  writeFileSync(temp, JSON.stringify(updated, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  try {
    if (JSON.stringify(previous) !== JSON.stringify(readExistingConfigObject(path))) throw new Error("Project config changed. Refresh the list.");
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}
