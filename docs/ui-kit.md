# PI WEB UI kit

Import just the parts you need in your browser application. A transcript follows a [Core](core.md) visit. The pickers can also work without Core: they show the choices you supply. None of these elements opens a session, chooses a route or marks a conversation as read.

## List sessions

Use `SessionList` to follow the Core board of one machine. The list shows the machine's rows in board order, with the current conversation, fresh global pins, unread activity and known running turns. It registers `pi-web-session-list`. You own navigation, including whether to show a session at all.

```ts
import type { FleetSession, PiWebClient } from "@gang-of-beads/pi-web/core";
import { SessionList } from "@gang-of-beads/pi-web/ui/sessions";
import "@gang-of-beads/pi-web/ui/tokens.css";

function showSessions(host: HTMLElement, client: PiWebClient, choose: (row: FleetSession) => void) {
  const list = new SessionList();
  list.className = "pi-web";
  list.client = client;
  list.machineId = "local";
  list.onSelect = choose;
  host.append(list);
  return list;
}
```

Changing `machineId` follows another board without switching the open conversation. The list distinguishes loading, partial and failed results from a complete empty list. Rows shown only from browser memory are not actionable. `onSelect` receives a live row; it does not open the session or mark it read. To open it, pass the row to `client.fleet.openSession` and check the result. Remove the list to release its subscriptions. Disposing the client also clears its list.

## Edit settings

`SettingsForm` shows one of the official General settings cards. Give it a [Core settings snapshot](core.md#settings) and a `section`. Use `"gateway"` with the gateway snapshot, or `"access"` (file access and uploads), `"logging"` or `"updates"` (update command) with a machine snapshot. A machine card identifies its target by machine ID and says whether it is local or remote. The form registers `pi-web-settings-form`. It does not fetch settings or run an update.

```ts
import type { SettingsSnapshot } from "@gang-of-beads/pi-web/core";
import { SettingsForm } from "@gang-of-beads/pi-web/ui/settings";
import "@gang-of-beads/pi-web/ui/tokens.css";

function editUploads(host: HTMLElement, machine: SettingsSnapshot) {
  const form = new SettingsForm();
  form.className = "pi-web";
  form.section = "access";
  form.snapshot = machine;
  form.onSave = async (source, patch) => {
    const result = await source.save(patch);
    if (form.snapshot !== source) return;
    if (result.kind !== "done") {
      throw new Error("reason" in result ? result.reason : "Reload settings before saving.");
    }
    form.snapshot = result.value;
  };
  host.append(form);
  return form;
}
```

Only your `onSave` handler decides whether to write. The form disables its controls while the handler runs, when the handler is absent or when `writable` is false. A rejected promise displays the error in the original card. Check the result and read a fresh snapshot after a failed save. Do not retry automatically.

Clear `snapshot` when switching targets, before starting the next read. A missing or mismatched snapshot shows no form. Changing the snapshot or section, or removing the form, discards its local edits. A save that already started still belongs to its original target.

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

## Write a message

Mount the native editor for the same visit as the transcript. The editor follows the draft, pending messages and status for that visit. It does not open another session. Remove it when you no longer need the editor. An archived or ended visit has no editable composer.

```ts
import type { ConversationVisit } from "@gang-of-beads/pi-web/core";
import { Composer } from "@gang-of-beads/pi-web/ui/composer";
import "@gang-of-beads/pi-web/ui/tokens.css";

function writeHere(host: HTMLElement, visit: ConversationVisit) {
  const composer = new Composer();
  composer.className = "pi-web";
  composer.visit = visit;
  composer.attachmentDelivery = "inline";
  host.append(composer);
  return composer;
}
```

Choose `"inline"` for supported images or `"folder"` to save files in the session folder. Without a choice, text still works, but a message with attachments stays in the editor. An unsupported inline file never falls back to a folder write. Only one editor can hold the draft. When a second one reports a conflict, remove it and remount it after the first releases the draft.

Set `onSelectModel` and `onSelectThinking` to open your own selectors. These controls are disabled without handlers. `onLocalCommand(text)` should return `true` only when your application handled that text and wants it cleared. A page command that nobody handles stays in the editor. Connect a transcript's `onFocusComposer` to `composer.focusInput()` and its `onQuoteSelection` to `composer.pasteText(text)`. Both methods return `false` when the editor is not ready. The composer registers `pi-web-composer`, `prompt-editor` and its child controls.

Use the package imports rather than copying individual JavaScript files. The entries share modules so the editor and Core see the same pending messages, drafts and attachments. Importing Core alone does not load the editor.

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
