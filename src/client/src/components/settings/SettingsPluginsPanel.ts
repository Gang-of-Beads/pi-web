import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { BASIC_DISPLAY, type ProviderChoice, type ProviderVerdict } from "../../plugins/providerChoices";
import { frontendChoiceVerdict, type FrontendChoiceVerdict, type FrontendChoiceView } from "../../frontends/frontendChoice";
import { settingsControlStyles } from "./settingsControlStyles.js";
import { customElement, property } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import type { PiWebConfigResponse, PiWebPluginInfo, PiWebPluginsResponse } from "../../api";
import { PI_WEB_PLUGIN_RECOVERY_COMMANDS } from "../../../../shared/pluginRecoveryCommands";
import type { PiPackageInfo, PiPackagesResponse, PiWebPluginModelUse } from "../../../../shared/apiTypes";
import "./SettingsPanelFrame";
import type { SettingsNotice } from "./SettingsPanelFrame";
import { interactiveSurfaceStyles } from "../shared";

export type SettingsPluginRow = PiWebPluginInfo & { configOnly: boolean; editable: boolean };

const tokenCount = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** A granted model's use since the session daemon started; a cost no provider reported is said so, never shown as $0. */
function modelUseLine(use: PiWebPluginModelUse): string {
  const head = `Model ${use.model}: ${String(use.calls)} ${use.calls === 1 ? "call" : "calls"}`;
  if (use.calls === 0) return `${head} since the session daemon started`;
  const priced = use.calls - use.unpricedCalls;
  const cost = priced === 0
    ? "cost not reported"
    : `$${use.reportedCostUsd.toFixed(2)} as reported${use.unpricedCalls === 0 ? "" : `, ${String(use.unpricedCalls)} without a cost`}`;
  return `${head}, ${tokenCount.format(use.inputTokens + use.outputTokens)} tokens (${cost}) since the session daemon started`;
}

/** What the reader is told under each shared place, by why it is drawn the way it is. */
const PROVIDER_VERDICT_WORDS: Readonly<Record<ProviderVerdict["why"], (using: string, basicOffered: boolean) => string>> = {
  chosen: (using) => `Using ${using}.`,
  only: (using) => `Using ${using}, the only plugin loaded for it.`,
  basic: () => "Showing PI WEB's own content, as you chose.",
  undecided: (_using, basicOffered) => basicOffered
    ? "Several plugins draw this. PI WEB's own content shows until you choose one."
    : "Several pages answer to this address. It opens none of them until you choose one.",
  away: (using, basicOffered) => `${using} is not loaded. ${basicOffered ? "PI WEB's own content shows" : "The address opens nothing"} until it returns or you choose again.`,
};

/** What the reader is told under the frontend choice, by what draws the page and why. */
const FRONTEND_VERDICT_WORDS: Readonly<Record<FrontendChoiceVerdict, (chosen: string) => string>> = {
  own: () => "PI WEB's own frontend draws this page.",
  chosen: (chosen) => `${chosen} draws this page from the next load. If it does not start, PI WEB's own frontend takes that load and says why, and ?frontend=default in the address loads PI WEB's own at any time. Where the address cannot be edited, turning its plugin off from another browser does the same.`,
  away: (chosen) => `${chosen} is not loaded. PI WEB's own frontend draws the page until it returns or you choose again.`,
  forced: (chosen) => `${chosen} is saved. This address uses PI WEB's own frontend (frontend=default). Choose a frontend to use when Settings closes.`,
};

@customElement("settings-plugins-panel")
export class SettingsPluginsPanel extends LitElement {
  @property({ attribute: false }) providerChoices: readonly ProviderChoice[] = [];
  @property({ attribute: false }) onProviderChange?: () => void;
  @property({ attribute: false }) frontendChoice: FrontendChoiceView | undefined;
  @property({ attribute: false }) pluginsResponse: PiWebPluginsResponse | undefined;
  @property({ attribute: false }) configResponse: PiWebConfigResponse | undefined;
  /** The machine's installed Pi packages; undefined until they are read, which is not "none". */
  @property({ attribute: false }) packagesResponse: PiPackagesResponse | undefined;
  @property({ type: Boolean }) loading = false;
  @property({ type: Boolean }) saving = false;
  @property({ type: Boolean }) recoveryCommandsSupported = false;
  @property() error = "";
  @property() savedMessage = "";
  /** A plugin change was saved this visit; the page reloads when Settings closes (owner, 2026-10-04). */
  @property({ type: Boolean }) reloadOnClose = false;
  @property() targetLabel = "local (local gateway)";
  @property({ attribute: false }) onReload?: () => void | Promise<void>;
  @property({ attribute: false }) onTogglePlugin?: (pluginId: string, enabled: boolean) => void | Promise<void>;
  /** Why a plugin of this machine did not load or register in this browser, by plugin id (B38). */
  @property({ attribute: false }) browserFailures: ReadonlyMap<string, string> | undefined;

  override render(): TemplateResult {
    const plugins = settingsPluginRows(this.pluginsResponse, this.configResponse);
    const hasPluginResponse = this.pluginsResponse !== undefined;
    return html`
      <settings-panel-frame
        heading="PI WEB Plugins"
        .description=${pluginsDescription(this.targetLabel)}
        actionLabel="Reload"
        actionTitle=${`Reload PI WEB plugins from ${this.targetLabel}`}
        .actionDisabled=${this.loading}
        .notices=${this.panelNotices(plugins.length > 0)}
        .onAction=${this.onReload}
      >
        ${this.renderFrontendChoice()}
        ${this.renderProviders()}
        ${this.renderPanelContent(plugins, hasPluginResponse)}
      </settings-panel-frame>
    `;
  }

  /** Which frontend draws the page: offered once a plugin brings one, and kept on show while a choice is stored. */
  private renderFrontendChoice(): TemplateResult | typeof nothing {
    const view = this.frontendChoice;
    if (view === undefined || (view.options.length === 0 && view.chosen === "")) return nothing;
    const verdict = frontendChoiceVerdict(view);
    const chosen = view.options.find((option) => option.id === view.chosen)?.title ?? view.chosen;
    return html`<section class="section-card providers" aria-label="Frontend">
      <h3>Frontend</h3>
      <small>A plugin can draw the whole page in place of PI WEB's own frontend. Your choice is kept in this browser.</small>
      <div class="provider">
        <label for="frontend-choice">This page is drawn by</label>
        <select id="frontend-choice" aria-describedby="frontend-choice-says" @change=${(event: Event) => {
          if (!(event.currentTarget instanceof HTMLSelectElement)) return;
          view.choose(event.currentTarget.value);
          this.onProviderChange?.();
        }}>
          ${verdict === "forced" ? html`<option value="forced" .selected=${live(true)} disabled>Default for this address</option>` : nothing}
          <option value="" .selected=${live(view.chosen === "")}>PI WEB's own frontend</option>
          ${verdict === "away" ? html`<option value=${view.chosen} .selected=${live(true)} disabled>${view.chosen} (not loaded)</option>` : nothing}
          ${view.options.map((option) => html`<option value=${option.id} .selected=${live(verdict !== "forced" && view.chosen === option.id)}>${option.title} (${option.id})</option>`)}
        </select>
        <small id="frontend-choice-says">${FRONTEND_VERDICT_WORDS[verdict](chosen)}</small>
      </div>
    </section>`;
  }

  /** The places several plugins claim: the reader decides each; the plugins all stay loaded. */
  private renderProviders(): TemplateResult | typeof nothing {
    if (this.providerChoices.length === 0) return nothing;
    return html`<section class="section-card providers" aria-label="Display choices">
      <h3>Display choices</h3>
      <small>More than one plugin can draw these on ${this.targetLabel}. Your choice is kept in this browser, and every plugin keeps running.</small>
      ${this.providerChoices.map((row, index) => this.renderProvider(row, index))}
    </section>`;
  }

  private renderProvider(row: ProviderChoice, index: number): TemplateResult {
    const { preferred, providers, verdict } = row;
    const using = verdict.kind === "provider" ? providers.find((provider) => provider.id === verdict.id)?.label ?? verdict.id : preferred;
    const id = `provider-${String(index)}`;
    return html`<div class="provider">
      <label for=${id}>${row.position}: ${row.name}</label>
      <select id=${id} aria-describedby="${id}-says" @change=${(event: Event) => {
        if (!(event.currentTarget instanceof HTMLSelectElement)) return;
        row.choose(event.currentTarget.value);
        this.onProviderChange?.();
      }}>
        <option value="" .selected=${live(preferred === "")}>Automatic</option>
        ${row.basicOffered ? html`<option value=${BASIC_DISPLAY} .selected=${live(preferred === BASIC_DISPLAY)}>PI WEB's own content</option>` : nothing}
        ${verdict.why === "away" ? html`<option value=${preferred} .selected=${live(true)} disabled>${preferred} (not loaded)</option>` : nothing}
        ${providers.map((provider) => html`<option value=${provider.id} .selected=${live(preferred === provider.id)}>${provider.label}</option>`)}
      </select>
      <small id="${id}-says">${PROVIDER_VERDICT_WORDS[verdict.why](using, row.basicOffered)}</small>
    </div>`;
  }

  private panelNotices(showTrustedCodeWarning: boolean): readonly SettingsNotice[] {
    const notices: SettingsNotice[] = [];
    if (this.error !== "") notices.push({ type: "error", content: this.error });
    if (this.shouldShowConfigUnavailableNotice(showTrustedCodeWarning)) {
      notices.push({ type: "availability", content: "Configuration is not loaded yet; PI WEB keeps trying. Plugins can be switched once it loads." });
    }
    if (this.savedMessage !== "") notices.push({ type: "success", content: this.savedNotice() });
    if (this.reloadOnClose) notices.push({ type: "info", content: "Browser plugin changes apply when you close Settings: the page reloads then." });

    const runtime = this.pluginsResponse?.serverRuntime;
    if (runtime?.status === "unavailable") {
      notices.push({
        type: "availability",
        title: "Active server-plugin state unavailable",
        content: html`Desired config remains editable, but PI WEB cannot verify the sessiond snapshot. ${runtime.message ?? "Restart or reconnect sessiond, then reload."}`,
      });
    } else if (runtime?.status === "incompatible") {
      notices.push({
        type: "error",
        title: "Plugin lifecycle version mismatch",
        content: html`${runtime.message ?? "The web process and session daemon do not support the same plugin lifecycle protocol."} Update and restart both components before loading server-backed browser plugins.`,
      });
    }
    if (runtime?.safeStart !== undefined) {
      notices.push({
        type: "warning",
        title: "Server-plugin safe mode active",
        content: runtime.safeStart === "bundled-only"
          ? html`Only bundled server plugins were imported. Clear safe mode with <code>${runtime.recovery.clearSafeStart}</code>.`
          : html`No server plugins were imported; projects still open as plain folders. Clear safe mode with <code>${runtime.recovery.clearSafeStart}</code>.`,
      });
    }
    if (runtime?.desiredSafeStart !== undefined && runtime.desiredSafeStart !== (runtime.safeStart ?? "off")) {
      notices.push({
        type: "warning",
        title: "Safe-mode restart pending",
        content: runtime.desiredSafeStart === "off"
          ? "Safe start is cleared in offline config but remains active until sessiond restarts."
          : `Offline config requests ${runtime.desiredSafeStart} safe start. It takes effect before plugin import on the next sessiond restart.`,
      });
    }
    if (runtime?.restartRequired === true) {
      notices.push({
        type: "warning",
        title: "Session-daemon restart required",
        content: "Desired plugin config or package revisions differ from sessiond's active startup snapshot. Restarting sessiond may interrupt active sessions.",
      });
    }
    for (const diagnostic of this.pluginsResponse?.diagnostics ?? []) {
      notices.push({
        type: diagnostic.kind === "conflict" ? "error" : "warning",
        title: diagnostic.kind === "conflict" ? "Plugin id conflict" : "Plugin discovery diagnostic",
        content: `${diagnostic.snapshot === "active" ? "Active snapshot" : "Desired catalog"}: ${diagnostic.message}`,
      });
    }
    if (showTrustedCodeWarning) {
      notices.push({
        type: "security",
        content: html`<strong>Trusted code warning:</strong> PI WEB plugins and Pi packages can run with your user permissions. Enable plugins only from sources you trust.`,
      });
    }
    return notices;
  }

  private savedNotice(): string {
    if (this.pluginsResponse?.serverRuntime.status !== "available" || this.pluginsResponse.serverRuntime.restartRequired) {
      return `${this.savedMessage} Restart the session daemon to apply server-plugin changes.`;
    }
    return this.savedMessage;
  }

  private shouldShowConfigUnavailableNotice(hasLoadedPlugins: boolean): boolean {
    return hasLoadedPlugins && this.configResponse === undefined && !this.loading && this.error === "";
  }

  private renderPanelContent(plugins: SettingsPluginRow[], hasPluginResponse: boolean): TemplateResult {
    if (!hasPluginResponse && plugins.length === 0) {
      return html`
        <div class="loading-card">${this.loading ? "Loading PI WEB plugins…" : `PI WEB plugin list not loaded yet for ${this.targetLabel} · trying again…`}</div>
        ${this.renderRecoveryCommands()}
      `;
    }
    if (plugins.length === 0) {
      return html`
        <div class="loading-card">No PI WEB plugins are discovered or active on ${this.targetLabel}.</div>
        ${this.renderPiExtensions(plugins)}
        ${this.renderRecoveryCommands()}
      `;
    }
    return html`
      <div class="plugin-note">Config key on ${this.targetLabel}: <code>plugins</code>. A plugin's server part starts or stops as soon as it is turned on or off; Workspaces, Machines, a changed settings object and a new plugin version still need a session-daemon restart, and their cards say so.</div>
      <div class="plugin-list">
        ${plugins.map((plugin) => this.renderPlugin(plugin))}
      </div>
      ${this.renderPiExtensions(plugins)}
      ${this.renderRecoveryCommands()}
    `;
  }

  /**
   * The installed Pi packages with no PI WEB part, listed read-only under the plugins (owner,
   * 2026-11-24: a PI WEB plugin is a Pi extension with a page, so the rest belong on this page too).
   * They have no switch here: turning one off is Pi's own setting, which Pi packages manages.
   * A package whose plugin was dropped (a duplicate id, a discovery error) is named by its
   * diagnostic, so it is not called an extension without a PI WEB part.
   */
  private renderPiExtensions(plugins: readonly SettingsPluginRow[]): TemplateResult | typeof nothing {
    const extensions = piExtensionRows(this.packagesResponse, [...plugins, ...(this.pluginsResponse?.diagnostics ?? [])]);
    if (extensions.length === 0) return nothing;
    return html`
      <h3 class="group-heading">Pi extensions</h3>
      <div class="plugin-list">
        ${extensions.map((extension) => html`
          <article class="plugin-card">
            <div class="plugin-main">
              <strong>${extension.name}</strong>
              <small>${extension.source} · ${extension.scope}</small>
              <div class="status-list">
                <span class="status neutral">Pi extension</span>
                ${extension.filtered ? html`<span class="status warning" title="Filtered by current Pi package settings">Filtered</span>` : nothing}
              </div>
            </div>
          </article>
        `)}
      </div>
    `;
  }

  private renderPlugin(plugin: SettingsPluginRow): TemplateResult {
    const configured = this.configResponse?.config.plugins?.[plugin.id];
    const configuredState = !plugin.discovered && configured === undefined
      ? "Desired package/config absent"
      : configured?.enabled === false ? "Config disabled" : configured?.enabled === true ? "Config enabled" : "Default enabled";
    return html`
      <article class=${`plugin-card${plugin.enabled ? "" : " disabled"}`}>
        <div class="plugin-main">
          <strong>${plugin.id}</strong>
          <small>${plugin.configOnly ? "configured only · package not discovered" : `${plugin.source} · ${plugin.scope}${plugin.machineSpecific ? " · machine-specific" : ""}${plugin.discovered ? "" : " · active snapshot only"}`}</small>
          <small>${configuredState}</small>
          ${plugin.sessionCommands === undefined ? nothing : html`<small>Runs session commands: ${plugin.sessionCommands.map((name) => `/${name}`).join(", ")}</small>`}
          ${this.renderPluginStatuses(plugin)}
          ${this.renderBrowserFailure(plugin)}
          ${plugin.server?.message === undefined ? nothing : html`<small class="diagnostic">${plugin.server.message}</small>`}
          ${plugin.server?.health?.message === undefined ? nothing : html`<small class="diagnostic">Health: ${plugin.server.health.message}</small>`}
          ${(plugin.models ?? []).map((use) => html`<small>${modelUseLine(use)}</small>`)}
          ${plugin.server === undefined ? nothing : html`<small class="command">Offline disable: <code>${plugin.server.disableCommand}</code></small>`}
        </div>
        <label class="toggle">
          <input type="checkbox" .checked=${live(plugin.enabled)} ?disabled=${this.saving || this.configResponse === undefined || !plugin.editable} @change=${(event: Event) => { void this.togglePlugin(plugin, event); }}>
          <span>${plugin.enabled ? "Desired enabled" : "Desired disabled"}</span>
        </label>
      </article>
    `;
  }

  /** A plugin this browser could not load or register says so on its card, with the reason, instead of only in the console. */
  private renderBrowserFailure(plugin: SettingsPluginRow): TemplateResult | typeof nothing {
    const reason = this.browserFailures?.get(plugin.id);
    if (reason === undefined) return nothing;
    return html`<small class="diagnostic">Did not load in this browser: ${reason}. Fix the plugin, then reload the page.</small>`;
  }

  private renderPluginStatuses(plugin: SettingsPluginRow): TemplateResult {
    const server = plugin.server;
    return html`
      <div class="status-list" aria-label=${`${plugin.id} plugin states`}>
        ${server === undefined ? html`<span class="status neutral">${plugin.configOnly ? "Configured only" : "Browser only"}</span>` : html`<span class=${`status ${serverStateTone(server.state)}`}>${serverStateLabel(server.state)}</span>`}
        ${plugin.conflict ? html`<span class="status error">Conflict</span>` : nothing}
        ${server?.staleRevision === true ? html`<span class="status warning">Stale revision</span>` : nothing}
        ${server?.restartRequired === true ? html`<span class="status warning">Restart required</span>` : nothing}
        ${server?.health === undefined ? nothing : html`<span class=${`status ${healthTone(server.health.status)}`}>Health ${server.health.status}</span>`}
      </div>
    `;
  }

  private renderRecoveryCommands(): TemplateResult | typeof nothing {
    const runtime = this.pluginsResponse?.serverRuntime;
    const responseRecovery = runtime?.status === "incompatible" && !this.recoveryCommandsSupported ? undefined : runtime?.recovery;
    const recovery = responseRecovery ?? (this.recoveryCommandsSupported ? PI_WEB_PLUGIN_RECOVERY_COMMANDS : undefined);
    if (recovery === undefined) return nothing;
    return html`
      <aside class="recovery" aria-label="Offline server-plugin recovery commands">
        <strong>Offline recovery on ${this.targetLabel}</strong>
        <small>These commands edit config without contacting sessiond or importing plugins. They never include machine credentials.</small>
        <code>${recovery.showSafeStart}</code>
        <code>${recovery.bundledOnly}</code>
        <code>${recovery.noServerPlugins}</code>
        <code>${recovery.clearSafeStart}</code>
      </aside>
    `;
  }

  private async togglePlugin(plugin: SettingsPluginRow, event: Event): Promise<void> {
    const enabled = event.target instanceof HTMLInputElement ? event.target.checked : plugin.enabled;
    await this.onTogglePlugin?.(plugin.id, enabled);
  }

  static override styles = [interactiveSurfaceStyles, settingsControlStyles, css`
    :host { display: block; }
    .providers { display: grid; gap: var(--pi-space-3); margin-bottom: var(--pi-space-6); overflow-wrap: anywhere; }
    .providers small { color: var(--pi-muted); }
    .provider { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--pi-space-2); margin-top: var(--pi-space-4); }
    .provider label { color: var(--pi-text); font-weight: var(--pi-weight-semibold); }
    .provider select { min-width: 0; width: 100%; padding: 0 var(--pi-space-5); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-bg); color: var(--pi-text); }
    .provider select:focus { border-color: var(--pi-accent); outline: var(--pi-focus-ring-width) solid var(--pi-accent); outline-offset: var(--pi-focus-ring-offset-inset); }
    input { font: inherit; }
    input:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
    .loading-card, .plugin-note, .plugin-card, .recovery { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); padding: var(--pi-space-6); }
    .loading-card, .plugin-note { color: var(--pi-muted); }
    .plugin-list { display: grid; gap: var(--pi-space-5); }
    .plugin-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--pi-space-6); align-items: center; }
    .plugin-card.disabled { opacity: .8; }
    .plugin-main { min-width: 0; display: grid; gap: var(--pi-space-3); }
    .plugin-main > strong, .plugin-main > small:not(.command) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .plugin-main small { color: var(--pi-muted); }
    .diagnostic { color: var(--pi-text) !important; }
    .command { line-height: 1.5; }
    .status-list { display: flex; flex-wrap: wrap; gap: var(--pi-space-3); margin-top: var(--pi-space-1); }
    .status { border: 1px solid var(--pi-border-muted); border-radius: var(--pi-radius-pill); padding: var(--pi-space-1) var(--pi-space-4); color: var(--pi-muted); font-size: var(--pi-text-2xs); line-height: 1.3; }
    .status.success { border-color: var(--pi-success-border); color: var(--pi-success); background: var(--pi-success-surface); }
    .status.warning { border-color: var(--pi-warning-border); color: var(--pi-text); background: var(--pi-warning-surface); }
    .status.error { border-color: var(--pi-danger); color: var(--pi-danger); }
    .group-heading { margin: var(--pi-space-6) 0 0; font-size: var(--pi-text-sm); }
    .toggle { display: inline-flex; align-items: center; gap: var(--pi-space-4); white-space: nowrap; }
    .toggle input { box-sizing: border-box; width: var(--pi-checkbox-size); height: var(--pi-checkbox-size); accent-color: var(--pi-accent); }
    .recovery { display: grid; gap: var(--pi-space-4); }
    .recovery small { color: var(--pi-muted); line-height: 1.4; }
    .recovery code { display: block; width: fit-content; max-width: 100%; }

    @media (max-width: 760px) {
      .plugin-card { grid-template-columns: minmax(0, 1fr); align-items: start; }
      .toggle { justify-self: start; }
    }
  `];
}

/** A Pi package that brings no PI WEB plugin: its name as a reader knows it, and where it came from. */
export interface PiExtensionRow {
  readonly name: string;
  readonly source: string;
  readonly scope: PiPackageInfo["scope"];
  readonly filtered: boolean;
}

/** The packages no listed plugin comes from, by name; nothing while the packages are unread. */
export function piExtensionRows(packages: PiPackagesResponse | undefined, plugins: readonly Pick<SettingsPluginRow, "source">[]): PiExtensionRow[] {
  const pluginSources = new Set(plugins.map((plugin) => plugin.source));
  return (packages?.packages ?? [])
    .filter((entry) => !pluginSources.has(entry.source))
    .map((entry) => ({ name: packageName(entry.source), source: entry.source, scope: entry.scope, filtered: entry.filtered }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** `npm:@scope/name`, `git:https://host/owner/name.git@ref` and a folder path all end in the name a reader installed. */
function packageName(source: string): string {
  const last = source.replace(/[#@][^/\\]*$/u, "").replace(/\.git$/u, "").split(/[/\\:]/u).filter((part) => part !== "").pop();
  return last ?? source;
}

export function settingsPluginRows(
  response: PiWebPluginsResponse | undefined,
  config: PiWebConfigResponse | undefined,
): SettingsPluginRow[] {
  const configuredPlugins = config?.config.plugins ?? {};
  const rows = (response?.plugins ?? []).map((plugin): SettingsPluginRow => {
    const configured = configuredPlugins[plugin.id];
    const enabled = configured?.enabled ?? plugin.enabled;
    return {
      ...plugin,
      enabled,
      configOnly: false,
      editable: plugin.discovered || configured !== undefined,
    };
  });
  const knownIds = new Set(rows.map(({ id }) => id));
  for (const [id, configured] of Object.entries(configuredPlugins)) {
    if (knownIds.has(id)) continue;
    rows.push({
      id,
      source: "config",
      scope: "local",
      machineSpecific: false,
      enabled: configured.enabled !== false,
      discovered: false,
      conflict: false,
      configOnly: true,
      editable: true,
    });
  }
  return rows.sort((left, right) => left.id.localeCompare(right.id));
}

function serverStateLabel(state: NonNullable<PiWebPluginInfo["server"]>["state"]): string {
  switch (state) {
    case "active": return "Active";
    case "failed": return "Failed";
    case "incompatible": return "Incompatible";
    case "disabled": return "Disabled";
    case "missing": return "Not active";
    case "unknown": return "Active state unavailable";
  }
}

function serverStateTone(state: NonNullable<PiWebPluginInfo["server"]>["state"]): "success" | "warning" | "error" | "neutral" {
  switch (state) {
    case "active": return "success";
    case "disabled":
    case "missing": return "warning";
    case "failed":
    case "incompatible": return "error";
    case "unknown": return "neutral";
  }
}

function healthTone(status: NonNullable<NonNullable<PiWebPluginInfo["server"]>["health"]>["status"]): "success" | "warning" | "error" {
  switch (status) {
    case "healthy": return "success";
    case "degraded": return "warning";
    case "unhealthy": return "error";
  }
}

function pluginsDescription(targetLabel: string): TemplateResult {
  return html`Turn PI WEB plugins on or off on <strong>${targetLabel}</strong>, and see what each one is running. Pi extensions lists the installed Pi packages without a PI WEB part; manage those in Settings → Pi Packages.`;
}
