import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { installedRevision } from "./installedTree.js";
import { RevisionDirectories, type ModuleLease } from "./revisionDirectories.js";
import { piWebDataDir } from "../../../config.js";
import { createPluginScopedStorage } from "./pluginScopedStorage.js";
import { parsePluginOperations, requirePluginOperation, UnknownPluginOperationError, type PluginOperationMap } from "./pluginOperations.js";
import { parseAgentFactDeclarations, type AgentFactDeclarations } from "./agentSurfaceDeclarations.js";
import type {
  BackgroundWorkSession,
  JsonObject,
  JsonValue,
  PiWebServerPlugin,
  ProjectInput,
  ProviderRelocateContext,
  ProviderRemoveContext,
  ProviderRequestContext,
  ServerPluginActivation,
  ServerPluginActivationContext,
  PluginModelPort,
  ServerPluginHostPorts,
  ServerPluginOperation,
  ServerPluginExecFileRequest,
  ServerPluginExecFileResult,
  ServerPluginHealth,
  ServerPluginLogger,
  MachineRegistryContribution,
  ServerPluginReply,
  ServerPluginRequest,
  ServerPluginRouteContext,
  ServerPluginRouteContribution,
  WorkspaceProvider,
} from "../../../server-plugin-api.js";
import type { PiWebPluginScope } from "../../../shared/apiTypes.js";
import type { PluginModelGrant } from "../../../shared/pluginModelGrant.js";
import type { ServerPluginSafeStart } from "../../../serverPluginRecovery.js";
import type {
  PiWebPluginCatalog,
  PiWebPluginCatalogDiagnostic,
  PiWebPluginCatalogEntry,
  PiWebPluginCatalogSnapshot,
  PiWebPluginRuns,
} from "../piWebPluginCatalog.js";
import { createServerPluginExecFile, positiveInteger } from "./serverPluginExec.js";
import { PluginCallGate, PluginNotActiveError } from "./pluginCallGate.js";
import { reconcileStep, type ReconcileStep } from "./pluginReconcileStep.js";
import { ServerFactChannel, type ServerFactFeed } from "./serverFactChannel.js";
import { errorMessage, isRecord } from "../../../shared/unknownValues.js";

export type ServerPluginRuntimeState = "active" | "failed" | "incompatible" | "disabled";
export type ServerPluginLifecyclePhase = "import" | "activate" | "validate" | "start" | "health" | "stop";

export interface ServerPluginRuntimeRecord {
  pluginId: string;
  source: string;
  scope: PiWebPluginScope;
  /** Process address from the catalog declaration; absent means daemon. */
  runs?: PiWebPluginRuns;
  moduleRevision: string;
  browserRevision?: string;
  settingsRevision: string;
  machineSpecific: boolean;
  state: ServerPluginRuntimeState;
  name?: string;
  phase?: ServerPluginLifecyclePhase;
  message?: string;
}

export interface ServerPluginProviderContribution {
  pluginId: string;
  pluginName: string;
  packageRoot: string;
  source: string;
  scope: PiWebPluginScope;
  moduleRevision: string;
  provider: WorkspaceProvider;
}

export interface ServerPluginHealthInspection {
  pluginId: string;
  health: ServerPluginHealth;
  phase?: "health";
  error?: string;
}

export interface ServerPluginRuntimeLogger {
  debug(details: Record<string, unknown>, message: string): void;
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
  error(details: Record<string, unknown>, message: string): void;
}

export type ServerPluginModuleImporter = (moduleUrl: string, signal: AbortSignal) => Promise<unknown>;
export type ServerPluginExecFile = (request: ServerPluginExecFileRequest) => Promise<ServerPluginExecFileResult>;

export interface CreateServerPluginRuntimeOptions {
  catalog: Pick<PiWebPluginCatalog, "snapshot">;
  safeStart?: ServerPluginSafeStart;
  logger: ServerPluginRuntimeLogger;
  importer?: ServerPluginModuleImporter;
  execFile?: ServerPluginExecFile;
  lifecycleTimeoutMs?: number;
  /** Root for per-plugin durable storage; defaults to the host data directory. */
  storageBaseDir?: string;
  /** Host-provided ports handed to every activated plugin's context. */
  hostPorts?: ServerPluginHostPorts;
  /** The `models` port of a plugin the owner granted models; without it no plugin gets one. */
  modelPort?: (pluginId: string, grant: PluginModelGrant) => PluginModelPort;
  /** This process's server facts; without a feed, plugins see no `events` at all. */
  facts?: ServerFactFeed;
}

interface ActiveServerPlugin {
  entry: PiWebPluginCatalogEntry;
  plugin: PiWebServerPlugin;
  activation: ServerPluginActivation;
  gate: PluginCallGate;
  factChannel?: ServerFactChannel;
  operations?: PluginOperationMap;
  agentFacts?: AgentFactDeclarations;
  contribution?: ServerPluginProviderContribution;
  machineRegistry?: { pluginId: string; registry: MachineRegistryContribution };
}

function fromLease(entry: PiWebPluginCatalogEntry, lease: ModuleLease): PiWebPluginCatalogEntry {
  const module = requireServerModule(entry);
  return { ...entry, packageRoot: lease.root, serverModule: { ...module, filePath: join(lease.root, module.path) } };
}

const DEFAULT_LIFECYCLE_TIMEOUT_MS = 10_000;

/**
 * Resolves the desired catalog snapshot and activates its server entries. A later `reconcile`
 * reads the catalog again and turns plugins on or off live (B19 slice A); a new revision of a
 * running plugin with a startup-bound contribution still waits for a restart.
 */
export async function createServerPluginRuntime(
  options: CreateServerPluginRuntimeOptions,
): Promise<ServerPluginRuntime> {
  const desired = (): Promise<PiWebPluginCatalogSnapshot> => options.safeStart === "none"
    ? Promise.resolve({ plugins: [], diagnostics: [] })
    : options.catalog.snapshot(options.safeStart === "bundled-only" ? { scope: "bundled" } : undefined);
  return await ServerPluginRuntime.activate(await desired(), options, desired);
}

/** The text of a plugin a live reconcile could not turn on because core takes its face only at boot. */
const AWAITS_RESTART_MESSAGE = "turned on; takes effect after PI WEB restarts";

export class ServerPluginRuntime {
  private readonly recordsById = new Map<string, ServerPluginRuntimeRecord>();
  private readonly revisions = new RevisionDirectories();
  private readonly leases = new Map<string, ModuleLease>();
  private readonly restartOnly = new Set<string>();
  private readonly bootRoutes = new Map<string, string>();
  private activePlugins: ActiveServerPlugin[] = [];
  private stopped = false;
  private reconcileTail: Promise<unknown> = Promise.resolve();
  private desiredSnapshot: (() => Promise<PiWebPluginCatalogSnapshot>) | undefined;
  /** Every plugin's fact channel from its activation until it stops, so a listener registered in `activate` hears facts during `start`. */
  private readonly factChannels = new Set<ServerFactChannel>();
  private unsubscribeFacts: (() => void) | undefined;

  private constructor(
    private readonly safeStart: ServerPluginSafeStart | undefined,
    private readonly diagnostics: readonly PiWebPluginCatalogDiagnostic[],
    private readonly logger: ServerPluginRuntimeLogger,
    private readonly importer: ServerPluginModuleImporter,
    private readonly execFile: ServerPluginExecFile,
    private readonly lifecycleTimeoutMs: number,
    private readonly storageBaseDir: string,
    private readonly hostPorts: ServerPluginHostPorts | undefined,
    private readonly facts: ServerFactFeed | undefined,
    private readonly modelPort: CreateServerPluginRuntimeOptions["modelPort"],
  ) {}

  static async activate(
    snapshot: PiWebPluginCatalogSnapshot,
    options: Omit<CreateServerPluginRuntimeOptions, "catalog">,
    desiredSnapshot?: () => Promise<PiWebPluginCatalogSnapshot>,
  ): Promise<ServerPluginRuntime> {
    const runtime = new ServerPluginRuntime(
      options.safeStart,
      Object.freeze(snapshot.diagnostics.map((diagnostic) => Object.freeze({ ...diagnostic }))),
      options.logger,
      options.importer ?? importServerPluginModule,
      options.execFile ?? createServerPluginExecFile(),
      positiveInteger(options.lifecycleTimeoutMs, DEFAULT_LIFECYCLE_TIMEOUT_MS, "lifecycleTimeoutMs"),
      options.storageBaseDir ?? piWebDataDir(),
      options.hostPorts,
      options.facts,
      options.modelPort,
    );
    runtime.desiredSnapshot = desiredSnapshot;
    runtime.unsubscribeFacts = options.facts?.subscribe({
      fact: (fact) => { for (const channel of runtime.factChannels) channel.fact(fact); },
      link: (state) => { for (const channel of runtime.factChannels) channel.linkChanged(state); },
    });
    try {
      await runtime.start(snapshot.plugins);
      return runtime;
    } catch (error) {
      await runtime.stop();
      throw error;
    }
  }

  /** Ports are per plugin: the models port answers only for the models granted to that plugin. */
  private portsFor(entry: PiWebPluginCatalogEntry): { ports?: ServerPluginHostPorts } {
    const models = entry.models === undefined || this.modelPort === undefined ? undefined : this.modelPort(entry.id, entry.models);
    if (this.hostPorts === undefined && models === undefined) return {};
    return { ports: Object.freeze({ ...this.hostPorts, ...(models === undefined ? {} : { models }) }) };
  }

  safeStartLevel(): ServerPluginSafeStart | undefined {
    return this.safeStart;
  }

  catalogDiagnostics(): readonly PiWebPluginCatalogDiagnostic[] {
    return this.diagnostics;
  }

  healthRecords(): readonly ServerPluginRuntimeRecord[] {
    return Object.freeze([...this.recordsById.values()]
      .sort((left, right) => left.pluginId.localeCompare(right.pluginId))
      .map((record) => Object.freeze({ ...record })));
  }

  providerContributions(): readonly ServerPluginProviderContribution[] {
    return Object.freeze(this.activePlugins.flatMap((active) => active.contribution === undefined ? [] : [active.contribution]));
  }

  /**
   * The machine registry a machines plugin contributed. When no active
   * plugin owns machines the host answers undefined and its machine routes
   * degrade to an honestly local-only fleet.
   */
  machineRegistry(): { pluginId: string; registry: MachineRegistryContribution } | undefined {
    const found = this.activePlugins.find((active) => active.machineRegistry !== undefined);
    return found?.machineRegistry;
  }

  /** Every route contributed by active plugins, in activation order. */
  routeContributions(): readonly { pluginId: string; route: ServerPluginRouteContribution }[] {
    return Object.freeze(this.activePlugins.flatMap((active) => (active.activation.routes ?? []).map((route) => ({ pluginId: active.entry.id, route }))));
  }

  /**
   * Call one plugin's declared operation. A plugin that is not loaded and an
   * operation that was never declared both refuse loudly: answering emptily
   * would read as a successful call that did nothing.
   */
  async callOperation(pluginId: string, operation: string, input: unknown, signal: AbortSignal): Promise<JsonValue> {
    const active = this.activePlugins.find((candidate) => candidate.entry.id === pluginId);
    if (active === undefined) throw this.notRunning(pluginId) ?? new UnknownPluginOperationError(`No server plugin named ${pluginId} is active`);
    const handler = requirePluginOperation(active.operations, operation);
    return await active.gate.run(signal, async (gated) => await handler(input, { signal: gated }));
  }

  /**
   * The route a running plugin declares for this method and path, behind its gate; or why it
   * cannot answer. A handler mounted at boot asks on every request, because a plugin turned off
   * and on again is a new activation with new route objects.
   */
  liveRoute(pluginId: string, method: ServerPluginRouteContribution["method"], path: string): { route: ServerPluginRouteContribution; gate: PluginCallGate } | PluginNotActiveError | undefined {
    const active = this.activePlugins.find((candidate) => candidate.entry.id === pluginId);
    if (active === undefined) return this.notRunning(pluginId);
    const route = active.activation.routes?.find((candidate) => candidate.method === method && candidate.path === path);
    return route === undefined ? undefined : { route, gate: active.gate };
  }

  private notRunning(pluginId: string): PluginNotActiveError | undefined {
    const state = this.recordsById.get(pluginId)?.state;
    return state === undefined || state === "active" ? undefined : new PluginNotActiveError(pluginId, state);
  }

  /**
   * Read the catalog again and apply it live: plugins turned off stop, plugins turned on start
   * (`reconcileStep` decides each). Runs one at a time; a runtime built without a catalog, or one
   * already shut down, does nothing.
   */
  async reconcile(): Promise<void> {
    const run = this.reconcileTail.then(async () => {
      if (this.stopped || this.desiredSnapshot === undefined) return;
      await this.applySnapshot(await this.desiredSnapshot());
    });
    this.reconcileTail = run.catch(() => undefined);
    await run;
  }

  private async applySnapshot(snapshot: PiWebPluginCatalogSnapshot): Promise<void> {
    const desiredById = new Map(snapshot.plugins.filter((entry) => entry.serverModule !== undefined).map((entry) => [entry.id, entry]));
    const ids = [...new Set([...desiredById.keys(), ...this.activePlugins.map((active) => active.entry.id)])].sort((left, right) => left.localeCompare(right));
    for (const pluginId of ids) {
      if (this.stopped) return;
      const desired = desiredById.get(pluginId);
      const active = this.activePlugins.find((candidate) => candidate.entry.id === pluginId);
      if (this.restartOnly.has(pluginId)) continue;
      const previous = this.leases.get(pluginId);
      const replaceable = previous !== undefined && active !== undefined && desired !== undefined
        && (active.activation.routes?.length ?? 0) === 0 && active.contribution === undefined && active.machineRegistry === undefined
        && desired.scope === active.entry.scope && desired.source === active.entry.source
        && desired.runs === active.entry.runs && desired.settingsRevision === active.entry.settingsRevision;
      const dependenciesChanged = replaceable && desired.enabled && desired.serverModule?.revision === active.entry.serverModule?.revision
        && previous.revision !== await installedRevision(desired.packageRoot).catch(() => undefined);
      const step = reconcileStep({
        wanted: desired !== undefined && disabledReason(desired, this.safeStart) === undefined,
        active: active === undefined ? undefined : { hasFace: active.contribution !== undefined || active.machineRegistry !== undefined, revision: requireServerModule(active.entry).revision },
        desiredRevision: desired?.serverModule?.revision,
        replaceable, dependenciesChanged,
      });
      await this.reconcileExecutors[step](desired, active);
    }
  }

  private readonly reconcileExecutors: Readonly<Record<ReconcileStep, (desired: PiWebPluginCatalogEntry | undefined, active: ActiveServerPlugin | undefined) => Promise<void>>> = {
    keep: () => Promise.resolve(),
    "awaits-restart": () => Promise.resolve(),
    enable: async (desired) => { if (desired !== undefined) await this.startEntry(desired, "live"); },
    disable: async (desired, active) => {
      if (!active) return;
      await this.deactivate(active, desired);
      if (this.restartOnly.has(active.entry.id)) return;
      this.leases.get(active.entry.id)?.release();
      this.leases.delete(active.entry.id);
    },
    replace: async (desired, active) => {
      if (desired && active) await this.replace(desired, active);
    },
  };

  /** Check the candidate before closing the old gate. Providers and static
   * routes are never rebound by a package change. */
  private async replace(desired: PiWebPluginCatalogEntry, active: ActiveServerPlugin): Promise<void> {
    const pluginId = desired.id;
    const module = requireServerModule(desired);
    const previous = this.leases.get(pluginId);
    let candidate: ModuleLease | undefined;
    try {
      candidate = await this.revisions.acquire(desired.packageRoot, module.revision);
      const next = fromLease(desired, candidate);
      const loaded = await runBounded(pluginId, "import", this.lifecycleTimeoutMs, (signal) => this.importer(serverModuleUrl(next), signal));
      parsePluginExport(loaded);
      if (this.stopped) return;
      await this.deactivate(active, desired);
      if (this.recordsById.get(pluginId)?.state === "failed") return;
      await this.activateEntry(next, "replace");
      if (this.restartOnly.has(pluginId)) {
        this.leases.set(pluginId, candidate);
        candidate = undefined;
        previous?.release();
        return;
      }
      if (this.recordsById.get(pluginId)?.state !== "active") {
        await this.activateEntry(active.entry, "live");
        return;
      }
      this.leases.set(pluginId, candidate);
      candidate = undefined;
      previous?.release();
    } catch (error) {
      this.logger.warn({ pluginId, err: error }, "Server plugin revision was not activated");
    } finally {
      candidate?.release();
    }
  }

  /**
   * Turn one running plugin off: its gate refuses new calls and aborts the running ones, which get
   * up to the lifecycle timeout to settle; then `stop` runs once, bounded; then it leaves the
   * active list. A stop that throws or times out leaves the plugin `failed` in phase `stop`.
   */
  private async deactivate(active: ActiveServerPlugin, desired: PiWebPluginCatalogEntry | undefined): Promise<void> {
    const pluginId = active.entry.id;
    const [drained, facts] = await Promise.all([active.gate.close(this.lifecycleTimeoutMs), this.closeFactChannel(active.factChannel)]);
    if ((drained === "timed-out" || facts === "timed-out") && this.leases.has(pluginId)) {
      this.restartOnly.add(pluginId);
      this.recordsById.set(pluginId, recordFor(active.entry, {
        state: "failed", name: active.plugin.name, phase: "stop", message: "Plugin calls did not settle. Restart before replacing this plugin.",
      }));
      return;
    }
    if (drained === "timed-out") this.logger.warn({ pluginId }, "server plugin calls did not settle before stop");
    const stop = active.activation.stop?.bind(active.activation);
    let stopError: unknown;
    if (stop !== undefined) {
      try {
        await runBounded(pluginId, "stop", this.lifecycleTimeoutMs, (signal) => stop(signal));
      } catch (error) {
        stopError = error;
      }
    }
    this.activePlugins = this.activePlugins.filter((candidate) => candidate !== active);
    const entry = desired ?? active.entry;
    if (stopError === undefined) {
      this.recordsById.set(pluginId, recordFor(entry, { state: "disabled", name: active.plugin.name, message: disabledReason(entry, this.safeStart) ?? "no server module in the current plugin catalog" }));
      this.logger.info({ pluginId }, "server plugin turned off");
      return;
    }
    this.restartOnly.add(pluginId);
    this.recordsById.set(pluginId, recordFor(entry, { state: "failed", name: active.plugin.name, phase: "stop", message: errorMessage(stopError) }));
    this.logger.error({ err: stopError, pluginId, phase: "stop" }, "server plugin stop failed");
  }

  /**
   * The runs every running plugin says this session still has going (B20), added together. The
   * plugins are asked one after another, each answer through the plugin's gate and the lifecycle bound. One that fails, or is not a count,
   * fails the sum: the caller keeps the count it last knew rather than one missing a plugin's share.
   * A failure is logged once per plugin and message, since the heartbeat asks again and again.
   */
  async backgroundWork(session: BackgroundWorkSession): Promise<number> {
    let total = 0;
    for (const active of this.activePlugins) {
      const ask = active.activation.backgroundWork?.bind(active.activation);
      if (ask === undefined) continue;
      try {
        const answer = await active.gate.run(new AbortController().signal, (gated) => runBounded(active.entry.id, "background work", this.lifecycleTimeoutMs, (bounded) => ask(session, AbortSignal.any([gated, bounded]))));
        total += runningCount(answer);
        this.backgroundWorkFailures.delete(active.entry.id);
      } catch (error) {
        const message = errorMessage(error);
        if (this.backgroundWorkFailures.get(active.entry.id) !== message) this.logger.warn({ err: error, pluginId: active.entry.id }, "server plugin background work count failed");
        this.backgroundWorkFailures.set(active.entry.id, message);
        throw error;
      }
    }
    return total;
  }

  private readonly backgroundWorkFailures = new Map<string, string>();

  /** What every active plugin says about the agent-side facts it fronts. */
  declaredAgentFacts(): AgentFactDeclarations {
    return {
      surfaces: this.activePlugins.flatMap((active) => active.agentFacts?.surfaces ?? []),
      injectedTurns: this.activePlugins.flatMap((active) => active.agentFacts?.injectedTurns ?? []),
      workPaths: this.activePlugins.flatMap((active) => active.agentFacts?.workPaths ?? []),
    };
  }

  async inspectHealth(): Promise<readonly ServerPluginHealthInspection[]> {
    const inspections: ServerPluginHealthInspection[] = [];
    for (const active of this.activePlugins) {
      const callback = active.activation.health?.bind(active.activation);
      if (callback === undefined) {
        inspections.push(Object.freeze({ pluginId: active.entry.id, health: Object.freeze({ status: "healthy" }) }));
        continue;
      }
      try {
        const result = await runBounded(
          active.entry.id,
          "health",
          this.lifecycleTimeoutMs,
          (signal) => callback(signal),
        );
        inspections.push(Object.freeze({ pluginId: active.entry.id, health: parseHealth(result) }));
      } catch (error) {
        const message = errorMessage(error);
        inspections.push(Object.freeze({
          pluginId: active.entry.id,
          health: Object.freeze({ status: "unhealthy", message }),
          phase: "health",
          error: message,
        }));
        this.logger.warn({ err: error, pluginId: active.entry.id, phase: "health" }, "server plugin health check failed");
      }
    }
    return Object.freeze(inspections);
  }

  /**
   * Stops every successfully published plugin in reverse activation order. A reconcile already
   * running finishes first, so a plugin it was turning off is not stopped twice and one it was
   * turning on is stopped too.
   */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    await this.reconcileTail;
    this.unsubscribeFacts?.();
    const activePlugins = [...this.activePlugins].reverse();
    this.activePlugins = [];
    for (const active of activePlugins) {
      await Promise.all([active.gate.close(this.lifecycleTimeoutMs), this.closeFactChannel(active.factChannel)]);
      const stop = active.activation.stop?.bind(active.activation);
      if (stop === undefined) continue;
      try {
        await runBounded(
          active.entry.id,
          "stop",
          this.lifecycleTimeoutMs,
          (signal) => stop(signal),
        );
      } catch (error) {
        this.recordsById.set(active.entry.id, recordFor(active.entry, {
          state: "failed",
          name: active.plugin.name,
          phase: "stop",
          message: errorMessage(error),
        }));
        this.logger.error({ err: error, pluginId: active.entry.id, phase: "stop" }, "server plugin stop failed");
      }
    }
    this.leases.clear();
    await this.revisions.dispose();
  }

  private async start(entries: readonly PiWebPluginCatalogEntry[]): Promise<void> {
    const serverEntries = entries
      .filter((entry) => entry.serverModule !== undefined)
      .sort((left, right) => left.id.localeCompare(right.id));
    for (const entry of serverEntries) await this.startEntry(entry, "boot");
  }

  private async startEntry(entry: PiWebPluginCatalogEntry, when: "boot" | "live"): Promise<void> {
    if (disabledReason(entry, this.safeStart) !== undefined || entry.scope === "bundled" || entry.scope === "project"
      || !this.desiredSnapshot || this.importer !== importServerPluginModule) {
      await this.activateEntry(entry, when);
      return;
    }
    let lease: ModuleLease;
    try {
      lease = await this.revisions.acquire(entry.packageRoot, requireServerModule(entry).revision);
    } catch (error) {
      this.logger.warn({ pluginId: entry.id, err: error }, "Cannot stage plugin for live replacement");
      if (when === "boot") {
        await this.activateEntry(entry);
        return;
      }
      this.recordsById.set(entry.id, recordFor(entry, { state: "disabled", message: AWAITS_RESTART_MESSAGE }));
      return;
    }
    await this.activateEntry(fromLease(entry, lease), when);
    if (this.recordsById.get(entry.id)?.state === "active" || this.restartOnly.has(entry.id)) this.leases.set(entry.id, lease);
    else lease.release();
  }

  private async activateEntry(entry: PiWebPluginCatalogEntry, when: "boot" | "live" | "replace" = "boot"): Promise<void> {
    const disabledMessage = disabledReason(entry, this.safeStart);
    if (disabledMessage !== undefined) {
      this.recordsById.set(entry.id, recordFor(entry, { state: "disabled", message: disabledMessage }));
      this.logger.info({ pluginId: entry.id, reason: disabledMessage }, "server plugin skipped");
      return;
    }

    let phase: ServerPluginLifecyclePhase = "validate";
    let plugin: PiWebServerPlugin | undefined;
    let activation: ServerPluginActivation | undefined;
    const factChannel = this.openFactChannel(entry.id);
    try {
      const settings = cloneJsonObject(entry.settings, `settings for server plugin ${entry.id}`);
      const serverSettings = cloneJsonObject(entry.serverSettings ?? {}, `serverSettings for server plugin ${entry.id}`);
      phase = "import";
      const moduleUrl = serverModuleUrl(entry);
      const imported = await runBounded(entry.id, phase, this.lifecycleTimeoutMs, (signal) => this.importer(moduleUrl, signal));
      phase = "validate";
      const loadedPlugin = parsePluginExport(imported);
      plugin = loadedPlugin;
      phase = "activate";
      const scopedLogger = createScopedLogger(entry.id, this.logger);
      const activationValue = await runBounded(entry.id, phase, this.lifecycleTimeoutMs, (signal) => loadedPlugin.activate(Object.freeze({
        apiVersion: 1,
        pluginId: entry.id,
        packageRoot: entry.packageRoot,
        logger: scopedLogger,
        settings,
        serverSettings,
        storage: createPluginScopedStorage(this.storageBaseDir, entry.id),
        execFile: this.execFile,
        ...this.portsFor(entry),
        ...(factChannel === undefined ? {} : { events: factChannel.events }),
        signal,
      })));
      phase = "validate";
      const loadedActivation = parseActivation(activationValue);
      if ((entry.scope === "project" || when === "replace") && (loadedActivation.workspaceProvider || loadedActivation.machineRegistry || (loadedActivation.routes?.length ?? 0) > 0)) {
        await this.rollbackStart(entry.id, loadedActivation);
        throw new IncompatibleServerPluginError("Machine providers, registries and HTTP routes require a global installation and restart.");
      }
      for (const unknownKey of unknownActivationKeys(activationValue)) {
        this.logger.warn({ pluginId: entry.id, key: unknownKey }, "server plugin activation carries an unknown field; the running host does not implement it");
      }
      const operations = parsePluginOperations(loadedActivation.operations);
      const agentFacts = parseAgentFactDeclarations(loadedActivation.agentFacts);
      activation = loadedActivation;
      phase = "start";
      const start = loadedActivation.start?.bind(loadedActivation);
      if (start !== undefined) {
        await runBounded(entry.id, phase, this.lifecycleTimeoutMs, (signal) => start(signal));
      }

      const hasRoutes = (loadedActivation.routes?.length ?? 0) > 0;
      if (when === "boot" && hasRoutes) this.bootRoutes.set(entry.id, requireServerModule(entry).revision);
      if (when === "live" && (loadedActivation.workspaceProvider !== undefined || loadedActivation.machineRegistry !== undefined
        || (hasRoutes && this.bootRoutes.get(entry.id) !== requireServerModule(entry).revision))) {
        await this.closeFactChannel(factChannel);
        const rollbackError = await this.rollbackStart(entry.id, loadedActivation);
        this.recordsById.set(entry.id, recordFor(entry, { state: "disabled", name: loadedPlugin.name, message: AWAITS_RESTART_MESSAGE }));
        this.logger.info({ pluginId: entry.id, ...(rollbackError === undefined ? {} : { rollbackError }) }, "server plugin hands core a face; it starts at the next restart");
        return;
      }
      const contribution = loadedActivation.workspaceProvider === undefined
        ? undefined
        : Object.freeze({
            pluginId: entry.id,
            pluginName: loadedPlugin.name,
            packageRoot: entry.packageRoot,
            source: entry.source,
            scope: entry.scope,
            moduleRevision: requireServerModule(entry).revision,
            provider: loadedActivation.workspaceProvider,
          });
      if (loadedActivation.machineRegistry !== undefined) {
        const priorRegistry = this.activePlugins.find((active) => active.machineRegistry !== undefined)?.machineRegistry;
        if (priorRegistry !== undefined) {
          this.logger.warn({ first: priorRegistry.pluginId, second: entry.id }, "second server plugin contributed a machine registry; the first contributor owns the registry face");
        }
      }
      this.activePlugins.push(Object.freeze({
        entry,
        plugin: loadedPlugin,
        activation: loadedActivation,
        gate: new PluginCallGate(entry.id),
        ...(factChannel === undefined ? {} : { factChannel }),
        ...(operations === undefined ? {} : { operations }),
        ...(agentFacts === undefined ? {} : { agentFacts }),
        ...(contribution === undefined ? {} : { contribution }),
        ...(loadedActivation.machineRegistry === undefined ? {} : { machineRegistry: { pluginId: entry.id, registry: loadedActivation.machineRegistry } }),
      }));
      this.recordsById.set(entry.id, recordFor(entry, { state: "active", name: loadedPlugin.name }));
      this.logger.info({ pluginId: entry.id, pluginName: loadedPlugin.name }, "server plugin activated");
    } catch (error) {
      await this.closeFactChannel(factChannel);
      const rollbackError = phase === "start" && activation?.stop !== undefined
        ? await this.rollbackStart(entry.id, activation)
        : undefined;
      const message = rollbackError === undefined
        ? errorMessage(error)
        : `${errorMessage(error)}; startup rollback failed: ${errorMessage(rollbackError)}`;
      const state: ServerPluginRuntimeState = error instanceof IncompatibleServerPluginError ? "incompatible" : "failed";
      this.recordsById.set(entry.id, recordFor(entry, {
        state,
        ...(plugin === undefined ? {} : { name: plugin.name }),
        phase,
        message,
      }));
      const details = { err: error, pluginId: entry.id, phase, ...(rollbackError === undefined ? {} : { rollbackError }) };
      if (state === "incompatible") {
        this.logger.warn(details, "server plugin is incompatible");
      } else {
        this.logger.error(details, "server plugin activation failed");
      }
    }
  }

  private openFactChannel(pluginId: string): ServerFactChannel | undefined {
    if (this.facts === undefined) return undefined;
    const channel = new ServerFactChannel(pluginId, this.facts.linked(), this.lifecycleTimeoutMs, this.logger);
    this.factChannels.add(channel);
    return channel;
  }

  private async closeFactChannel(channel: ServerFactChannel | undefined) {
    if (channel === undefined) return;
    this.factChannels.delete(channel);
    return await channel.close();
  }

  private async rollbackStart(pluginId: string, activation: ServerPluginActivation): Promise<unknown> {
    const stop = activation.stop?.bind(activation);
    if (stop === undefined) return undefined;
    try {
      await runBounded(pluginId, "stop", this.lifecycleTimeoutMs, (signal) => stop(signal));
      return undefined;
    } catch (error) {
      this.restartOnly.add(pluginId);
      return error;
    }
  }
}

function runningCount(answer: unknown): number {
  const running: unknown = isRecord(answer) ? answer["running"] : undefined;
  if (typeof running !== "number" || !Number.isInteger(running) || running < 0) throw new IncompatibleServerPluginError("Server plugin backgroundWork must answer { running: a whole number }");
  return running;
}

function disabledReason(entry: PiWebPluginCatalogEntry, safeStart: ServerPluginSafeStart | undefined): string | undefined {
  if (!entry.enabled) return "disabled in PI WEB config";
  if (safeStart === "none") return "disabled by no-server-plugin safe start";
  if (safeStart === "bundled-only" && entry.scope !== "bundled") return "disabled by bundled-only safe start";
  return undefined;
}

function recordFor(
  entry: PiWebPluginCatalogEntry,
  status: Pick<ServerPluginRuntimeRecord, "state"> & Partial<Pick<ServerPluginRuntimeRecord, "name" | "phase" | "message">>,
): ServerPluginRuntimeRecord {
  return Object.freeze({
    pluginId: entry.id,
    source: entry.source,
    scope: entry.scope,
    ...(entry.runs === undefined ? {} : { runs: entry.runs }),
    moduleRevision: requireServerModule(entry).revision,
    ...(entry.browserModule === undefined ? {} : { browserRevision: entry.browserModule.revision }),
    settingsRevision: entry.settingsRevision,
    machineSpecific: entry.machineSpecific,
    state: status.state,
    ...(status.name === undefined ? {} : { name: status.name }),
    ...(status.phase === undefined ? {} : { phase: status.phase }),
    ...(status.message === undefined ? {} : { message: status.message }),
  });
}

function requireServerModule(entry: PiWebPluginCatalogEntry): NonNullable<PiWebPluginCatalogEntry["serverModule"]> {
  const serverModule = entry.serverModule;
  if (serverModule === undefined) throw new Error(`PI WEB plugin has no server module: ${entry.id}`);
  return serverModule;
}

function serverModuleUrl(entry: PiWebPluginCatalogEntry): string {
  const serverModule = requireServerModule(entry);
  const url = pathToFileURL(serverModule.filePath);
  url.searchParams.set("piWebRevision", serverModule.revision);
  return url.href;
}

async function importServerPluginModule(moduleUrl: string): Promise<unknown> {
  const imported: unknown = await import(moduleUrl);
  return imported;
}

function parsePluginExport(imported: unknown): PiWebServerPlugin {
  if (!isRecord(imported)) throw new IncompatibleServerPluginError("Server plugin module must export a default plugin object");
  const plugin = imported["default"];
  if (!isRecord(plugin)) throw new IncompatibleServerPluginError("Server plugin module must export a default plugin object");
  const candidate = {
    apiVersion: plugin["apiVersion"],
    name: plugin["name"],
    activate: plugin["activate"],
  };
  if (candidate.apiVersion !== 1) {
    throw new IncompatibleServerPluginError(`Unsupported server plugin API version: ${formatUnknown(candidate.apiVersion)}`);
  }
  if (typeof candidate.name !== "string" || candidate.name === "") {
    throw new IncompatibleServerPluginError("Server plugin name must be a non-empty string");
  }
  if (typeof candidate.activate !== "function" || !isPiWebServerPlugin(candidate)) {
    throw new IncompatibleServerPluginError("Server plugin activate must be a function");
  }
  const activate = candidate.activate.bind(plugin);
  return Object.freeze({ apiVersion: 1, name: candidate.name, activate: (context: ServerPluginActivationContext) => activate(context) });
}

function isPiWebServerPlugin(value: unknown): value is PiWebServerPlugin {
  return isRecord(value)
    && value["apiVersion"] === 1
    && typeof value["name"] === "string"
    && value["name"] !== ""
    && typeof value["activate"] === "function";
}

function parseActivation(value: unknown): ServerPluginActivation {
  if (!isRecord(value)) throw new IncompatibleServerPluginError("Server plugin activation must be an object");
  if (value["workspaceProviders"] !== undefined) {
    throw new IncompatibleServerPluginError("Server plugins may contribute only one workspaceProvider");
  }
  const workspaceProviderValue = value["workspaceProvider"];
  const machineRegistryValue = value["machineRegistry"];
  parsePluginOperations(value["operations"]);
  const operations = isOperationRecord(value["operations"]) ? value["operations"] : undefined;
  const routes = parseRouteContributions(value["routes"]);
  const candidate = {
    workspaceProvider: workspaceProviderValue === undefined ? undefined : snapshotWorkspaceProvider(workspaceProviderValue),
    machineRegistry: machineRegistryValue === undefined ? undefined : requireMachineRegistry(machineRegistryValue),
    agentFacts: value["agentFacts"],
    start: value["start"],
    stop: value["stop"],
    health: value["health"],
    backgroundWork: value["backgroundWork"],
  };
  for (const callback of ["start", "stop", "health", "backgroundWork"] as const) {
    const callbackValue = candidate[callback];
    if (callbackValue !== undefined && typeof callbackValue !== "function") {
      throw new IncompatibleServerPluginError(`Server plugin ${callback} must be a function`);
    }
  }
  if (!isServerPluginActivation(candidate)) throw new IncompatibleServerPluginError("Server plugin activation is invalid");
  const start = candidate.start?.bind(value);
  const stop = candidate.stop?.bind(value);
  const health = candidate.health?.bind(value);
  const backgroundWork = candidate.backgroundWork?.bind(value);
  return Object.freeze({
    ...(candidate.workspaceProvider === undefined ? {} : { workspaceProvider: candidate.workspaceProvider }),
    ...(candidate.machineRegistry === undefined ? {} : { machineRegistry: candidate.machineRegistry }),
    ...(isRecord(value["agentFacts"]) ? { agentFacts: value["agentFacts"] } : {}),
    ...(operations === undefined ? {} : { operations }),
    ...(routes === undefined ? {} : { routes }),
    ...(start === undefined ? {} : { start: (signal: AbortSignal) => start(signal) }),
    ...(stop === undefined ? {} : { stop: (signal: AbortSignal) => stop(signal) }),
    ...(health === undefined ? {} : { health: (signal: AbortSignal) => health(signal) }),
    ...(backgroundWork === undefined ? {} : { backgroundWork: (session: BackgroundWorkSession, signal: AbortSignal) => backgroundWork(session, signal) }),
  });
}

const ROUTE_METHODS = new Set<string>(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/**
 * Routes are frozen behind their declared shape, the same law as provider
 * snapshots: a plugin cannot grow new surface after validation, and an
 * invalid declaration fails activation loudly instead of serving an
 * unvalidated handler.
 */
function parseRouteContributions(value: unknown): readonly ServerPluginRouteContribution[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new IncompatibleServerPluginError("Server plugin routes must be an array");
  return Object.freeze(value.map((entryValue): ServerPluginRouteContribution => {
    if (!isRouteContribution(entryValue)) throw new IncompatibleServerPluginError("Server plugin route must declare method, path, and handle");
    const handle = entryValue.handle.bind(entryValue);
    return Object.freeze({
      method: entryValue.method,
      path: entryValue.path,
      handle: (request: ServerPluginRequest, reply: ServerPluginReply, context: ServerPluginRouteContext) => handle(request, reply, context),
    });
  }));
}

function isRouteContribution(value: unknown): value is ServerPluginRouteContribution {
  if (!isRecord(value)) return false;
  const method = value["method"];
  const path = value["path"];
  return typeof method === "string"
    && ROUTE_METHODS.has(method)
    && typeof path === "string"
    && path !== ""
    && path.startsWith("/")
    && typeof value["handle"] === "function";
}

function isOperationRecord(value: unknown): value is Readonly<Record<string, ServerPluginOperation>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const KNOWN_ACTIVATION_KEYS = new Set<string>(["workspaceProvider", "machineRegistry", "operations", "routes", "agentFacts", "start", "stop", "health", "backgroundWork"]);

/** An old host reading a newer plugin's activation must not drop fields silently. */
function unknownActivationKeys(value: unknown): readonly string[] {
  if (!isRecord(value)) return [];
  return Object.keys(value).filter((key) => !KNOWN_ACTIVATION_KEYS.has(key));
}

function isServerPluginActivation(value: unknown): value is ServerPluginActivation {
  if (!isRecord(value)) return false;
  const workspaceProvider = value["workspaceProvider"];
  const start = value["start"];
  const stop = value["stop"];
  const health = value["health"];
  const backgroundWork = value["backgroundWork"];
  return (workspaceProvider === undefined || isWorkspaceProvider(workspaceProvider))
    && (start === undefined || typeof start === "function")
    && (stop === undefined || typeof stop === "function")
    && (health === undefined || typeof health === "function")
    && (backgroundWork === undefined || typeof backgroundWork === "function");
}

function snapshotWorkspaceProvider(value: unknown): WorkspaceProvider {
  if (!isRecord(value)) throw new IncompatibleServerPluginError("Server plugin workspaceProvider is invalid");
  const candidate = {
    fallback: value["fallback"],
    probe: value["probe"],
    list: value["list"],
    request: value["request"],
    prepareRemove: value["prepareRemove"],
    relocate: value["relocate"],
  };
  if (!isWorkspaceProvider(candidate)) throw new IncompatibleServerPluginError("Server plugin workspaceProvider is invalid");
  const probe = candidate.probe.bind(value);
  const list = candidate.list.bind(value);
  const request = candidate.request?.bind(value);
  const prepareRemove = candidate.prepareRemove?.bind(value);
  const relocate = candidate.relocate?.bind(value);
  return Object.freeze({
    ...(candidate.fallback === undefined ? {} : { fallback: candidate.fallback }),
    probe: (project: ProjectInput, signal: AbortSignal) => probe(project, signal),
    list: (project: ProjectInput, signal: AbortSignal) => list(project, signal),
    ...(request === undefined ? {} : { request: (context: ProviderRequestContext) => request(context) }),
    ...(prepareRemove === undefined ? {} : { prepareRemove: (context: ProviderRemoveContext) => prepareRemove(context) }),
    ...(relocate === undefined ? {} : { relocate: (context: ProviderRelocateContext) => relocate(context) }),
  });
}

function requireMachineRegistry(value: unknown): MachineRegistryContribution {
  if (!isMachineRegistry(value)) throw new IncompatibleServerPluginError("Server plugin machineRegistry must carry all nine registry methods");
  return {
    list: () => value.list(),
    get: (id) => value.get(id),
    localMachine: () => value.localMachine(),
    add: (input) => value.add(input),
    update: (id, input) => value.update(id, input),
    remove: (id) => value.remove(id),
    health: (id) => value.health(id),
    runtime: (id, refresh) => value.runtime(id, refresh),
    remoteClient: (id) => value.remoteClient(id),
  };
}

/** Invoke one validated registry method; the guard above checked its presence. */
function isMachineRegistry(value: unknown): value is MachineRegistryContribution {
  if (!isRecord(value)) return false;
  const methods = ["list", "get", "localMachine", "add", "update", "remove", "health", "runtime", "remoteClient"] as const;
  return methods.every((method) => typeof value[method] === "function");
}

function isWorkspaceProvider(value: unknown): value is WorkspaceProvider {
  if (!isRecord(value)) return false;
  const fallback = value["fallback"];
  const probe = value["probe"];
  const list = value["list"];
  const request = value["request"];
  const prepareRemove = value["prepareRemove"];
  const relocate = value["relocate"];
  return (fallback === undefined || typeof fallback === "boolean")
    && typeof probe === "function"
    && typeof list === "function"
    && (request === undefined || typeof request === "function")
    && (prepareRemove === undefined || typeof prepareRemove === "function")
    && (relocate === undefined || typeof relocate === "function");
}

function parseHealth(value: unknown): ServerPluginHealth {
  if (!isRecord(value)) throw new IncompatibleServerPluginError("Server plugin health must be an object");
  const status = value["status"];
  const message = value["message"];
  const details = value["details"];
  if (status !== "healthy" && status !== "degraded" && status !== "unhealthy") {
    throw new IncompatibleServerPluginError("Server plugin health status is invalid");
  }
  if (message !== undefined && typeof message !== "string") {
    throw new IncompatibleServerPluginError("Server plugin health message must be a string");
  }
  const clonedDetails = details === undefined ? undefined : cloneJsonObject(details, "server plugin health details");
  return Object.freeze({
    status,
    ...(message === undefined ? {} : { message }),
    ...(clonedDetails === undefined ? {} : { details: clonedDetails }),
  });
}

function createScopedLogger(pluginId: string, logger: ServerPluginRuntimeLogger): ServerPluginLogger {
  return Object.freeze({
    debug(message: string, details?: JsonObject): void {
      logger.debug({ pluginId, ...(details ?? {}) }, message);
    },
    info(message: string, details?: JsonObject): void {
      logger.info({ pluginId, ...(details ?? {}) }, message);
    },
    warn(message: string, details?: JsonObject): void {
      logger.warn({ pluginId, ...(details ?? {}) }, message);
    },
    error(message: string, details?: JsonObject): void {
      logger.error({ pluginId, ...(details ?? {}) }, message);
    },
  });
}

async function runBounded<T>(
  pluginId: string,
  phase: ServerPluginLifecyclePhase | "background work",
  timeoutMs: number,
  operation: (signal: AbortSignal) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeoutError = new ServerPluginTimeoutError(`Server plugin ${pluginId} ${phase} timed out after ${String(timeoutMs)}ms`);
  const timeout = setTimeout(() => { controller.abort(timeoutError); }, timeoutMs);
  timeout.unref();
  const deadline = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener("abort", () => { reject(abortError(controller.signal)); }, { once: true });
  });
  const result = Promise.resolve().then(() => operation(controller.signal));
  try {
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timeout);
    if (!controller.signal.aborted) controller.abort(new DOMException("Server plugin operation completed", "AbortError"));
  }
}

function cloneJsonObject(value: unknown, label: string): JsonObject {
  if (!isRecord(value)) throw new IncompatibleServerPluginError(`${label} must be a JSON object`);
  return cloneJsonRecord(value, new Set<object>(), label);
}

function cloneJsonRecord(value: Record<string, unknown>, ancestors: Set<object>, label: string): JsonObject {
  if (ancestors.has(value)) throw new IncompatibleServerPluginError(`${label} must not contain cycles`);
  ancestors.add(value);
  const output: Record<string, JsonValue> = {};
  for (const [key, child] of Object.entries(value)) output[key] = cloneJsonValue(child, ancestors, label);
  ancestors.delete(value);
  return Object.freeze(output);
}

function cloneJsonValue(value: unknown, ancestors: Set<object>, label: string): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new IncompatibleServerPluginError(`${label} must contain only finite JSON numbers`);
    return value;
  }
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new IncompatibleServerPluginError(`${label} must not contain cycles`);
    ancestors.add(value);
    const output = value.map((child) => cloneJsonValue(child, ancestors, label));
    ancestors.delete(value);
    return Object.freeze(output);
  }
  if (isRecord(value)) return cloneJsonRecord(value, ancestors, label);
  throw new IncompatibleServerPluginError(`${label} must contain only JSON values`);
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error("Server plugin operation aborted", { cause: reason });
}

class IncompatibleServerPluginError extends Error {
  override name = "IncompatibleServerPluginError";
}

class ServerPluginTimeoutError extends Error {
  override name = "TimeoutError";
}

function formatUnknown(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}
