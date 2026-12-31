import { PI_WEB_CAPABILITIES, supportsPiWebCapability } from "../../../shared/capabilities";
import { machineScopedPluginId } from "../../../shared/machinePluginIds";
import { canonicalJson } from "../../../shared/unknownValues";
import type { FleetOpenResult } from "../../../shared/pluginApiTypes";
import { configApi, fleetApi, type Machine } from "../api";
import type { AppState } from "../appState";
import { request } from "../api/http";
import { selectedMachineId } from "../controllers/types";
import { LOCAL_MACHINE_ID } from "../machineKeys";
import { describeError } from "../notice";
import { storedDeviceId } from "../operationLog";
import type { ClientPorts, ClientRuntime } from "../runtime/clientRuntime";
import { sessionWorkSettled } from "../sessionWorkSettled";
import { Appearance } from "./appearance";
import { DialogQueue } from "./dialogQueue";
import { loadExternalPlugins, moduleNamed, type ExternalPluginLoadResult } from "./external";
import { PluginFleetHost, type FleetMachineManagement } from "./pluginFleetHost";
import { createPluginHostUi, type PluginDialogHost } from "./pluginHostUi";
import { createPluginLoadRetry } from "./pluginLoadRetry";
import { PluginRegistry } from "./registry";
import { WorkspacePlugins } from "./workspacePlugins";
import { runAskedBy, runStartTranscript } from "./runAskedBy";
import { sessionSelectionFacts } from "./sessionSelectionFacts";
import type { PiWebPlugin, PluginContributionKind, PluginSettings, QualifiedContributionId } from "./types";

/**
 * What the plugins' host asks of the frontend it serves. Every member is optional: a frontend
 * answers what it has, and plugins are told the rest is unsupported or simply see nothing happen.
 */
export interface PluginHostPorts {
  /** A registration pass ended: plugins may have come or gone, and those running may have new settings. */
  pluginsChanged?(): void;
  /** A plugin's load failure was recorded or cleared. */
  failuresChanged?(): void;
  /** Where plugin dialogs are drawn. Without it `ui.showDialog` and `ui.confirm` throw: a question nobody was shown has no answer. */
  dialogs?: PluginDialogHost;
  /** The frontend's own actions, registered first as the plugin `core`. Omitted, there is no `core` plugin: the action list holds what plugins contribute, and a reserved action runs only when a plugin brings it. */
  corePlugin?: PiWebPlugin;
  openPage?(pageId: QualifiedContributionId): void;
  /** Whether this frontend brings contributions of a kind to the reader (`PluginActivationContext.presents`). Unanswered, none is presented: there is no frontend. */
  presents?(kind: PluginContributionKind): boolean;
  /** How this frontend opens a session a plugin named; without it the client opens it and nothing is presented. */
  openSession?(target: { readonly machineId: string; readonly sessionId: string }, signal: AbortSignal): Promise<FleetOpenResult>;
  /** The frontend's machine dialogs (add, rename, remove); a plugin asking for a missing one is answered `unsupported`. Opening a machine's own PI WEB and checking a machine again need no frontend and are done by the host unless answered here. */
  management?: Partial<FleetMachineManagement>;
  readPiWebStatus?(machineId: string, options?: { readonly fresh?: boolean }): Promise<unknown>;
  /** A plugin started this machine's update. */
  updateStarted?(machineId: string): void;
  /** Read this PI WEB's config again and hand its theme to `appearance.configRead`: a write of the shared theme failed. */
  rereadConfig?(): Promise<void>;
}

/**
 * The plugins of one page, apart from any interface: the registry they activate in, what they read
 * of the fleet and hear of sessions, the queue their dialogs take turns in, and the loading of each
 * machine's browser halves with its failures and retries.
 *
 * It serves one client and one frontend. The frontend decides where contributions are drawn and
 * answers `PluginHostPorts`; the client's announcements reach the plugins through `pluginClientPorts`.
 */
export class PluginHost {
  private readonly lifetime = new AbortController();
  /** What browser plugins read of the fleet, and the facts they hear (issue #57). Built before the registry, which opens one per plugin as it registers. */
  readonly fleet: PluginFleetHost;
  readonly registry: PluginRegistry;
  private readonly workspacePlugins: WorkspacePlugins;
  /** The look of the page: the reader's choice of theme, painted under every frontend. The frontend starts it and hands it what it reads of this PI WEB's config. */
  readonly appearance: Appearance;
  /** The frontend's machine dialogs as far as it has them, with what the host does for every frontend. */
  readonly management: Partial<FleetMachineManagement>;
  /** Plugins this browser could not load or register, per machine id, then source plugin id; a new map on every change. */
  loadFailures: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map();
  private readonly loadedMachinePluginIds = new Set<string>();
  private readonly machinePluginLoadPromises = new Map<string, Promise<void>>();
  private gatewayPluginLoadPromise: Promise<void> | undefined;
  private gatewayPluginsSettled = false;
  private readonly pluginRetry = createPluginLoadRetry((attempt) => this.retryMissingPlugins(attempt));
  /** The plugins each machine's manifest loaded into this page, so a toggle can dispose exactly those and never a core one. */
  private readonly externalPluginIds = new Map<string, Set<string>>();
  private readonly modules = new Map<string, string>();
  private readonly pluginFollows = new Map<string, Promise<void>>();
  /** What `connection-changed` last told plugins, for which machine; undefined until the first open. */
  private announcedConnection: { readonly machineId: string; readonly connected: boolean } | undefined;

  constructor(private readonly client: ClientRuntime, private readonly ports: PluginHostPorts = {}) {
    this.management = {
      openMachine: (machine) => { if (machine.baseUrl !== undefined) window.open(machine.baseUrl, "_blank", "noopener,noreferrer"); },
      refreshMachine: (machine) => {
        client.machineProbes.refresh(machine);
        void Promise.all([client.machines.refreshMachineHealth(machine.id, true), client.machines.refreshMachineRuntime(machine.id)]);
      },
      ...ports.management,
    };
    this.appearance = new Appearance({
      themes: () => this.registry.getThemes(),
      themePairs: () => this.registry.getThemePairs(),
      painted: (themeId) => { this.registry.emit({ kind: "theme-applied", themeId }); },
      rereadConfig: () => ports.rereadConfig?.() ?? Promise.resolve(),
    });
    this.fleet = new PluginFleetHost({
      roster: client.roster,
      directory: client.directory,
      watchReachability: (owner, wanted) => { client.machineProbes.setVisible(owner, wanted); },
      openSession: (target, signal) => (ports.openSession === undefined ? client.sessionOpener.open(target, signal) : ports.openSession(target, signal)),
      navigationIntent: () => {
        const intent = client.navigation.begin();
        return () => client.navigation.isCurrent(intent);
      },
      runStartTranscript: (machineId, sessionId) => (this.showsLoadedTranscript(machineId, sessionId) ? runStartTranscript(client.state.messages) : "unseen"),
      askedBy: (machineId, sessionId, atStart) => (this.showsLoadedTranscript(machineId, sessionId) ? runAskedBy(client.state.messages, storedDeviceId(), atStart) : "unknown"),
      management: this.management,
      facts: { emit: (kind, fact) => { this.registry.emitFact(kind, fact); } },
    });
    const dialogs = ports.dialogs;
    const questions = dialogs === undefined ? undefined : new DialogQueue(dialogs);
    this.registry = new PluginRegistry({
      ui: questions === undefined ? createPluginHostUi() : (owner, pluginId) => createPluginHostUi({ showDialog: (dialog) => questions.open(pluginId, owner, dialog) }),
      ...(ports.readPiWebStatus === undefined ? {} : { readPiWebStatus: (machineId: string, options?: { readonly fresh?: boolean }) => ports.readPiWebStatus?.(machineId, options) ?? Promise.resolve(undefined) }),
      savePiWebAutoUpdate: async (machineId, enabled) => { await configApi.saveConfig({ autoUpdate: enabled }, machineId); },
      savePiWebUpdateModes: async (machineId, modes) => { await configApi.saveConfig({ updates: modes }, machineId); },
      applyPiWebUpdate: async (machineId) => {
        await fleetApi.start(machineId, "update");
        ports.updateStarted?.(machineId);
      },
      ...(ports.openPage === undefined ? {} : { openPage: (pageId: QualifiedContributionId) => { this.openPage(pageId); } }),
      presents: (kind) => ports.presents?.(kind) ?? false,
      appearance: this.appearance.api,
      fleet: this.fleet,
      fetchJson: (path, init) => request<unknown>(path, (value) => value, {
        ...(init?.method === undefined ? {} : { method: init.method }),
        ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    });
    this.workspacePlugins = new WorkspacePlugins(this.registry, () => ports.pluginsChanged?.(),
      (machine, id, error) => { this.notePluginLoadFailure(machine, id, error); });
    if (ports.corePlugin !== undefined) this.registry.register({ id: "core", plugin: ports.corePlugin });
  }

  /** Ends every plugin, then what they read of the fleet, then the retries of loads that failed, and stops following the system's light and dark. The client outlives this. */
  dispose(): void {
    if (this.closed()) return;
    this.lifetime.abort();
    this.appearance.stop();
    this.pluginRetry.dispose();
    this.workspacePlugins.dispose();
    this.registry.dispose();
    this.fleet.dispose();
  }

  private closed(): boolean {
    return this.lifetime.signal.aborted;
  }

  /** The reader's selection changed: plugins hear the documented `session-left` and `session-selected`. */
  selectionChanged(previous: Pick<AppState, "selectedMachine" | "selectedSession">, next: Pick<AppState, "selectedMachine" | "selectedSession">): void {
    if (!this.closed()) this.workspacePlugins.select(this.client.state);
    const facts = sessionSelectionFacts({ machineId: selectedMachineId(previous), session: previous.selectedSession }, { machineId: selectedMachineId(next), session: next.selectedSession });
    for (const fact of facts) this.registry.emit(fact);
  }

  /**
   * The work on screen settled (`sessionWorkSettled`): plugins hear `session-activity-settled` for the
   * session on screen now. After a move from a working session to an idle one that is the idle one,
   * whose own turn never ran: what a page shows may have changed either way.
   */
  workSettled(): void {
    const sessionId = this.client.state.selectedSession?.id;
    if (typeof sessionId === "string" && sessionId !== "") this.registry.emit({ kind: "session-activity-settled", sessionId, machineId: selectedMachineId(this.client.state) });
  }

  /**
   * The documented `connection-changed` fact: the selected machine's announcements socket opened or
   * went away, for that machine. Nothing is said before it first opens, which is not a drop. The
   * owner calls this from its watch of the socket's phase (`client.realtime.watchPhase`). That watch
   * holds one listener and a later call replaces it, so an owner that also draws on a phase change
   * does both in the one callback.
   */
  connectionChanged(): void {
    const machineId = selectedMachineId(this.client.state);
    const connected = this.client.realtime.phaseFor(machineId).kind === "open";
    const announced = this.announcedConnection;
    if (announced === undefined ? !connected : announced.machineId === machineId && announced.connected === connected) return;
    this.announcedConnection = { machineId, connected };
    this.registry.emit({ kind: "connection-changed", machineId, connected });
  }

  /** Show a page the way this frontend shows pages; nothing where it shows none. */
  openPage(pageId: QualifiedContributionId): void {
    this.ports.openPage?.(pageId);
  }

  /** The browser came back online or into view: try now whatever is still missing. */
  wake(): void {
    this.pluginRetry.wake();
  }

  /** Whether a plugin that may draw this machine's messages failed to load in this tab. */
  pluginsIncomplete(machineId: string): boolean {
    return [machineId, LOCAL_MACHINE_ID].some((id) => (this.loadFailures.get(id)?.size ?? 0) > 0);
  }

  ensureGatewayPluginsLoaded(): Promise<void> {
    if (this.closed()) return Promise.resolve();
    const existing = this.gatewayPluginLoadPromise;
    if (existing !== undefined) return existing;
    const load = this.loadExternalPlugins().then((complete) => {
      if (!complete && this.gatewayPluginLoadPromise === load) this.gatewayPluginLoadPromise = undefined;
      if (this.closed() || this.gatewayPluginsSettled) return;
      this.gatewayPluginsSettled = true;
      this.appearance.pluginsSettled();
    });
    this.gatewayPluginLoadPromise = load;
    return load;
  }

  /**
   * A machine said its running plugins changed (B19 slice C): read its manifest again, load what
   * was turned on and dispose what was turned off, one follow per machine at a time. A remote
   * machine whose plugins this page never loaded has nothing on the page to follow.
   */
  followPluginChanges(machineId: string): void {
    if (this.closed()) return;
    if (machineId === selectedMachineId(this.client.state)) this.workspacePlugins.select(this.client.state, true);
    const previous = this.pluginFollows.get(machineId) ?? Promise.resolve();
    const next = previous.then(() => this.reconcilePagePlugins(machineId)).catch((error: unknown) => { console.warn(`Could not follow the plugin change on ${machineId}`, error); });
    this.pluginFollows.set(machineId, next);
  }

  async loadPluginsForSelectedMachine(): Promise<void> {
    await this.ensureGatewayPluginsLoaded();
    const machine = this.client.state.selectedMachine;
    if (machine?.kind !== "remote") return;
    await this.loadPluginsForMachine(machine);
  }

  async loadPluginsForMachine(machine: Machine, attempt = 0): Promise<void> {
    await this.ensureGatewayPluginsLoaded();
    if (this.closed() || machine.kind !== "remote" || this.loadedMachinePluginIds.has(machine.id)) return;
    const runtime = this.client.state.machineRuntimes[machine.id];
    if (runtime?.ok === true && !supportsPiWebCapability(runtime, PI_WEB_CAPABILITIES.pluginLifecycle)) {
      console.warn(`PI WEB plugins from ${machine.name} require a matching plugin lifecycle capability; update and restart PI WEB on that machine`);
      return;
    }
    const existing = this.machinePluginLoadPromises.get(machine.id);
    if (existing !== undefined) return existing;

    const load = this.registerExternalPlugins(`PI WEB plugins from ${machine.name}`, machine.id, () => loadExternalPlugins(`api/machines/${encodeURIComponent(machine.id)}/pi-web-plugins/manifest.json`, {
      machineId: machine.id,
      signal: this.lifetime.signal,
      shouldLoadPlugin: (entry) => !this.registry.hasPlugin(machineScopedPluginId(machine.id, entry.id))
        && this.registry.shouldLoadRemotePlugin(entry.id, entry.machineSpecific),
      replacing: (entry) => this.modules.has(machineScopedPluginId(machine.id, entry.id)),
      attempt,
    }))
      .then((loaded) => { if (loaded) this.loadedMachinePluginIds.add(machine.id); })
      .finally(() => { this.machinePluginLoadPromises.delete(machine.id); });
    this.machinePluginLoadPromises.set(machine.id, load);
    await load;
  }

  /** Whether the page shows this session with its transcript loaded, the only transcript a run's asker is read from. */
  private showsLoadedTranscript(machineId: string, sessionId: string): boolean {
    const state = this.client.state;
    return selectedMachineId(state) === machineId && state.selectedSession?.id === sessionId && !state.isOpeningSession;
  }

  private loadExternalPlugins(attempt = 0): Promise<boolean> {
    return this.registerExternalPlugins("PI WEB plugins", LOCAL_MACHINE_ID, () => loadExternalPlugins("pi-web-plugins/manifest.json", {
      signal: this.lifetime.signal,
      shouldLoadPlugin: (entry) => !this.registry.hasPlugin(entry.id),
      replacing: (entry) => this.modules.has(entry.id),
      attempt,
    }));
  }

  private async reconcilePagePlugins(machineId: string): Promise<void> {
    if (machineId === LOCAL_MACHINE_ID) {
      await this.registerExternalPlugins("PI WEB plugins", LOCAL_MACHINE_ID, () => loadExternalPlugins("pi-web-plugins/manifest.json", {
        signal: this.lifetime.signal,
        shouldLoadPlugin: (entry) => !this.registry.hasPlugin(entry.id) || this.modules.get(entry.id) !== moduleNamed(entry.module),
        replacing: (entry) => this.modules.has(entry.id),
      }));
      return;
    }
    const machine = this.client.state.machines.find((candidate) => candidate.id === machineId);
    if (machine?.kind !== "remote" || !this.loadedMachinePluginIds.has(machineId)) return;
    await this.registerExternalPlugins(`PI WEB plugins from ${machine.name}`, machineId, () => loadExternalPlugins(`api/machines/${encodeURIComponent(machineId)}/pi-web-plugins/manifest.json`, {
      machineId,
      signal: this.lifetime.signal,
      shouldLoadPlugin: (entry) => (!this.registry.hasPlugin(machineScopedPluginId(machineId, entry.id)) || this.modules.get(machineScopedPluginId(machineId, entry.id)) !== moduleNamed(entry.module))
        && this.registry.shouldLoadRemotePlugin(entry.id, entry.machineSpecific),
      replacing: (entry) => this.modules.has(machineScopedPluginId(machineId, entry.id)),
    }));
  }

  /**
   * Dispose what this machine's manifest loaded and no longer lists, and forget the load failures of
   * plugins it no longer lists (a plugin that failed and was then turned off has nothing to fail);
   * a load that read no manifest disposes and forgets nothing.
   */
  private disposeUnlistedPlugins(machineId: string, listed: readonly string[] | undefined): void {
    if (listed === undefined) return;
    const keep = new Set(listed);
    const loaded = this.externalPluginIds.get(machineId) ?? new Set<string>();
    for (const pluginId of [...loaded]) {
      if (keep.has(pluginId)) continue;
      this.registry.disposePlugin(pluginId);
      loaded.delete(pluginId);
    }
    const runtimeIdOf = (sourceId: string): string => (machineId === LOCAL_MACHINE_ID ? sourceId : machineScopedPluginId(machineId, sourceId));
    for (const sourceId of [...(this.loadFailures.get(machineId)?.keys() ?? [])]) {
      if (!keep.has(runtimeIdOf(sourceId))) this.setPluginLoadFailure(machineId, sourceId, undefined);
    }
  }

  /** A plugin already running gets its machine's changed settings; one whose settings are unchanged hears nothing. */
  private followPluginSettings(settingsById: ReadonlyMap<string, PluginSettings | undefined> | undefined): void {
    for (const [pluginId, settings] of settingsById ?? []) {
      if (!this.registry.hasPlugin(pluginId)) continue;
      if (JSON.stringify(canonicalJson(this.registry.pluginSettings(pluginId) ?? {})) === JSON.stringify(canonicalJson(settings ?? {}))) continue;
      this.registry.applyPluginSettings(pluginId, settings ?? {});
    }
  }

  /** One retry of every plugin still missing: this machine's, then the selected remote machine's. */
  private async retryMissingPlugins(attempt: number): Promise<boolean> {
    const local = await this.loadExternalPlugins(attempt);
    if (local) this.gatewayPluginLoadPromise = Promise.resolve();
    const machine = this.client.state.selectedMachine;
    if (machine?.kind !== "remote" || this.loadedMachinePluginIds.has(machine.id)) return local;
    await this.loadPluginsForMachine(machine, attempt);
    return local && this.loadedMachinePluginIds.has(machine.id);
  }

  private async registerExternalPlugins(label: string, machineId: string, load: () => Promise<ExternalPluginLoadResult>): Promise<boolean> {
    try {
      if (this.closed()) return false;
      const result = await load();
      if (this.closed()) return false;
      this.disposeUnlistedPlugins(machineId, result.listed);
      for (const [id, module] of result.modules ?? []) {
        const previous = this.modules.get(id);
        if (previous !== undefined && previous !== module && this.externalPluginIds.get(machineId)?.has(id) === true) {
          this.registry.disposePlugin(id);
          this.externalPluginIds.get(machineId)?.delete(id);
        }
      }
      let complete = result.failures.length === 0;
      for (const failure of result.failures) {
        console.warn(`Failed to load PI WEB plugin ${failure.entry.id} (${failure.entry.module})`, failure.error);
        this.notePluginLoadFailure(machineId, failure.entry.id, failure.error);
      }
      for (const registration of result.registrations) {
        if (this.closed()) return false;
        if (this.registry.hasPlugin(registration.id)) continue;
        try {
          this.registry.register(registration);
          const module = result.modules?.get(registration.id);
          if (module !== undefined) this.modules.set(registration.id, module);
          this.externalPluginIds.set(machineId, new Set([...(this.externalPluginIds.get(machineId) ?? []), registration.id]));
          this.setPluginLoadFailure(machineId, registration.sourcePluginId ?? registration.id, undefined);
        } catch (error) {
          complete = false;
          if (this.closed()) return false;
          console.warn(`Failed to register PI WEB plugin ${registration.id}`, error);
          this.notePluginLoadFailure(machineId, registration.sourcePluginId ?? registration.id, error);
        }
      }
      this.followPluginSettings(result.settings);
      this.appearance.pluginsChanged();
      if (this.closed()) return false;
      this.ports.pluginsChanged?.();
      if (!complete) this.pluginRetry.failed();
      return complete;
    } catch (error) {
      if (this.closed()) return false;
      console.warn(`Failed to load ${label}`, error);
      this.pluginRetry.failed();
      return false;
    }
  }

  private notePluginLoadFailure(machineId: string, pluginId: string, error: unknown): void {
    this.setPluginLoadFailure(machineId, pluginId, describeError(error));
  }

  /** Record or clear one plugin's load failure; each change is a new map, so the open Settings sees it. */
  private setPluginLoadFailure(machineId: string, pluginId: string, failure: string | undefined): void {
    if (failure === undefined && this.loadFailures.get(machineId)?.has(pluginId) !== true) return;
    const failures = new Map(this.loadFailures.get(machineId));
    if (failure === undefined) failures.delete(pluginId);
    else failures.set(pluginId, failure);
    const next = new Map(this.loadFailures);
    next.set(machineId, failures);
    this.loadFailures = next;
    if (!this.closed()) this.ports.failuresChanged?.();
  }
}

/**
 * The client's announcements the plugins hear, for the `ClientPorts` of the client a host serves.
 * The host is built after its client, so it is read when an announcement arrives; one that
 * arrives before there is a host has no plugin to hear it. Spread these first: an owner that
 * follows a selection or an activity change itself answers that port after the spread, which
 * replaces the answer here, and tells the host from its own (`selectionChanged`, `workSettled`).
 * Answering both would tell every fact twice.
 */
export function pluginClientPorts(host: () => PluginHost | undefined): Pick<ClientPorts, "streamFrame" | "machineFrame" | "runStarted" | "runEnded" | "fleetMachinesChanged" | "selectionChanged" | "activityChanged"> {
  return {
    selectionChanged: (previous, next) => { host()?.selectionChanged(previous, next); },
    activityChanged: (previous, next) => { if (sessionWorkSettled(previous, next)) host()?.workSettled(); },
    streamFrame: (machineId, event) => { host()?.fleet.streamFrame(machineId, event); },
    machineFrame: (machineId, event) => { host()?.fleet.machineFrame(machineId, event); },
    runStarted: (machineId, sessionId) => { host()?.fleet.runStarted(machineId, sessionId); },
    runEnded: (machineId, sessionId, outcome) => { host()?.fleet.runEnded(machineId, sessionId, outcome); },
    fleetMachinesChanged: (previous, next, removed) => { host()?.fleet.machinesChanged(previous, next, removed); },
  };
}
