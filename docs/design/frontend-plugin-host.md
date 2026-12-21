# A frontend hosts views, not the agent

**Migration design.** Installation implies trust; the plugin owns its application policy. Gates 4a to 4d below are shipped. Gate 5 is shipped too: the composition, and a frontend from a plugin as its second owner. Gate 6 lets a plugin bring, under such a frontend, what only the default app drew for it. This expands gates 4 and 5 in [A client runtime shared by frontends](frontend-runtime.md).

A frontend should be able to draw a single chat, a dashboard or its own routes without constructing `PiWebApp`. It must be able to close a panel without killing a shell, switch folders without acting through yesterday's button, and restart without becoming a second sender. A package that adds a panel should not have to implement a frontend.

## Evidence and constraints

| Host | What it does today | Consequence for this design |
| --- | --- | --- |
| Pi Agent TUI | `AgentSession.bindExtensions` supplies the mode and `ctx.ui` before `session_start`. `InteractiveMode` supplies dialogs, overlays, editor, widgets, status and rendering. `AgentSessionRuntime` allows a switch to be vetoed; on replacement it tears down the outgoing session, calls the host's UI cleanup before invalidation, and rebinds. A captured old context is stale. | Adopt explicit binding, invalidation and cleanup. Do **not** adopt the TUI's `abort()` on session replacement for ordinary browser navigation. |
| PI WEB session daemon | `PiSessionService.bindSessionExtensions` binds Pi in RPC mode. It makes a starting session reachable even while a dialog blocks startup. Standing values and open questions outlive a browser, while transient notices do not. | A browser mounts a reader, not a Pi extension runner. Losing a tab is neither `session_shutdown` nor an answer to a question. |
| PI WEB plugins | A server plugin runs in web, daemon or both. A browser registration activates synchronously, contributes views and actions, and may be disposed without unloading its ES module. The registration's source, runtime ID and target machine are not interchangeable. | A browser activation is not the lifetime of a server plugin, view or command. Preserve revision pairing, per-machine selection, gateway precedence and live toggle rules. |
| DeepSeek Harness | The [session contract](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/api/session-controller/src/client/contract/sessions.ts) distinguishes an address, a reference to one generation and demand for a connection or derived view. Its [notifier](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/api/session-controller/src/client/sessions/notifier.ts) separates fresh reads from pending notifications. | Borrow those separations, not a framework, a second store or its queue policy. PI WEB Stop returns discarded words. A reference is not ownership of the agent. |

Source anchors: Pi SDK 1.10.0 `core/agent-session-runtime`, `core/extensions/runner`, `modes/interactive/interactive-mode`; PI WEB [insertion points](pi-insertion-points.md), [extension UI](extension-ui-counterpart.md), [plugin lifecycle](plugin-lifecycle.md) and [extension bus](extension-bus.md). The lifecycle design includes historical proposals; the [current toggle contract](../plugins.md#what-happens-when-a-plugin-is-turned-on-or-off) and live code take precedence.

### Observations before migration

- `PiWebApp.createWorkspacePanelContext` assembled network operations, selection, UI commands and internal state together; that assembly is now `WorkspacePageContexts` (`plugins/workspacePageContexts.ts`), which asks the frontend for the UI commands through `WorkspacePagePorts`; its global twin `createGlobalPanelContext` is now `GlobalPageContexts` (`plugins/globalPageContexts.ts`) with `GlobalPagePorts`. Which pages are offered where the reader is (a page's `visible`, the surface it fronts, the open session's extension pages, a badge) is `OfferedPages` (`plugins/offeredPages.ts`); what a message or tool renderer is handed for a row is built in `plugins/rendererViews.ts` for every frontend; and the facts of the page (`session-selected`, `session-left`, `session-activity-settled`, `connection-changed`) are told by `PluginHost`, which the owner calls where its client reports the change. The public `PluginRuntimeState` in `src/plugin-api.ts` is narrower than the actual `AppState` passed to callbacks. A TypeScript annotation does not remove fields at runtime.
- `PluginRegistry.showPage` reports presentation, not ownership. A panel can remain mounted behind chat on a phone. Files and Git pause polling while hidden. A badge, label or toolbar may run without the panel ever mounting. Constructing a context on each render must not acquire a new resource.
- The original `SessionBusHost` followed the current key lazily, keyed by machine and session. In a memory-only A → B → A probe an old A handle read `known`, then `unknown`, then **the new A value**. Changing only `cwd` did not reset it. Gate 4a retires visits during selection changes and ties listeners and retry demand to registration lifetime. Resource URLs still name the original session.
- `workspaceFiles.ts` and `workspaceTerminalSessions.ts` bind transport targets. Other callbacks, such as terminal selection and file refresh, reach into the current UI. A task can therefore belong to A while its completion attempts to update B. `terminalRuntime.ts` also polls a run until a final result, with no explicit reader-release boundary.

## Proposed split

```text
Pi extension ── ctx.ui / pi.events ──► session daemon (agent, dialogs, PTY, ledger)
Server plugin ── operations / routes ─► its declared process (web, daemon or both)
                                              │
                               existing scoped HTTP and streams
                                              │
                       client runtime: resources, replay, outbox, visits
                          │                                  │
               frontend host: selection policy        plugin host: activation,
               routes, layout, focus, visibility      attribution, scoped services
                          └────── renderer-specific integration ──────┘
```

**A root is not a large panel.** The bootstrap owner selects and mounts one trusted frontend. It constructs one client runtime and answers its ports; the runtime itself uses the page's storage, sockets and base address. The frontend owns the route grammar, Back, pending affordances, what is actually visible and which UI contributions it supports. The runtime arbitrates scoped work and exposes stable snapshots, invalidations and commands. The current UI is the first consumer. The composition is `ClientRuntime` (`runtime/clientRuntime.ts`): the state, the controllers and the scoped services, with no interface. The plugins of a page are a `PluginHost` (`plugins/pluginHost.ts`) built on that client: the registry, what plugins read of the fleet, the queue their dialogs take turns in and the loading of each machine's browser halves, with no interface either. What a workspace's page, label or task, a global page and an action are handed is assembled beside it (`plugins/workspacePageContexts.ts`, `plugins/globalPageContexts.ts`, `plugins/actionContexts.ts`, `plugins/pluginSessions.ts`) from the client's scoped services, and asks the frontend only for what a frontend knows: a redraw, its whole-canvas mode, its composer, where it shows a page or a terminal, and which terminal it has on screen. A frontend answers these ports as far as it has the surface: an unanswered one falls back to what the client can do, or does nothing where the surface is the frontend's own (a palette, a picker, a sign-in dialog). The default app owns one of each and answers their ports (`ClientPorts`, `PluginHostPorts`, `WorkspacePagePorts`, `GlobalPagePorts`, `ActionPorts`); what the app adds on top (lists, unread, pins, which terminal is chosen, and where each contribution is drawn) stays in the app. What a page of any frontend reads and no frontend decides is kept beside the client: the count of shells running in the folder on screen (`runtime/activeTerminals.ts`) and the PI WEB status of the machine on screen (`runtime/piWebStatusWatch.ts`). The owner drives both: it passes the folder's terminal announcements on and has the count read when the folder changes, and it asks for the status when it starts and when it enters a machine.

**The second owner is a frontend from a plugin.** `frontends/bootFrontend.ts` starts the page: PI WEB's own frontend, or the one this browser chose (`frontends/frontendChoice.ts`). For a chosen one, `FrontendPage` (`frontends/frontendPage.ts`) owns the client, the plugin host and the contexts, answers the ports the same way for every such frontend, and hands the frontend one public host (`FrontendHost` in `src/plugin-api.ts`): the place (`frontendPlace.ts`), the conversation a visit at a time (`frontendConversation.ts`), the other plugins' pages, rows, code blocks and actions and the questions of the session's extensions, drawn by the host into elements the frontend names (`frontendViews.ts`), and the client's notices. Plugin dialogs are drawn by the page's own layer (`pluginDialogLayer.ts`), so a plugin's dialog works under any frontend. No default app is mounted and none is hidden: a page is the `workspace-panel` element the default app uses, fed the same contexts, and it reports the page on screen itself.

Owner decisions (2026-12-19): the choice of frontend belongs to this browser; a chosen frontend that is missing, breaks while starting or has not mounted within 20 seconds gives the page back for that load, with the reason said; `?frontend=default` in the address always runs PI WEB's own. The page is given back by a reload, so whatever a failed frontend left running goes with it, and the address decides the fallback load, so a browser that can store nothing cannot loop.

What version 1 of the host does not carry is listed where plugin authors read it ([plugin API, Frontends](../plugin-api.md#what-this-version-does-not-hand-a-frontend)): PI WEB's Settings, attachments, a session's model, name, archive and delete, pins and unread marks, the waiting-update notice, and the contribution kinds only the default app draws (composer controls, settings sections, list entries, the choice of theme, activity notes, message actions). Each is an addition to the host, not a change of it.

**A plugin is told what the page presents, and brings the rest itself.** Owner decision (2026-12-20): a plugin whose function sits in a kind only the default app draws offers that function by its own means, with generic host interfaces, rather than the host drawing every default slot into every frontend. Three additions carry it. `PluginActivationContext.presents(kind)` answers whether contributions of a kind reach the reader on this page: every kind the default app still draws (`PluginHostPorts.presents`; the two legacy kinds without a surface, `navSections` and `workspaceLabels`, answer false), the kinds `FrontendViews` hands over under a frontend from a plugin, none with no frontend. The page's look is `plugins/appearance.ts`, held by the plugin host: the reader's theme, the system's light and dark, the choice shared across browsers and the painting are one unit both owners start, the default app draws its pickers from it, and any plugin reads and changes the choice through `context.appearance`. And a visit's `draft` is the stored draft pages and plugins already write (`panelComposer.ts`), with its changes told (`promptDraftStorage.ts`), so a frontend's own field and a plugin's dictation are one draft. Under the default app none of the three changes what is drawn. Nothing watches a frontend after it mounted: the reader is the recovery, through the address or by turning the frontend's plugin off, which hands the page back. Still read by the default app alone, and so not kept for a frontend from a plugin: unread marks, pins, interrupted runs, the version check, and the words of the row that says the page is trying to sync.

**A feature plugin is not a second root.** Separate a renderer-neutral operation or fact from an optional visual contribution. A plugin may provide both. Existing API v2 `html`, `svg`, Lit templates, element registration and host UI helpers belong to the default renderer adapter. A different renderer can present data itself, explicitly host a compatible adapter, or omit that visual contribution. Never run a hidden default app to obtain a plugin's behavior. Do not import an unsupported browser module merely to discover that it registers custom elements. If a package has not separated data from rendering, treat it as a renderer-specific package until migrated.

**A Pi extension is neither of these.** Tools, commands and `pi.events` stay with Pi. Keep web renderer → daemon-projected Pi drawing → default content precedence where supported. An absent web renderer must not lose a pending question. A root must be able to display and answer the required interaction set: the host draws any question into an element the frontend names (`views.drawDialog`), so a frontend from a plugin has the means without knowing the kinds. Placing them is its duty as trusted code; a question it does not place stays open on the machine, for PI WEB's own frontend or the question's deadline. An optional rich renderer can fall back to the standard representation. No silent answers or automatic dismissal.

### Module boundaries, not new public packages

| Internal owner | Provides | Must not own |
| --- | --- | --- |
| `runtime/` | Directory, session open, conversation and delivery; next, bound file, terminal and extension channel services | Lit, DOM, route syntax, plugin registration, raw credentials |
| `plugins/` | Manifest reconciliation, activation identity, contribution registry, lifetime binding and v2 translation | A new stream, retry loop, outbox or copy of the session state |
| `frontends/` | Which frontend takes the page, the page a plugin's frontend runs on, and the public host it is handed | A second client, outbox or registry on one page; what a frontend draws or where |
| Browser adapters | URL resolution, file picker and uploads, socket implementation, persistent storage, tab visibility | Permission to retarget a request to the latest selection |
| Frontend and feature views | Navigation, rendering, keyboard and focus, view-local state, actual visibility acknowledgements | Agent lifetime, command acceptance or delivery truth |
| Web/API and daemon | Existing authentication, trust, revisions, operation/channel validation, daemon resource ownership | Whether a particular browser still wants to draw a result |

Separate the root interface from feature-specific interfaces to keep dependencies narrow, not to sandbox plugins. A renderer does not need an outbox controller. Keep `PluginFleet`, `PluginSessionBus`, backend revision and renderer callbacks at the adapter boundary. Never require a raw `AppState` getter.

### What an independent frontend would call

These are example call shapes, not proposed public names. A binding carries a host-issued identity; callers do not pass the current selection back as authority.

| Call | Result | Deliberately absent |
| --- | --- | --- |
| `client.directory.sessions(machineId)` | Frozen rows and coverage for that machine | Changing the selected conversation |
| `client.open(target, intent)` | Scoped outcome, including denial, unknown, gone or supersession | Route, focus or history policy |
| `client.conversations.current()` | A visit or no selection; the visit supplies a snapshot and scoped delivery actions | An implicit “latest session” target for an old button |
| `host.bindWorkspace(activation, visit)` | A host-internal binding used to construct the scoped files, terminal and backend surfaces | A plugin choosing its own principal or backend revision |
| `files.upload(batch)` / `terminals.run(input)` | A receipt scoped to the original work, with only the observation and cancellation operations that protocol supports | Automatic navigation when work finishes |
| `terminal.attach()` | One detachable stream for an existing terminal | Permission to kill the PTY on detach |

For new interfaces, distinguish rejection **before** dispatch (e.g. retired binding), a dispatched operation with an unknown outcome, and a definitive server answer. Never convert a lost reply into “not started.” The v2 adapter translates to the documented result or error shape. If translation would break a supported caller, migrate it behind a versioned capability instead of silently changing v2.

## Six independent questions

| Question | Proposed states or identity | What ends it |
| --- | --- | --- |
| Who is calling? | One client instance; a root or a specific browser activation generation, not the package name alone | Root disposal or that registration's disposal, including activation rollback |
| What does it address? | Fleet, machine, workspace `(machine, project, workspace)`, or session `(machine, session, cwd)` with known placement. A session need not have a workspace. | Addresses are values; they can be saved but confer no right to act. A change of transport target or backend revision invalidates the relevant binding. |
| Which visit owns the action? | A current or retired generation for the required scope, independent of the particular DOM node | Leaving that scope, replacement or disposal. Returning to the same IDs creates a different generation. |
| Does anyone need updates? | Independent subscriptions or stream attachments, including none | Each release drops only its own interest. Last release stops demand-only work, never a daemon task. |
| Is a view seen? | Mounted or detached; when mounted, shown or covered | Presentation changes pause visible-only polling. They do not revoke the workspace or mark unread content read. |
| What happened to an operation? | Refused before dispatch, dispatched with outcome unknown, or answered. Acceptance and final completion are separate where the protocol supports them. | The operation's own receipt, result or explicit cancellation, not selection change. Do not retry a non-idempotent write just because its view vanished. |

Keep transport knowledge (`unknown`, retained same-key data, explicit refusal, coverage, sync and gaps) on the existing resource, not on the visit. A reconnect to the same target does not by itself create a new visit. A changed stream epoch invalidates its baseline, not the user's intent. An unanswered manifest is not evidence that every plugin was removed.

## Recommendation: bind by purpose, not by render

The earlier question about all old handles having one policy is too broad. **Default to visit-bound commands, with a separate receipt for work already started.** Explicit fleet and machine services do not require a workspace visit. Background workspace authority is not implied by keeping a page object alive.

| Surface | While hidden, same scope | After leaving its scope | After activation disposal |
| --- | --- | --- | --- |
| Files, workspace backend, workspace PTY controls | Still bound; pause visible-only work | Reject new reads, writes, starts, input and connects from that visit. No automatic redirect to the new workspace. | Refuse new calls, drop listeners and local attachments. |
| Global machine terminal | Still bound to the machine's home, not the selected project | Workspace changes alone have no effect; machine exit retires the binding. | Detach the local view, not the PTY. |
| Existing run, upload or in-flight request | Continues under its captured identity | Let its own promise settle. A run receipt may observe just that run. Suppress stale navigation, refresh, selection and focus. | No new plugin callbacks or polling. Already dispatched work follows its protocol; server-plugin deactivation can independently abort its own calls. |
| Session commands and bus | Bound to the session and originating registration | Old bus reads unknown, old requests reject before dispatch, listeners end. Already sent requests settle for their original caller. Resource URLs keep their explicit original-session meaning, including v2 URL construction after a switch. | Revoke listeners, retries and new requests. Do not reissue URLs under another identity. |
| Fleet/list facts and machine-wide summaries | Independent of which page is visible | Stay subscribed for their declared scope. A visited workspace is not a prerequisite for an all-project list. | Release that activation's interests. |
| Presentation operations | Require the relevant current visit and navigation intent | No late open, focus, or terminal selection. A new user click on a task receipt is a fresh navigation intent. | Ignore late view effects. |

### Installation is trust; where work runs decides its lifetime

**Owner decision:** installing a plugin is the trust decision. No extra host trust score, first-use permission prompt, per-action approval, upgrade authorization or background allowlist. A plugin owns its settings, prompts, external accounts, approvals, scheduling and business flow. It may implement all, some or none of them. Installing a frontend makes it available, not selected. Discovering code in an untrusted project does not count as installing it. Existing machine authentication, backend matching, protocol checks and project discovery are different concerns.

**Owner decision (2026-12-19):** running in the background is part of a plugin's own design. The plugin chooses how to implement and present it. The host supplies generic lifetimes and nothing else: no background manifest, allowlist or scheduler. The host must not need to know that an activity builds, tests or deploys. A view, a task, page-wide work and a server half can coexist in one plugin.

| Owner | Lifetime | What happens on A → B |
| --- | --- | --- |
| View (default) | One visit; presentation work pauses when hidden | Retire the binding. No more calls through the old view, even after returning to A. |
| Task (`context.task()` on a workspace page) | From the plugin's ask until the plugin is turned off, the client goes away, or the machine is removed or reached another way | Follow-up steps go on under the task's original machine, project and workspace. The old view cannot start more work. A task cannot open, select or focus anything. |
| Browser activation | Until the plugin is turned off or the tab closes | Fleet, machine and session facts and the plugin's own operations stay available without a mounted page. |
| Server half | `start` to `stop` in its process | Unaffected by any browser. Restart recovery is the plugin's own: persisted progress and reconciliation. |
| Pi extension | Its session's runtime | Unaffected by navigation. It speaks to pages over the extension bus. |

A browser owner cannot promise progress after the tab closes. Use one owner for a named piece of work, and distinguish a retry of one task from two deliberate starts. Preserve the server-plugin gate's existing shutdown contract. Stopping a plugin ends new dispatch through its bindings, not every external process it previously launched.

A plugin that needs an answer owns the question, validation, expiry and continuation. The frontend supplies presentation and a queue, not approval policy. When no suitable view is available, wait or use the plugin's explicit noninteractive policy. Never interpret disappearance as acceptance. A question that must outlive the browser needs a server owner; do not promise durability for a browser-only modal.

**Shipped evidence:** before gates 4b and 4c an old workspace handle kept working against its transport target, so a page could go on after the reader left without having chosen to. The visit binding closed that, and `context.task()` gives the choice back explicitly. The gateway's parser of a remote machine's plugin manifest dropped `sessionCommands`, so pages of a proxied machine could run none; it now carries them, probed against a machine reached through the gateway. See [Raycast command lifetimes](https://developers.raycast.com/information/lifecycle/background-refresh), [Forge triggers](https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/) and [retry identity](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/). This design does not adopt these systems' consent models or their declarations.

### Conflicting contributions

The frontend declares each shared position's shape, scope and fallback. Plugins supply qualified contributions, not global priority claims. First filter by activation, compatible renderer, machine and relevant visit. Reuse gateway versus machine-specific resolution **before** comparing candidates. Keep an explicit, stable qualified identity per contribution. Never break a tie by import timing, translated title or installation order.

| Shape | Examples | Resolution proposed for the new adapter |
| --- | --- | --- |
| Ordered collection | Toolbar, status badges, panels, settings, message actions | Keep all. User order, then declared order and qualified ID. Overflow goes to More, not off screen. Equal titles show the source. |
| Single owner, optionally keyed | Root, primary editor, renderer per message tag, tool or language | Respect the user's compatible pinned choice. Otherwise use a declared host default, then a sole eligible provider. Multiple unresolved candidates use the safe representation and a non-modal chooser. Never mount two roots. |
| First match | List section claims and optional fallback renderers | Run pure selectors in fixed order. First match wins; null or a thrown selector yields to the next. Keep a final fallback. Never replay actions as fallback. |
| Input and routing | Shortcuts, commands, deep links | Protect IME and focused input. One action at most; preserve user bindings, report shadowed keys and prefix conflicts. Exact qualified routes win, ambiguous aliases offer a choice. Never run a side-effecting command on a guess. |
| Transient interaction | Questions and modals | One focused modal per frontend. Independent pending questions may remain visible. Preserve FIFO among peers, let a child dialog return to its parent, and route Escape only to the top. Background questions wait without stealing focus. |
| Presentation isolation | CSS, custom elements and overlays | Scope styles to the component, namespace element tags and use host overlay layers. An incompatible duplicate tag fails that view, not unrelated contributions. These conventions are not a sandbox. |

A conflicting contribution is a candidate, not a failed plugin. Distinguish active, waiting, shadowed, incompatible and failed. Invalid package identity or a duplicate ID within a plugin still fails registration; a duplicate semantic claim **between valid plugins** should affect only that position. v2 used to reject a whole second registration for a duplicate renderer; it now keeps both and decides the place (`plugins/providerChoices.ts`). A failed renderer falls back to Pi's projected drawing or plain content; its service continues. Never substitute a different command for an unavailable pinned action. Prefer the current interaction until it completes; if its owner disappears, remove the view without answering for it.

Store local presentation preferences by frontend, contribution kind and key, with machine-specific overrides where relevant. Use stable source identities, not activation tokens. Removing a preferred provider leaves its preference dormant and shows the fallback. Re-enabling it restores the preference at the next safe render; a newer user choice wins. Offer the effective provider, reason, alternatives and reset in one conflict inspector. A different frontend may present these controls differently. Unsupported UI never prevents a separately registered service from running. Uncoordinated raw DOM or global keyboard handlers in trusted code are outside this guarantee.

Compare the [DSH slot shapes](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a0955611d0ce6ad198b8b750cbb90ee1d120b/packages/client/ui-slots/README.md), Pi's shortcut diagnostics and PI WEB's `keyboardShortcuts.ts`, `plugins/registry.ts` and `modalLayerRegistry.ts`. Preserve current machine-specific filters, fallback order and explicit keyboard preferences. Test reverse load order, two same-titled panels, preferred renderer off/on, a failed renderer, modal focus restoration, no duplicate invocation and loss of a remote connection.

### Binding and teardown order

1. The registry creates one activation identity on successful registration, with rollback for resources allocated while activating. Derive source ID, registration ID and backend revision from the host. Target machine and code origin can differ. Never use a contribution's display ID as authority.
2. A frontend reports selection changes synchronously to the runtime. When a relevant key changes, retire the old visit **before** publishing the new one. Resolve retained handles by generation, not just equality of IDs. Stable identity survives ordinary renders, connection loss and a matching creation receipt. `/new` is a new conversation. Session-only changes do not retire an unchanged workspace.
3. Admission checks the caller, scope, target revision and operation. A command needing a prerequisite read checks again after the wait, before dispatch. Capture primitive IDs and any destination once. UI effects check the exact visit and intent again after every wait. Denial, absence and transport failure are different answers.
4. A browser toggle first closes admission, drops subscriptions and retry demand, then calls plugin cleanup once and removes its contributions. Cleanup must still be able to release already-held resources. One failing disposer cannot skip a sibling. A new activation with the same ID never reopens old handles. Server `start`/`stop`, restart-required cases and Pi `session_shutdown` keep their separate contracts.
5. On root exit, retire all visits, release UI subscriptions, mounts and client resources, and leave durable operations to their existing owners. A new client rebuilds from existing records. A failed root must not leave two live senders or a partially mounted registry.

Lifecycle checks prevent accidental misrouting, not malicious code. Existing browser modules are trusted same-origin code; v2 includes `fetchJson` and raw terminal sockets. Existing transport authentication and protocol rules remain in place. Selection of the active root is a presentation choice, not another trust prompt.

## Walk the actual plugins before changing their contracts

- **Files:** `filesPanelElement.ts` captures an explorer, starts a batch, then refreshes and may select the uploaded file. Treat one accepted batch as the operation, including its sequential file requests, not as a fresh view action per file. A → B → A must not select the old upload's file or navigate B. A fresh listing can discover the result. An explicit cancel is a different action from leaving the panel. An upload is browser-owned; this is not a promise it survives tab close.
- **Terminal:** `TerminalPanel.ts` disposes its socket and renderer separately from `sessions.close(id)`. Preserve that distinction. The new runtime should expose an attach/detach stream, input and resize, not a raw socket. A v2 bridge must explicitly track and detach sockets it owns. Preserve global versus workspace shells. Check the project as well as the workspace: the current `shown` key lacks project ID and the terminal view compares machine and folder.
- **Git and Goals:** Git binds requests to a workspace backend and revision. Goals has both a workspace page and all-machine reads. Keep the latter independent of panel visits. An invalidation is a hint to reread the correct resource, not a grant to mutate a different workspace.
- **Extension bus:** one retained baseline per selected scope, with epoch and revision gap repair. Scope change or disposal drops retry timers even if nobody calls another bus method. On an audience change, notify a reader losing access with unknown, not a previous private value. Do not conflate a request's result with a permission to redraw. Preserve the [resource URL exception](../plugin-api.md#files-an-extension-names).

## Delivery and proof

Each row requires an independent non-UI caller, the default frontend on desktop and coarse-pointer phone where applicable, a failure case and review before the next row. Rows 4a to 6 are shipped.

| Gate | Smallest change | Failure that must be observed |
| --- | --- | --- |
| 4a. Session channels | Move the bus reader and retry owner from the plugin layer into the runtime. Adapt declared channels under an activation and visit. | A → B → A, plugin off/on with the same ID, retry after disposal, unchanged value with changed audience, in-flight reply, retained resource link, pending Pi dialog on reload. |
| 4b. Files and backend | Bind machine, project, workspace, target and backend revision once. Separate upload receipt from explorer refresh. | Same workspace ID on two projects, held write then Back, old badge callback, partial batch, explicit cancellation, refusal and revision change. |
| 4c. Terminals | Separate PTY lifetime, browser attachment, run tracking and intent to open a view. | Switch during start, reconnect without a second shell, old socket input rejected, two readers releasing independently, command completes after leaving, no orphan poll or late focus. |
| 4d. Registration | Resolve conflicting contributions per place instead of failing a plugin, queue dialogs between plugins, give a page an explicit task lifetime, and carry a remote copy's declared session commands. Keep the default v2 adapter. | Throw during activate/dispose, remote vs gateway copies, settings update, withheld backend, reconnect after missed toggle and mixed renderer support. |
| 5. Root | Compose a runtime without `PiWebApp`, hand a frontend from a plugin its host, and let the reader choose it. Proved by a frontend kept outside the repository. | Boot, deep link, send, answer a question (one the frontend draws, a declared card and a terminal screen the host draws), reopen, back, a missing optional renderer and one that throws, root failure (throws, hangs, missing, turned off while on screen) and recovery of a message written while the server was down. Check one outbox sender and no hidden Lit app. |
| 6. What a plugin brings itself | Tell a plugin which kinds the page presents, keep the page's look beside the plugin host for both owners, and hand a frontend the session's stored draft. Proved by the installed plugins offering their functions under the frontend kept outside the repository. | A function whose only place is a kind the page does not present; a theme chosen under one frontend and painted under the other; a draft written by a page while the frontend's field holds other words; a choice written while a shared-theme write is under way. |

Verify compatibility and recovery independently for any further root, as for this one. Do not make a new permission system a prerequisite. This record makes no choice of UI framework or package format.
