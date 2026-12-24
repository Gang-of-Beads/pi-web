import type * as Pickers from "../../../ui/pickers.js";
import { CommandPicker as Commands } from "../components/CommandPicker";
import { ModelPicker as Models, modelCommandChoice as commandChoice, modelRowDetail } from "../components/ModelPicker";

export type { ModelPickerMode } from "../../../ui/pickers.js";
export const CommandPicker: typeof Pickers.CommandPicker = Commands;
export const ModelPicker: typeof Pickers.ModelPicker = Models;
export const modelCommandChoice: typeof Pickers.modelCommandChoice = commandChoice;

export const modelOptions: typeof Pickers.modelOptions = (models, selectedValue) => models.map(model => {
  const provider = model.provider ?? "";
  const id = model.id ?? "";
  const value = `${provider}/${id}`;
  return { value, label: `${id}${value === selectedValue ? " ✓ current" : ""}`, description: modelRowDetail({ provider, label: model.label }) };
});
