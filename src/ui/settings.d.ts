import type { SettingsPatch, SettingsSnapshot } from "../core.js";

export type SettingsCard = "gateway" | "access" | "logging" | "updates";

/** A single General settings card. The app supplies the snapshot and decides whether to save the submitted fields. */
export interface SettingsForm extends HTMLElement {
  snapshot: SettingsSnapshot | undefined;
  section: SettingsCard | undefined;
  onSave?: (source: SettingsSnapshot, patch: SettingsPatch) => void | Promise<void>;
}
export declare const SettingsForm: new () => SettingsForm;
