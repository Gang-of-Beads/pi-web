import { html, svg } from "lit";
import { isWorkspaceRegistration } from "../../../shared/pluginIds";
import { browserLocalStorage } from "../browserLocalStorage";
import { pageRoute, type PageRoute } from "./pageRoutes";
import { ProviderChoices, type ProviderChoice, type ProviderPosition, type ProviderOption } from "./providerChoices";
import { requirePluginBackendRevision } from "../../../shared/pluginBackendProtocol";
import { pluginsPath } from "../api/clients";
import type { PiWebUpdateModes, PluginFleet } from "../../../shared/pluginApiTypes";
import { PluginFactBus, type PluginFactKind, type PluginFactPayloads } from "./pluginFacts";
import { askPlugin, askPluginOr, pluginPageDrawFailure } from "./pluginContainment";
import type { PluginAppearance } from "../../../plugin-api";
import type { ActivityNoteContribution, PluginContributionKind, QualifiedActivityNoteContribution, ListActionContribution, ListKind, ListLabelContribution, ListItem, ListSection, ListSectionContribution, QualifiedListActionContribution, QualifiedListLabelContribution, QualifiedListSectionContribution, SessionSectionContribution, SessionSectionSubject, ComposerContribution, NavSectionContribution, QualifiedNavSectionContribution, PluginHostUi, PluginSettings, MessageRendererContribution, QualifiedMessageRendererContribution, CodeFenceRendererContribution, QualifiedCodeFenceRendererContribution, ToolRendererContribution, QualifiedToolRendererContribution, MessageActionContribution, QualifiedMessageActionContribution, PluginLifecycleEvent, PluginLifecycleEventKind, PluginLifecycleListener, QualifiedSettingsSectionContribution, SettingsSectionContribution, PiWebPluginRegistration, PluginAction, QualifiedComposerContribution, PluginRuntimeContext, QualifiedContributionId, QualifiedPluginAction, ReservedActionId, QualifiedThemeContribution, QualifiedThemePairContribution, QualifiedWorkspaceLabelContribution, QualifiedWorkspacePanelContribution, GlobalPanelContext, GlobalPanelContribution, QualifiedGlobalPanelContribution, ThemeContribution, ThemePairContribution, WorkspaceLabelContext, WorkspaceLabelContribution, WorkspaceLabelItem, WorkspaceHost, WorkspacePanelContext, WorkspacePanelContribution, WorkspacePluginBinding } from "./types";

function eventHasKind<K extends PluginLifecycleEventKind>(event: PluginLifecycleEvent, kind: K): event is Extract<PluginLifecycleEvent, { kind: K }> {
  return event.kind === kind;
}

const idPattern = /^[a-z][a-z0-9.-]*$/u;
const localIdPattern = /^[a-z][a-z0-9.-]*$/u;
const qualifiedContributionIdPattern = /^[a-z][a-z0-9.-]*:[a-z][a-z0-9.-]*$/u;
const routeAliasPattern = /^[a-z][a-z0-9.-]*(?::[a-z][a-z0-9.-]*)?$/u;
const globalPanelScopes = new WeakMap<GlobalPanelContext, (owner: AbortSignal) => GlobalPanelContext>();
const pluginRuntimeScopes = new WeakMap<PluginRuntimeContext, (pluginId: string, owner?: AbortSignal) => PluginRuntimeContext>();
const workspacePanelScopes = new WeakMap<WorkspacePanelContext, (binding: WorkspacePluginBinding) => WorkspacePanelContext>();
const workspaceLabelScopes = new WeakMap<WorkspaceLabelContext, (binding: WorkspacePluginBinding) => WorkspaceLabelContext>();

/**
 * Whose contributions a Navigate list shows (r145). The Machines list is this PI WEB's own, so only
 * the plugins it serves itself draw on it, never a remote machine's copy; the Projects and Sessions
 * lists are the shown machine's, so they follow that machine.
 */
type ListContributionScope = "served-here" | "shown-machine";

const LIST_SCOPE: Readonly<Record<ListKind, ListContributionScope>> = {
  machines: "served-here",
  projects: "shown-machine",
  sessions: "shown-machine",
};

const SHELL_ACTION_OWNERS: Readonly<Record<ReservedActionId, string>> = {
  "add-project": "workspaces",
  "add-machine": "machines",
  "machine-connection": "machines",
};

const LIST_KINDS: readonly ListKind[] = ["machines", "projects", "sessions"];

function isListKind(value: unknown): value is ListKind {
  return LIST_KINDS.some((kind) => kind === value);
}

type RegisteredPluginAction = Omit<PluginAction, "id"> & {
  id: QualifiedContributionId;
  pluginId: string;
  localId: string;
  machineId?: string;
  sourcePluginId?: string;
};

export class PluginRegistry {
  private actions: RegisteredPluginAction[] = [];
  private workspacePanels: QualifiedWorkspacePanelContribution[] = [];
  private globalPanels: QualifiedGlobalPanelContribution[] = [];
  private workspaceLabels: QualifiedWorkspaceLabelContribution[] = [];
  private themes: QualifiedThemeContribution[] = [];
  private themePairs: QualifiedThemePairContribution[] = [];
  private composerContributions: QualifiedComposerContribution[] = [];
  private settingsSections: QualifiedSettingsSectionContribution[] = [];
  private messageRenderers: QualifiedMessageRendererContribution[] = [];
  private toolRenderers: QualifiedToolRendererContribution[] = [];
  private messageActions: QualifiedMessageActionContribution[] = [];
  private codeFenceRenderers: QualifiedCodeFenceRendererContribution[] = [];
  private activityNotes: QualifiedActivityNoteContribution[] = [];
  private navSections: QualifiedNavSectionContribution[] = [];
  private listLabels: QualifiedListLabelContribution[] = [];
  private listActions: QualifiedListActionContribution[] = [];
  private listSections: QualifiedListSectionContribution[] = [];
  private readonly settingsByPlugin = new Map<string, PluginSettings>();
  private shownPage: ShownPage | undefined;
  /** Each registered plugin's declared name, where it came from, by runtime id. */
  private readonly pluginNames = new Map<string, { readonly bundled: boolean; readonly name: string; readonly id: string; readonly machineId: string | undefined; readonly sourcePluginId: string | undefined }>();
  private readonly fetchJson: ((path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>) | undefined;
  private readonly readPiWebStatus: ((machineId: string, options?: { readonly fresh?: boolean }) => Promise<unknown>) | undefined;
  private readonly savePiWebAutoUpdate: ((machineId: string, enabled: boolean) => Promise<void>) | undefined;
  private readonly savePiWebUpdateModes: ((machineId: string, modes: Partial<PiWebUpdateModes>) => Promise<void>) | undefined;
  private readonly applyPiWebUpdate: ((machineId: string) => Promise<void>) | undefined;
  private readonly openPage: ((pageId: QualifiedContributionId) => void) | undefined;
  private readonly presents: ((kind: PluginContributionKind) => boolean) | undefined;
  private readonly appearance: PluginAppearance | undefined;

  private readonly choices = new ProviderChoices(browserLocalStorage());
  private readonly ui: PluginHostUi | ((lifetime: AbortSignal, pluginId: string) => PluginHostUi) | undefined;
  private readonly fleet: PluginFleetSource | undefined;
  private readonly facts = new PluginFactBus({ "machine.reachability-changed": (listening) => { this.fleet?.watchReachability(listening); } });

  constructor(hostServices?: { fetchJson?: (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>; readPiWebStatus?: (machineId: string, options?: { readonly fresh?: boolean }) => Promise<unknown>; savePiWebAutoUpdate?: (machineId: string, enabled: boolean) => Promise<void>; savePiWebUpdateModes?: (machineId: string, modes: Partial<PiWebUpdateModes>) => Promise<void>; applyPiWebUpdate?: (machineId: string) => Promise<void>; ui?: PluginHostUi | ((lifetime: AbortSignal, pluginId: string) => PluginHostUi); openPage?: (pageId: QualifiedContributionId) => void; presents?: (kind: PluginContributionKind) => boolean; appearance?: PluginAppearance; fleet?: PluginFleetSource }) {
    this.fetchJson = hostServices?.fetchJson;
    this.readPiWebStatus = hostServices?.readPiWebStatus;
    this.savePiWebAutoUpdate = hostServices?.savePiWebAutoUpdate;
    this.savePiWebUpdateModes = hostServices?.savePiWebUpdateModes;
    this.applyPiWebUpdate = hostServices?.applyPiWebUpdate;
    this.openPage = hostServices?.openPage;
    this.presents = hostServices?.presents;
    this.appearance = hostServices?.appearance;
    this.ui = hostServices?.ui;
    this.fleet = hostServices?.fleet;
  }
  private readonly listeners = new Map<PluginLifecycleEventKind, { pluginId: string; listener: (event: PluginLifecycleEvent) => void }[]>();
  private readonly lifetimes = new WeakMap<object, AbortSignal>();
  private readonly disposers = new Map<string, (() => void)[]>();
  private disposed = false;
  private readonly pluginIds = new Set<string>();
  private readonly registeringPluginIds = new Set<string>();
  private readonly gatewayPluginIds = new Set<string>();
  private readonly gatewayMachineSpecificPluginIds = new Set<string>();
  private readonly remoteMachineSpecificPluginIds = new Map<string, Set<string>>();
  private readonly contributionIds = new Set<QualifiedContributionId>();

  /** A retained view must never acquire the replacement registration's lifetime by ID. */
  lifetime(contribution: object): AbortSignal | undefined {
    return this.lifetimes.get(contribution);
  }

  private requireOpen(): void {
    if (this.disposed) throw new Error("This plugin host has closed.");
  }

  register(registration: PiWebPluginRegistration): void {
    this.requireOpen();
    const { plugin, workspaceBinding } = registration;
    const runtimePluginId = registration.id;
    const sourcePluginId = registration.sourcePluginId ?? runtimePluginId;
    this.validatePluginId(runtimePluginId);
    this.validatePluginId(sourcePluginId);
    const machineSpecific = this.parseMachineSpecific(runtimePluginId, registration.machineSpecific);
    const backendRevision = this.parseBackendRevision(runtimePluginId, registration.backendRevision);
    if (this.pluginIds.has(runtimePluginId) || this.registeringPluginIds.has(runtimePluginId)) throw new Error(`Duplicate plugin id: ${runtimePluginId}`);
    if (this.isRemoteDuplicateHiddenByGateway(registration.sourcePluginId, registration.machineId, machineSpecific)) return;

    this.registeringPluginIds.add(runtimePluginId);
    try {
      const apiVersion: unknown = plugin.apiVersion;
      if (apiVersion !== 2) throw new Error(`Unsupported browser plugin API version for ${sourcePluginId}: ${String(apiVersion)} (expected 2)`);
      if (registration.settings !== undefined) this.settingsByPlugin.set(runtimePluginId, Object.freeze({ ...registration.settings }));
      const readPiWebStatus = this.readPiWebStatus;
      const savePiWebAutoUpdate = workspaceBinding ? undefined : this.savePiWebAutoUpdate;
      const savePiWebUpdateModes = workspaceBinding ? undefined : this.savePiWebUpdateModes;
      const applyPiWebUpdate = workspaceBinding ? undefined : this.applyPiWebUpdate;
      const statusMachineId = registration.machineId ?? "local";
      const lifetime = new AbortController();
      this.addDisposer(runtimePluginId, () => { lifetime.abort(); });
      const fleet = workspaceBinding ? undefined : this.fleet?.open();
      if (fleet !== undefined) this.addDisposer(runtimePluginId, fleet.dispose);
      const activation = plugin.activate(Object.freeze({
        apiVersion: 2,
        ...(registration.settings === undefined ? {} : { settings: Object.freeze({ ...registration.settings }) }),
        pluginId: sourcePluginId,
        runtimePluginId,
        html,
        svg,
        ...(workspaceBinding || this.fetchJson === undefined ? {} : { fetchJson: this.fetchJson }),
        ...(this.fetchJson === undefined ? {} : {
          callOperation: async (operation: string, input?: unknown) => {
            lifetime.signal.throwIfAborted();
            const machine = workspaceBinding !== undefined && registration.machineId === "local" ? undefined : registration.machineId;
            const answer = await this.callPluginOperation(pluginOperationPath(machine, workspaceBinding?.address ?? sourcePluginId, operation), input);
            lifetime.signal.throwIfAborted();
            return answer;
          },
        }),
        ...(this.ui === undefined ? {} : { ui: typeof this.ui === "function" ? this.ui(lifetime.signal, sourcePluginId) : this.ui }),
        ...(readPiWebStatus === undefined ? {} : { readPiWebStatus: (options?: { readonly fresh?: boolean }) => readPiWebStatus(statusMachineId, options) }),
        ...(savePiWebAutoUpdate === undefined ? {} : { savePiWebAutoUpdate: (enabled: boolean) => savePiWebAutoUpdate(statusMachineId, enabled) }),
        ...(savePiWebUpdateModes === undefined ? {} : { savePiWebUpdateModes: (modes: Partial<PiWebUpdateModes>) => savePiWebUpdateModes(statusMachineId, modes) }),
        ...(applyPiWebUpdate === undefined ? {} : { applyPiWebUpdate: () => applyPiWebUpdate(statusMachineId) }),
        ...(this.openPage === undefined ? {} : { openPage: this.openPage }),
        ...(this.presents === undefined ? {} : { presents: this.presents }),
        ...(this.appearance === undefined ? {} : { appearance: this.appearance }),
        on: <K extends PluginLifecycleEventKind>(kind: K, listener: PluginLifecycleListener<K>) => this.subscribe(runtimePluginId, kind, listener, workspaceBinding),
        sessions: this.facts.sessionFacts(runtimePluginId, workspaceBinding),
        ...(workspaceBinding ? {} : { machines: this.facts.machineFacts(runtimePluginId) }),
        ...(fleet === undefined ? {} : { fleet: fleet.fleet }),
      }));
      const contributions = activation.contributions;
      if (activation.dispose !== undefined) this.addDisposer(runtimePluginId, activation.dispose);
      this.requireOpen();
      if (Reflect.get(contributions, "drawerSections") !== undefined) throw new Error(`${sourcePluginId}: drawerSections was removed; PI WEB owns the chrome around the transcript. Contribute a workspacePanels page instead.`);
      const contributionIds = new Set<QualifiedContributionId>();
      const actions = (contributions.actions ?? []).map((action) => this.qualifyAction(runtimePluginId, action, registration.machineId, registration.sourcePluginId, contributionIds));
      const workspacePanels = (contributions.workspacePanels ?? []).map((panel) => this.qualifyWorkspacePanel(runtimePluginId, panel, registration, backendRevision, contributionIds, lifetime.signal));
      const globalPanels = (contributions.globalPanels ?? [])
        .filter((panel) => panel.scope !== "fleet" || (!workspaceBinding && this.bringsFleetPage(registration.machineId, sourcePluginId, panel.id)))
        .map((panel) => this.qualifyGlobalPanel(runtimePluginId, panel, registration.machineId, registration.sourcePluginId, contributionIds, fleet?.fleet, lifetime.signal));
      const workspaceLabels = (contributions.workspaceLabels ?? []).map((contribution) => this.qualifyWorkspaceLabelContribution(runtimePluginId, contribution, registration.machineId, registration.sourcePluginId, backendRevision, contributionIds, lifetime.signal));
      const themes = registration.machineId === undefined
        ? (contributions.themes ?? []).map((theme) => this.qualifyTheme(runtimePluginId, theme, contributionIds))
        : [];
      const composer = (contributions.composer ?? []).map((contribution) => this.qualifyComposerContribution(runtimePluginId, contribution, registration.machineId, registration.sourcePluginId, contributionIds));
      const settingsSections = (contributions.settingsSections ?? []).map((section) => this.qualifySettingsSection(runtimePluginId, section, registration.machineId, registration.sourcePluginId, contributionIds));
      const claimedTags = new Set<string>();
      const activityNotes = (contributions.activityNotes ?? []).map((note) => this.qualifyActivityNote(runtimePluginId, note, registration.machineId, registration.sourcePluginId, contributionIds));
      const navSections = (contributions.navSections ?? []).map((section) => this.qualifyNavSection(runtimePluginId, section, registration.machineId, registration.sourcePluginId, contributionIds));
      const listLabels = (contributions.listLabels ?? []).map((label) => this.qualifyListLabel(runtimePluginId, label, registration.machineId, registration.sourcePluginId, contributionIds));
      const listActions = (contributions.listActions ?? []).map((action) => this.qualifyListAction(runtimePluginId, action, registration.machineId, registration.sourcePluginId, contributionIds));
      const listSections = [
        ...(contributions.listSections ?? []).map((section) => this.qualifyListSection(runtimePluginId, section, registration.machineId, registration.sourcePluginId, contributionIds)),
        ...(contributions.sessionSections ?? []).map((section) => this.qualifySessionSection(runtimePluginId, section, registration.machineId, registration.sourcePluginId, contributionIds)),
      ];
      const messageRenderers = (contributions.messageRenderers ?? []).map((renderer) => this.qualifyMessageRenderer(runtimePluginId, renderer, registration.machineId, registration.sourcePluginId, contributionIds, claimedTags));
      const claimedToolNames = new Set<string>();
      const toolRenderers = (contributions.toolRenderers ?? []).map((renderer) => this.qualifyToolRenderer(runtimePluginId, renderer, registration.machineId, registration.sourcePluginId, contributionIds, claimedToolNames));
      const claimedRoles = new Set<string>();
      const messageActions = (contributions.messageActions ?? []).map((action) => this.qualifyMessageAction(runtimePluginId, action, registration.machineId, registration.sourcePluginId, contributionIds, claimedRoles));
      const claimedLanguages = new Set<string>();
      const codeFenceRenderers = (contributions.codeFenceRenderers ?? []).map((renderer) => this.qualifyCodeFenceRenderer(runtimePluginId, renderer, registration.machineId, registration.sourcePluginId, contributionIds, claimedLanguages));
      const themePairs = registration.machineId === undefined
        ? (contributions.themePairs ?? []).map((pair) => this.qualifyThemePair(runtimePluginId, pair, contributionIds))
        : [];

      for (const item of [...actions, ...messageRenderers, ...toolRenderers]) this.lifetimes.set(item, lifetime.signal);
      this.pluginIds.add(runtimePluginId);
      this.pluginNames.set(runtimePluginId, { bundled: registration.bundled === true || runtimePluginId === "core", name: plugin.name, id: sourcePluginId, machineId: registration.machineId, sourcePluginId: registration.sourcePluginId });
      for (const contributionId of contributionIds) this.contributionIds.add(contributionId);
      this.actions.push(...actions);
      this.workspacePanels.push(...workspacePanels);
      this.globalPanels.push(...globalPanels);
      this.workspaceLabels.push(...workspaceLabels);
      this.themes.push(...themes);
      this.themePairs.push(...themePairs);
      this.composerContributions.push(...composer);
      this.settingsSections.push(...settingsSections);
      this.messageRenderers.push(...messageRenderers);
      this.toolRenderers.push(...toolRenderers);
      this.messageActions.push(...messageActions);
      this.codeFenceRenderers.push(...codeFenceRenderers);
      this.activityNotes.push(...activityNotes);
      this.navSections.push(...navSections);
      this.listLabels.push(...listLabels);
      this.listActions.push(...listActions);
      this.listSections.push(...listSections);
      if (registration.machineId === undefined) {
        this.gatewayPluginIds.add(runtimePluginId);
        if (machineSpecific) this.gatewayMachineSpecificPluginIds.add(runtimePluginId);
      } else if (registration.sourcePluginId !== undefined && machineSpecific && workspaceBinding === undefined) {
        addMappedSetValue(this.remoteMachineSpecificPluginIds, registration.sourcePluginId, registration.machineId);
      }
    } catch (error) {
      this.releasePluginResources(runtimePluginId);
      throw error;
    } finally {
      this.registeringPluginIds.delete(runtimePluginId);
    }
  }

  hasPlugin(pluginId: string): boolean {
    return this.pluginIds.has(pluginId);
  }

  shouldLoadRemotePlugin(sourcePluginId: string, machineSpecific = false): boolean {
    return !this.gatewayPluginIds.has(sourcePluginId) || this.gatewayMachineSpecificPluginIds.has(sourcePluginId) || machineSpecific;
  }

  getActions(context: PluginRuntimeContext): QualifiedPluginAction[] {
    const selectedMachineId = runtimeContextMachineId(context);
    return this.actions.filter((action) => this.isContributionActive(action.pluginId, action.machineId, selectedMachineId, action.sourcePluginId)).map((action) => {
      const scopedContext = pluginRuntimeScopes.get(context)?.(action.pluginId, this.lifetime(action)) ?? context;
      const available = () => askPluginOr(action, "enabled", "the action is disabled", () => action.enabled?.(scopedContext), () => false);
      const enabled = available();
      const disabledReason = enabled === false ? askPlugin(action, "disabledReason", "the action gives no reason", () => action.disabledReason?.(scopedContext)) : undefined;
      const qualified: QualifiedPluginAction = {
        id: action.id,
        pluginId: action.pluginId,
        localId: action.localId,
        ...(action.machineId === undefined ? {} : { machineId: action.machineId }),
        title: action.title,
        ...(this.pluginNames.get(action.pluginId)?.bundled === true ? {} : { externalPlugin: true }),
        run: () => {
          if (enabled === false || this.lifetime(action)?.aborted === true || available() === false) return;
          return action.run(scopedContext);
        },
      };
      if (action.description !== undefined) qualified.description = action.description;
      if (action.shortcut !== undefined) qualified.shortcut = action.shortcut;
      if (action.shortcutAliases !== undefined) qualified.shortcutAliases = [...action.shortcutAliases];
      if (action.group !== undefined) qualified.group = action.group;
      if (enabled !== undefined) qualified.enabled = enabled;
      if (disabledReason !== undefined && disabledReason !== "") qualified.disabledReason = disabledReason;
      return qualified;
    });
  }

  /** A matching local id in a third-party plugin is a palette entry, never a replacement for a shell button. */
  getReservedAction(context: PluginRuntimeContext, id: ReservedActionId): QualifiedPluginAction | undefined {
    return this.getActions(context).find(action => action.localId === id && action.enabled !== false
      && action.externalPlugin !== true && this.pluginNames.get(action.pluginId)?.id === SHELL_ACTION_OWNERS[id]);
  }

  getComposerContributions(selectedMachineId: string | undefined): QualifiedComposerContribution[] {
    return this.composerContributions
      .filter((contribution) => selectedMachineId !== undefined && this.isContributionActive(contribution.pluginId, contribution.machineId, selectedMachineId, contribution.sourcePluginId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  }

  getActivityNotes(selectedMachineId: string | undefined): QualifiedActivityNoteContribution[] {
    return this.activityNotes
      .filter((note) => selectedMachineId !== undefined && this.isContributionActive(note.pluginId, note.machineId, selectedMachineId, note.sourcePluginId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.localId.localeCompare(right.localId) || left.id.localeCompare(right.id));
  }

  /** The labels drawn on a Navigate list's items while `shownMachineId`'s lists are shown, in `order`, then id. */
  getListLabels(list: ListKind, shownMachineId: string): QualifiedListLabelContribution[] {
    return this.listLabels
      .filter((label) => label.list === list && this.isListContributionActive(label, shownMachineId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.id.localeCompare(right.id));
  }

  /** The menu entries of a Navigate list's items while `shownMachineId`'s lists are shown, in `order`, then id. */
  getListActions(list: ListKind, shownMachineId: string): QualifiedListActionContribution[] {
    return this.listActions
      .filter((action) => action.list === list && this.isListContributionActive(action, shownMachineId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.id.localeCompare(right.id));
  }

  /** The section contributions of a Navigate list while `shownMachineId`'s lists are shown; the host orders the sections they return. */
  getListSections(list: ListKind, shownMachineId: string): QualifiedListSectionContribution[] {
    return this.listSections
      .filter((section) => section.list === list && this.isListContributionActive(section, shownMachineId))
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  private isListContributionActive(contribution: { readonly list: ListKind; readonly pluginId: string; readonly machineId?: string; readonly sourcePluginId?: string }, shownMachineId: string): boolean {
    if (isWorkspaceRegistration(contribution.pluginId)) return false;
    const active: Readonly<Record<ListContributionScope, () => boolean>> = {
      "served-here": () => contribution.machineId === undefined,
      "shown-machine": () => this.isContributionActive(contribution.pluginId, contribution.machineId, shownMachineId, contribution.sourcePluginId),
    };
    return active[LIST_SCOPE[contribution.list]]();
  }

  private qualifyListLabel(
    pluginId: string,
    label: ListLabelContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedListLabelContribution {
    const id = this.qualify(pluginId, label.id, contributionIds);
    if (label.render === undefined && label.state === undefined) throw new Error(`Plugin contribution ${id} must give render or state`);
    return {
      ...label,
      id,
      list: requireListKind(id, label.list),
      ...(label.render === undefined ? {} : { render: requireFunction(id, "render", label.render) }),
      ...(label.state === undefined ? {} : { state: requireFunction(id, "state", label.state) }),
      pluginId,
      localId: label.id,
      ...scopeOf(machineId, sourcePluginId),
    };
  }

  private qualifyListAction(
    pluginId: string,
    action: ListActionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedListActionContribution {
    const id = this.qualify(pluginId, action.id, contributionIds);
    return { ...action, id, list: requireListKind(id, action.list), actions: requireFunction(id, "actions", action.actions), pluginId, localId: action.id, ...scopeOf(machineId, sourcePluginId) };
  }

  private qualifyListSection(
    pluginId: string,
    section: ListSectionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedListSectionContribution {
    const id = this.qualify(pluginId, section.id, contributionIds);
    return { ...section, id, list: requireListKind(id, section.list), sections: requireFunction(id, "sections", section.sections), pluginId, localId: section.id, ...scopeOf(machineId, sourcePluginId) };
  }

  getNavSections(selectedMachineId: string | undefined): QualifiedNavSectionContribution[] {
    return this.navSections
      .filter((section) => selectedMachineId !== undefined && this.isContributionActive(section.pluginId, section.machineId, selectedMachineId, section.sourcePluginId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.localId.localeCompare(right.localId) || left.id.localeCompare(right.id));
  }

  private qualifyNavSection(
    pluginId: string,
    section: NavSectionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedNavSectionContribution {
    return {
      ...section,
      id: this.qualify(pluginId, section.id, contributionIds),
      pluginId,
      localId: section.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  getSettingsSections(selectedMachineId: string | undefined): QualifiedSettingsSectionContribution[] {
    return this.settingsSections
      .filter((section) => selectedMachineId !== undefined && this.isContributionActive(section.pluginId, section.machineId, selectedMachineId, section.sourcePluginId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  }

  /**
   * The renderer that draws a tag, or undefined when nobody claims it or several do and the reader
   * has not chosen (`ProviderChoices`) - which the transcript then draws with the extension's own
   * pi drawing or pi's default, never as nothing.
   */
  findMessageRenderer(tag: string, selectedMachineId: string | undefined): QualifiedMessageRendererContribution | undefined {
    if (selectedMachineId === undefined) return undefined;
    return this.choices.pick(selectedMachineId, "Message", tag, this.messageRenderers.filter((renderer) => renderer.tag === tag
      && this.isContributionActive(renderer.pluginId, renderer.machineId, selectedMachineId, renderer.sourcePluginId)), providerId);
  }

  /** The renderer that draws a tool's rows, or undefined when nobody claims the tool or several do and the reader has not chosen - the host's tool card draws it. */
  findToolRenderer(toolName: string, selectedMachineId: string | undefined): QualifiedToolRendererContribution | undefined {
    if (selectedMachineId === undefined) return undefined;
    return this.choices.pick(selectedMachineId, "Tool", toolName, this.toolRenderers.filter((renderer) => renderer.toolName === toolName
      && this.isContributionActive(renderer.pluginId, renderer.machineId, selectedMachineId, renderer.sourcePluginId)), providerId);
  }

  /** The name a plugin declares where the selected machine's contributions come from; undefined when it is not loaded for that machine. */
  pluginName(pluginId: string, selectedMachineId: string | undefined): string | undefined {
    if (selectedMachineId === undefined) return undefined;
    for (const [runtimePluginId, entry] of this.pluginNames) {
      if (entry.id === pluginId && this.isContributionActive(runtimePluginId, entry.machineId, selectedMachineId, entry.sourcePluginId)) return entry.name;
    }
    return undefined;
  }

  /** The buttons plugins put on transcript messages of the selected machine, in their order. */
  getMessageActions(selectedMachineId: string | undefined): QualifiedMessageActionContribution[] {
    return this.messageActions
      .filter((action) => selectedMachineId !== undefined && this.isContributionActive(action.pluginId, action.machineId, selectedMachineId, action.sourcePluginId))
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  }

  /**
   * The places of a machine that more than one loaded plugin claims, or that carry a choice the
   * reader made, with who claims each. A page address a page's own id answers is never shared.
   */
  providerChoices(machineId: string): ProviderChoice[] {
    const active = (entry: { pluginId: string; machineId?: string; sourcePluginId?: string }): boolean => this.isContributionActive(entry.pluginId, entry.machineId, machineId, entry.sourcePluginId);
    const places = <T extends ProviderSource & { readonly id: QualifiedContributionId }>(position: ProviderPosition, entries: readonly T[], names: (entry: T) => readonly string[]): ProviderChoice[] => {
      const claims = new Map<string, T[]>();
      for (const entry of entries) {
        for (const name of names(entry)) claims.set(name, [...(claims.get(name) ?? []), entry]);
      }
      return [...claims]
        .filter(([name]) => !entries.some((entry) => entry.id === name))
        .map(([name, group]) => this.choices.describe(machineId, position, name, group.map(entry => this.providerOption(entry))))
        .filter((choice) => choice.providers.length > 1 || choice.preferred !== "");
    };
    const workspace = this.workspacePanels.filter(active);
    const global = this.getActiveGlobalPanels(machineId);
    const names = new Set([...workspace, ...global].flatMap(panel => panel.routeAliases ?? []));
    const routes = [...names].flatMap(name => {
      const route = pageRoute(name, machineId, workspace, global, this.choices, panel => this.providerOption(panel));
      if (route?.kind !== "alias") return [];
      return route.choice.providers.length > 1 || route.choice.preferred !== "" ? [route.choice] : [];
    });
    return [
      ...places("Message", this.messageRenderers.filter(active), (entry) => [entry.tag]),
      ...places("Tool", this.toolRenderers.filter(active), (entry) => [entry.toolName]),
      ...places("Code", this.codeFenceRenderers.filter(active), (entry) => [entry.language]),
      ...routes,
    ].sort((left, right) => left.position.localeCompare(right.position) || left.name.localeCompare(right.name));
  }

  private providerOption(entry: ProviderSource): ProviderOption {
    const id = providerId(entry);
    return { id, label: `${this.pluginNames.get(entry.pluginId)?.name ?? entry.pluginId} (${id})` };
  }

  resolvePageRoute(name: string, machineId: string): PageRoute | undefined {
    const workspace = this.workspacePanels.filter(panel => this.isContributionActive(panel.pluginId, panel.machineId, machineId, panel.sourcePluginId));
    return pageRoute(name, machineId, workspace, this.getActiveGlobalPanels(machineId), this.choices, panel => this.providerOption(panel));
  }

  /** The renderer that claims a fence language, or undefined - the plain code block stays. */
  findCodeFenceRenderer(language: string, selectedMachineId: string | undefined): QualifiedCodeFenceRendererContribution | undefined {
    const wanted = language.toLowerCase();
    if (selectedMachineId === undefined) return undefined;
    return this.choices.pick(selectedMachineId, "Code", wanted, this.codeFenceRenderers.filter((renderer) => renderer.language === wanted
      && this.isContributionActive(renderer.pluginId, renderer.machineId, selectedMachineId, renderer.sourcePluginId)), providerId);
  }

  /**
   * Announce a host fact. One plugin throwing must not silence its
   * siblings or the host, so listeners are isolated per call.
   */
  emit(event: PluginLifecycleEvent): void {
    for (const entry of [...(this.listeners.get(event.kind) ?? [])]) {
      try {
        entry.listener(event);
      } catch (error) {
        console.error(`Plugin ${entry.pluginId} failed handling ${event.kind}`, error);
      }
    }
  }

  /** Announce a namespaced browser fact (`sessions.onDid*`, `machines.onDid*`); see PluginFactBus for its delivery. */
  emitFact<K extends PluginFactKind>(kind: K, fact: PluginFactPayloads[K]): void {
    this.facts.emit(kind, fact);
  }

  /**
   * Replace one plugin's configuration and tell only that plugin. A config
   * write for one plugin must not wake every other plugin's listener, and a
   * plugin that never subscribed simply reads the new value next time.
   */
  applyPluginSettings(runtimePluginId: string, settings: PluginSettings): void {
    const frozen = Object.freeze({ ...settings });
    this.settingsByPlugin.set(runtimePluginId, frozen);
    this.emitTo(runtimePluginId, { kind: "settings-changed", settings: frozen });
  }

  /**
   * The page on screen changed (`WorkspacePanel` reports it, `undefined` for none). The plugin whose
   * page went hears `page-hidden`, the plugin whose page came hears `page-shown`, and no other plugin
   * hears either: one plugin never learns what another shows. A page on another machine, or a
   * workspace page drawn for another workspace, is another page: the fact carries the scope it
   * belongs to. Answers whether anything changed, so the host draws the page again only then.
   */
  showPage(page: ShownPage | undefined): boolean {
    const previous = this.shownPage;
    if (previous?.pageId === page?.pageId && previous?.machineId === page?.machineId && previous?.workspaceId === page?.workspaceId && previous?.visit === page?.visit) return false;
    this.shownPage = page;
    if (previous !== undefined) this.emitTo(previous.pluginId, { kind: "page-hidden", ...shownPageScope(previous) });
    if (page !== undefined) this.emitTo(page.pluginId, { kind: "page-shown", ...shownPageScope(page) });
    return true;
  }

  /** What a page's `host.shown()` answers: the same state `showPage` announces, so the two never disagree. */
  isPageShown(pageId: QualifiedContributionId, machineId: string, workspaceId: string | undefined): boolean {
    const shown = this.shownPage;
    return shown?.pageId === pageId && shown.machineId === machineId && shown.workspaceId === workspaceId;
  }

  /** Tell one plugin a fact that is its own, isolated like `emit`. */
  private emitTo(runtimePluginId: string, event: PluginLifecycleEvent): void {
    for (const entry of [...(this.listeners.get(event.kind) ?? [])]) {
      if (entry.pluginId !== runtimePluginId) continue;
      try {
        entry.listener(event);
      } catch (error) {
        console.error(`Plugin ${runtimePluginId} failed handling ${event.kind}`, error);
      }
    }
  }

  pluginSettings(runtimePluginId: string): PluginSettings | undefined {
    return this.settingsByPlugin.get(runtimePluginId);
  }

  /**
   * Unregister a plugin whole. Leaving its contributions on screen while its
   * listeners and state are gone is the worst of both: the surface still
   * offers actions the plugin can no longer answer for.
   */
  dispose(): void {
    this.disposed = true;
    for (const id of [...this.pluginIds]) this.disposePlugin(id);
  }

  disposePlugin(runtimePluginId: string): void {
    if (this.shownPage?.pluginId === runtimePluginId) this.shownPage = undefined;
    this.releasePluginResources(runtimePluginId);
    this.actions = this.actions.filter((entry) => entry.pluginId !== runtimePluginId);
    this.workspacePanels = this.workspacePanels.filter((entry) => entry.pluginId !== runtimePluginId);
    this.globalPanels = this.globalPanels.filter((entry) => entry.pluginId !== runtimePluginId);
    this.workspaceLabels = this.workspaceLabels.filter((entry) => entry.pluginId !== runtimePluginId);
    this.themes = this.themes.filter((entry) => entry.pluginId !== runtimePluginId);
    this.themePairs = this.themePairs.filter((entry) => entry.pluginId !== runtimePluginId);
    this.composerContributions = this.composerContributions.filter((entry) => entry.pluginId !== runtimePluginId);
    this.settingsSections = this.settingsSections.filter((entry) => entry.pluginId !== runtimePluginId);
    this.messageRenderers = this.messageRenderers.filter((entry) => entry.pluginId !== runtimePluginId);
    this.toolRenderers = this.toolRenderers.filter((entry) => entry.pluginId !== runtimePluginId);
    this.messageActions = this.messageActions.filter((entry) => entry.pluginId !== runtimePluginId);
    this.codeFenceRenderers = this.codeFenceRenderers.filter((entry) => entry.pluginId !== runtimePluginId);
    this.activityNotes = this.activityNotes.filter((entry) => entry.pluginId !== runtimePluginId);
    this.navSections = this.navSections.filter((entry) => entry.pluginId !== runtimePluginId);
    this.listLabels = this.listLabels.filter((entry) => entry.pluginId !== runtimePluginId);
    this.listActions = this.listActions.filter((entry) => entry.pluginId !== runtimePluginId);
    this.listSections = this.listSections.filter((entry) => entry.pluginId !== runtimePluginId);
    for (const contributionId of [...this.contributionIds]) {
      if (contributionId.startsWith(`${runtimePluginId}:`)) this.contributionIds.delete(contributionId);
    }
    const entry = this.pluginNames.get(runtimePluginId);
    if (entry?.machineId !== undefined && entry.sourcePluginId !== undefined && !isWorkspaceRegistration(runtimePluginId)) {
      const overrides = this.remoteMachineSpecificPluginIds.get(entry.sourcePluginId);
      overrides?.delete(entry.machineId);
      if (overrides?.size === 0) this.remoteMachineSpecificPluginIds.delete(entry.sourcePluginId);
    }
    this.pluginIds.delete(runtimePluginId);
    this.pluginNames.delete(runtimePluginId);
    this.gatewayPluginIds.delete(runtimePluginId);
    this.gatewayMachineSpecificPluginIds.delete(runtimePluginId);
  }

  private releasePluginResources(runtimePluginId: string): void {
    for (const [kind, entries] of this.listeners) {
      this.listeners.set(kind, entries.filter((entry) => entry.pluginId !== runtimePluginId));
    }
    this.facts.release(runtimePluginId);
    for (const dispose of this.disposers.get(runtimePluginId) ?? []) {
      try {
        dispose();
      } catch (error) {
        console.error(`Plugin ${runtimePluginId} failed while disposing`, error);
      }
    }
    this.disposers.delete(runtimePluginId);
    this.settingsByPlugin.delete(runtimePluginId);
  }

  private async callPluginOperation(path: string, input: unknown): Promise<unknown> {
    if (this.fetchJson === undefined) throw new Error("This host does not offer plugin requests.");
    return await this.fetchJson(path, { method: "POST", body: input ?? {} });
  }

  private subscribe<K extends PluginLifecycleEventKind>(runtimePluginId: string, kind: K, listener: PluginLifecycleListener<K>, binding?: PiWebPluginRegistration["workspaceBinding"]): () => void {
    const entry = {
      pluginId: runtimePluginId,
      listener: (event: PluginLifecycleEvent) => {
        if (binding && ("machineId" in event && event.machineId !== binding.machineId
          || "sessionId" in event && event.sessionId !== binding.sessionId
          || "workspaceId" in event && event.workspaceId !== binding.workspaceId)) return;
        if (eventHasKind(event, kind)) listener(event);
      },
    };
    this.listeners.set(kind, [...(this.listeners.get(kind) ?? []), entry]);
    return () => {
      this.listeners.set(kind, (this.listeners.get(kind) ?? []).filter((candidate) => candidate !== entry));
    };
  }

  private addDisposer(runtimePluginId: string, dispose: () => void): void {
    this.disposers.set(runtimePluginId, [...(this.disposers.get(runtimePluginId) ?? []), dispose]);
  }

  private qualifyCodeFenceRenderer(
    pluginId: string,
    renderer: CodeFenceRendererContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    claimedLanguages: Set<string>,
  ): QualifiedCodeFenceRendererContribution {
    const language = renderer.language.trim().toLowerCase();
    if (language === "") throw new Error(`Code fence renderer ${renderer.id} of ${pluginId} names no language`);
    if (claimedLanguages.has(language)) throw new Error(`Code fence language ${language} is claimed twice by ${pluginId}`);
    claimedLanguages.add(language);
    return {
      ...renderer,
      language,
      id: this.qualify(pluginId, renderer.id, contributionIds),
      pluginId,
      localId: renderer.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  private qualifyToolRenderer(
    pluginId: string,
    renderer: ToolRendererContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    claimedToolNames: Set<string>,
  ): QualifiedToolRendererContribution {
    if (claimedToolNames.has(renderer.toolName)) throw new Error(`Tool ${renderer.toolName} is claimed twice by ${pluginId}`);
    claimedToolNames.add(renderer.toolName);
    return {
      ...renderer,
      id: this.qualify(pluginId, renderer.id, contributionIds),
      pluginId,
      localId: renderer.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  /** One action per plugin per role: a row never carries two buttons of one plugin. */
  private qualifyMessageAction(
    pluginId: string,
    action: MessageActionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    claimedRoles: Set<string>,
  ): QualifiedMessageActionContribution {
    if (action.roles.length === 0) throw new Error(`Message action ${action.id} of ${pluginId} names no role`);
    for (const role of action.roles) {
      if (claimedRoles.has(role)) throw new Error(`Message action ${action.id} of ${pluginId} names ${role}, which another of its actions already names`);
      claimedRoles.add(role);
    }
    return {
      ...action,
      roles: [...action.roles],
      id: this.qualify(pluginId, action.id, contributionIds),
      pluginId,
      localId: action.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  private qualifyMessageRenderer(
    pluginId: string,
    renderer: MessageRendererContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    claimedTags: Set<string>,
  ): QualifiedMessageRendererContribution {
    if (claimedTags.has(renderer.tag)) throw new Error(`Message tag ${renderer.tag} is claimed twice by ${pluginId}`);
    claimedTags.add(renderer.tag);
    return {
      ...renderer,
      id: this.qualify(pluginId, renderer.id, contributionIds),
      pluginId,
      localId: renderer.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  private qualifyActivityNote(
    pluginId: string,
    note: ActivityNoteContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedActivityNoteContribution {
    return {
      ...note,
      id: this.qualify(pluginId, note.id, contributionIds),
      pluginId,
      localId: note.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  /**
   * A `sessionSections` entry, kept for compatibility, as the one section of a `listSections`
   * contribution on the sessions list (r150), so both spellings share one containment, ordering and
   * scope rule. Its claim still sees the session as a `SessionSectionSubject`.
   */
  private qualifySessionSection(
    pluginId: string,
    section: SessionSectionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedListSectionContribution {
    const id = this.qualify(pluginId, section.id, contributionIds);
    const adapted: ListSection = Object.freeze({
      id: section.id,
      title: section.title,
      order: section.order,
      ...(section.foldedByDefault === true ? { foldedByDefault: true } : {}),
      claims: (item: ListItem) => item.list === "sessions" && section.claims(sessionSectionSubjectOf(item)),
    });
    return { id, list: "sessions", sections: () => [adapted], pluginId, localId: section.id, ...scopeOf(machineId, sourcePluginId) };
  }

  private qualifySettingsSection(
    pluginId: string,
    section: SettingsSectionContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedSettingsSectionContribution {
    return {
      ...section,
      id: this.qualify(pluginId, section.id, contributionIds),
      pluginId,
      localId: section.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  getWorkspacePanels(): QualifiedWorkspacePanelContribution[] {
    return [...this.workspacePanels].sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  }

  /** Global pages, in the order Go to lists them (docs/design/go-to-scopes.md). */
  getGlobalPanels(): QualifiedGlobalPanelContribution[] {
    return [...this.globalPanels].sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
  }

  /** The global pages active on the selected machine, visible or not; `visible` decides only what Go to offers. A fleet page is active on every machine. */
  getActiveGlobalPanels(selectedMachineId: string): QualifiedGlobalPanelContribution[] {
    return this.getGlobalPanels().filter((panel) => this.isGlobalPanelActive(panel.scope, panel.pluginId, panel.machineId, selectedMachineId, panel.sourcePluginId));
  }

  /** A route's page id when it names an active global page on the selected machine: by id, by an alias one page answers, or by an alias several answer once the reader chose among them. */
  resolveGlobalPanelRouteId(value: string, selectedMachineId: string): QualifiedContributionId | undefined {
    const active = this.getActiveGlobalPanels(selectedMachineId);
    const exact = active.find((panel) => panel.id === value);
    if (exact !== undefined) return exact.id;
    const aliases = active.filter((panel) => panel.routeAliases?.includes(value) === true);
    const choice = this.choices.pick(selectedMachineId, "Global route", value, aliases, providerId);
    if (choice === undefined && aliases.length > 1) console.warn(`Ambiguous PI WEB global page route: ${value}`);
    return choice?.id;
  }

  resolveWorkspacePanelRouteId(value: string, selectedMachineId: string): QualifiedContributionId | undefined {
    const activePanels = this.workspacePanels.filter((panel) => this.isContributionActive(panel.pluginId, panel.machineId, selectedMachineId, panel.sourcePluginId));
    const exact = activePanels.find((panel) => panel.id === value);
    if (exact !== undefined) return exact.id;
    const aliases = activePanels.filter((panel) => panel.routeAliases?.includes(value) === true);
    const choice = this.choices.pick(selectedMachineId, "Workspace route", value, aliases, providerId);
    if (choice === undefined && aliases.length > 1) console.warn(`Ambiguous PI WEB workspace panel route: ${value}`);
    return choice?.id;
  }

  async invalidateWorkspacePanels(context: WorkspacePanelContext, panelId?: QualifiedContributionId): Promise<void> {
    await Promise.all(this.workspacePanels.map(async (panel) => {
      if (panel.onInvalidate === undefined || (panelId !== undefined && panel.id !== panelId)) return;
      try {
        await panel.onInvalidate(context);
      } catch (error) {
        console.warn(`Failed to invalidate PI WEB plugin panel ${panel.id}`, error);
      }
    }));
  }

  getThemes(): QualifiedThemeContribution[] {
    return [...this.themes].sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
  }

  getThemePairs(): QualifiedThemePairContribution[] {
    return [...this.themePairs].sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
  }

  getWorkspaceLabelItems(context: WorkspaceLabelContext): WorkspaceLabelItem[] {
    return [...this.workspaceLabels]
      .sort((left, right) => (left.order ?? 1000) - (right.order ?? 1000) || left.id.localeCompare(right.id))
      .flatMap((contribution) => {
        if (askPluginOr(contribution, "visible", "it draws no items", () => contribution.visible?.(context), () => false) === false) return [];
        return askPlugin(contribution, "items", "it draws no items", () => labelItemsAnswer(contribution, contribution.items(context))) ?? [];
      });
  }

  private qualifyAction(
    pluginId: string,
    action: PluginAction,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): RegisteredPluginAction {
    const id = this.qualify(pluginId, action.id, contributionIds);
    const sourceId = `${sourcePluginId ?? pluginId}:${action.id}`;
    const shortcutAliases = this.parseShortcutAliases(id, action.shortcutAliases, sourceId);
    return {
      ...action,
      id,
      pluginId,
      localId: action.id,
      ...(shortcutAliases.length === 0 ? {} : { shortcutAliases }),
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  private qualifyWorkspacePanel(
    pluginId: string,
    panel: WorkspacePanelContribution,
    registration: Pick<PiWebPluginRegistration, "machineId" | "sourcePluginId" | "sessionCommands">,
    backendRevision: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    lifetime: AbortSignal,
  ): QualifiedWorkspacePanelContribution {
    const { machineId, sourcePluginId } = registration;
    const id = this.qualify(pluginId, panel.id, contributionIds);
    const badge = panel.badge;
    const visible = panel.visible;
    const onInvalidate = panel.onInvalidate;
    const binding = workspacePluginBinding(pluginId, sourcePluginId, backendRevision, registration.sessionCommands);
    this.lifetimes.set(binding, lifetime);
    const sourceId = `${sourcePluginId ?? pluginId}:${panel.id}`;
    const routeAliases = this.parseRouteAliases(id, panel.routeAliases, sourceId);
    const toolbar = panel.toolbar;
    const owner = { id };
    const bound = (context: WorkspacePanelContext): WorkspacePanelContext => this.withPageShown(workspacePanelContextFor(context, binding), id, context.workspace.id);
    return {
      ...panel,
      id,
      pluginId,
      localId: panel.id,
      ...(routeAliases.length === 0 ? {} : { routeAliases }),
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
      visible: (context: WorkspacePanelContext) => this.isContributionActive(pluginId, machineId, context.machine.id, sourcePluginId) && askPluginOr(owner, "visible", "the page is not offered", () => visible?.(bound(context)) ?? true, () => false),
      ...(badge === undefined ? {} : { badge: (context: WorkspacePanelContext) => this.isContributionActive(pluginId, machineId, context.machine.id, sourcePluginId) ? askPlugin(owner, "badge", "the page shows no badge", () => badge(bound(context))) : undefined }),
      ...(onInvalidate === undefined ? {} : { onInvalidate: (context: WorkspacePanelContext) => this.isContributionActive(pluginId, machineId, context.machine.id, sourcePluginId) ? onInvalidate(bound(context)) : undefined }),
      ...(toolbar === undefined ? {} : { toolbar: (context: WorkspacePanelContext) => askPlugin(owner, "toolbar", "the page draws without its toolbar", () => toolbar(bound(context))) }),
      render: (context: WorkspacePanelContext) => askPluginOr(owner, "render", "the page draws a note in its place", () => panel.render(bound(context)), (error) => pluginPageDrawFailure(panel.title, error)),
    };
  }

  /**
   * A global page bound to its plugin: each callback is handed the context with that plugin's own
   * fleet, so what the page subscribes to is dropped with the plugin that subscribed.
   */
  private qualifyGlobalPanel(
    pluginId: string,
    panel: GlobalPanelContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    fleet: PluginFleet | undefined,
    lifetime: AbortSignal,
  ): QualifiedGlobalPanelContribution {
    const id = this.qualify(pluginId, panel.id, contributionIds);
    const { visible, badge, toolbar, render } = panel;
    const scope = panel.scope === "fleet" ? "fleet" : "machine";
    const routeAliases = this.parseRouteAliases(id, panel.routeAliases, `${sourcePluginId ?? pluginId}:${panel.id}`);
    const bound = (context: GlobalPanelContext): GlobalPanelContext => {
      const scoped = globalPanelScopes.get(context)?.(lifetime) ?? context;
      return this.withPageShown(fleet === undefined ? scoped : { ...scoped, fleet }, id, undefined);
    };
    const active = (context: GlobalPanelContext) => this.isGlobalPanelActive(scope, pluginId, machineId, context.machine.id, sourcePluginId);
    const owner = { id };
    return {
      ...panel,
      id,
      pluginId,
      localId: panel.id,
      scope,
      ...(routeAliases.length === 0 ? {} : { routeAliases }),
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
      visible: (context: GlobalPanelContext) => active(context) && askPluginOr(owner, "visible", "the page is not offered", () => visible?.(bound(context)) ?? true, () => false),
      ...(badge === undefined ? {} : { badge: (context: GlobalPanelContext) => active(context) ? askPlugin(owner, "badge", "the page shows no badge", () => badge(bound(context))) : undefined }),
      ...(toolbar === undefined ? {} : { toolbar: (context: GlobalPanelContext) => askPlugin(owner, "toolbar", "the page draws without its toolbar", () => toolbar(bound(context))) }),
      render: (context: GlobalPanelContext) => askPluginOr(owner, "render", "the page draws a note in its place", () => render(bound(context)), (error) => pluginPageDrawFailure(panel.title, error)),
    };
  }

  /** A page's context whose `host.shown()` answers for that page on the context's machine and, for a workspace page, its workspace. */
  private withPageShown<C extends { readonly machine: { readonly id: string }; readonly host: WorkspaceHost }>(context: C, pageId: QualifiedContributionId, workspaceId: string | undefined): C {
    const machineId = context.machine.id;
    return { ...context, host: { ...context.host, shown: () => context.host.visit?.aborted !== true && this.isPageShown(pageId, machineId, workspaceId) } };
  }

  /**
   * A fleet page is brought by this server's own copy of its plugin, or, for a plugin this server
   * lacks, by the first remote machine copy that registers it. A remote copy registered before the
   * local one stays listed; isGlobalPanelActive hides it once the local copy arrives.
   */
  private bringsFleetPage(machineId: string | undefined, sourcePluginId: string, localId: string): boolean {
    if (machineId === undefined) return true;
    if (this.gatewayPluginIds.has(sourcePluginId)) return false;
    return !this.globalPanels.some((panel) => panel.scope === "fleet" && panel.localId === localId && (panel.sourcePluginId ?? panel.pluginId) === sourcePluginId);
  }

  /** A fleet page stands on every machine, unless this server's own copy of its plugin now brings it; a machine page follows its machine. */
  private isGlobalPanelActive(scope: GlobalPanelContribution["scope"], pluginId: string, machineId: string | undefined, selectedMachineId: string, sourcePluginId: string | undefined): boolean {
    if (scope !== "fleet") return this.isContributionActive(pluginId, machineId, selectedMachineId, sourcePluginId);
    return machineId === undefined || !this.gatewayPluginIds.has(sourcePluginId ?? pluginId);
  }

  private qualifyWorkspaceLabelContribution(
    pluginId: string,
    contribution: WorkspaceLabelContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    backendRevision: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
    lifetime: AbortSignal,
  ): QualifiedWorkspaceLabelContribution {
    const id = this.qualify(pluginId, contribution.id, contributionIds);
    const visible = contribution.visible;
    const items = contribution.items;
    const binding = workspacePluginBinding(pluginId, sourcePluginId, backendRevision);
    this.lifetimes.set(binding, lifetime);
    return {
      ...contribution,
      id,
      pluginId,
      localId: contribution.id,
      ...(machineId === undefined ? {} : { machineId }),
      visible: (context) => this.isContributionActive(pluginId, machineId, context.machine.id, sourcePluginId) && (visible?.(workspaceLabelContextFor(context, binding)) ?? true),
      items: (context) => this.isContributionActive(pluginId, machineId, context.machine.id, sourcePluginId) ? items(workspaceLabelContextFor(context, binding)) : [],
    };
  }

  private qualifyComposerContribution(
    pluginId: string,
    contribution: ComposerContribution,
    machineId: string | undefined,
    sourcePluginId: string | undefined,
    contributionIds: Set<QualifiedContributionId>,
  ): QualifiedComposerContribution {
    const id = this.qualify(pluginId, contribution.id, contributionIds);
    return {
      ...contribution,
      id,
      pluginId,
      localId: contribution.id,
      ...(machineId === undefined ? {} : { machineId }),
      ...(sourcePluginId === undefined ? {} : { sourcePluginId }),
    };
  }

  private qualifyTheme(pluginId: string, theme: ThemeContribution, contributionIds: Set<QualifiedContributionId>): QualifiedThemeContribution {
    if (theme.replacedBy !== undefined && !isQualifiedContributionId(theme.replacedBy)) throw new Error(`Invalid theme replacement in ${pluginId}:${theme.id}: ${String(theme.replacedBy)} is not a qualified id`);
    const id = this.qualify(pluginId, theme.id, contributionIds);
    return { ...theme, id, pluginId, localId: theme.id };
  }

  private qualifyThemePair(pluginId: string, pair: ThemePairContribution, contributionIds: Set<QualifiedContributionId>): QualifiedThemePairContribution {
    const id = this.qualify(pluginId, pair.id, contributionIds);
    return {
      ...pair,
      id,
      pluginId,
      localId: pair.id,
      light: this.qualifyReference(pluginId, pair.light),
      dark: this.qualifyReference(pluginId, pair.dark),
    };
  }

  private qualify(pluginId: string, localId: string, contributionIds: Set<QualifiedContributionId>): QualifiedContributionId {
    this.validateLocalId(localId);
    const qualified: QualifiedContributionId = `${pluginId}:${localId}`;
    if (this.contributionIds.has(qualified) || contributionIds.has(qualified)) throw new Error(`Duplicate contribution id: ${qualified}`);
    contributionIds.add(qualified);
    return qualified;
  }

  private qualifyReference(pluginId: string, localId: string): QualifiedContributionId {
    this.validateLocalId(localId);
    return `${pluginId}:${localId}`;
  }

  private isContributionActive(pluginId: string, machineId: string | undefined, selectedMachineId: string, sourcePluginId: string | undefined): boolean {
    if (machineId === undefined) return !this.isGatewayPluginHiddenForMachine(pluginId, selectedMachineId);
    return machineId === selectedMachineId && (isWorkspaceRegistration(pluginId) || !this.isRemotePluginHiddenByGateway(sourcePluginId, machineId));
  }

  private isRemoteDuplicateHiddenByGateway(sourcePluginId: string | undefined, machineId: string | undefined, machineSpecific: boolean): boolean {
    return sourcePluginId !== undefined
      && machineId !== undefined
      && this.gatewayPluginIds.has(sourcePluginId)
      && !this.gatewayMachineSpecificPluginIds.has(sourcePluginId)
      && !machineSpecific;
  }

  private isRemotePluginHiddenByGateway(sourcePluginId: string | undefined, machineId: string): boolean {
    if (sourcePluginId === undefined) return false;
    if (this.gatewayMachineSpecificPluginIds.has(sourcePluginId)) return false;
    if (this.remoteMachineSpecificPluginIds.get(sourcePluginId)?.has(machineId) === true) return false;
    return this.gatewayPluginIds.has(sourcePluginId);
  }

  private isGatewayPluginHiddenForMachine(pluginId: string, machineId: string): boolean {
    return machineId !== "local" && (
      this.gatewayMachineSpecificPluginIds.has(pluginId)
      || this.remoteMachineSpecificPluginIds.get(pluginId)?.has(machineId) === true
    );
  }

  private parseShortcutAliases(id: QualifiedContributionId, aliases: readonly string[] | undefined, sourceId: string): QualifiedContributionId[] {
    const parsed = [...new Set([...(aliases ?? []), sourceId])].filter((alias) => alias !== id);
    const invalid = parsed.find((alias) => !isQualifiedContributionId(alias));
    if (invalid !== undefined) throw new Error(`Invalid shortcut alias for ${id}: ${invalid}`);
    return parsed.filter(isQualifiedContributionId);
  }

  private parseRouteAliases(id: QualifiedContributionId, aliases: readonly string[] | undefined, sourceId: string): string[] {
    const parsed = [...new Set([...(aliases ?? []), sourceId])].filter((alias) => alias !== id);
    for (const alias of parsed) {
      if (!routeAliasPattern.test(alias)) throw new Error(`Invalid page route alias for ${id}: ${alias}`);
    }
    return parsed;
  }

  private validatePluginId(pluginId: string): void {
    if (!idPattern.test(pluginId)) throw new Error(`Invalid plugin id: ${pluginId}`);
  }

  private validateLocalId(localId: string): void {
    if (!localIdPattern.test(localId)) throw new Error(`Invalid contribution id: ${localId}`);
  }

  private parseBackendRevision(pluginId: string, value: unknown): string | undefined {
    if (value === undefined) return undefined;
    try {
      return requirePluginBackendRevision(value);
    } catch {
      throw new Error(`Invalid plugin backend revision for ${pluginId}`);
    }
  }

  private parseMachineSpecific(pluginId: string, value: unknown): boolean {
    if (value === undefined) return false;
    if (typeof value !== "boolean") throw new Error(`Invalid plugin machineSpecific value for ${pluginId}: ${formatUnknownValue(value)}`);
    return value;
  }
}

/** The page `WorkspacePanel` has on screen, with the plugin it belongs to, the machine it is drawn for and, for a workspace page, the workspace (absent for a global page). */
export interface ShownPage {
  readonly visit?: AbortSignal;
  readonly pageId: QualifiedContributionId;
  readonly pluginId: string;
  readonly machineId: string;
  readonly workspaceId: string | undefined;
}

/** What `page-shown` and `page-hidden` name: the page, its machine and, for a workspace page, its workspace. */
function shownPageScope(page: ShownPage): { pageId: QualifiedContributionId; machineId: string; workspaceId?: string } {
  return { pageId: page.pageId, machineId: page.machineId, ...(page.workspaceId === undefined ? {} : { workspaceId: page.workspaceId }) };
}

/** Where each plugin's fleet comes from: one per registration, released with it. */
export interface PluginFleetSource {
  open(): { readonly fleet: PluginFleet; readonly dispose: () => void };
  /**
   * `true` when a plugin starts listening to `machines.onDidChangeReachability`: every machine is
   * checked once. `false` when no plugin listens any more: plugins then read reachability as
   * `checking` unless a Machines list shows the machines.
   */
  watchReachability(wanted: boolean): void;
}

export function installGlobalPanelScope(context: GlobalPanelContext, scope: (owner: AbortSignal) => GlobalPanelContext): GlobalPanelContext {
  globalPanelScopes.set(context, scope);
  return context;
}

function workspacePanelContextFor(context: WorkspacePanelContext, binding: WorkspacePluginBinding): WorkspacePanelContext {
  return workspacePanelScopes.get(context)?.(binding) ?? context;
}

function workspaceLabelContextFor(context: WorkspaceLabelContext, binding: WorkspacePluginBinding): WorkspaceLabelContext {
  return workspaceLabelScopes.get(context)?.(binding) ?? context;
}

export function installPluginRuntimeScope(context: PluginRuntimeContext, scope: (pluginId: string, owner?: AbortSignal) => PluginRuntimeContext): PluginRuntimeContext {
  pluginRuntimeScopes.set(context, scope);
  return context;
}

/**
 * Where a registration's declared operations are answered (B50): on the machine the registration
 * belongs to, under the plugin's source id, which is the id that machine's catalog knows (a gateway
 * registration's source id is its runtime id). A machine-scoped registration used to post
 * `api/plugins/machine.<hex>.<id>` to the gateway's daemon, which only knows its own catalog's ids
 * and answered 404, so every operation of a remote machine's plugins failed.
 */
function pluginOperationPath(machineId: string | undefined, sourcePluginId: string, operation: string): string {
  return `${pluginsPath(machineId)}/${encodeURIComponent(sourcePluginId)}/${encodeURIComponent(operation)}`;
}

export function installWorkspacePanelScope(
  context: WorkspacePanelContext,
  scope: (binding: WorkspacePluginBinding) => WorkspacePanelContext,
): WorkspacePanelContext {
  workspacePanelScopes.set(context, scope);
  return context;
}

export function installWorkspaceLabelScope(
  context: WorkspaceLabelContext,
  scope: (binding: WorkspacePluginBinding) => WorkspaceLabelContext,
): WorkspaceLabelContext {
  workspaceLabelScopes.set(context, scope);
  return context;
}

interface ProviderSource {
  readonly pluginId: string;
  readonly sourcePluginId?: string | undefined;
  readonly localId: string;
}

/** A provider as a display choice names it: the package's plugin id, which a machine's copy and the gateway's share, and the contribution's own id. */
function providerId(entry: ProviderSource): string {
  const owner = isWorkspaceRegistration(entry.pluginId) ? entry.pluginId : entry.sourcePluginId ?? entry.pluginId;
  return `${owner}:${entry.localId}`;
}

function workspacePluginBinding(
  registrationPluginId: string,
  sourcePluginId: string | undefined,
  backendRevision: string | undefined,
  sessionCommands?: readonly string[],
): WorkspacePluginBinding {
  return Object.freeze({
    registrationPluginId,
    sourcePluginId: sourcePluginId ?? registrationPluginId,
    ...(backendRevision === undefined ? {} : { backendRevision }),
    ...(sessionCommands === undefined || sessionCommands.length === 0 ? {} : { sessionCommands: Object.freeze([...sessionCommands]) }),
  });
}

function addMappedSetValue(map: Map<string, Set<string>>, key: string, value: string): void {
  const existing = map.get(key);
  if (existing === undefined) map.set(key, new Set([value]));
  else existing.add(value);
}

const LABEL_ITEM_SHAPES: Readonly<Record<WorkspaceLabelItem["type"], (value: Readonly<Record<string, unknown>>) => boolean>> = {
  text: (value) => typeof value["text"] === "string",
  link: (value) => typeof value["text"] === "string" && typeof value["href"] === "string",
  render: (value) => typeof value["render"] === "function",
};

function isWorkspaceLabelItem(value: unknown): value is WorkspaceLabelItem {
  if (typeof value !== "object" || value === null) return false;
  const fields: Readonly<Record<string, unknown>> = { type: Reflect.get(value, "type"), text: Reflect.get(value, "text"), href: Reflect.get(value, "href"), render: Reflect.get(value, "render") };
  const type = fields["type"];
  return (type === "text" || type === "link" || type === "render") && LABEL_ITEM_SHAPES[type](fields);
}

/**
 * A workspace label's `items` answer as the well-formed items it must be, or a throw the containment
 * logs: a JavaScript plugin can return anything. A `render` item is drawn later, inside the
 * workspace list's own render, so its call is contained too: a throw there draws that item empty.
 */
function labelItemsAnswer(contribution: QualifiedWorkspaceLabelContribution, items: WorkspaceLabelItem[]): WorkspaceLabelItem[] {
  const answer: unknown = items;
  if (!Array.isArray(answer)) throw new Error("the answer is not an array");
  return answer.map((item: unknown): WorkspaceLabelItem => {
    if (!isWorkspaceLabelItem(item)) throw new Error("the answer holds an item that is not a text, link or render item");
    if (item.type !== "render") return item;
    const render = item.render;
    return { type: "render", render: () => askPluginOr(contribution, "render of an item", "that item draws nothing", () => render(), () => html``) };
  });
}

/** A list contribution names one of the Navigate lists; a JavaScript plugin naming another fails its registration. */
function requireListKind(contributionId: QualifiedContributionId, list: unknown): ListKind {
  if (!isListKind(list)) throw new Error(`List contribution ${contributionId} names an unknown list: ${formatUnknownValue(list)} (expected ${LIST_KINDS.join(", ")})`);
  return list;
}

/** A session item as a `sessionSections` claim has always seen it. */
function sessionSectionSubjectOf(item: Extract<ListItem, { readonly list: "sessions" }>): SessionSectionSubject {
  return Object.freeze({ sessionId: item.sessionId, machineId: item.machineId, cwd: item.cwd, name: item.name, pinned: item.pinned, archived: item.archived });
}

/** A list contribution's callback the host calls on every draw; a JavaScript plugin leaving it out fails its registration rather than every draw. */
function requireFunction<T>(contributionId: QualifiedContributionId, member: string, value: T): T {
  const candidate: unknown = value;
  if (typeof candidate !== "function") throw new Error(`List contribution ${contributionId} has no ${member} function`);
  return value;
}

function scopeOf(machineId: string | undefined, sourcePluginId: string | undefined): { machineId?: string; sourcePluginId?: string } {
  return { ...(machineId === undefined ? {} : { machineId }), ...(sourcePluginId === undefined ? {} : { sourcePluginId }) };
}

function isQualifiedContributionId(value: string): value is QualifiedContributionId {
  return qualifiedContributionIdPattern.test(value);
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

function runtimeContextMachineId(context: PluginRuntimeContext): string {
  return context.state.selectedMachine?.id ?? "local";
}
