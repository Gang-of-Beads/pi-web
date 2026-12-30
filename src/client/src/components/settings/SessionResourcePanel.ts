import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { PiPackageInfo } from "../../../../shared/apiTypes";
import type { ResourceSession, ReloadPhase } from "../../../../shared/resourceSessions";
import { request } from "../../api/http";
import { parseResourceSessions, parseWorkspacePackages, resourcePath, type ResourceWorkspace, type WorkspacePackages } from "../../api/resourceSessions";
import { describeError } from "../../notice";
import { interactiveSurfaceStyles } from "../shared";
import { settingsControlStyles } from "./settingsControlStyles";

const LABEL: Record<ReloadPhase, string> = {
  ready: "Loaded", waiting: "Waiting for idle", reloading: "Reloading…",
  applied: "Reloaded", failed: "Reload failed", cancelled: "Cancelled",
};

interface Change { action: "install" | "remove" | "update"; source: string }

/** One panel owns one scope. Never keep a previous selection's controls while the next read runs. */
@customElement("pi-session-resources")
export class SessionResourcePanel extends LitElement {
  @property() machineId = "";
  @property() currentSession = "";
  @property({ attribute: false }) workspace?: ResourceWorkspace;
  @property({ attribute: false }) refreshKey: unknown;
  @property({ type: Boolean }) manage = false;
  @property({ attribute: false }) onlyNew = false;
  @property({ attribute: false }) onAdopt?: (value: boolean) => void;
  @state() private rows: ResourceSession[] | undefined;
  @state() private listing: WorkspacePackages | undefined;
  @state() private selected = new Set<string>();
  @state() private change: Change | undefined;
  @state() private saving = false;
  @state() private loading = false;
  @state() private error = "";
  @state() private source = "";
  @state() private adopt = true;
  private scope = "";
  private read = 0;
  private timer: number | undefined;

  private get identity(): string {
    const w = this.workspace;
    return JSON.stringify([this.machineId, w?.projectId, w?.id, w?.path, this.currentSession]);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.reset();
  }

  private reset(): void {
    window.clearTimeout(this.timer);
    this.read++;
    this.scope = "";
    this.rows = undefined;
    this.listing = undefined;
    this.source = this.error = "";
    this.change = undefined;
    this.saving = this.loading = false;
    this.selected = new Set();
    this.adopt = !this.onlyNew;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.scope !== this.identity) {
      this.reset();
      this.scope = this.identity;
      void this.refresh(false);
    } else if (changed.has("refreshKey") && !this.saving) void this.refresh(true);
  }

  private current(key: string, read: number): boolean {
    return this.isConnected && key === this.identity && key === this.scope && this.read === read;
  }

  private async refresh(force: boolean): Promise<void> {
    if (!this.machineId || this.saving) return;
    const key = this.scope;
    const index = ++this.read;
    const workspace = this.workspace;
    const base = resourcePath(this.machineId, workspace);
    window.clearTimeout(this.timer);
    this.loading = true;
    this.error = "";
    try {
      const [rows, listing] = await Promise.all([
        request(`${base}/session-resources`, parseResourceSessions, { cache: "no-store" }),
        workspace ? request(`${base}/pi-packages${force ? "?refresh=1" : ""}`, (data) => parseWorkspacePackages(data, workspace), { cache: "no-store" }) : undefined,
      ]);
      if (!this.current(key, index)) return;
      this.rows = rows;
      if (this.listing?.stamp !== listing?.stamp) this.change = undefined;
      this.listing = listing;
      this.selected = new Set(rows.filter((row) => this.selected.has(row.instance)).map((row) => row.instance));
      if (rows.some((row) => row.phase === "waiting" || row.phase === "reloading") || listing?.updates.checking === true) {
        this.timer = window.setTimeout(() => { void this.refresh(false); }, 2500);
      }
    } catch (error) {
      if (!this.current(key, index)) return;
      this.error = describeError(error);
      this.rows = undefined;
      this.listing = undefined;
      this.change = undefined;
    } finally {
      if (this.current(key, index)) this.loading = false;
    }
  }

  private async mutate(endpoint: string, body: unknown): Promise<void> {
    if (this.saving || this.identity !== this.scope) return;
    const key = this.scope;
    const index = ++this.read;
    this.saving = true;
    this.error = "";
    window.clearTimeout(this.timer);
    try {
      await request(`${resourcePath(this.machineId, this.workspace)}/${endpoint}`, (data) => data, { method: "POST", body: JSON.stringify(body) });
      if (!this.current(key, index)) return;
      this.source = "";
      this.change = undefined;
      this.saving = false;
      await this.refresh(false);
    } catch (error) {
      if (!this.current(key, index)) return;
      this.error = describeError(error);
      this.saving = this.loading = false;
      this.change = undefined;
    }
  }

  private apply(rows: ResourceSession[], action: "cancel" | "reload" = "reload"): void {
    if (!rows.length || rows.some((item) => this.rows?.includes(item) !== true)) return;
    void this.mutate("session-resources", { action, targets: rows.map(({ id, instance }) => ({ id, instance })) });
  }

  private packageRow(item: PiPackageInfo) {
    const update = this.listing?.updates.packages.find((entry) => entry.source === item.source);
    const label = update ? [update.installed, update.state === "newer" ? `→ ${update.available ?? "newer"}` : update.state, update.error].filter(Boolean).join(" · ") : "Not checked";
    return html`<div class="row">
      <div class="body"><strong>${update?.displayName ?? item.source}</strong><small>${label}</small></div>
      ${update?.state === "newer" ? html`<button aria-label=${`Update ${item.source}`} ?disabled=${this.saving} @click=${() => { this.change = { action: "update", source: item.source }; }}>Update</button>` : nothing}
      ${this.manage ? html`<button aria-label=${`Remove ${item.source}`} ?disabled=${this.saving} @click=${() => { this.change = { action: "remove", source: item.source }; }}>Remove</button>` : nothing}
    </div>`;
  }

  private packageControls(list: WorkspacePackages) {
    const change = this.change;
    return html`
      ${list.updates.listingError !== undefined ? html`<p role="alert">${list.updates.listingError}</p>` : nothing}
      ${list.packages.length ? repeat(list.packages, (p) => p.source, (p) => this.packageRow(p)) : html`<small>No packages declared in this workspace.</small>`}
      ${this.manage ? html`<form @submit=${(e: Event) => {
        e.preventDefault();
        if (this.source.trim()) this.change = { action: "install", source: this.source.trim() };
      }}><input aria-label="Workspace package source" placeholder="npm:package or git:…" .value=${this.source}
        @input=${(e: Event) => { if (e.target instanceof HTMLInputElement) this.source = e.target.value; this.change = undefined; }}>
        <button ?disabled=${this.saving || !this.source.trim()}>Install in workspace</button></form>` : nothing}
      ${change ? html`<div role="group" aria-label="Confirm package change">
        <p>${change.action} <strong>${change.source}</strong> in ${this.workspace?.path}? Only use trusted code. Updating a Git package can discard local changes.</p>
        <button ?disabled=${this.saving} @click=${() => { this.change = undefined; }}>Cancel</button>
        <button ?disabled=${this.saving} @click=${() => { void this.mutate("pi-packages", { ...change, stamp: list.stamp, adopt: this.adopt }); }}>Confirm ${change.action}</button>
      </div>` : nothing}
    `;
  }

  private sessionRow(row: ResourceSession) {
    return html`<div class="row">
      <label class="body">
        <input type="checkbox" .checked=${this.selected.has(row.instance)} ?disabled=${this.saving || row.phase === "reloading"}
          @change=${() => {
            const next = new Set(this.selected);
            if (!next.delete(row.instance)) next.add(row.instance);
            this.selected = next;
          }}>
        <span>${row.title} ${row.id === this.currentSession ? "· Current" : ""}<small>${row.cwd} · ${row.id.slice(-8)}</small>
          <small>${LABEL[row.phase]}${row.busy && row.phase !== "waiting" ? " · Busy" : ""} ${row.detail ?? ""}</small>
          ${row.versions.length ? html`<small>${row.versions.map((p) => [p.source, p.version].filter(Boolean).join(" ")).join(" · ")}</small>` : nothing}
        </span>
      </label>
      ${row.phase === "waiting" ? html`<button aria-label=${`Cancel reload for ${row.title}`} ?disabled=${this.saving} @click=${() => { this.apply([row], "cancel"); }}>Cancel reload</button>` : nothing}
    </div>`;
  }

  override render() {
    const rows = this.rows ?? [];
    const current = rows.filter((row) => row.id === this.currentSession);
    const chosen = rows.filter((row) => this.selected.has(row.instance));
    return html`<section class="section-card">
      <div class="row head"><h3>${this.workspace ? "Current workspace" : "User packages · loaded sessions"}</h3>
        <button ?disabled=${this.saving || this.loading} @click=${() => { void this.refresh(true); }}>${this.workspace ? "Check workspace" : "Refresh sessions"}</button>
      </div>
      ${this.workspace ? html`<small>${this.workspace.path}</small>` : nothing}
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
      ${this.loading && !this.rows ? html`<small role="status">Reading…</small>` : nothing}
      ${this.listing ? this.packageControls(this.listing) : nothing}
      ${this.rows ? html`
        <label><input type="checkbox" .checked=${this.adopt} ?disabled=${this.saving}
          @change=${() => { this.adopt = !this.adopt; this.onAdopt?.(this.adopt); }}>
          ${this.adopt ? "Reload affected sessions when idle" : "Only new sessions use changes"}
        </label>
        <details>
          <summary>Loaded sessions (${rows.length})</summary>
          <small>Reload refreshes all Pi resources in each selected session. Busy sessions wait for idle.</small>
          ${repeat(rows, (r) => r.instance, (r) => this.sessionRow(r))}
          <div class="actions">
            ${current.length ? html`<button ?disabled=${this.saving} @click=${() => { this.apply(current); }}>Reload current</button>` : nothing}
            <button ?disabled=${this.saving || !chosen.length} @click=${() => { this.apply(chosen); }}>Reload selected (${chosen.length})</button>
            ${this.workspace && rows.length ? html`<button ?disabled=${this.saving} @click=${() => { this.apply(rows); }}>Reload workspace</button>` : nothing}
          </div>
        </details>
      ` : nothing}
    </section>`;
  }

  static override styles = [interactiveSurfaceStyles, settingsControlStyles, css`
    :host { display: block; min-width: 0; margin-block: var(--pi-space-4); color: var(--pi-text); font: var(--pi-text-sm) var(--pi-font-ui); }
    .section-card { display: grid; gap: var(--pi-space-3); overflow-wrap: anywhere; }
    .row, .actions, form, label { display: flex; gap: var(--pi-space-3); flex-wrap: wrap; align-items: center; }
    .head { justify-content: space-between; }
    .row:not(.head) { border-top: 1px solid var(--pi-border-muted); padding-block: var(--pi-space-2); }
    .body, form input, label span { min-width: 0; flex: 1 1 12em; }
    label, summary { min-height: var(--pi-control-height-touch); cursor: pointer; }
    summary { line-height: var(--pi-control-height-touch); }
    small { display: block; color: var(--pi-muted); line-height: 1.5; }
    p[role=alert] { color: var(--pi-warning); margin: 0; }
    button, input:not([type=checkbox]) { padding-inline: var(--pi-space-4); border-radius: var(--pi-radius-md); background: var(--pi-bg); color: var(--pi-text); border: 1px solid var(--pi-border); }
    button:disabled { opacity: var(--pi-disabled-opacity); cursor: not-allowed; }
  `];
}
