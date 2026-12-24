# PI WEB UI kit

Use the pickers in your own browser page, with or without [Core](core.md). They show the choices you supply. They do not connect to a machine, open a session, change your route or save a preference.

## Show a choice

Import the browser entry once. It registers `command-picker`, `model-picker` and `modal-surface`. Do not register other elements under these names or load another copy on the page. The optional stylesheet gives a container with class `pi-web` the same spacing, touch sizes and light and dark colours as PI WEB. It does not style your document body. Load it through your bundler or serve the CSS file yourself.

```ts
import "@gang-of-beads/pi-web/ui/tokens.css";
import { CommandPicker } from "@gang-of-beads/pi-web/ui/pickers";

function askLevel(levels: readonly string[], choose: (level: string) => void) {
  const picker = new CommandPicker();
  picker.className = "pi-web";
  picker.title = "Thinking level";
  picker.options = levels.map(value => ({ value, label: value }));
  picker.onPick = value => {
    picker.remove();
    choose(value);
  };
  picker.onCancel = () => picker.remove();
  document.body.append(picker);
}
```

Make a new picker for each question. Set `selectedValue` before mounting to highlight the current choice. Remove it on cancellation, when its target changes and when you leave the page. For a Core question, pass `snapshot.commandChoice.options` and answer the original visit and request ID. Do not look up a new current visit inside the callback.

## Show models

Use `new ModelPicker()` from the same entry. After `visit.modelCatalog()` answers with `kind: "answered"`, set `picker.catalog` to its `value`. Set `picker.options` to `modelOptions(picker.catalog.filter(row => row.enabled), picker.selectedValue)`. Values are `provider/id`. Match the whole value to a catalog row: model IDs can contain slashes. Set `initialMode` to `"all"` or `"enabled"` and `initialQuery` before mounting.

`onPick` only reports the choice. Call `visit.setModel` with the row’s provider, ID and an explicit `"session"` or `"remember"` scope. Check the answer before showing success. Model membership is read-only unless your application supplies `onToggleEnabled`. When you handle a membership change, update both lists from the new catalog rather than guessing which models are enabled.
