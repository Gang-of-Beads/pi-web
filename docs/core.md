# PI WEB Core

Use `@gang-of-beads/pi-web/core` to build a browser application against a running PI WEB. You own the page, navigation, layout, controls and command menu. Core follows the machines and the selected conversation, keeps the browser's delivery records, and recovers missed session updates. It does not render anything, register a custom element or load browser plugins.

To add a panel or a command to the official application instead, write a [browser plugin](plugin-api.md). The lightweight plugin API package does not contain the client runtime.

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
- `visit.takeBack(id)` requests a withdrawal. `visit.stop()` stops the current turn and returns waiting messages. Leaving a conversation or disposing a client does not mean Stop.
- An application can draw text, confirmation and selection questions from `pendingDialogs` and call `answerDialog` or `cancelDialog` on the visit. Do not silently accept a custom question you cannot draw.

To start a session, use `client.place.read()` and its change subscription. Select the machine, project and workspace with `openMachine`, `openProject` and `openWorkspace`, checking each result. `client.conversation.start()` reports whether creation started; use the visit it opens, not a guessed session id.

Call `stopWatching()` when the list leaves your view and `client.dispose()` when your application leaves the page. Create only one active client per page. Do not start it inside the official application: that page already owns a client. A new mount needs a new client. Stop using the previous client after disposal: existing visits are inert, opening a session returns `superseded`, starting a conversation throws, and a refresh can reject with `AbortError`. Disposal itself is safe to repeat. The session daemon keeps running.

This initial entry supports text, not attachments. It does not supply settings, a model picker, terminal panes, custom dialog renderers or the default application's plugin host. The public types shipped with the entry describe the available operations; fields not declared there are not a contract.
