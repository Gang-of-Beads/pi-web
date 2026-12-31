import { LitElement, css, html } from "lit";
import { settingsControlStyles } from "./settingsControlStyles.js";
import { customElement, property, state } from "lit/decorators.js";
import type { Machine } from "../../api";
import type { PiWebFleetReport, PiWebFleetRunResponse } from "../../../../shared/apiTypes";
import type { FleetStatusRead } from "../../fleetMachineOffer";
import type { ApprovedMachineOrigin } from "../../../../shared/machineAccess";
import "./SettingsFleetSection";
import "./SettingsMachineAccessSection";
import { interactiveSurfaceStyles } from "../shared";
import { CHECKING_REACHABILITY, type MachineReachabilityView } from "../../machineReachability";
import { MachineListPresenceController } from "../appShell/machineListPresenceController";

/**
 * Dedicated machines management panel: every connected machine (including
 * Local) as a responsive card grid with rename and remove actions, plus an
 * Add machine entry point. Renaming the local machine persists as an alias;
 * health dots mirror the machine list's row dots.
 */

@customElement("settings-machines-panel")
export class SettingsMachinesPanel extends LitElement {
  @property({ attribute: false }) machines: readonly Machine[] = [];
  @property({ attribute: false }) machineAvailability: Readonly<Record<string, MachineReachabilityView>> = {};
  @property({ type: Boolean }) foreground = true;
  @property({ attribute: false }) onMachinesVisibilityChange?: (owner: HTMLElement, visible: boolean) => void;
  @property({ attribute: false }) onAdd?: () => void;
  @property({ attribute: false }) onRename?: (machine: Machine, name: string) => void | Promise<void>;
  @property({ attribute: false }) onRemove?: (machine: Machine) => void | Promise<void>;
  /** Opens the dialog that changes how a machine is reached; absent where the host has none. */
  @property({ attribute: false }) onConnection?: (machine: Machine) => void;
  @property({ attribute: false }) fleetReport?: PiWebFleetReport;
  /** Each fleet machine's own PI WEB status read, by machine id. */
  @property({ attribute: false }) fleetStatuses: Readonly<Record<string, FleetStatusRead>> = {};
  /** The approved pages being forgotten, by origin; they leave the list at once. */
  @property({ attribute: false }) hiddenPageAccess: ReadonlySet<string> = new Set();
  @property({ attribute: false }) onForgetPageAccess?: (entry: ApprovedMachineOrigin) => void;
  @property({ type: Boolean }) fleetLoading = false;
  @property({ attribute: false }) fleetError?: string;
  @property({ attribute: false }) onRefreshFleet?: () => void | Promise<void>;
  @property({ attribute: false }) onRunFleet?: (operation: "restart" | "update", machineIds?: readonly string[]) => Promise<PiWebFleetRunResponse | undefined>;

  // Reactive: the rename form only exists between these two assignments, so a
  // plain field left the Rename button looking dead - the click landed and
  // nothing re-rendered.
  @state() private renamingId: string | undefined;
  @state() private draftName = "";

  constructor() {
    super();
    new MachineListPresenceController(this, () => this.foreground, (visible) => { this.onMachinesVisibilityChange?.(this, visible); }, () => this.renderRoot.querySelector(".machine-grid") ?? undefined);
  }

  override render() {
    return html`
      <settings-panel-frame heading="Machines">
        <p slot="description">Renaming the local machine applies a display alias; other fields stay fixed.</p>
        ${this.onAdd === undefined ? null : html`<div slot="actions"><button type="button" class="add-button" @click=${() => this.onAdd?.()}>Add machine</button></div>`}
        <div class="machine-grid">
          ${this.machines.map((machine) => this.renderMachineCard(machine))}
          ${this.machines.length === 0 ? html`<p class="empty">No machines configured.</p>` : null}
        </div>
        <settings-machine-access-section .hiddenOrigins=${this.hiddenPageAccess} .onForget=${this.onForgetPageAccess}></settings-machine-access-section>
        <settings-fleet-section
          .report=${this.fleetReport}
          .statuses=${this.fleetStatuses}
          ?loading=${this.fleetLoading}
          .error=${this.fleetError}
          .onRefresh=${() => this.onRefreshFleet?.()}
          .onRun=${(operation: "restart" | "update", machineIds?: readonly string[]) => this.onRunFleet?.(operation, machineIds) ?? Promise.resolve(undefined)}
        ></settings-fleet-section>
      </settings-panel-frame>
    `;
  }

  private renderMachineCard(machine: Machine) {
    const reachability = this.machineAvailability[machine.id] ?? CHECKING_REACHABILITY;
    const renaming = this.renamingId === machine.id;
    return html`
      <div class="machine-card" data-machine-id=${machine.id}>
        <div class="machine-card-header">
          <span class="status-dot" data-state=${reachability.state} aria-hidden="true"></span>
          <span class="machine-kind">${machine.kind === "local" ? "Local" : "Remote"}</span>
        </div>
        ${renaming ? html`
          <form class="rename-form" @submit=${(event: Event) => { event.preventDefault(); void this.confirmRename(machine); }}>
            <input .value=${this.draftName} aria-label="Machine name" @input=${(event: Event) => { const input = event.target; if (input instanceof HTMLInputElement) this.draftName = input.value; }} />
            <div class="rename-actions">
              <button type="submit" ?disabled=${this.draftName.trim() === ""}>Save</button>
              <button type="button" @click=${() => { this.renamingId = undefined; }}>Cancel</button>
            </div>
          </form>
        ` : html`
          <div class="machine-card-name" title=${machine.id}>${machine.name}</div>
          <div class="machine-card-sub">${machine.kind === "local" ? "This device" : machine.baseUrl ?? machine.id}</div>
          <div class="machine-card-sub reachability" data-state=${reachability.state} title=${reachability.reason ?? reachability.text}>${reachability.text}${reachability.reason === undefined ? null : html`<span class="reachability-reason">: ${reachability.reason}</span>`}</div>
          <div class="machine-card-actions">
            <button type="button" @click=${() => { this.startRename(machine); }}>Rename</button>
            ${machine.kind === "remote" ? html`
              ${this.onConnection === undefined ? null : html`<button type="button" @click=${() => this.onConnection?.(machine)}>Connection…</button>`}
              <button type="button" class="danger" @click=${() => void this.onRemove?.(machine)}>Remove</button>
            ` : null}
          </div>
        `}
      </div>
    `;
  }

  private startRename(machine: Machine): void {
    this.renamingId = machine.id;
    this.draftName = machine.name;
  }

  private async confirmRename(machine: Machine): Promise<void> {
    const name = this.draftName.trim();
    this.renamingId = undefined;
    if (name === "" || name === machine.name) return;
    await this.onRename?.(machine, name);
  }

  static override styles = [interactiveSurfaceStyles, settingsControlStyles, css`
    :host { display: block; color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; }
    h2 { margin: 0 0 var(--pi-space-2); font-family: var(--pi-font-display); font-size: var(--pi-text-lg); font-weight: var(--pi-weight-semibold); letter-spacing: -0.01em; }
    .muted { margin: 0; color: var(--pi-muted); font-size: var(--pi-text-xs); line-height: 1.4; }
    .add-button { flex: 0 0 auto; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-md); background: var(--pi-surface); color: var(--pi-text); padding: var(--pi-space-4) var(--pi-space-5); cursor: pointer; }
    .machine-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: var(--pi-space-4); }
    .machine-card { box-sizing: border-box; display: flex; flex-direction: column; gap: var(--pi-space-3); min-height: 96px; padding: var(--pi-space-6); border: 1px solid var(--pi-border); border-radius: var(--pi-radius-lg); background: var(--pi-surface); }
    .machine-card-header { display: flex; align-items: center; gap: var(--pi-space-3); }
    .status-dot { box-sizing: border-box; width: var(--pi-dot-md); height: var(--pi-dot-md); border-radius: 50%; background: var(--pi-dim); }
    .status-dot[data-state="online"] { background: var(--pi-success); }
    .status-dot[data-state="error"] { background: var(--pi-danger); }
    .status-dot[data-state="offline"] { background: var(--pi-muted); }
    .status-dot[data-state="checking"] { visibility: hidden; }
    .reachability { position: relative; min-height: 1lh; }
    .reachability-reason { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .reachability[data-state="error"] { color: var(--pi-danger); }
    .machine-kind { color: var(--pi-muted); font-size: var(--pi-text-2xs); font-weight: var(--pi-weight-semibold); }
    .machine-card-name { font-weight: var(--pi-weight-semibold); overflow-wrap: anywhere; }
    .machine-card-sub { color: var(--pi-muted); font-size: var(--pi-text-2xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .machine-card-actions { display: flex; flex-wrap: wrap; gap: var(--pi-space-3); margin-top: auto; }
    .machine-card-actions button { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-sm); background: transparent; color: var(--pi-text); padding: var(--pi-space-2) var(--pi-space-4); font-size: var(--pi-text-xs); cursor: pointer; }
    .machine-card-actions button.danger { color: var(--pi-danger); }
    .rename-form { display: grid; gap: var(--pi-space-3); }
    .rename-form input { box-sizing: border-box; width: 100%; border: 1px solid var(--pi-border); border-radius: var(--pi-radius-sm); background: var(--pi-bg); color: var(--pi-text); padding: var(--pi-space-3) var(--pi-space-4); }
    .rename-actions { display: flex; gap: var(--pi-space-3); }
    .rename-actions button { border: 1px solid var(--pi-border); border-radius: var(--pi-radius-sm); background: transparent; color: var(--pi-text); padding: var(--pi-space-2) var(--pi-space-4); font-size: var(--pi-text-xs); cursor: pointer; }
    .empty { color: var(--pi-muted); }
    @media (max-width: 760px) {
      .machine-grid { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: var(--pi-space-3); }
      .machine-card { min-height: 88px; }
    }
  `];
}

declare global {
  interface HTMLElementTagNameMap {
    "settings-machines-panel": SettingsMachinesPanel;
  }
}