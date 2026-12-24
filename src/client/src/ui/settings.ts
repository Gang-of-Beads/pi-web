import { css, html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { SettingsPatch, SettingsSnapshot } from "../../../core.js";
import type { PiWebConfigValues } from "../../../shared/apiTypes.js";
import type * as Kit from "../../../ui/settings.js";
import { settingsMachineTargetLabel } from "../components/settings/settingsMachineTarget";
import "../components/settings/SettingsGeneralPanel";

interface Editor {
  snapshot: SettingsSnapshot;
  section: Kit.SettingsCard;
  saving: boolean;
}

const targets: Record<Kit.SettingsCard, "gateway" | "machine"> = {
  gateway: "gateway", access: "machine", logging: "machine", updates: "machine",
};

/** Replacing a snapshot replaces the actual form, including its drafts and any delayed validation messages. */
@customElement("pi-web-settings-form")
class SettingsFormElement extends LitElement {
  @property({ attribute: false }) snapshot: SettingsSnapshot | undefined;
  @property({ attribute: false }) section: Kit.SettingsCard | undefined;
  @property({ attribute: false }) onSave?: NonNullable<Kit.SettingsForm["onSave"]>;
  private editor: Editor | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.editor = undefined;
    super.disconnectedCallback();
  }

  protected override willUpdate(): void {
    const { snapshot, section } = this;
    if (!this.isConnected || snapshot === undefined || section === undefined || targets[section] !== (snapshot.target === "gateway" ? "gateway" : "machine")) {
      this.editor = undefined;
    } else if (this.editor?.snapshot !== snapshot || this.editor.section !== section) {
      this.editor = { snapshot, section, saving: false };
    }
  }

  private async submit(editor: Editor, patch: SettingsPatch): Promise<void> {
    if (this.editor !== editor || editor.snapshot !== this.snapshot || editor.section !== this.section) return;
    if (editor.saving || !editor.snapshot.writable || this.onSave === undefined) return;
    editor.saving = true;
    this.requestUpdate();
    try {
      await this.onSave(editor.snapshot, patch);
    } finally {
      editor.saving = false;
      if (this.editor === editor) this.requestUpdate();
    }
  }

  override render() {
    const editor = this.editor;
    if (editor === undefined) return nothing;
    const { snapshot, section, saving } = editor;
    const gateway = snapshot.target === "gateway";
    const saveMachine = (patch: Pick<PiWebConfigValues, "pathAccess" | "uploads" | "logging" | "updateCommand">) => this.submit(editor, patch);
    return keyed(editor, html`<settings-general-panel
      .card=${section}
      .configResponse=${gateway ? snapshot : undefined}
      .machineConfigResponse=${gateway ? undefined : snapshot}
      .targetLabel=${snapshot.target === "gateway" ? "gateway" : settingsMachineTargetLabel(snapshot.target.machineId)}
      .readOnly=${!snapshot.writable || this.onSave === undefined}
      .saving=${saving}
      .onSave=${({ host, port, allowedHosts }: PiWebConfigValues) => this.submit(editor, { host: host ?? null, port: port ?? null, allowedHosts: allowedHosts ?? [] })}
      .onSaveMachineConfig=${saveMachine}
      .onSaveMachineLogging=${saveMachine}
      .onSaveMachineUpdateCommand=${saveMachine}
    ></settings-general-panel>`);
  }

  static override styles = css`
    :host { display: block; min-width: 0; color: var(--pi-text); font: var(--pi-text-sm)/1.45 var(--pi-font-ui); }
  `;
}

export const SettingsForm: typeof Kit.SettingsForm = SettingsFormElement;
