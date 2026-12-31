import { isRecord } from "../../../shared/unknownValues";
import { machineScopedPluginId } from "../../../shared/machinePluginIds";
import { requirePluginBackendRevision } from "../../../shared/pluginBackendProtocol";
import { isPiWebPluginId, isReservedPiWebPluginId } from "../../../shared/pluginIds";
import { isSessionCommandList } from "../../../shared/pluginSessionCommandNames";
import { resolveAppUrl } from "../appUrl";
import type { PiWebPlugin, PiWebPluginRegistration, PluginSettings } from "./types";
import { fetchWithDeadline } from "../api/requestDeadline";

export interface PluginManifestEntry {
  id: string;
  module: string;
  bundled?: true;
  backendRevision?: string;
  machineSpecific: boolean;
  /** The plugin's own `plugins.<id>.settings` on the machine that serves the manifest; absent when unconfigured. */
  settings?: PluginSettings;
  /** The extension commands the package declares it runs; absent when it declares none or the machine's PI WEB is older. */
  sessionCommands?: readonly string[];
}

interface PluginManifest {
  plugins: PluginManifestEntry[];
}

export interface LoadExternalPluginsOptions {
  signal?: AbortSignal;
  machineId?: string;
  shouldLoadPlugin?: (entry: PluginManifestEntry) => boolean;
  replacing?: (entry: PluginManifestEntry) => boolean;
  moduleLoader?: (moduleUrl: string) => Promise<unknown>;
  /** A retry's number; each retry imports a URL of its own (see `retriedModuleUrl`). */
  attempt?: number;
}

export interface ExternalPluginLoadFailure {
  entry: PluginManifestEntry;
  error: unknown;
}

export interface ExternalPluginLoadResult {
  registrations: PiWebPluginRegistration[];
  failures: ExternalPluginLoadFailure[];
  /** Every plugin the manifest lists, by its id on this page; undefined when no manifest was read, which proves nothing about what is running. */
  listed?: readonly string[];
  modules?: ReadonlyMap<string, string>;
  /** Each listed plugin's settings by its id on this page, so a plugin already running can follow a change. */
  settings?: ReadonlyMap<string, PluginSettings | undefined>;
}

export async function loadExternalPlugins(manifestUrl = "pi-web-plugins/manifest.json", options: LoadExternalPluginsOptions = {}): Promise<ExternalPluginLoadResult> {
  const resolvedManifestUrl = resolveAppUrl(manifestUrl);
  const manifest = await fetchPluginManifest(resolvedManifestUrl, options.signal);
  if (manifest === undefined || options.signal?.aborted === true) return { registrations: [], failures: [] };

  const registrations: PiWebPluginRegistration[] = [];
  const failures: ExternalPluginLoadFailure[] = [];
  // Each plugin is a fetch and an evaluation. Awaited one after another they
  // cost N round trips laid end to end on the boot path; together they cost
  // the slowest one. The manifest's order is preserved in the results.
  const settled = await Promise.all(manifest.plugins.map(async (entry) => {
    if (options.shouldLoadPlugin?.(entry) === false) return undefined;
    try {
      const resolved = resolvePluginModuleUrl(entry.module, resolvedManifestUrl);
      const moduleUrl = retriedModuleUrl(options.replacing?.(entry) === true ? revisionUrl(resolved) : resolved, options.attempt);
      const module = await (options.moduleLoader ?? importPluginModule)(moduleUrl);
      const plugin = parsePluginModule(module, moduleUrl);
      const registration: PiWebPluginRegistration = {
        id: options.machineId === undefined ? entry.id : machineScopedPluginId(options.machineId, entry.id),
        plugin,
        ...(entry.bundled === true ? { bundled: true } : {}),
        machineSpecific: entry.machineSpecific,
        ...(entry.settings === undefined ? {} : { settings: entry.settings }),
        ...(entry.sessionCommands === undefined ? {} : { sessionCommands: entry.sessionCommands }),
        ...(entry.backendRevision === undefined ? {} : { backendRevision: entry.backendRevision }),
        ...(options.machineId === undefined ? {} : { machineId: options.machineId, sourcePluginId: entry.id }),
      };
      return { registration };
    } catch (error) {
      return { failure: { entry, error } };
    }
  }));
  for (const outcome of settled) {
    if (outcome === undefined) continue;
    if ("registration" in outcome) registrations.push(outcome.registration);
    else failures.push(outcome.failure);
  }
  const runtimeIdOf = (entry: PluginManifestEntry): string => (options.machineId === undefined ? entry.id : machineScopedPluginId(options.machineId, entry.id));
  const listed = manifest.plugins.map(runtimeIdOf);
  const settings = new Map(manifest.plugins.map((entry) => [runtimeIdOf(entry), entry.settings]));
  const modules = new Map(manifest.plugins.map((entry) => [runtimeIdOf(entry), moduleNamed(entry.module)]));
  return { registrations, failures, listed, settings, modules };
}

/**
 * A manifest's module reference, as a URL. A leading slash (existing manifests' rolling-compatibility
 * form) means the root of the PI WEB that served the manifest, which sits at
 * `<root>/pi-web-plugins/manifest.json`: this page's root for its own manifest, the machine's root for
 * the manifest of a machine this browser reaches directly (browser-direct-machines.md).
 */
export function resolvePluginModuleUrl(moduleReference: string, manifestUrl: string): string {
  if (!moduleReference.startsWith("/")) return new URL(moduleReference, manifestUrl).toString();
  return new URL(`.${moduleReference}`, new URL("..", manifestUrl)).toString();
}

/**
 * The module a reference names inside its plugin, revision included, without the way there: a machine's
 * manifest spells the same module differently read from the machine and forwarded by this PI WEB, and a
 * plugin already running is not loaded again because the way changed.
 */
export function moduleNamed(moduleReference: string): string {
  return moduleReference.replace(/^(?:.*?\/)?pi-web-plugins\/[^/]+\//u, "");
}

/** A new entry query alone leaves relative imports pointing at old modules. */
function revisionUrl(value: string): string {
  const url = new URL(value);
  const revision = url.searchParams.get("v") ?? "";
  if (!/^sha256:[a-f0-9]{64}$/u.test(revision)) return value;
  url.pathname = url.pathname.replace(/(\/pi-web-plugins\/[^/]+\/)/u, `$1.revision-${revision.slice(7)}/`);
  return url.href;
}

/** A browser may answer a module URL whose import failed with the same failure, so a retry asks for a URL of its own. */
function retriedModuleUrl(moduleUrl: string, attempt: number | undefined): string {
  if (attempt === undefined || attempt === 0) return moduleUrl;
  const url = new URL(moduleUrl);
  url.searchParams.set("retry", String(attempt));
  return url.toString();
}

export async function importPluginModule(moduleUrl: string): Promise<unknown> {
  return import(/* @vite-ignore */ moduleUrl);
}

async function fetchPluginManifest(manifestUrl: string, signal: AbortSignal | undefined): Promise<PluginManifest | undefined> {
  // A third-party origin answering proves nothing about PI WEB's link; a
  // report here let an outside server retire a page claim it has no say in.
  return fetchWithDeadline(manifestUrl, { cache: "no-store", signal: signal ?? null }, async (response) => {
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(await pluginManifestResponseError(response));
    return parseManifest(await response.json());
  });
}

function parseManifest(value: unknown): PluginManifest {
  if (!isRecord(value) || !Array.isArray(value["plugins"])) throw new Error("Invalid plugin manifest");
  const plugins = value["plugins"].map((entry) => {
    if (!isRecord(entry) || typeof entry["id"] !== "string" || typeof entry["module"] !== "string" || entry["module"] === "") throw new Error("Invalid plugin manifest entry");
    const id = entry["id"];
    if (!isPiWebPluginId(id)) throw new Error(`Invalid plugin manifest id: ${id}`);
    if (isReservedPiWebPluginId(id)) throw new Error(`Reserved plugin manifest id: ${id}`);
    return {
      id,
      module: entry["module"],
      ...(entry["scope"] === "bundled" ? { bundled: true as const } : {}),
      ...(parseBackendRevision(entry["backendRevision"])),
      machineSpecific: parseMachineSpecific(entry["machineSpecific"]),
      ...(isRecord(entry["settings"]) ? { settings: entry["settings"] } : {}),
      ...parseSessionCommands(entry["sessionCommands"]),
    };
  });
  const ids = new Set<string>();
  for (const plugin of plugins) {
    if (ids.has(plugin.id)) throw new Error(`Duplicate plugin manifest id: ${plugin.id}`);
    ids.add(plugin.id);
  }
  return { plugins };
}

async function pluginManifestResponseError(response: Response): Promise<string> {
  let detail: string | undefined;
  try {
    const value: unknown = await response.json();
    if (isRecord(value)) {
      const error = value["error"];
      const responseDetail = value["detail"];
      detail = typeof responseDetail === "string"
        ? `${typeof error === "string" ? `${error}: ` : ""}${responseDetail}`
        : typeof error === "string" ? error : undefined;
    }
  } catch {
    // Status metadata remains a useful bounded error when the body is not JSON.
  }
  const status = `${String(response.status)}${response.statusText === "" ? "" : ` ${response.statusText}`}`;
  return `Failed to load plugin manifest (${status})${detail === undefined ? "" : `: ${detail}`}`;
}

function parseBackendRevision(value: unknown): { backendRevision?: string } {
  if (value === undefined) return {};
  try {
    return { backendRevision: requirePluginBackendRevision(value) };
  } catch {
    throw new Error("Invalid plugin manifest entry");
  }
}

/** A list that breaks the rule is read as absent: that plugin offers no commands, and the machine's other plugins still load. */
function parseSessionCommands(value: unknown): { sessionCommands?: readonly string[] } {
  return isSessionCommandList(value) ? { sessionCommands: value } : {};
}

function parseMachineSpecific(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error("Invalid plugin manifest entry");
  return value;
}

export function parsePluginModule(module: unknown, moduleUrl: string): PiWebPlugin {
  if (!isRecord(module)) throw new Error(`Plugin module ${moduleUrl} did not export an object`);
  const plugin = module["default"];
  if (isRecord(plugin) && plugin["apiVersion"] !== 2) {
    throw new Error(`Unsupported browser plugin API version for ${moduleUrl}: ${String(plugin["apiVersion"])} (expected 2)`);
  }
  if (!isPiWebPlugin(plugin)) throw new Error(`Plugin module ${moduleUrl} default export is not a PiWebPlugin`);
  return plugin;
}

function isPiWebPlugin(value: unknown): value is PiWebPlugin {
  return isRecord(value) && value["apiVersion"] === 2 && typeof value["name"] === "string" && typeof value["activate"] === "function";
}

