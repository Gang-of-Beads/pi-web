import { createHash, createHmac, type Hash } from "node:crypto";
import { existsSync, type Dirent } from "node:fs";
import { open, opendir, readdir, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { loadPiWebConfig, piWebDataDir, type PiWebConfig } from "../../config.js";
import type { ProjectPluginRootResolution } from "./plugins/projectPluginVerdict.js";
import { pluginSettingsRevisionKey } from "./plugins/pluginSettingsRevisionKey.js";
import { hasServerSettings } from "../../shared/pluginConfigPrivacy.js";
import type { PiWebPluginScope, PiWebPluginSettings } from "../../shared/apiTypes.js";
import { isPiWebPluginId, isReservedPiWebPluginId } from "../../shared/pluginIds.js";
import { isSessionCommandList, SESSION_COMMAND_LIST_RULE } from "../../shared/pluginSessionCommandNames.js";
import type { PluginModelGrant } from "../../shared/pluginModelGrant.js";
import { canonicalJson, isRecord } from "../../shared/unknownValues.js";

export interface ConfiguredPiPackage {
  source: string;
  scope: "user" | "project";
  installedPath?: string;
}

export interface PiPackageProvider {
  listPackages(): ConfiguredPiPackage[];
  getInstalledPath(source: string, scope: "user" | "project"): string | undefined;
}

export interface LocalPluginRoot {
  path: string;
  source: string;
  scope: PiWebPluginScope;
}

export interface PiWebPluginCatalogModule {
  /** Package-relative module path from piWeb.plugins metadata. */
  path: string;
  /** Canonical file path, already checked to remain inside packageRoot. */
  filePath: string;
  /** Content revision used to pair browser and server startup snapshots. */
  revision: string;
}

export interface PiWebPluginCatalogBrowserRoot {
  /** Package-relative directory whose contents are browser-public. */
  path: string;
  /** Canonical directory path, already checked to remain inside packageRoot. */
  directoryPath: string;
}

export interface PiWebPluginPackageEntry {
  id: string;
  packageRoot: string;
  browserRoot?: PiWebPluginCatalogBrowserRoot;
  browserModule?: PiWebPluginCatalogModule;
  serverModule?: PiWebPluginCatalogModule;
  source: string;
  scope: PiWebPluginScope;
  machineSpecific: boolean;
  /** Which host process activates the server module; default "daemon". */
  runs?: PiWebPluginRuns;
  /**
   * Host facts this plugin's browser module asks to be told, by name. The host
   * knows the facts, never which plugin wants them: before this the web
   * process special-cased one plugin id to attach its docker mode.
   */
  hostFacts?: readonly PiWebHostFactName[];
  /** The extension commands the browser module runs in the session on screen, by name without the slash. */
  sessionCommands?: readonly string[];
}

export interface PiWebPluginCatalogEntry extends PiWebPluginPackageEntry {
  enabled: boolean;
  settings: Readonly<PiWebPluginSettings>;
  /**
   * The plugin's private `plugins.<id>.serverSettings` block, present only when configured and
   * only when this catalog's config source carries it. Server-only: the runtime hands it to the
   * plugin's server activation; no answer, manifest or log may copy it.
   */
  serverSettings?: Readonly<PiWebPluginSettings>;
  /** The models the owner granted the server half (`plugins.<id>.models`); absent when none. */
  models?: PluginModelGrant;
  /**
   * Fingerprint of everything the server half is activated with, compared across the web process
   * and the session daemon. Public settings alone hash as `sha256:`; once private settings exist,
   * the whole is keyed with the host-local revision key (`hmac-sha256:`), so the revision cannot
   * confirm a guessed secret.
   */
  settingsRevision: string;
}

export type PiWebPluginCatalogDiagnosticCode = "invalid-package" | "duplicate-id" | "withheld-untrusted";

export interface PiWebPluginCatalogDiagnostic {
  code: PiWebPluginCatalogDiagnosticCode;
  source: string;
  message: string;
  pluginId?: string;
}

export interface PiWebPluginCatalogSnapshot {
  plugins: PiWebPluginCatalogEntry[];
  diagnostics: PiWebPluginCatalogDiagnostic[];
}

export interface PiWebPluginCatalogSnapshotOptions {
  scope?: PiWebPluginScope;
}

export interface PiWebPluginPackageArtifact {
  revision: string;
  files: ReadonlyMap<string, Buffer>;
  byteLength: number;
}

export interface PiWebPluginCatalogOptions {
  roots?: LocalPluginRoot[];
  /** Workspaces whose own plugin directories discovery should consider. */
  projectPlugins?: () => ProjectPluginRootResolution[] | Promise<ProjectPluginRootResolution[]>;
  cwd?: string;
  agentDir?: string;
  agentDirProvider?: () => string | Promise<string>;
  packageProvider?: PiPackageProvider | false;
  configProvider?: () => PiWebConfig | Promise<PiWebConfig>;
  /** Host-local key for revisions that cover private settings; read only when a plugin has them. */
  settingsRevisionKey?: () => Promise<Buffer>;
  /** Directory enumeration seam used to enforce exact browser metadata spelling. */
  directoryEntryNamesProvider?: (directoryPath: string) => Promise<readonly string[]>;
  warningSink?: (message: string) => void;
}

type DirectoryEntryNamesProvider = NonNullable<PiWebPluginCatalogOptions["directoryEntryNamesProvider"]>;

function defaultDirectoryEntryNamesProvider(directoryPath: string): Promise<string[]> {
  return readdir(directoryPath);
}

interface PiWebPackageConfig {
  plugins: PiWebPluginMetadataEntry[];
}

interface PiWebPluginMetadataEntry {
  id: string;
  browserRoot?: string;
  module?: string;
  serverModule?: string;
  machineSpecific: boolean;
  runs?: PiWebPluginRuns;
  hostFacts?: readonly PiWebHostFactName[];
  sessionCommands?: readonly string[];
}

export type PiWebPluginRuns = "daemon" | "web" | "both";

export const PI_WEB_HOST_FACT_NAMES = ["dockerMode"] as const;
export type PiWebHostFactName = typeof PI_WEB_HOST_FACT_NAMES[number];

/**
 * Keep only the entries whose `runs` declaration addresses the given host
 * process. Entries without a declaration are daemon-owned - today's behavior
 * unchanged - so an old plugin package activates exactly where it always did.
 */
export function pluginRunsOnWeb(runs: PiWebPluginRuns | undefined): boolean {
  return runs === "web" || runs === "both";
}

export function filterCatalogEntriesByRuns(plugins: readonly PiWebPluginCatalogEntry[], runs: readonly PiWebPluginRuns[]): PiWebPluginCatalogEntry[] {
  return plugins.filter((plugin) => {
    const addressed = plugin.runs ?? "daemon";
    return runs.includes(addressed);
  });
}

type ReportDiagnostic = (
  source: string,
  error: unknown,
  details?: { code?: PiWebPluginCatalogDiagnosticCode; pluginId?: string },
) => void;

export class DefaultPiPackageProvider implements PiPackageProvider {
  constructor(
    private readonly cwd: string,
    private readonly agentDir: string,
    private readonly scope: ConfiguredPiPackage["scope"] = "user",
  ) {}

  listPackages(): ConfiguredPiPackage[] {
    return this.createPackageManager().listConfiguredPackages().filter((entry) => entry.scope === this.scope);
  }

  getInstalledPath(source: string, scope: "user" | "project"): string | undefined {
    return this.createPackageManager().getInstalledPath(source, scope);
  }

  private createPackageManager(): DefaultPackageManager {
    return new DefaultPackageManager({
      cwd: this.cwd,
      agentDir: this.agentDir,
      settingsManager: SettingsManager.create(this.cwd, this.agentDir, { projectTrusted: this.scope === "project" }),
    });
  }
}

/**
 * Process-neutral package discovery shared by browser serving and sessiond's
 * startup activator. Catalog reads never import or execute plugin code.
 */
export class PiWebPluginCatalog {
  private readonly roots: LocalPluginRoot[];
  private readonly projectPlugins: (() => ProjectPluginRootResolution[] | Promise<ProjectPluginRootResolution[]>) | undefined;
  private readonly agentDir: string | undefined;
  private readonly agentDirProvider: (() => string | Promise<string>) | undefined;
  private readonly staticPackageProvider: PiPackageProvider | undefined;
  private readonly packageProviderForAgentDir: ((agentDir: string) => PiPackageProvider) | undefined;
  private readonly configProvider: () => PiWebConfig | Promise<PiWebConfig>;
  private readonly settingsRevisionKey: () => Promise<Buffer>;
  private readonly directoryEntryNamesProvider: DirectoryEntryNamesProvider;
  private readonly warningSink: (message: string) => void;

  constructor(options: PiWebPluginCatalogOptions = {}) {
    const cwd = options.cwd ?? process.cwd();
    this.roots = options.roots ?? defaultPluginRoots(cwd);
    this.projectPlugins = options.projectPlugins;
    this.agentDir = options.agentDir;
    this.agentDirProvider = options.agentDirProvider;
    const packageProvider = options.packageProvider;
    this.staticPackageProvider = packageProvider === false || packageProvider === undefined ? undefined : packageProvider;
    this.packageProviderForAgentDir = packageProvider === false || packageProvider !== undefined
      ? undefined
      : (agentDir) => new DefaultPiPackageProvider(cwd, agentDir);
    this.configProvider = options.configProvider ?? (() => loadPiWebConfig({ cwd }).config);
    this.settingsRevisionKey = options.settingsRevisionKey ?? (() => pluginSettingsRevisionKey(piWebDataDir()));
    this.directoryEntryNamesProvider = options.directoryEntryNamesProvider ?? defaultDirectoryEntryNamesProvider;
    this.warningSink = options.warningSink ?? ((message) => { console.warn(message); });
  }

  async snapshot(options: PiWebPluginCatalogSnapshotOptions = {}): Promise<PiWebPluginCatalogSnapshot> {
    const config = await this.configProvider();
    const diagnostics: PiWebPluginCatalogDiagnostic[] = [];
    const projectResolutions = await (this.projectPlugins?.() ?? []);
    for (const resolution of projectResolutions) {
      if (resolution.withheld === undefined) continue;
      diagnostics.push({ code: "withheld-untrusted", source: resolution.withheld.source, message: resolution.withheld.message });
    }
    const plugins = await this.discoverPlugins(this.reporter(diagnostics), options.scope, projectResolutions.flatMap((resolution) => resolution.root === undefined ? [] : [resolution.root]));
    const revisionKey = hasServerSettings(config) ? await this.settingsRevisionKey() : undefined;
    return {
      plugins: plugins.map((plugin) => applyDesiredState(plugin, config, revisionKey)),
      diagnostics,
    };
  }

  /**
   * Resolve the catalog winner for browser asset serving. A known local winner
   * remains readable even when active Pi-package discovery is unavailable.
   */
  async browserPlugin(pluginId: string): Promise<PiWebPluginPackageEntry | undefined> {
    if (!isPiWebPluginId(pluginId) || isReservedPiWebPluginId(pluginId)) return undefined;
    const report = this.reporter([]);
    const localRecords = new Map<string, PiWebPluginPackageEntry>();
    for (const plugin of await this.discoverLocalPlugins(report)) addUnique(localRecords, plugin, report);
    const local = localRecords.get(pluginId);
    if (local !== undefined) return local.browserModule === undefined ? undefined : local;

    const packageProvider = await this.currentPackageProvider();
    if (packageProvider === undefined) return undefined;
    const packageRecords = new Map<string, PiWebPluginPackageEntry>();
    for (const plugin of await this.discoverPiPackagePlugins(packageProvider, report)) addUnique(packageRecords, plugin, report);
    const plugin = packageRecords.get(pluginId);
    return plugin?.browserModule === undefined ? undefined : plugin;
  }

  private reporter(diagnostics: PiWebPluginCatalogDiagnostic[]): ReportDiagnostic {
    return (source, error, details = {}) => {
      const message = error instanceof Error ? error.message : String(error);
      diagnostics.push({
        code: details.code ?? "invalid-package",
        source,
        message,
        ...(details.pluginId === undefined ? {} : { pluginId: details.pluginId }),
      });
      this.warningSink(`Skipping PI WEB plugin from ${source}: ${message}`);
    };
  }

  private async discoverPlugins(report: ReportDiagnostic, scope: PiWebPluginScope | undefined, projectRoots: LocalPluginRoot[] = []): Promise<PiWebPluginPackageEntry[]> {
    const records = new Map<string, PiWebPluginPackageEntry>();
    for (const plugin of await this.discoverLocalPlugins(report, scope, projectRoots)) addUnique(records, plugin, report);
    const packageProvider = scope === "bundled" ? undefined : await this.currentPackageProvider();
    if (packageProvider !== undefined) {
      for (const plugin of await this.discoverPiPackagePlugins(packageProvider, report)) {
        if (scope === undefined || plugin.scope === scope) addUnique(records, plugin, report);
      }
    }
    return [...records.values()].sort((left, right) => left.id.localeCompare(right.id));
  }

  private async currentPackageProvider(): Promise<PiPackageProvider | undefined> {
    if (this.staticPackageProvider !== undefined) return this.staticPackageProvider;
    if (this.packageProviderForAgentDir === undefined) return undefined;
    return this.packageProviderForAgentDir(await this.currentAgentDir());
  }

  private async currentAgentDir(): Promise<string> {
    if (this.agentDirProvider !== undefined) return await this.agentDirProvider();
    if (this.agentDir !== undefined) return this.agentDir;
    throw new Error("Pi package plugin discovery requires an explicit active agent directory");
  }

  private async discoverLocalPlugins(report: ReportDiagnostic, scope?: PiWebPluginScope, projectRoots: LocalPluginRoot[] = []): Promise<PiWebPluginPackageEntry[]> {
    const plugins: PiWebPluginPackageEntry[] = [];
    for (const root of [...this.roots, ...projectRoots]) {
      if (scope === undefined || root.scope === scope) {
        plugins.push(...await discoverLocalRoot(root, report, this.directoryEntryNamesProvider));
      }
    }
    return plugins;
  }

  private async discoverPiPackagePlugins(packageProvider: PiPackageProvider, report: ReportDiagnostic): Promise<PiWebPluginPackageEntry[]> {
    const plugins: PiWebPluginPackageEntry[] = [];
    for (const configuredPackage of packageProvider.listPackages()) {
      const root = configuredPackage.installedPath ?? packageProvider.getInstalledPath(configuredPackage.source, configuredPackage.scope);
      if (root === undefined) continue;
      try {
        plugins.push(...await discoverPackageRoot(root, configuredPackage, this.directoryEntryNamesProvider));
      } catch (error) {
        report(configuredPackage.source, error);
      }
    }
    return plugins;
  }
}

export function defaultPluginRoots(cwd: string): LocalPluginRoot[] {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const packageRoot = join(moduleDir, "..", "..", "..");
  return [
    { path: bundledPluginRoot(packageRoot), source: "bundled", scope: "bundled" },
    ...sourceCheckoutPluginRoots(cwd),
    { path: join(piWebDataDir(), "plugins"), source: "local", scope: "local" },
  ];
}

function bundledPluginRoot(packageRoot: string): string {
  return join(packageRoot, "dist", "pi-web-plugins");
}

function sourceCheckoutPluginRoots(cwd: string): LocalPluginRoot[] {
  const pluginsRoot = join(cwd, "plugins");
  if (!existsSync(join(cwd, "src", "server", "index.ts")) || !existsSync(pluginsRoot)) return [];
  return [{ path: pluginsRoot, source: "dev", scope: "local" }];
}

async function discoverLocalRoot(
  root: LocalPluginRoot,
  report: ReportDiagnostic,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<PiWebPluginPackageEntry[]> {
  if (!existsSync(root.path)) return [];
  const entries = await readdir(root.path, { withFileTypes: true }).catch(() => []);
  const plugins: PiWebPluginPackageEntry[] = [];
  for (const entry of entries) {
    if (!isPiWebPluginId(entry.name)) continue;
    const pluginRoot = join(root.path, entry.name);
    const pluginStat = entry.isDirectory() ? undefined : entry.isSymbolicLink() ? await stat(pluginRoot).catch(() => undefined) : undefined;
    if (!entry.isDirectory() && pluginStat?.isDirectory() !== true) continue;
    try {
      plugins.push(...await discoverLocalPlugin(pluginRoot, root, directoryEntryNamesProvider));
    } catch (error) {
      report(pluginRoot, error);
    }
  }
  return plugins;
}

async function discoverLocalPlugin(
  root: string,
  localRoot: LocalPluginRoot,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<PiWebPluginPackageEntry[]> {
  const config = await readPiWebPackageConfig(root);
  if (config === undefined) return [];
  const plugins = await discoverPluginEntries(root, config, directoryEntryNamesProvider);
  return plugins.map((plugin) => ({ ...plugin, source: localRoot.source, scope: localRoot.scope }));
}

async function discoverPackageRoot(
  root: string,
  configuredPackage: ConfiguredPiPackage,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<PiWebPluginPackageEntry[]> {
  const config = await readPiWebPackageConfig(root);
  if (config === undefined) return [];
  const plugins = await discoverPluginEntries(root, config, directoryEntryNamesProvider);
  return plugins.map((plugin) => ({ ...plugin, source: configuredPackage.source, scope: configuredPackage.scope }));
}

async function discoverPluginEntries(
  root: string,
  config: PiWebPackageConfig,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<Omit<PiWebPluginPackageEntry, "source" | "scope">[]> {
  const packageRoot = await realpath(root);
  const revision = await computePiWebPluginPackageRevision(packageRoot);
  const plugins: Omit<PiWebPluginPackageEntry, "source" | "scope">[] = [];
  for (const entry of config.plugins) {
    const browserRoot = entry.browserRoot === undefined
      ? undefined
      : await discoverBrowserRoot(packageRoot, entry.id, entry.browserRoot, directoryEntryNamesProvider);
    const browserModule = entry.module === undefined
      ? undefined
      : await discoverModule(packageRoot, entry.id, "browser", entry.module, revision, directoryEntryNamesProvider, browserRoot);
    const serverModule = entry.serverModule === undefined
      ? undefined
      : await discoverModule(packageRoot, entry.id, "server", entry.serverModule, revision, directoryEntryNamesProvider);
    plugins.push({
      id: entry.id,
      packageRoot,
      ...(browserRoot === undefined ? {} : { browserRoot }),
      ...(browserModule === undefined ? {} : { browserModule }),
      ...(serverModule === undefined ? {} : { serverModule }),
      machineSpecific: entry.machineSpecific,
      ...(entry.runs === undefined ? {} : { runs: entry.runs }),
      ...(entry.hostFacts === undefined ? {} : { hostFacts: entry.hostFacts }),
      ...(entry.sessionCommands === undefined ? {} : { sessionCommands: entry.sessionCommands }),
    });
  }
  return plugins;
}

async function discoverBrowserRoot(
  packageRoot: string,
  pluginId: string,
  path: string,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<PiWebPluginCatalogBrowserRoot> {
  const candidate = resolve(packageRoot, path);
  const [entryStat, directoryPath] = await Promise.all([
    stat(candidate).catch(() => undefined),
    realpath(candidate).catch(() => undefined),
  ]);
  if (entryStat?.isDirectory() !== true || directoryPath === undefined) throw new Error(`PI WEB plugin browser root not found for ${pluginId}: ${path}`);
  if (!isWithin(packageRoot, directoryPath)) throw new Error(`PI WEB plugin browser root escapes its package for ${pluginId}: ${path}`);
  const excludedDirectory = excludedArtifactDirectory(packageRoot, directoryPath);
  if (excludedDirectory !== undefined) {
    throw new Error(`PI WEB plugin browser root resolves inside excluded ${excludedDirectory} directory for ${pluginId}: ${path}`);
  }
  const pathSegments = path === "." ? [] : path.split("/");
  await validateBrowserDirectoryPrefixes(packageRoot, pluginId, "browser root", path, pathSegments);
  await validateBrowserPathSpelling(packageRoot, pluginId, "browser root", path, pathSegments, directoryEntryNamesProvider);
  return { path, directoryPath };
}

async function discoverModule(
  packageRoot: string,
  pluginId: string,
  kind: "browser" | "server",
  path: string,
  revision: string,
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
  browserRoot?: PiWebPluginCatalogBrowserRoot,
): Promise<PiWebPluginCatalogModule> {
  if (!isSafeRelativeModulePath(path)) throw new Error(`Unsafe PI WEB plugin ${kind} module path for ${pluginId}: ${path}`);
  const candidate = resolve(packageRoot, path);
  const [entryStat, filePath] = await Promise.all([
    stat(candidate).catch(() => undefined),
    realpath(candidate).catch(() => undefined),
  ]);
  if (entryStat?.isFile() !== true || filePath === undefined) throw new Error(`PI WEB plugin ${kind} module not found for ${pluginId}: ${path}`);
  if (!isWithin(packageRoot, filePath)) throw new Error(`PI WEB plugin ${kind} module escapes its package for ${pluginId}: ${path}`);
  const excludedDirectory = excludedArtifactDirectory(packageRoot, dirname(filePath));
  if (excludedDirectory !== undefined) {
    throw new Error(`PI WEB plugin ${kind} module resolves inside excluded ${excludedDirectory} directory for ${pluginId}: ${path}`);
  }
  if (browserRoot !== undefined && (!isLogicalPathWithin(browserRoot.path, path) || !isWithin(browserRoot.directoryPath, filePath))) {
    throw new Error(`PI WEB plugin browser module is outside browser root for ${pluginId}: ${path}`);
  }
  if (kind === "browser") {
    const pathSegments = path.split("/");
    await validateBrowserDirectoryPrefixes(packageRoot, pluginId, "browser module", path, pathSegments.slice(0, -1));
    await validateBrowserPathSpelling(packageRoot, pluginId, "browser module", path, pathSegments, directoryEntryNamesProvider);
  }
  return { path, filePath, revision };
}

async function validateBrowserPathSpelling(
  packageRoot: string,
  pluginId: string,
  kind: "browser root" | "browser module",
  entryPath: string,
  pathSegments: readonly string[],
  directoryEntryNamesProvider: DirectoryEntryNamesProvider,
): Promise<void> {
  let directoryPath = packageRoot;
  for (const segment of pathSegments) {
    const entryNames = await directoryEntryNamesProvider(directoryPath);
    if (!entryNames.includes(segment)) {
      throw new Error(`PI WEB plugin ${kind} path does not exactly match package directory entries for ${pluginId}: ${entryPath}`);
    }
    directoryPath = join(directoryPath, segment);
  }
}

async function validateBrowserDirectoryPrefixes(
  packageRoot: string,
  pluginId: string,
  kind: "browser root" | "browser module",
  entryPath: string,
  directorySegments: readonly string[],
): Promise<void> {
  const canonicalAncestors = new Set([packageRoot]);
  let candidate = packageRoot;
  for (const segment of directorySegments) {
    candidate = join(candidate, segment);
    const [entryStat, directoryPath] = await Promise.all([
      stat(candidate).catch(() => undefined),
      realpath(candidate).catch(() => undefined),
    ]);
    if (entryStat?.isDirectory() !== true || directoryPath === undefined) {
      throw new Error(`PI WEB plugin ${kind} path cannot be traversed for ${pluginId}: ${entryPath}`);
    }
    if (!isWithin(packageRoot, directoryPath)) {
      throw new Error(`PI WEB plugin ${kind} path escapes its package for ${pluginId}: ${entryPath}`);
    }
    const excludedDirectory = excludedArtifactDirectory(packageRoot, directoryPath);
    if (excludedDirectory !== undefined) {
      throw new Error(`PI WEB plugin ${kind} path resolves inside excluded ${excludedDirectory} directory for ${pluginId}: ${entryPath}`);
    }
    // Keep discovery aligned with the artifact scanner, which skips a logical
    // directory cycle instead of capturing entries hidden behind that path.
    if ([...canonicalAncestors].some((ancestor) => isWithin(directoryPath, ancestor))) {
      throw new Error(`PI WEB plugin ${kind} path revisits a canonical ancestor for ${pluginId}: ${entryPath}`);
    }
    canonicalAncestors.add(directoryPath);
  }
}

export const PI_WEB_PLUGIN_ARTIFACT_MAX_ENTRIES = 4_096;
export const PI_WEB_PLUGIN_ARTIFACT_MAX_BYTES = 16 * 1024 * 1024;
const EXCLUDED_ARTIFACT_DIRECTORIES = new Set([".git", "node_modules"]);

interface PackageArtifactCapture {
  browserRoot: PiWebPluginCatalogBrowserRoot;
  files: Map<string, Buffer>;
}

interface PackageHashState {
  entries: number;
  byteLength: number;
  capture?: PackageArtifactCapture;
  /** Hash each file's size, times, device and inode instead of reading it: the fingerprint that says whether the package changed. */
  statOnly?: true;
  /** The newest modification or change time a stat-only walk met. */
  newestMs: number;
}

/**
 * How recent a file's time may be for a fingerprint to be trusted, as git's racy-clean rule: a
 * rewrite of the same size within one timestamp tick (2 s on FAT and exFAT) keeps every time a
 * fingerprint can see, so a package touched that recently is hashed again on every read until the
 * window has passed.
 */
const RACY_WINDOW_MS = 3_000;

/** The last content revision of each package, with the fingerprint of the tree it was read from. */
const packageRevisions = new Map<string, { fingerprint: string; revision: string }>();

/**
 * A package's content revision, read again only when its tree changed (perf, 2026-12-15): every
 * manifest, plugin list and restart check used to read and hash every file of every plugin package,
 * about half a second of CPU per request on a loaded machine, each read also scanned by an
 * antivirus. Walking the tree with stat (names, sizes, modification and change times, inodes) says
 * whether anything changed without opening a file; the revision itself is the same content hash as
 * before, so the browser's module URLs and the web/daemon comparison see the same values. An npm
 * install writes new inodes and change times even where it keeps sizes and fixed modification times.
 */
export async function computePiWebPluginPackageRevision(packageRoot: string): Promise<string> {
  const canonicalRoot = await realpath(packageRoot);
  const before = await scanPiWebPluginPackage(canonicalRoot, undefined, true);
  const known = packageRevisions.get(canonicalRoot);
  if (known?.fingerprint === before.revision) return known.revision;
  const { revision } = await scanPiWebPluginPackage(canonicalRoot);
  const after = await scanPiWebPluginPackage(canonicalRoot, undefined, true);
  /** Kept only for a tree that stood still while it was read and was not touched within the racy window. */
  if (after.revision === before.revision && Date.now() - before.newestMs > RACY_WINDOW_MS) packageRevisions.set(canonicalRoot, { fingerprint: before.revision, revision });
  else packageRevisions.delete(canonicalRoot);
  return revision;
}

export async function readPiWebPluginPackageArtifact(
  packageRoot: string,
  browserRoot: PiWebPluginCatalogBrowserRoot,
): Promise<PiWebPluginPackageArtifact> {
  const files = new Map<string, Buffer>();
  const result = await scanPiWebPluginPackage(packageRoot, { browserRoot, files });
  return { ...result, files };
}

async function scanPiWebPluginPackage(
  packageRoot: string,
  capture?: PackageArtifactCapture,
  statOnly?: true,
): Promise<{ revision: string; byteLength: number; newestMs: number }> {
  const canonicalRoot = await realpath(packageRoot);
  const hash = createHash("sha256");
  const state: PackageHashState = { entries: 0, byteLength: 0, newestMs: 0, ...(capture === undefined ? {} : { capture }), ...(statOnly === undefined ? {} : { statOnly }) };
  await hashPackageDirectory(hash, canonicalRoot, canonicalRoot, "", new Set<string>(), state);
  return { revision: `sha256:${hash.digest("hex")}`, byteLength: state.byteLength, newestMs: state.newestMs };
}

async function hashPackageDirectory(
  hash: Hash,
  packageRoot: string,
  directory: string,
  logicalDirectory: string,
  ancestors: Set<string>,
  state: PackageHashState,
): Promise<void> {
  const canonicalDirectory = await realpath(directory);
  if (!isWithin(packageRoot, canonicalDirectory)
    || excludedArtifactDirectory(packageRoot, canonicalDirectory) !== undefined
    || ancestors.has(canonicalDirectory)) return;
  const nextAncestors = new Set(ancestors).add(canonicalDirectory);
  const entries = await boundedDirectoryEntries(directory, state);

  for (const entry of entries) {
    const logicalPath = logicalDirectory === "" ? entry.name : `${logicalDirectory}/${entry.name}`;
    const candidate = join(directory, entry.name);
    const canonicalPath = await realpath(candidate).catch(() => undefined);
    if (canonicalPath === undefined || !isWithin(packageRoot, canonicalPath)) {
      updatePackageHash(hash, "unavailable", logicalPath);
      continue;
    }
    const candidateStat = await stat(candidate).catch(() => undefined);
    if (candidateStat?.isDirectory() === true) {
      if (EXCLUDED_ARTIFACT_DIRECTORIES.has(entry.name)
        || excludedArtifactDirectory(packageRoot, canonicalPath) !== undefined) {
        updatePackageHash(hash, "excluded-directory", logicalPath);
        continue;
      }
      updatePackageHash(hash, "directory", logicalPath, relative(packageRoot, canonicalPath));
      await hashPackageDirectory(hash, packageRoot, candidate, logicalPath, nextAncestors, state);
      continue;
    }
    if (candidateStat?.isFile() === true) {
      if (excludedArtifactDirectory(packageRoot, dirname(canonicalPath)) !== undefined) {
        updatePackageHash(hash, "excluded-directory", logicalPath);
        continue;
      }
      const remainingBytes = PI_WEB_PLUGIN_ARTIFACT_MAX_BYTES - state.byteLength;
      if (state.statOnly === true) {
        state.newestMs = Math.max(state.newestMs, candidateStat.mtimeMs, candidateStat.ctimeMs);
        updatePackageHash(hash, "file", logicalPath, relative(packageRoot, canonicalPath), `${String(candidateStat.size)}:${String(candidateStat.mtimeMs)}:${String(candidateStat.ctimeMs)}:${String(candidateStat.dev)}:${String(candidateStat.ino)}`);
        continue;
      }
      const content = await readBoundedPackageFile(candidate, remainingBytes);
      state.byteLength += content.byteLength;
      if (state.capture !== undefined
        && isLogicalPathWithin(state.capture.browserRoot.path, logicalPath)
        && isWithin(state.capture.browserRoot.directoryPath, canonicalPath)) {
        state.capture.files.set(logicalPath, content);
      }
      updatePackageHash(hash, "file", logicalPath, relative(packageRoot, canonicalPath), content);
      continue;
    }
    updatePackageHash(hash, "other", logicalPath);
  }
}

async function boundedDirectoryEntries(directory: string, state: PackageHashState): Promise<Dirent[]> {
  const entries: Dirent[] = [];
  const handle = await opendir(directory);
  for await (const entry of handle) {
    state.entries += 1;
    if (state.entries > PI_WEB_PLUGIN_ARTIFACT_MAX_ENTRIES) {
      throw new Error(`PI WEB plugin package exceeds the ${String(PI_WEB_PLUGIN_ARTIFACT_MAX_ENTRIES)} artifact entry limit`);
    }
    entries.push(entry);
  }
  return entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
}

async function readBoundedPackageFile(filePath: string, remainingBytes: number): Promise<Buffer> {
  const handle = await open(filePath, "r");
  const chunks: Buffer[] = [];
  let byteLength = 0;
  try {
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let bytesRead: number;
    do {
      ({ bytesRead } = await handle.read(buffer, 0, buffer.byteLength));
      if (bytesRead > 0) {
        byteLength += bytesRead;
        if (byteLength > remainingBytes) {
          throw new Error(`PI WEB plugin package exceeds the ${String(PI_WEB_PLUGIN_ARTIFACT_MAX_BYTES)} byte artifact limit`);
        }
        chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
      }
    } while (bytesRead > 0);
  } finally {
    await handle.close();
  }
  return Buffer.concat(chunks, byteLength);
}

function updatePackageHash(hash: Hash, ...values: (string | Buffer)[]): void {
  for (const value of values) {
    const content = typeof value === "string" ? Buffer.from(value) : value;
    hash.update(String(content.byteLength));
    hash.update(":");
    hash.update(content);
    hash.update(";");
  }
}

async function readPiWebPackageConfig(root: string): Promise<PiWebPackageConfig | undefined> {
  const packagePath = join(root, "package.json");
  const canonicalPackagePath = await realpath(packagePath).catch(() => undefined);
  if (canonicalPackagePath === undefined) return undefined;
  const packageRoot = await realpath(root);
  if (!isWithin(packageRoot, canonicalPackagePath)) {
    throw new Error(`PI WEB plugin package metadata escapes its package: ${packagePath}`);
  }
  const excludedDirectory = excludedArtifactDirectory(packageRoot, dirname(canonicalPackagePath));
  if (excludedDirectory !== undefined) {
    throw new Error(`PI WEB plugin package metadata resolves inside excluded ${excludedDirectory} directory: ${packagePath}`);
  }
  const content = await readFile(canonicalPackagePath, "utf8").catch(() => undefined);
  if (content === undefined) return undefined;
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed)) return undefined;
  const piWeb = parsed["piWeb"];
  if (!isRecord(piWeb)) return undefined;

  const plugins = parsePluginEntries(piWeb, packagePath);
  if (plugins.length === 0) return undefined;
  return { plugins };
}

function parsePluginEntries(piWeb: Record<string, unknown>, packagePath: string): PiWebPluginMetadataEntry[] {
  if (piWeb["plugin"] !== undefined) {
    throw new Error(`Unsupported PI WEB plugin metadata in ${packagePath}: use piWeb.plugins with { id, module?, browserRoot?, serverModule?, machineSpecific? } entries`);
  }
  const plugins = piWeb["plugins"];
  if (plugins === undefined) return [];
  if (!Array.isArray(plugins)) throw new Error(`PI WEB plugins must be an array in ${packagePath}`);

  return plugins.map((entry, index): PiWebPluginMetadataEntry => {
    if (!isRecord(entry)) throw new Error(`PI WEB plugin entry ${String(index + 1)} must be an object in ${packagePath}`);
    const id = entry["id"];
    if (typeof id !== "string" || !isPiWebPluginId(id)) throw new Error(`Invalid PI WEB plugin id in ${packagePath}: ${String(id)}`);
    if (isReservedPiWebPluginId(id)) throw new Error(`Reserved PI WEB plugin id in ${packagePath}: ${id}`);
    const module = parseOptionalModule(entry["module"], "browser", packagePath, id);
    const serverModule = parseOptionalModule(entry["serverModule"], "server", packagePath, id);
    if (module === undefined && serverModule === undefined) throw new Error(`PI WEB plugin ${id} must declare module or serverModule in ${packagePath}`);
    const browserRoot = parseBrowserRoot(entry["browserRoot"], packagePath, id, module !== undefined);

    const configuredMachineSpecific = parseMachineSpecific(entry["machineSpecific"], packagePath, id);
    const machineSpecific = configuredMachineSpecific ?? (module !== undefined && serverModule !== undefined);
    const runs = parseRuns(entry["runs"], packagePath, id);
    if (runs !== undefined && runs !== "daemon" && serverModule === undefined) {
      throw new Error(`PI WEB plugin ${id} declares runs "${runs}" without a serverModule in ${packagePath}`);
    }
    const hostFacts = parseHostFacts(entry["hostFacts"], packagePath, id);
    const sessionCommands = parseSessionCommands(entry["sessionCommands"], packagePath, id);
    return {
      id,
      ...(hostFacts === undefined ? {} : { hostFacts }),
      ...(sessionCommands === undefined ? {} : { sessionCommands }),
      ...(browserRoot === undefined ? {} : { browserRoot }),
      ...(module === undefined ? {} : { module }),
      ...(serverModule === undefined ? {} : { serverModule }),
      machineSpecific,
      ...(runs === undefined ? {} : { runs }),
    };
  });
}

function parseHostFacts(value: unknown, packagePath: string, pluginId: string): readonly PiWebHostFactName[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error(`PI WEB plugin hostFacts must be an array for ${pluginId} in ${packagePath}`);
  return value.map((entry): PiWebHostFactName => {
    const known = PI_WEB_HOST_FACT_NAMES.find((name) => name === entry);
    if (known === undefined) throw new Error(`Unknown PI WEB host fact for ${pluginId} in ${packagePath}: ${formatUnknownValue(entry)}`);
    return known;
  });
}

function parseSessionCommands(value: unknown, packagePath: string, pluginId: string): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!isSessionCommandList(value)) throw new Error(`PI WEB plugin sessionCommands must be ${SESSION_COMMAND_LIST_RULE} for ${pluginId} in ${packagePath}`);
  return value.length === 0 ? undefined : value;
}

function parseRuns(value: unknown, packagePath: string, pluginId: string): PiWebPluginRuns | undefined {
  if (value === undefined) return undefined;
  if (value === "daemon" || value === "web" || value === "both") return value;
  throw new Error(`Invalid PI WEB plugin runs value for ${pluginId} in ${packagePath}: ${formatUnknownValue(value)}`);
}

function parseOptionalModule(value: unknown, kind: "browser" | "server", packagePath: string, pluginId: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value === "") throw new Error(`Invalid PI WEB plugin ${kind} module for ${pluginId} in ${packagePath}`);
  return value;
}

function parseBrowserRoot(value: unknown, packagePath: string, pluginId: string, hasBrowserModule: boolean): string | undefined {
  if (value === undefined) {
    if (hasBrowserModule) throw new Error(`PI WEB plugin ${pluginId} with a browser module must declare browserRoot in ${packagePath}`);
    return undefined;
  }
  if (!hasBrowserModule) throw new Error(`PI WEB plugin ${pluginId} must not declare browserRoot without a browser module in ${packagePath}`);
  if (typeof value !== "string" || value === "") throw new Error(`Invalid PI WEB plugin browserRoot for ${pluginId} in ${packagePath}`);
  if (!isSafeRelativeBrowserRootPath(value)) throw new Error(`Unsafe PI WEB plugin browser root for ${pluginId}: ${value}`);
  return value;
}

function parseMachineSpecific(value: unknown, packagePath: string, pluginId: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`Invalid PI WEB plugin machineSpecific value for ${pluginId} in ${packagePath}: ${formatUnknownValue(value)}`);
  return value;
}

function applyDesiredState(plugin: PiWebPluginPackageEntry, config: PiWebConfig, revisionKey: Buffer | undefined): PiWebPluginCatalogEntry {
  const pluginConfig = config.plugins?.[plugin.id];
  const settings = { ...(pluginConfig?.settings ?? {}) };
  const serverSettings = pluginConfig?.serverSettings === undefined ? undefined : { ...pluginConfig.serverSettings };
  const models = pluginConfig?.models === undefined || pluginConfig.models.length === 0 ? undefined : Object.freeze([...pluginConfig.models]);
  return {
    ...plugin,
    enabled: pluginConfig?.enabled !== false,
    settings,
    ...(serverSettings === undefined ? {} : { serverSettings }),
    ...(models === undefined ? {} : { models }),
    settingsRevision: pluginSettingsRevision(models === undefined ? settings : { settings, models }, serverSettings, revisionKey),
  };
}

/**
 * A model grant is fingerprinted with the settings it is activated with, so a changed grant reads
 * as Restart required like a changed `settings` object; a plugin without one keeps the revision
 * it had before grants existed.
 *
 * Public settings alone keep their plain `sha256:` revision, so a plugin without private settings
 * reads the same to a web process and a session daemon of different versions. With private
 * settings the revision is an HMAC under the host-local key, never a hash a guess can be checked
 * against, and an older process that cannot inject them reads as stale: "Restart required".
 */
function pluginSettingsRevision(settings: Readonly<PiWebPluginSettings>, serverSettings: Readonly<PiWebPluginSettings> | undefined, revisionKey: Buffer | undefined): string {
  if (serverSettings === undefined) return `sha256:${createHash("sha256").update(JSON.stringify(canonicalJson(settings))).digest("hex")}`;
  if (revisionKey === undefined) throw new Error("PI WEB needs its plugin settings revision key to fingerprint private plugin settings");
  return `hmac-sha256:${createHmac("sha256", revisionKey).update(JSON.stringify(canonicalJson({ settings, serverSettings }))).digest("hex")}`;
}

function addUnique(records: Map<string, PiWebPluginPackageEntry>, plugin: PiWebPluginPackageEntry, report: ReportDiagnostic): void {
  if (records.has(plugin.id)) {
    report(plugin.source, `Duplicate PI WEB plugin id: ${plugin.id}`, { code: "duplicate-id", pluginId: plugin.id });
    return;
  }
  records.set(plugin.id, plugin);
}

const WINDOWS_DRIVE_QUALIFIER = /^[A-Za-z]:/u;

function isSafeRelativeModulePath(path: string): boolean {
  if (path === "" || path.includes("\\") || hasControlCharacter(path) || isAbsolute(path) || win32.isAbsolute(path) || WINDOWS_DRIVE_QUALIFIER.test(path)) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== ".." && !EXCLUDED_ARTIFACT_DIRECTORIES.has(segment));
}

function isSafeRelativeBrowserRootPath(path: string): boolean {
  if (path === ".") return true;
  return isSafeRelativeModulePath(path) && path.split("/").every((segment) => segment !== "" && segment !== ".");
}

function isLogicalPathWithin(root: string, candidate: string): boolean {
  return root === "." || candidate.startsWith(`${root}/`);
}

function excludedArtifactDirectory(packageRoot: string, directoryPath: string): string | undefined {
  const relativeDirectory = relative(packageRoot, directoryPath);
  if (relativeDirectory === "") return undefined;
  return relativeDirectory.split(sep).find((segment) => EXCLUDED_ARTIFACT_DIRECTORIES.has(segment));
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function formatUnknownValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || typeof value === "symbol" || typeof value === "function" || value === null || value === undefined) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

type PathPlatform = Pick<typeof win32, "isAbsolute" | "relative" | "sep">;

const nativePathPlatform: PathPlatform = { isAbsolute, relative, sep };

export function isWithin(root: string, candidate: string, pathPlatform: PathPlatform = nativePathPlatform): boolean {
  const rel = pathPlatform.relative(root, candidate);
  // Windows returns an absolute relative() result when the paths are on different volumes.
  return rel === "" || (!pathPlatform.isAbsolute(rel) && !rel.startsWith("..") && !rel.startsWith(pathPlatform.sep));
}
