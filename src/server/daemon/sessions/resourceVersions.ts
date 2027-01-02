import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { DefaultPackageManager, SettingsManager, type PackageSource } from "@earendil-works/pi-coding-agent";
import type { PiPackageScope } from "../../../shared/apiTypes.js";
import { errorMessage, getString, isRecord } from "../../../shared/unknownValues.js";
import { packageIdentity } from "../../shared/piPackageSource.js";
import { isWithin } from "../../shared/piWebPluginCatalog.js";
import { WorkspaceSources } from "../plugins/workspaceSources.js";
import { isNodeErrorWithCode } from "../../shared/workspaces/pathSafety.js";
import { readProjectTrust } from "../../shared/plugins/projectTrustReader.js";
import { installedRevision, packageMetadata } from "../../shared/plugins/installedTree.js";
import type { ModuleLease, RevisionDirectories } from "../../shared/plugins/revisionDirectories.js";

type Settings = ReturnType<SettingsManager["getGlobalSettings"]>;

interface PackageVersion {
  source: string;
  scope: PiPackageScope;
  key: string;
  version?: string;
  revision: string;
  lease?: ModuleLease;
  redirect?: string;
}

interface PreparedReload {
  user?: PackageVersion[];
  project?: PackageVersion[];
  workspace?: WorkspaceSources;
}

function sourceOf(item: PackageSource): string {
  return typeof item === "string" ? item : item.source;
}

function signature(rows: readonly PackageVersion[]): string {
  return JSON.stringify(rows.map((p) => [p.scope, p.key, p.source, p.revision]));
}

/** A skill collection can be a large source tree. Only Pi's enabled
 * declarative files matter, and Pi reads their contents, not JS modules. */
async function dataRevision(root: string, paths: Awaited<ReturnType<DefaultPackageManager["resolve"]>>): Promise<string> {
  const hash = createHash("sha256");
  for (const item of [...paths.skills, ...paths.prompts, ...paths.themes]) {
    if (item.metadata.packageRoot !== root || !item.enabled) continue;
    const file = await stat(item.path).then((info) => info.isDirectory() ? join(item.path, "SKILL.md") : item.path, () => item.path);
    const data = await readFile(file).catch(() => undefined);
    if (data === undefined) return UNSTAGED;
    hash.update(JSON.stringify([file, data.length])).update(data);
  }
  return hash.digest("hex");
}

const UNSTAGED = "unstaged";

/** A queued reload must not take two unknowns for the same version. */
function pinnedSignature(rows: readonly PackageVersion[]): string {
  const unknown = rows.find((row) => row.revision === UNSTAGED);
  if (unknown) throw new Error(`Cannot verify the version of ${unknown.source}. Reload when the session is idle.`);
  return signature(rows);
}

async function optionalTree(path: string): Promise<string | undefined> {
  const exists = await stat(path).catch((error: unknown) => {
    if (!isNodeErrorWithCode(error, "ENOENT")) throw error;
    return undefined;
  });
  return exists ? installedRevision(path) : undefined;
}

/** Pi lists a tool that two extensions have among the errors as well, and keeps both extensions. */
export function extensionsNotLoaded<T extends { readonly path: string }>({ errors, extensions }: { readonly errors: readonly T[]; readonly extensions: readonly { readonly path: string }[] }): readonly T[] {
  return errors.filter(({ path }) => !extensions.some((extension) => extension.path === path));
}

/**
 * Ask Pi to resolve versions and filters. Redirect only enabled extension packages
 * in the loader's temporary read view, never the user's stored declarations.
 * Pre-trust discovery only sees user packages; no project code is read until allowed.
 */
export class ResourceVersions {
  workspace: WorkspaceSources | undefined;
  epoch = 0;
  private verify: (() => Promise<void>) | undefined;
  private prepared: PreparedReload | undefined;
  private candidate: WorkspaceSources | undefined;
  stagingFailure: string | undefined;
  private readonly effectiveTrust: () => boolean;
  private held: PackageVersion[] = [];
  private loading: PackageVersion[] | undefined;
  private readonly projectDir: string;
  private readonly readProject: () => Settings;

  constructor(
    private readonly cwd: string,
    private readonly agentDir: string,
    settings: SettingsManager,
    private readonly revisions: RevisionDirectories,
  ) {
    this.projectDir = join(cwd, ".pi");
    const user = settings.getGlobalSettings.bind(settings);
    this.effectiveTrust = () => settings.isProjectTrusted() && readProjectTrust(this.cwd, this.agentDir).trusted;
    this.readProject = settings.getProjectSettings.bind(settings);
    settings.getGlobalSettings = () => this.view(user(), "user");
    settings.getProjectSettings = () => this.view(this.readProject(), "project");
  }

  diagnostic(message: string): string {
    for (const item of this.loading ?? this.held) {
      if (item.lease) message = message.replaceAll(item.lease.root, () => item.lease?.source ?? item.source);
    }
    return message;
  }

  private key(source: string, scope: PiPackageScope): string {
    return packageIdentity(source, scope === "user" ? this.agentDir : this.projectDir);
  }

  private overrides(key: string): PackageSource | undefined {
    return this.readProject().packages?.find((p) => this.key(sourceOf(p), "project") === key);
  }

  private view(settings: Settings, scope: PiPackageScope): Settings {
    if (!this.loading) return settings;
    const extensions = this.loading.flatMap((v) => v.scope === scope && v.redirect !== undefined
      ? [`-${v.source}`, v.redirect, `+${v.redirect}`] : []);
    const packages: PackageSource[] = [];
    for (const item of settings.packages ?? []) {
      const source = sourceOf(item);
      const key = this.key(source, scope);
      const project = this.overrides(key);
      const delta = typeof project === "object" && project.autoload === false;
      if (scope === "user" && project !== undefined && !delta) continue;
      const user = delta ? this.loading.find((v) => v.scope === "user" && v.key === key) : undefined;
      const entry = user ?? this.loading.find((v) => v.scope === scope && v.source === source);
      const root = entry?.lease?.root;
      packages.push(root === undefined ? item : typeof item === "string" ? root : { ...item, source: root });
    }
    return { ...settings, packages, ...(extensions.length ? { extensions: [...(settings.extensions ?? []), ...extensions] } : {}) };
  }

  list(): readonly PackageVersion[] {
    return this.held.filter((p) => {
      if (p.redirect !== undefined) return false;
      const override = this.overrides(p.key);
      return p.scope === "project" || override === undefined || (typeof override === "object" && override.autoload === false);
    });
  }

  /** Pin a queued request to the installed set it was made for, not whatever
   * happens to be installed when a long-running turn finally ends. */
  async guard(): Promise<() => Promise<void>> {
    const snapshot = async () => {
      const trusted = readProjectTrust(this.cwd, this.agentDir).trusted;
      const roots = [this.agentDir, ...(trusted ? [this.projectDir, join(this.cwd, ".pi-web")] : [])];
      const inputs = await Promise.all(roots.map(async (dir) => [
        await readFile(join(dir, dir === join(this.cwd, ".pi-web") ? "config.json" : "settings.json"), "utf8").catch((error: unknown) => {
          if (!isNodeErrorWithCode(error, "ENOENT")) throw error;
          return "";
        }),
        await optionalTree(join(dir, dir === join(this.cwd, ".pi-web") ? "plugins" : "extensions")),
      ]));
      return JSON.stringify([trusted, inputs]);
    };
    const user = pinnedSignature(await this.resolve(false, false, "user", true));
    const trusted = readProjectTrust(this.cwd, this.agentDir).trusted;
    const project = trusted ? pinnedSignature(await this.resolve(true, false, "project", true)) : undefined;
    const files = trusted ? await WorkspaceSources.capture(this.cwd, this.agentDir, this.revisions) : undefined;
    const workspace = files?.identity();
    files?.release();
    const matches = async () => {
      const userFiles = this.loading?.filter((p) => p.scope === "user") ?? this.prepared?.user ?? await this.resolve(false, false, "user", true);
      if (signature(userFiles) !== user) return false;
      if (!trusted || (this.loading && !this.candidate)) return true;
      const projectFiles = this.loading?.filter((p) => p.scope === "project") ?? this.prepared?.project ?? await this.resolve(true, false, "project", true);
      const candidate = this.candidate ?? this.prepared?.workspace;
      return signature(projectFiles) === project && (!candidate || workspace === candidate.identity());
    };
    const expected = await snapshot();
    return async () => {
      if (expected !== await snapshot() || !await matches()) throw new Error("Packages or trust changed. Review the target before reloading.");
    };
  }

  async change(scope: PiPackageScope, sources: readonly string[] | undefined): Promise<boolean> {
    const trusted = readProjectTrust(this.cwd, this.agentDir).trusted;
    if (scope === "project" && !trusted) return false;
    const keys = sources && new Set(sources.map((source) => this.key(source, scope)));
    const relevant = (p: PackageVersion) => p.scope === scope && (!keys || keys.has(p.key));
    const desired = (await this.resolve(trusted, false)).filter(relevant);
    return pinnedSignature(desired) !== pinnedSignature(this.list().filter(relevant));
  }

  /** Pi retires the running extensions before invoking its loader. Acquire a queued target while failure can still leave the runner intact. */
  async prepareReload(verify: () => Promise<void>): Promise<void> {
    this.verify = verify;
    const prepared: PreparedReload = {};
    this.prepared = prepared;
    prepared.user = await this.resolve(false, true, "user");
    if (readProjectTrust(this.cwd, this.agentDir).trusted) {
      prepared.project = await this.resolve(true, true, "project");
      prepared.workspace = await WorkspaceSources.capture(this.cwd, this.agentDir, this.revisions);
    }
    await verify();
  }

  finishReload(): void {
    this.verify = undefined;
    for (const item of this.prepared?.user ?? []) item.lease?.release();
    for (const item of this.prepared?.project ?? []) item.lease?.release();
    this.prepared?.workspace?.release();
    this.prepared = undefined;
  }

  async includeProject(): Promise<void> {
    if (!this.loading) return;
    const items = this.prepared?.project ?? await this.resolve(true, true, "project");
    this.loading.push(...items);
    if (this.prepared) delete this.prepared.project;
    if (readProjectTrust(this.cwd, this.agentDir).trusted) {
      this.candidate = this.prepared?.workspace ?? await WorkspaceSources.capture(this.cwd, this.agentDir, this.revisions);
      if (this.prepared) delete this.prepared.workspace;
    }
    await this.verify?.();
  }

  async load<T>(operation: () => Promise<T>): Promise<T> {
    this.stagingFailure = undefined;
    const next = this.prepared?.user ?? await this.resolve(false, true, "user");
    if (this.prepared) delete this.prepared.user;
    try {
      this.loading = next;
      await this.verify?.();
      const result = await operation();
      const workspace = this.effectiveTrust()
        ? this.candidate ?? (this.verify ? undefined : await WorkspaceSources.capture(this.cwd, this.agentDir, this.revisions))
        : undefined;
      if (workspace === this.candidate) this.candidate = undefined;
      this.release();
      this.epoch++;
      this.workspace = workspace;
      this.held = next;
      return result;
    } catch (error) {
      for (const item of next) item.lease?.release();
      throw error;
    } finally {
      this.loading = undefined;
      this.candidate?.release();
      this.candidate = undefined;
    }
  }

  private async revisionAt(path: string): Promise<string> {
    return installedRevision(path).catch(() => UNSTAGED);
  }

  /** Pi can load unsupported layouts in place on an explicit load. A queued request must be verifiable. */
  private async acquire(root: string, entries: readonly string[] = []): Promise<ModuleLease | undefined> {
    try {
      const lease = await this.revisions.acquire(root);
      if (entries.every((path) => isWithin(root, path) && existsSync(join(lease.root, relative(root, path))))) return lease;
      lease.release();
      throw new Error("An extension entry is not in the package copy.");
    } catch (error) {
      if (this.verify) throw error;
      const reason = `Loaded directly by Pi; live replacement unavailable for ${root}: ${errorMessage(error)}`;
      this.stagingFailure = this.stagingFailure === undefined ? reason : `${this.stagingFailure}; ${reason}`;
      return undefined;
    }
  }

  release(): void {
    this.workspace?.release();
    this.workspace = undefined;
    for (const item of this.held) item.lease?.release();
    this.held = [];
  }

  /** Pi autoloads loose extensions in addition to declared packages. Native
   * JavaScript entries need a fresh path too, including their relative imports. */
  private async redirectExtensions(
    extensions: Awaited<ReturnType<DefaultPackageManager["resolve"]>>["extensions"],
    active: Map<string, PackageVersion>,
    retain: boolean,
    only?: PiPackageScope,
  ): Promise<void> {
    for (const item of extensions) {
      const { scope, origin } = item.metadata;
      if (!item.enabled || origin !== "top-level" || scope === "temporary" || (only && scope !== only) || !/\.[cm]?js$/iu.test(item.path)) continue;
      const folder = join(scope === "user" ? this.agentDir : this.projectDir, "extensions");
      const path = relative(folder, item.path);
      if (isAbsolute(path) || path.startsWith(`..${sep}`)) continue;
      const parts = path.split(sep);
      const root = parts.length > 1 ? join(folder, parts[0] ?? "") : folder;
      const key = `extension:${scope}:${item.path}`;
      if (!retain) {
        const revision = await this.revisionAt(root);
        active.set(key, { key, scope, source: item.path, revision });
        continue;
      }
      const lease = await this.acquire(root);
      if (!lease) continue;
      const redirect = join(lease.root, relative(root, item.path));
      active.set(key, { key, scope, source: item.path, redirect, revision: lease.revision, lease });
    }
  }

  private async resolve(trusted: boolean, retain: boolean, only?: PiPackageScope, includeLoose = retain): Promise<PackageVersion[]> {
    const settingsManager = SettingsManager.create(this.cwd, this.agentDir, { projectTrusted: trusted });
    const manager = new DefaultPackageManager({ cwd: this.cwd, agentDir: this.agentDir, settingsManager });
    const paths = await manager.resolve(() => Promise.resolve("skip"));
    const active = new Map<string, PackageVersion>();
    const code = paths.extensions.filter((item) => item.enabled);
    try {
      for (const item of [...paths.extensions, ...paths.skills, ...paths.prompts, ...paths.themes]) {
        const { source, scope, packageRoot: root } = item.metadata;
        if (!item.enabled || root === undefined || item.metadata.origin !== "package" || scope === "temporary" || (only && only !== scope)) continue;
        const key = this.key(source, scope);
        if (active.has(key)) continue;
        const entries = code.filter((entry) => entry.metadata.packageRoot === root).map((entry) => entry.path);
        const executable = entries.length > 0;
        const lease = executable && retain ? await this.acquire(root, entries) : undefined;
        const revision = !executable ? await dataRevision(root, paths)
          : retain ? lease?.revision ?? UNSTAGED : await this.revisionAt(root);
        const entry = { scope, source, key, revision, ...(lease ? { lease } : {}) };
        active.set(key, entry);
        const version = getString(await packageMetadata(lease?.root ?? root).catch(() => undefined), "version");
        if (version !== undefined) active.set(key, { ...entry, version });
      }
      if (includeLoose) await this.redirectExtensions(paths.extensions, active, retain, only);
      if (trusted && only !== "user") {
        for (const { scope, source, installedPath } of manager.listConfiguredPackages()) {
          if (scope !== "project" || installedPath === undefined) continue;
          const key = this.key(source, scope);
          if (active.has(key)) continue;
          const pkg = await packageMetadata(installedPath).catch(() => undefined);
          if (!isRecord(pkg) || !isRecord(pkg["piWeb"]) || !Array.isArray(pkg["piWeb"]["plugins"])) continue;
          const version = getString(pkg, "version");
          const revision = await this.revisionAt(installedPath);
          active.set(key, { scope, source, key, revision, ...(version !== undefined ? { version } : {}) });
        }
      }
      return [...active.values()];
    } catch (error) {
      for (const item of active.values()) item.lease?.release();
      throw error;
    }
  }
}
