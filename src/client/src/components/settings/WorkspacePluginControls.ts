import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { property, state, customElement } from "lit/decorators.js";
import { request } from "../../api/http";
import { requireRecord, requireString } from "../../api/parsers";
import { resourcePath, type ResourceWorkspace } from "../../api/resourceSessions";
import { describeError } from "../../notice";
import { interactiveSurfaceStyles } from "../shared";
import { settingsControlStyles } from "./settingsControlStyles";

function listing(value: unknown) {
  const data = requireRecord(value);
  const entries = data["entries"];
  const diagnostics = data["diagnostics"];
  if (!Array.isArray(entries) || !Array.isArray(diagnostics)) throw new Error("Workspace plugin status is unavailable.");
  return {
    token: entries.length ? requireString(data, "token") : "",
    entries: entries.map((item: unknown) => {
      const entry = requireRecord(item);
      const enabled = entry["enabled"];
      if (typeof enabled !== "boolean") throw new Error("Invalid plugin state");
      const message = entry["message"];
      return { id: requireString(entry, "id"), enabled, source: requireString(entry, "source"), state: requireString(entry, "state"), message: typeof message === "string" ? message : "" };
    }),
    diagnostics: diagnostics.filter((v: unknown): v is string => typeof v === "string"),
  };
}

@customElement("workspace-plugin-controls")
export class WorkspacePluginControls extends LitElement {
  @property() machineId = "";
  @property() sessionId = "";
  @property({ attribute: false }) workspace?: ResourceWorkspace;
  @property({ attribute: false }) refreshKey: unknown;
  @state() private current: ReturnType<typeof listing> | undefined;
  @state() private pending = false;
  @state() private error = "";
  private requestId = 0;
  private owner = "";

  private scope(): string {
    return JSON.stringify([this.machineId, this.workspace?.projectId, this.workspace?.id, this.workspace?.path, this.sessionId]);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.scope() !== this.owner || (changed.has("refreshKey") && !this.pending)) {
      this.owner = this.scope();
      this.current = undefined;
      void this.load();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.requestId++;
    this.owner = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  private async load(change?: { id: string; enabled: boolean; token: string }): Promise<void> {
    const owner = this.owner;
    const requestId = ++this.requestId;
    const current = () => requestId === this.requestId && owner === this.scope() && this.isConnected;
    if (!this.machineId || !this.workspace || !current()) return;
    this.pending = true;
    this.error = "";
    try {
      const query = this.sessionId ? `?sessionId=${encodeURIComponent(this.sessionId)}` : "";
      const path = `${resourcePath(this.machineId, this.workspace)}/workspace-plugins${query}`;
      const info = await request(path, listing, change ? { method: "POST", body: JSON.stringify(change) } : { cache: "no-store" });
      if (current()) this.current = info;
    } catch (error) {
      if (!current()) return;
      this.error = describeError(error);
      this.current = undefined;
    } finally {
      if (current()) this.pending = false;
    }
  }

  override render() {
    const info = this.current;
    return html`<section class="section-card">
      <div class="pair"><h3>Workspace plugins</h3><button ?disabled=${this.pending} @click=${() => { void this.load(); }}>Refresh</button></div>
      <small>${this.workspace?.path}</small>
      <p>Applies to this workspace. Project plugins run trusted code, including in this browser. Changes are saved in .pi-web/config.json.</p>
      ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}
      ${this.pending ? html`<p role="status">Reading workspace plugins…</p>` : nothing}
      ${info?.diagnostics.map((item) => html`<p role="status">${item}</p>`)}
      ${info && !info.entries.length && !info.diagnostics.length ? html`<p>No workspace plugins.</p>` : nothing}
      ${info?.entries.map((entry) => html`<div class="pair">
        <span><strong>${entry.id}</strong><small>${entry.source} · ${entry.state} ${entry.message}</small></span>
        <button aria-label=${`${entry.enabled ? "Disable" : "Enable"} ${entry.id} in this workspace`} ?disabled=${this.pending}
          @click=${() => { if (this.current === info) void this.load({ id: entry.id, token: info.token, enabled: !entry.enabled }); }}>${entry.enabled ? "Disable" : "Enable"}</button>
      </div>`)}
    </section>`;
  }

  static override styles = [interactiveSurfaceStyles, settingsControlStyles, css`
    :host { display: block; margin-bottom: var(--pi-space-4); font-size: var(--pi-text-sm); overflow-wrap: anywhere; }
    .pair { display: flex; gap: var(--pi-space-4); align-items: center; justify-content: space-between; padding-block: var(--pi-space-2); }
    .pair + .pair { border-top: 1px solid var(--pi-border-muted); }
    small { display: block; color: var(--pi-muted); }
    button { background: var(--pi-bg); color: var(--pi-text); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); padding-inline: var(--pi-space-4); }
  `];
}
