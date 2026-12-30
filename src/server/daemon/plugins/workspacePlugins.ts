import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { piWebDataDir } from "../../../config.js";
import type { BackgroundWorkSession } from "../../../server-plugin-api.js";
import { errorMessage } from "../../../shared/unknownValues.js";
import { readPiWebPluginPackageArtifact, type PiWebPluginCatalogEntry } from "../../shared/piWebPluginCatalog.js";
import { WorkspaceSources } from "./workspaceSources.js";
import { readProjectTrust } from "../../shared/plugins/projectTrustReader.js";
import { PluginNotActiveError } from "../../shared/plugins/pluginCallGate.js";
import { ServerPluginRuntime, type CreateServerPluginRuntimeOptions } from "../../shared/plugins/serverPluginRuntime.js";
import type { ServerFactFeed } from "../../shared/plugins/serverFactChannel.js";
import type { LiveResources } from "../sessions/liveResources.js";
import { cwdPathsEqual } from "../workingDirectory.js";
import { setWorkspacePlugin, workspacePolicy } from "./projectPluginPolicy.js";
import { RevisionDirectories, type ModuleLease } from "../../shared/plugins/revisionDirectories.js";

export interface WorkspaceSelection {
  projectId: string;
  workspaceId: string;
  sessionId?: string;
}

interface WorkspacePluginPorts {
  agentDir: string;
  resolve: (target: WorkspaceSelection) => Promise<string | undefined>;
  resources: () => LiveResources;
  runtime: Pick<CreateServerPluginRuntimeOptions, "logger" | "execFile" | "safeStart">;
  facts: ServerFactFeed;
  changed: () => void;
}

interface Generation {
  key: string;
  runtime: ServerPluginRuntime;
  leases: ModuleLease[];
  entries: PiWebPluginCatalogEntry[];
  assets: Map<string, ReadonlyMap<string, Buffer>>;
  diagnostics: string[];
}

interface Binding {
  token: string;
  selection: WorkspaceSelection;
  root: string;
  instance?: string;
  generation: Generation;
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function workspaceKey(selection: WorkspaceSelection, root: string): string {
  return digest([selection.projectId, selection.workspaceId, root]);
}

function address(binding: Binding, id: string): string {
  return `workspace-${binding.token}.${id}`;
}

const INACTIVE = "Workspace or session changed. Select it again.";

/**
 * The browser holds an opaque address, not a filesystem path. A session stays
 * on its generation while a sibling can move to a newer one. Operations and
 * assets recheck the live owner and trust, not just the previous manifest.
 */
export class WorkspacePlugins {
  private readonly versions = new RevisionDirectories();
  private readonly bindings = new Map<string, Binding>();
  private tail = Promise.resolve();
  private stopped = false;

  constructor(private readonly ports: WorkspacePluginPorts) {}

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const step = this.tail.then(work);
    this.tail = step.then(() => undefined, () => undefined);
    return step;
  }

  private instance(root: string, sessionId?: string): string | undefined {
    if (sessionId === undefined) return undefined;
    return this.ports.resources().generation(root, sessionId);
  }

  private trusted(root: string): boolean {
    return !this.stopped && !this.ports.runtime.safeStart && readProjectTrust(root, this.ports.agentDir).trusted;
  }

  private active(binding: Binding): boolean {
    const id = binding.selection.sessionId;
    return this.bindings.get(binding.token) === binding && (id === undefined || binding.instance === this.instance(binding.root, id));
  }

  private async current(binding: Binding): Promise<boolean> {
    const path = await this.ports.resolve(binding.selection).catch(() => undefined);
    return path === binding.root && this.trusted(path) && this.active(binding);
  }

  async manifest(selection: WorkspaceSelection) {
    return this.serial(async () => {
      const root = await this.ports.resolve(selection);
      if (root === undefined) throw new Error(INACTIVE);
      const owned = [...this.bindings.values()].filter((b) => b.selection.workspaceId === selection.workspaceId && b.selection.projectId === selection.projectId);
      if (!this.trusted(root)) {
        for (const item of owned) await this.release(item);
        return { plugins: [], entries: [], diagnostics: [this.ports.runtime.safeStart ? "Project plugins are off in safe mode." : "Trust this workspace to load its plugins."] };
      }
      const instance = this.instance(root, selection.sessionId);
      if (selection.sessionId !== undefined && instance === undefined) throw new Error(INACTIVE);
      const previous = owned.find((b) => b.selection.sessionId === selection.sessionId);
      if (previous?.root === root && instance !== undefined && previous.instance === instance) return this.describe(previous);
      const pinned = selection.sessionId === undefined ? undefined : this.ports.resources().workspace(root, selection.sessionId);
      if (selection.sessionId !== undefined && !pinned) {
        if (previous) await this.release(previous);
        return { plugins: [], entries: [], diagnostics: ["Project resources are not available to this session. Check trust and reload the session."] };
      }
      const files = pinned ?? await WorkspaceSources.capture(root, this.ports.agentDir, this.versions);
      let generation: Generation;
      try {
        const policy = workspacePolicy(root);
        const entries = files.plugins.map((p): PiWebPluginCatalogEntry => ({
          ...p, scope: "project", machineSpecific: true, enabled: policy.plugins?.[p.id]?.enabled !== false,
        }));
        const revisions = [...files.leases.values()].map((lease) => lease.revision);
        const key = digest([workspaceKey(selection, root), entries.map((e) => [e.id, e.source, e.enabled, e.settingsRevision]), revisions, files.diagnostics]);
        if (previous?.generation.key === key && previous.instance === instance) return this.describe(previous);
        generation = owned.find((b) => b.generation.key === key)?.generation
          ?? await this.activate(root, selection, key, entries, files);
      } finally {
        if (!pinned) files.release();
      }
      const token = randomUUID();
      const binding: Binding = { token, selection, root, generation, ...(instance === undefined ? {} : { instance }) };
      this.bindings.set(token, binding);
      if (!await this.current(binding)) {
        await this.release(binding);
        throw new Error(INACTIVE);
      }
      if (previous) await this.release(previous);
      return this.describe(binding);
    });
  }

  private describe(binding: Binding) {
    const { generation } = binding;
    const records = generation.runtime.healthRecords();
    const entries = generation.entries.map((plugin) => {
      const record = records.find((r) => r.pluginId === plugin.id);
      return {
        id: plugin.id, source: plugin.source, enabled: plugin.enabled,
        state: !plugin.enabled ? "disabled" : record?.state ?? (generation.assets.has(plugin.id) && !plugin.serverModule ? "browser" : "incompatible"),
        ...(record?.message === undefined ? {} : { message: record.message }),
      };
    });
    const plugins = generation.entries.flatMap((entry) => {
      const module = entry.browserModule;
      if (!module || !generation.assets.has(entry.id)) return [];
      if (entry.serverModule && !records.some((r) => r.pluginId === entry.id && r.state === "active")) return [];
      const alias = address(binding, entry.id);
      const path = module.path.split("/").map(encodeURIComponent).join("/");
      return [{
        id: entry.id, address: alias, path, revision: module.revision, machineSpecific: true,
        settings: entry.settings, sessionCommands: entry.sessionCommands,
      }];
    });
    return { token: binding.token, owner: workspaceKey(binding.selection, binding.root), plugins, entries, diagnostics: generation.diagnostics };
  }

  private async activate(root: string, selection: WorkspaceSelection, key: string, entries: PiWebPluginCatalogEntry[], files: WorkspaceSources): Promise<Generation> {
    const diagnostics = [...files.diagnostics];
    const leases: ModuleLease[] = [];
    const modules: PiWebPluginCatalogEntry[] = [];
    const assets = new Map<string, ReadonlyMap<string, Buffer>>();
    try {
      for (const entry of entries) {
        if (!entry.enabled) continue;
        try {
          if (entry.runs === "web" || entry.runs === "both") throw new Error("Install this plugin globally: it needs the Web process.");
          if (entry.browserModule && entry.browserRoot) {
            const result = await readPiWebPluginPackageArtifact(entry.packageRoot, entry.browserRoot);
            if (result.revision !== entry.browserModule.revision || !result.files.has(entry.browserModule.path)) throw new Error("Browser module changed during activation.");
            assets.set(entry.id, result.files);
          }
          if (!entry.serverModule) continue;
          const lease = [...files.leases.values()].find((item) => item.root === entry.packageRoot)?.retain();
          if (!lease) throw new Error(INACTIVE);
          leases.push(lease);
          modules.push({ ...entry, packageRoot: lease.root, serverModule: { ...entry.serverModule, filePath: join(lease.root, entry.serverModule.path) } });
        } catch (error) {
          diagnostics.push(`${entry.id}: ${errorMessage(error)}`);
        }
      }
      if (!this.trusted(root)) throw new Error(INACTIVE);
      const runtime = await ServerPluginRuntime.activate({ plugins: modules, diagnostics: [] }, {
        ...this.ports.runtime,
        storageBaseDir: join(piWebDataDir(), "workspaces", workspaceKey(selection, root)),
        facts: this.factsFor(key),
      });
      return { key, runtime, entries, assets, leases, diagnostics };
    } catch (error) {
      for (const lease of leases) lease.release();
      throw error;
    }
  }

  private factsFor(key: string): ServerFactFeed {
    const facts = this.ports.facts;
    return {
      linked: () => facts.linked(),
      subscribe: (subscriber) => {
        let deliveries = Promise.resolve();
        return facts.subscribe({
          link: (state) => { subscriber.link(state); },
          fact: (fact) => {
            const session = fact.session;
            const binding = [...this.bindings.values()].find((b) => b.generation.key === key
              && b.selection.sessionId === session.sessionId && cwdPathsEqual(b.root, session.cwd) && this.active(b));
            if (!binding) return;
            deliveries = deliveries.then(async () => {
              if (await this.current(binding)) subscriber.fact(fact);
              else subscriber.link("down");
            }).catch((error: unknown) => {
              subscriber.link("down");
              this.ports.runtime.logger.warn({ error }, "Could not verify the workspace of a plugin fact");
            });
          },
        });
      },
    };
  }

  async backgroundWork(session: BackgroundWorkSession): Promise<number> {
    const binding = [...this.bindings.values()].find((b) => b.selection.sessionId === session.sessionId && cwdPathsEqual(b.root, session.cwd) && this.active(b));
    if (!binding || !await this.current(binding)) return 0;
    return binding.generation.runtime.backgroundWork(session);
  }

  private async lookup(id: string) {
    const match = /^workspace-([0-9a-f-]{36})\.(.+)$/u.exec(id);
    const binding = match?.[1] !== undefined ? this.bindings.get(match[1]) : undefined;
    if (!binding || match?.[2] === undefined || !await this.current(binding)) throw new PluginNotActiveError(id, "disabled");
    return { generation: binding.generation, pluginId: match[2] };
  }

  async asset(id: string, path: string): Promise<string | undefined> {
    const { generation, pluginId } = await this.lookup(id);
    return generation.assets.get(pluginId)?.get(path)?.toString("base64");
  }

  async call(id: string, operation: string, input: unknown, signal: AbortSignal): Promise<unknown> {
    const { generation, pluginId } = await this.lookup(id);
    return generation.runtime.callOperation(pluginId, operation, input, signal);
  }

  async toggle(selection: WorkspaceSelection, token: string, id: string, enabled: boolean): Promise<void> {
    await this.serial(async () => {
      const binding = this.bindings.get(token);
      if (binding?.selection.projectId !== selection.projectId || binding.selection.workspaceId !== selection.workspaceId
        || binding.selection.sessionId !== selection.sessionId || !await this.current(binding)) throw new Error(INACTIVE);
      const entry = binding.generation.entries.find((p) => p.id === id);
      if ((workspacePolicy(binding.root).plugins?.[id]?.enabled !== false) !== entry?.enabled) throw new Error("Plugin selection changed. Reload this list.");
      setWorkspacePlugin(binding.root, id, enabled);
      for (const item of this.bindings.values()) {
        if (item.root === binding.root) await this.release(item);
      }
      this.ports.changed();
    });
  }

  retire(sessionId: string): void {
    void this.serial(async () => {
      for (const binding of this.bindings.values()) {
        if (binding.selection.sessionId === sessionId && !this.active(binding)) await this.release(binding);
      }
    }).catch((error: unknown) => { this.ports.runtime.logger.warn({ error }, "Could not retire the workspace plugin binding"); });
  }

  async reconcile(): Promise<void> {
    await this.serial(async () => {
      for (const binding of this.bindings.values()) {
        if (binding.instance === undefined || !await this.current(binding)) await this.release(binding);
      }
    });
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.serial(async () => {
      for (const binding of this.bindings.values()) await this.release(binding);
      await this.versions.dispose();
    });
  }

  private async release(binding: Binding): Promise<void> {
    this.bindings.delete(binding.token);
    if ([...this.bindings.values()].some((b) => b.generation === binding.generation)) return;
    await binding.generation.runtime.stop();
    for (const lease of binding.generation.leases) lease.release();
  }
}
