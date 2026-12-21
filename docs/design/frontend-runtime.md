# A client runtime shared by frontends

The first consumer is the existing UI. The goal is a second frontend that can own every screen and interaction without mounting `PiWebApp`, copying the outbox or implementing another replay loop. The second consumer is a frontend a plugin brings: what it is handed is the public `FrontendHost` ([plugin API, Frontends](../plugin-api.md#frontends)), and how the reader chooses it is in [the plugin host design](frontend-plugin-host.md). The boundaries below stay internal: no new package is implied by this record.

## Ownership

| Question | One owner | Not its job |
| --- | --- | --- |
| What did a machine answer? | `api/` and sockets: transport, validation, scoped identities | Deciding what is on screen |
| What do we know now? | `sync/` and resource controllers: merge, gaps, retention, retries | Choosing a visual layout or a route |
| What can a consumer read or request? | `runtime/`: scoped snapshots, subscriptions and commands over those owners | A second writable copy of `AppState` |
| What did the reader ask to open? | A navigation intent owned by that frontend, resolved through the runtime | Changing another frontend's selection |
| What reached the machine? | The operation log, outbox and daemon ledger | Inferring delivery from a component's lifetime |
| What has the reader seen? | The frontend reports actual visibility; unread state consumes the acknowledgement | Marking a background subscription read |
| What does a plugin see? | `plugins/`: registration lifetime, allowed channels, compatibility and UI adaptation | Owning a machine or a second network connection |

These are responsibilities, not six copies of each object. `components/` owns focus, scroll, gestures, navigation history and rendering. The client uses the page's storage, sockets and base address itself; its owner answers what only an interface knows, such as whether the page is in view and what the address names. `src/shared/` remains the wire boundary. Do not export Lit, mutable controllers, credentials or the whole app state as an SDK.

## State and lifetime

Treat independent questions independently. A single `loading` flag cannot describe a remembered list during a reconnect, or a submitted message whose acknowledgement was lost.

- **Identity:** machine, then project/workspace where applicable, then session. A pending creation has its own token until resolved. Being listed, being browsed and being selected are different facts. Never pair data from one scope with commands for another.
- **Knowledge:** the [object model](object-model.md) owns read phase, refusal and same-key retained data. A list reports coverage separately from its rows. Only a complete answer establishes absence. A remembered row is not proof of a live session; a machine not yet checked is not offline.
- **Intent:** one open can be pending, settled or superseded. Check identity and intent again after every wait. A later choice wins; releasing a view is not an instruction to stop a turn.
- **Execution:** accepted, running and finished are different facts. Use [message states](message-states.md) for delivery and [sync convergence](sync-convergence.md) for reconnects. An event is not a snapshot. The extension bus is not the transcript transport.
- **Lifetime:** one runtime per client instance; many independent readers. A subscription releases only its own interest. The last release ends retry demand, not somebody else's read. Runtime disposal detaches sources and drops listeners. A frontend does not own the daemon's lifetime.

## Directory boundary

A reader takes a snapshot, subscribes, then reads again: the subscription reports changes, not an initial value. The default list uses `displayBoard` for the controller's remembered first paint. A remembered board alone is never a live answer. Independent readers and plugins use `sessions` for frozen rows and coverage, including which rows filled gaps from memory. A one-shot refresh waits for one attempt; only a standing reader asks for retries. Cancelling a wait does not cancel another reader's request.

A plugin owns its fleet handle until deactivation. Releasing it drops subscriptions and invalidates pending navigation; a later activation gets a new handle. Hiding a page cancels unfinished probes without recording a failure. Disposing the client is terminal: a new mount needs a fresh instance, not the old element reattached with disposed data sources.

## Opening a session

A row names a machine and a session; a link may name only an ID on that machine. A missing row is a question for the machine, not a deletion. The locate response and the session's folder and archive flags together yield one result: openable (including archived), missing folder, gone, refused, unsupported, or unanswered. The same classifier serves a command and a restored link. A command reports its attempt; a restored link keeps its existing scoped resolver and retry ladder. A first-page miss in one folder is not a machine-wide answer.

The frontend supplies its intent counter and selection owner. The runtime prepares the first page, moves to the named machine, places a pending start if needed, and asks for selection. It checks intent and scope across waits. A superseded attempt cannot commit another selection. The frontend decides how to show a pending row, present the destination, record history and focus it. Leaving a reader never cancels shared transcript work. A refusal or a lost first read can end a command before it moves. After selection, the verdict comes from the settled selection or scoped target. A plugin receives the verdict; the default frontend shows progress and failure on the row.

## Conversation lifetime

One client follows one selected conversation. Reading it does not start a socket or acknowledge visibility. Each visit has a handle. It stays the same when the machine resolves that visit's pending creation token to a real session, provided the reader never left that visit. The next read then carries the real ID. A selection change, including `/new`, retires the handle permanently, even if a later visit opens the same ID. Moving a draft is not permission to redirect old commands. No selection and a selected conversation with no rows are different states.

A reader subscribes to invalidations and reads the current handle again after each one. A handle reports its scoped transcript window, sync and status evidence, and dialogs together. The default renderer borrows the owner's rows; independent readers share one detached, immutable snapshot until its inputs change. Reading synchronously does not consume a scheduled notification. A new transcript window reuses detached copies of unchanged rows. History paging and dialog commands check the visit at invocation. Releasing a listener stops its notifications, not the turn or the selected session's recovery. Outbox operations retain their original scope across any change of view.

## Delivery boundary

The selected visit accepts a submission, Stop, Clear queue or Take back. It captures the scope before a wait. A submission receipt means the operation is in the device outbox, not that the machine accepted it. An attachment write that spans a creation receipt follows the verified rename; it never follows a replacement. A command from a retired visit does nothing. An already accepted operation keeps its original destination even after the reader leaves.

The existing operation log remains the only sender. A local withdrawal returns the words once and leaves an ordered take-back in place. A message already handed to the machine waits for its answer. Stop returns the messages the machine discarded. Clear queue retains its existing behavior of recovering the displayed queue locally because its wire response carries only the new status. The frontend owns the draft, attachment picker, local shortcuts and focus, including where returned words appear.

## Migration gates

The [frontend and plugin host design](frontend-plugin-host.md) compares Pi TUI, PI WEB and DeepSeek Harness and sets the lifecycle and UI conflict rules for gates 4 and 5. Gates 1 to 4 are implemented. Gate 5 is implemented too: `ClientRuntime` (`runtime/clientRuntime.ts`) builds the client with no interface, `PluginHost` (`plugins/pluginHost.ts`) builds the plugins of the page on it, the default app is one owner of both, and a frontend from a plugin runs on a second owner (`frontends/frontendPage.ts`) that hands it the public `FrontendHost`.

1. **Directory.** Extract the machine and session read surface from plugin activation. The browser feeds roster, reachability, board and run changes; both the default list and plugins consume the same directory. Read before and after subscribing; unsubscribe on leave. Verify two consumers, switching machines during a read, partial vs empty, loss and recovery, removal and disposal. A non-UI reader must work without Lit or a plugin registry.
2. **Open.** Isolate the journey from a row or deep link to a scoped session. Check navigation supersession, a missing folder, archived and gone sessions, denial, reconnect and Back. Opening data is not rendering it.
3. **Conversation.** Extract a session handle with a transcript window, streaming, gap repair, dialogs and commands. Check create → draft → send → acceptance → reply → reload, including a dropped acknowledgement, stop, take-back and `/new`. Do not support multiple simultaneous streams until each can be released independently.
4. **Host services.** Move terminal, files and extension operations behind scoped capabilities. Keep the current plugin API as an adapter. Exercise plugin enable/disable, pending dialogs, terminal reconnect and workspace changes.
5. **Bootstrap.** Only after the default frontend uses those boundaries, validate an independent renderer without `PiWebApp`. Decide trust, selection, recovery, compatibility and versioning before offering an alternate root. No hidden default UI or competing connection owners.

Each gate requires an independent consumer, the existing UI, and a failure path. Move the next owner only after the preceding journey is verified. The frontend is replaceable by one a plugin brings; what its host does not carry yet is listed in the [plugin API reference](../plugin-api.md#what-this-version-does-not-hand-a-frontend).

## One client, one owner

`ClientRuntime` is the one place the client is put together. An owner constructs it with `ClientPorts`, and for one mount calls `start` once and `dispose` once; a disposed client is not started again. The owner of a frontend from a plugin (`frontends/frontendPage.ts`) ends differently: it gives the page back by loading it again, so its client and plugin host end with the page and are not disposed piece by piece. Every port is optional: the client keeps the state, the sockets, the outbox and the scoped services whether or not anyone draws them. A port is either a question the client cannot answer itself (is the page in view, what does the address name, where do returned words go) or a notice at a fixed place in the client's own work, so an owner that keeps more (unread marks, pins, plugins, terminals) follows each change once and in a fixed order. `changed` is the first notice of a state patch: the state is already replaced, and the client's services follow before the next draw. A page has one client: it is the browser's only outbox sender. What the browser tells a page (the network is back, the page is in view again) the owner passes on with `online` and `shown`, so no owner lists the client's parts that wake; it wakes its plugin host beside them and reads again what it keeps itself. Which other moments are worth a check of the sockets (the window's focus, a tap, a page the browser restored) stays the owner's to decide, with `checkLiveness`.
