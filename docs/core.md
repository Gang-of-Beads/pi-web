# PI WEB Core

Use `@gang-of-beads/pi-web/core` to build a browser application against a running PI WEB. You own the page, navigation, layout, controls and command menu. Core follows the machines and the selected conversation, keeps the browser's delivery records, and recovers missed session updates. It does not render anything, register a custom element or load browser plugins.

To add a panel or a command to the official application instead, write a [browser plugin](plugin-api.md). The lightweight plugin API package does not contain the client runtime.

To reuse the official transcript or pickers without adopting the page, see the [optional UI kit](ui-kit.md).

## Start a client

Install `@gang-of-beads/pi-web` in your application and import its **`/core`** entry with an ESM-aware bundler. Use the same version as your server. Serve your page on the same origin as PI WEB. Set the document base to the PI WEB deployment directory, including its trailing slash, before you create the client. For example, for PI WEB at `https://example.org/tools/pi/`, use `<base href="https://example.org/tools/pi/">` and keep it fixed as your router changes the page address. The base affects other relative links in your application too.

Use one deployment per origin: browser storage belongs to the origin. Only serve applications you trust there. A separate UI is not an account or a security boundary. Core does not change the server's access rules. Use the official application to approve browser-direct connections before opening those remote machines. Core does not implement the approval screen. It needs a browser, not a Node process, and does not start a server.

```ts
import { createPiWebClient } from "@gang-of-beads/pi-web/core";

const client = createPiWebClient();
await client.ready;

const stopWatching = client.fleet.onDidChangeSessions("local", showSessions);
showSessions(client.fleet.sessions("local"));

function showSessions(board: ReturnType<typeof client.fleet.sessions>) {
  console.log(board.coverage, board.sessions.map(row => row.title));
}
```

The first reads settling is not proof that a list is complete. `fleet.machines().loaded` distinguishes an unanswered roster. A session board reports `unloaded`, `loading`, `partial`, `complete` or `failed`. Only a complete list proves absence. Subscribe before reading; a session subscription keeps that board current. Each subscription returns its own unsubscribe function. `client.notices.read()` and `client.notices.onDidChange` report problems in the current scope.

## Open a conversation and send text

```ts
async function submit(machineId: string, sessionId: string, text: string) {
  const opened = await client.fleet.openSession({ machineId, sessionId });
  if (opened !== "opened") return opened;
  const visit = client.conversation.current();
  const snapshot = visit?.snapshot();
  if (!visit || snapshot?.machineId !== machineId || snapshot.sessionId !== sessionId) return "superseded";
  return visit.send({ text });
}
```

Keep the visit you opened. Switching sessions ends it, even if you come back to the same session. An old visit's `snapshot()` then returns `undefined` and `send` answers `left` instead of writing to another conversation. Read `client.conversation.current()` again after `onDidChange`. Snapshots are frozen. `opening` and `transcriptFailed` distinguish an unanswered or failed transcript from an empty one. `earlier()`, `newer()` and `newest()` read other windows.

- `written` means the browser stored the message, **not** that the agent read it. Follow the row with that `clientMessageId`. Do not add another sender or resend after a disconnect. `notStored` means nothing was sent; `empty` is an empty submission.
- A `pageCommand` result, such as `/model`, is for your application to handle. Core did not send it. Normal text steers a running turn by default; use `behavior: "followUp"` to wait for it to finish.
- `visit.draft.read()` and `write(text)` use the session's draft in this browser. `send` does not clear the field. If you follow `conversation.onDidReceiveWords`, place returned text under the event's **machine and session**, not whichever input now has focus. Without a listener, returned words go to the saved draft.
- `visit.takeBack(id)` requests withdrawal before the agent takes the message. Pass the `meta.delivery.clientMessageId` of a message this browser wrote. `visit.stop()` stops the current turn and returns waiting messages. Leaving a conversation or disposing a client does not mean Stop.
- An application can draw text, confirmation and selection questions from `pendingDialogs` and call `answerDialog` or `cancelDialog` on the visit. Do not silently accept a custom question you cannot draw.

To start a session, use `client.place.read()` and its change subscription. Select the machine, project and workspace with `openMachine`, `openProject` and `openWorkspace`, checking each result. `client.conversation.start()` reports whether creation started; use the visit it opens, not a guessed session id.

Use `client.onDidDispose(listener)` to release a view when its client closes. The listener runs immediately for an already closed client. Call `stopWatching()` when the list leaves your view and `client.dispose()` when your application leaves the page. Create only one active client per page. Do not start it inside the official application: that page already owns a client. A new mount needs a new client. Stop using the previous client after disposal: existing visits are inert, opening a session returns `superseded`, starting a conversation throws, and a refresh can reject with `AbortError`. Disposal itself is safe to repeat. The session daemon keeps running.

## Projects and workspaces

`client.projects.browse(machineId, { path })` uses the target machine's folder browser. `add(machineId, path, "existing")` registers a folder. Use `"create"` only to create a missing folder. Adding neither opens nor trusts it. Read the listing from `client.place`, then call `place.openProject(id)` if you want to select it.

Use the actual `Project` and `Workspace` objects from the **current** `client.place.read()` result, not copies. A replaced listing invalidates old controls. `close(project)` removes a listing, not its files. `reorder(projects)` takes the whole list. `setPinned(project, pinned)` requires fresh machine pins. `trust(workspace)` reads the current decision; `setTrust(workspace, trusted)` changes it on the machine.

`previewMove(project, name)` previews a real directory rename. Show the name check and blockers to the reader. Only call the returned `commit()` after the reader approves the move. A machine that cannot check the previous path refuses the move. The move can also change paths for nested projects, workspaces and sessions. A moved selection is cleared. Read the new place before navigating.

When a non-main workspace offers `removal`, show the provider's confirmation before calling `removeWorkspace(workspace)`. A `done` response here means a **run** was created, not that its work succeeded. Check its status in `removals(project)` and call `refreshWorkspaces(project)` after it succeeds. The provider precondition stays private.

## Connect an editor

Use the [optional composer](ui-kit.md#write-a-message) or handle the visit's draft yourself. A live editor can call `visit.draft.attach(receive)`. It returns a release function, or `undefined` when the draft is already in use or is not editable. While the editor owns the draft, `takeAttachments()` returns `inUse`. Release the editor before handing the draft to another one.

Return `true` from `receive(words)` only after accepting the words and any attachments. Otherwise Core falls back to the saved draft. A call to `visit.draft.write()` also offers the stored replacement to the editor. If the application already subscribed to `conversation.onDidReceiveWords`, that listener still takes responsibility for placing returned words and extension offers, including ones for other sessions.

## Follow a transcript

Read `visit.snapshot()` after subscribing with `visit.onDidChange`. The last notification after leaving reports no snapshot. Release your subscription when you stop drawing the visit. Opening it again gives you a new visit. A notification does not mean a person has read the rows.

`messages` contains the displayed rows, including grouped tool parts, skill reads and extension output. `start`, `end` and `total` count machine entries, not drawn rows. Check `opening`, `transcriptFailed` and `reading` before offering another page. Use `earlier()`, `newer()` or `newest()` on the visit. For a deferred image part with a `ref`, `visit.imageUrl(part.ref)` returns a browser-ready address or `undefined` after leaving. Do not resolve it again.

A custom scroller can call `visit.protectHistory(side => ...)`. When a page would discard rows, return the `meta.entryId` of a row to keep near the requested edge. Return `null` when the current edge must stay but no stable ID is available, or `undefined` for normal trimming. Release the returned subscription when the scroller leaves. The [transcript component](ui-kit.md#show-a-conversation) does this for you.

Use `visit.takeBack(clientMessageId, snapshot)` with the snapshot that drew a queued message. If a status update overtakes the click, Core can still recover the original text and image count. A snapshot from another visit is ignored.

`clearQueue()` asks to return queued messages without stopping the active turn. For an extension that draws its own screen, forward its inputs through `sendDialogKey`, `selectDialogLine` and `resizeDialogScreen` on the same visit. `answerDialog` also accepts a card submission. A normal command choice still uses `answerCommand`.

## Connect a service to a conversation

An application can consume a Pi extension without loading its browser plugin. The extension declares [public channels](plugin-api.md#reading-the-sessions-extensions) in its package. The application decides which services to start, how they run their plugins and what to show. Core does not import plugins or choose a theme for the page.

Call `visit.bus()` when the conversation has a real session ID. It returns `undefined` before creation, on an archived session or after leaving. Asking for the bus starts a shared read of the session's published state. Subscribe first, then read the current value:

```ts
import type { BusState, ConversationVisit } from "@gang-of-beads/pi-web/core";

function watchRuns(visit: ConversationVisit, show: (state: BusState) => void) {
  const bus = visit.bus();
  if (!bus) return;
  const stop = bus.onState("deploy:runs", show);
  show(bus.state("deploy:runs"));
  return stop;
}
```

`known: false` means no value is available, not an empty list. Validate the JSON value against your service's contract. `on(channel, listener)` delivers events and a dropped count. Subscribing does not fetch past events, but connection recovery can replay a missed frame. `await bus.request(channel, input)` asks once and rejects with a coded error if the service refuses or cannot answer. A timeout does not prove a write did not run. `bus.resourceUrl?.(channel, input)` returns a browser-ready URL for a resource, not its file path.

Release subscriptions when the view closes. Leaving retires the handle, even when you return to the same session. An accepted request or an existing resource URL still names the original session. Check that the visit is current before displaying an answer. Public requests and resource links require an updated web process and session daemon on the target machine. Restart the session daemon manually after upgrading. Older versions may reject these calls; do not retry as a plugin. Package-only channels stay with their plugin. This is a convention for trusted code on one installation, not an isolation boundary.

## Settings

Read `await client.settings.read("gateway")` for this server, or `await client.settings.read({ machineId })` for settings kept by a machine. The two scopes differ even on the local machine. An answer with `kind: "done"` carries a frozen snapshot in `value`. `config` is what was saved; `effectiveConfig` includes overrides. The snapshot's `save(patch)` updates the named top-level keys, not individual nested members. Keep the parts you are not changing within a key. A plugin patch keeps unrelated plugins and the fields it does not name on the edited plugin. Use the returned snapshot for the next edit. Local machine and gateway saves share a file, so wait for one save to finish before starting the other. A preflight read detects an already changed configuration; it is not a lock against concurrent edits on another device.

`path` names the configuration file. `envOverrides` shows which gateway fields an environment variable overrides. To clear a saved gateway host or port, pass `host: null` or `port: null`. An omitted key stays as it was. An environment override still applies after a reset. You can use the [optional settings form](ui-kit.md#edit-settings) to edit one group of fields at a time.

The dialog timeout is file-only. Private plugin settings never appear in Core settings. Machines without a confirmed preservation protocol are read-only. Use `client.settings.shareTheme(theme)` for the gateway's shared theme or pass `null` to stop sharing. Core does not reload the application for you. A refused or unconfirmed change is not a success: check the reason and re-read before acting again.

## Session lists and actions

Subscribe to `client.sessions.onDidChangeMarks(machineId, listener)` beside the fleet board. Read `client.sessions.marks(machineId)` for the current pins and unread completions. Release the subscription when the list leaves the screen. You can also call `refreshMarks(machineId)` for a single read. Missing information is not an empty set. `pins.fresh` and `unread.status` distinguish a current answer from an older one. A machine without project pins omits `pins.projects`.

Pass a live fleet row or the current conversation snapshot as the target: it names the machine, session and working directory. A row shown only from browser memory is not actionable. Opening does not mark a session read. Wait for a fresh unread catalog to mark read, and fresh pins before changing a project pin. When your application actually shows a conversation, call `markRead(target)`. Use `setPinned(target, true)` for the machine or supply the project id as the third argument for that project alone.

The same `client.sessions` object provides `rename`, `archive`, `restore`, `continueInNewSession` and `continueInFolder`. A successful continuation returns a `sessionId` without moving the reader. A hook can cancel it (`cancelled`). Supply an absolute path on the same machine to `continueInFolder`. Deleting the open session leaves no session selected; the application decides what comes next. `deleteArchived` is permanent: get confirmation in the application **before** calling it. The official application keeps its own Undo window. Check `kind`: `done` confirms the change; `unavailable`, `unsupported` and `left` mean there was no suitable target or capability. On `refused` or `unconfirmed`, read `reason` and the current board before deciding whether to try again.

## Commands and choices

`await visit.listCommands()` returns the machine's built-ins, extensions, skills and prompts. Only an `answered` result has `value`. The application owns filtering, sorting and presentation.

Use `visit.send({ text: "/fork" })` just as you would send a typed line. A `written` result gives a `clientMessageId`. For a built-in command, look for this `id` in `visit.snapshot()?.commandReceipts` on each conversation change. `pending`, `accepted` and `running` are not completion. Read the result text or folded markdown on `ok`, and the reason on `failed`. These receipts belong to the page, not to the saved transcript. Ordinary prompts and skills appear in the conversation instead.

When `commandChoice` is present, show its `title` and `options`. Pass the offered **value**, not the label, to `await visit.answerCommand(requestId, value)`, or dismiss with `visit.cancelCommand(requestId)`. A consumed question is `gone`. Do not replay an `unconfirmed` answer. Check the current visit again: a fork may have opened a different session. Multiple questions wait on their own receipts.

`/tree` opens `visit.tree()` instead of leaving a receipt. Read its nodes and active path, then call `navigate(entryId, { mode: "none" })`, `fork(entryId)`, `abort()` or `close()` on that tree. A closed or replaced tree cannot navigate, and its `abort()` returns `false` without affecting another session. Navigation and fork can reject; do not assume a failed response means the operation can safely be repeated.

## Models, thinking and usage

Read `visit.snapshot()?.status` on each conversation change. It gives the current `model`, `thinkingLevel`, session token counts (including cache reads and writes), `cost` and, when available, `contextUsage`. No status means the machine has not answered yet. A `null` token count or percentage in `contextUsage` means the estimate is unknown, not zero.

`await visit.modelCatalog()` lists the machine's models, including `provider`, `id` and whether each is `enabled`. Use `await visit.thinkingLevels()` for the current model and ask again after a switch. Only `kind: "answered"` has a list in `value`. An empty list is not the same as `failed` (see `reason`), `unsupported`, `unavailable` or `left`.

Choose the scope on **every** change. For example, to try an enabled model without changing preferences:

```ts
const catalog = await visit.modelCatalog();
if (catalog.kind === "answered") {
  const model = catalog.value.find(item => item.enabled);
  if (model) {
    const result = await visit.setModel(model.provider, model.id, "session");
    if (result.kind === "applied") console.log(visit.snapshot()?.status?.model);
  }
}
```

- `"session"` changes this session, including its transcript, not the defaults for new sessions. An older machine without this route reports `unsupported` when it identifies the missing route. Core never retries as `"remember"`.
- `"remember"` also asks pi to save the model for new sessions on that machine. This can add the model to the enabled list. `visit.setThinkingLevel(level, "remember")` remembers the level for the current model. This is how the official application makes both choices. Other open sessions do not switch.

`applied` confirms the session choice. A preference save can still fail. Watch the conversation's live system messages for the machine's warning; it is not a separate client notice. `invalidScope` means no choice was sent. An archived session, a start that has not completed or a thinking-level list overtaken by a model change can return `unavailable`. A change rejected by the machine after the request started can return `unconfirmed`. `left` means the visit ended, possibly after the request was sent. On `unconfirmed`, inspect `reason` and read the status before trying again. Do not automatically repeat a change.

## Attachments

The application chooses the files and the delivery mode. Core takes base64 without a data URL prefix. To send an image directly to the model:

```ts
async function sendImage(png: string) {
  const visit = client.conversation.current();
  if (!visit) return;
  return visit.send({
    text: "Describe this picture",
    files: { delivery: "inline", attachments: [
      { kind: "image", name: "example.png", mimeType: "image/png", data: png },
    ] },
  });
}
```

A batch holds 1 to 16 files. Set `text: ""` to send files alone. With attachments, Core sends a message instead of handling a page command. This does not change what a plugin can send: a panel still cannot submit a command as a draft.

- `inline` accepts PNG, JPEG, GIF and WebP images up to 4.5 MiB each **after decoding**. Deferred images in history have a MIME type but no inline `data`.
- `folder` authorizes PI WEB to save the batch in the selected workspace and include paths in the message. Use `kind: "file"` for ordinary files. If that workspace or session is no longer on screen, or the workspace does not contain the session, the machine saves under the target session's working directory instead.

Missing delivery, an empty batch or an unsupported inline attachment returns `invalidFiles` before any write. Core never switches to folder delivery automatically. Taking back a message does not cancel an upload in progress or delete files already saved. Retrying an interrupted upload can leave extra files.

Returned messages may include `attachments` and a `shortfall` in `onDidReceiveWords`. Without a listener, call `await visit.draft.takeAttachments()` to take the files held for that session. `taken` transfers them to your application and leaves the draft text alone; keep the files until the message is written. Only one caller gets a held batch: another take returns an empty list if nothing has arrived since. `unreadable` is not an empty batch. `left` means that visit ended. Draft files are kept in the browser on a best-effort basis, not synchronized between devices.

## Scope

Core does not supply a settings dialog, a model picker, terminal panes, custom dialog renderers or the default application's plugin host. The public types shipped with the entry describe the available operations; fields not declared there are not a contract.
