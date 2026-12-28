/** Optional browser elements. The application mounts and removes them and owns every action. */
import type { CommandOption, SessionModel, SessionModelCatalogEntry } from "../shared/apiTypes.js";

export interface CommandPicker extends HTMLElement {
  options: readonly Readonly<CommandOption>[];
  selectedValue?: string;
  aboveDialog: boolean;
  onPick?: (value: string) => void;
  onCancel?: () => void;
}
export declare const CommandPicker: new () => CommandPicker;

export type ModelPickerMode = "enabled" | "all";
export interface ModelPicker extends CommandPicker {
  catalog: readonly Readonly<SessionModelCatalogEntry>[];
  initialQuery: string;
  initialMode: ModelPickerMode;
  /** Omit to leave membership read-only. Assign the updated catalog after a successful change. */
  onToggleEnabled?: (provider: string, modelId: string, enabled: boolean) => unknown;
}
export declare const ModelPicker: new () => ModelPicker;

/** Format the supplied rows in their given order. Values are provider/id, including any slashes in the id. */
export declare function modelOptions(models: readonly Pick<SessionModel, "provider" | "id" | "label">[], selectedValue?: string): CommandOption[];
export declare function modelCommandChoice(text: string, options: readonly CommandOption[], catalog: readonly Pick<SessionModelCatalogEntry, "provider" | "id">[]):
  { kind: "select"; value: string } | { kind: "search"; query: string };
