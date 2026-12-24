# PI WEB UI kit

Import just the parts you need in your browser application. A transcript follows a [Core](core.md) visit. The pickers can also work without Core: they show the choices you supply. None of these elements opens a session, chooses a route or marks a conversation as read.

## Show a conversation

Give the transcript a height and an open visit. It renders the original chat view, including live replies, tool groups, pending messages, command receipts, and extension questions. It uses the visit for history, answers, queue actions and images. It does not start a separate connection or load a plugin host. You decide whether to add a composer and when to mark the session as read.

```ts
import type { ConversationVisit } from "@gang-of-beads/pi-web/core";
import { Transcript } from "@gang-of-beads/pi-web/ui/transcript";
import "@gang-of-beads/pi-web/ui/tokens.css";

function showConversation(host: HTMLElement, visit: ConversationVisit) {
  const transcript = new Transcript();
  transcript.className = "pi-web";
  transcript.style.height = "65vh";
  transcript.visit = visit;
  host.append(transcript);
  return transcript;
}
```

An ended visit clears its rows. To show a different conversation, assign its visit to the same element. Remove the element to stop following the visit without closing it. Set `onFocusComposer` or `onQuoteSelection` to connect your own editor. The application handles command choices separately. Use one copy of the UI kit: the transcript registers `pi-web-transcript`, `chat-view` and its rendering elements in the browser's custom element registry.

## Show a choice

Import the pickers entry once. It registers `command-picker`, `model-picker` and `modal-surface`. Do not register other elements under these names or load another copy on the page. The optional stylesheet gives a container with class `pi-web` the same spacing, touch sizes and light and dark colours as PI WEB. It does not style your document body. Load it through your bundler or serve the CSS file yourself.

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
