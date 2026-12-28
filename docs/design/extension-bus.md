# The extension bus

Owner, 2026-11-24: can an extension expose an extension point or an interface over PI WEB's own
transport, so it reaches the page whatever the network is (localhost, a tailnet, a gateway in
between)? "The philosophy matters most."

## Philosophy

1. **pi's mechanism, PI WEB's transport.** pi already has one way for extensions to talk:
   `pi.events.emit(channel, data)` and `pi.events.on(channel, handler)`. PI WEB adds no second API for
   extensions. It carries that bus to the page. An extension that talks to another extension in the
   terminal talks to its web part the same way, and keeps working where there is no PI WEB.
2. **The owner of a fact publishes it.** A web part draws what its extension says. It does not rebuild
   the extension's state from files, the transcript or `ps` (what `background-runs` does today).
3. **Core carries, it does not understand.** Core knows channels, scopes and limits. It never knows
   what a payload means, with one exception it defines itself: the `piweb` namespace, which is how an
   extension speaks to the shell.
4. **A value travels with its scope.** Every message is addressed by machine + session + channel.
   Nothing published in one session is shown in another.
5. **Absence is not negation.** A channel nobody has published on is unknown, not empty.
6. **Opt in, by declaration.** Only declared channels leave the session. What extensions say to each
   other privately stays private, and the page is not flooded.

## In the terminal

Nothing changes there. pi's core neither emits nor listens on `pi.events`; an emit nobody listens to
does nothing; a handler that throws is caught and logged by pi. An extension that publishes its state
for PI WEB costs the terminal one no-op call per change.

What the bus lacks, and the bridge supplies by convention: a reply, a retained value, and knowing who
emitted. It has no payload rule either; the bridge carries JSON and refuses the rest.

## What exists

- `pi.events`: a string channel and JSON-like data, no reply, no retention. The SDK lets the host
  supply the bus (`DefaultResourceLoader({ eventBus })`), so the session daemon can own one per session
  and see everything that is emitted on it.
- Plugin `operations`: a server part's named request/response, called from its browser part with
  `callOperation`, carried by the gateway to the right machine. Machine-scoped, pull only.

## The model

### Scope

One bus per session, as in pi. A channel is addressed `machine / session / channel`. Operations stay
the machine-scoped form (things that exist with no session open: a store, a list of runs).

### Names

pi has no namespace registry; it names things by an owner prefix and a colon, by convention. The
channels extensions use today are `subagent:async-complete`, `subagent:slash:request` answered on
`subagent:slash:response`, `herdr:busy`, `patty:finished`; skills are `skill:<name>`, built-in
extensions `builtin:<name>`, keybindings `app.*` and `tui.*`. A tool name is flat and a second
registration of it is an error. PI WEB follows that and adds nothing heavier:

`<owner>:<name>`

- A channel is declared by its full name, exactly as the extension already emits it, so an existing
  extension is bridged without renaming anything.
- `owner` is the text before the first colon. The first package to declare a channel under an owner
  owns that owner on the machine; a second package declaring under it is a conflict, reported like a
  duplicate plugin id, and its channels are not bridged.
- Reserved owners: `pi`, `piweb` (the shell's own channels), `core`, `machine`.
- A request is answered the way pi-subagents already does it: asked on `<channel>:request`, answered
  on `<channel>:response`.
- `error` is never a channel: Node's emitter throws on it when nobody listens.

### Declared channels

```json
"piWeb": {
  "bus": {
    "background:runs":     { "kind": "state" },
    "background:finished": { "kind": "event" },
    "background:stop":     { "kind": "request" },
    "background:counts":   { "kind": "state", "access": "public" }
  }
}
```

Three kinds, all built on `emit` and `on`:

| Kind | Who emits | What the daemon does | Page side |
|---|---|---|---|
| `state` | the extension | keeps the last value per session and sends it to every subscriber, a late one included | `bus.state(channel)` gives the value or unknown, and changes |
| `event` | the extension | sends it to current subscribers; nothing is kept | `bus.on(channel, handler)` |
| `request` | the page | emits `{ id, input }` on `<channel>:request`; the extension answers by emitting `{ id, result }` or `{ id, error }` on `<channel>:response`; the daemon returns it, or a timeout | `bus.request(channel, input)` resolves or rejects |

`access`: `own` (default) means only the declaring package's web part may subscribe or ask. `public`
makes the channel an extension point: any plugin may read a public `state` or `event`, or call a
public `request`. That is how one package exposes an interface to another.

An extension needs nothing but `pi.events`.

### The `piweb` namespace: speaking to the shell

The shell's insertion points that an extension, not a web part, should feed are channels in `piweb`,
keyed by the publishing namespace:

- `piweb:states:<owner>`: the session states this extension declares
  (`[{ id, label, tone, busy, count? }]`). This is how `background` leaves core: pi-background-tasks
  and pi-subagents publish their own. A package with no web part and no server part can declare a
  state.

More can follow the same shape (notices, list labels) when something needs them; none is added now.

### Carrying it

- The daemon owns each session's `EventBus`, forwards declared channels over the session's existing
  socket, and delivers requests into it. Across machines it rides the routes every session frame
  already uses (direct or through the gateway), so the access token and origin approval apply
  unchanged. No new port, no new address.
- JSON only. A message over 64 KiB is refused and the extension's emit is reported once in the
  session's warnings. A `state` channel keeps one value; `event` channels are rate-limited per
  channel, and a dropped burst says how many were dropped.
- A session whose runtime is not open has no bus: `state` reads as unknown. Nothing is persisted by
  PI WEB; an extension that wants its state after a restart publishes again on `session_start`, as it
  restores anything else.

## The page side

Status: built. Owner, 2026-11-25: a web part reads the bus of the session on screen, as a pi
extension reads its own session's.

### What a web part gets

`context.session.bus`, on the same object that carries `runCommand`: present on a host that carries
the bus, so feature-detect.

```ts
const bus = context.session?.bus;
const runs = bus?.state("background:runs");          // { known: false } | { known: true, value }
const stop = bus?.onState("background:runs", (state) => redraw(state));
const off  = bus?.on("background:finished", (event, dropped) => toast(event));
const answer = await bus?.request("background:stop", { id });   // resolves a value, or rejects with a coded Error
```

- **Scope.** The handle belongs to one plugin activation and one visit (machine, session and cwd).
  Leaving or disabling the plugin permanently retires it: it reads unknown, drops listeners and rejects new requests with
  `session-changed`: rows read for one session never act on another.
- **Unknown is a value.** `state` answers `{ known: false }` until the extension has published in this
  runtime (after a reload of the extensions too), until the page's first read of the session has
  answered, while the runtime is not open, on a machine whose PI WEB carries no bus, and for a
  channel the caller may not read. A read that fails changes nothing: what was held stays, and the
  read is tried again.
- **Access.** An `own` channel is for the plugins declared in the same `package.json` as the channel
  (`piWeb.plugins[].id`); a `public` one for any plugin, and an `own` channel of a package that
  declares no plugin is read by none. A request names the plugin that asks, and the daemon refuses
  one whose named plugin is not the channel's. States and events travel on the session's stream to every page showing it, addressed to
  the plugins that may read them, and the page hands each only to those: as with session commands,
  this is a contract the host keeps, not a sandbox, since a browser plugin is trusted page code.

### On the wire

- A frame rides inside a `pi.event` session frame, as `{ type: "pi.event", eventType: "piweb:bus",
  bus }`. A page older than the bus reads `pi.event` and ignores it; a frame type it did not know
  would be dropped and counted as a gap in the stream, which it would then try to repair for ever.
- `bus` is `{ kind: "state", channel, epoch, revision, value?, plugins? }` (`value` absent: the
  channel has no value any more), `{ kind: "event", channel, value, dropped?, plugins? }`, or
  `{ kind: "reset" }`, sent when the daemon starts carrying a session's bus: what an extension
  published while its session was starting had no frame, so the page reads the states again.
  `plugins` absent: any plugin may read. `piweb:states:*` keeps travelling in the status, as #105
  built it; it is not sent twice.
- `GET sessions/:id/bus` answers `{ bus: { epoch, revision, states } | null }`, null while the
  runtime is not open. The page reads it when a plugin page is first drawn for a session, and again
  on a reset, whenever a state frame does not follow the last one it applied (another epoch, or a
  revision that is not the next) and when the stream was lost, so a missed frame is never applied
  over. One read runs at a time; what arrives meanwhile makes it read once more. Bus frames are
  ordered by their own revision, not by the transcript's watermark.
- `POST sessions/:id/bus/request { cwd, channel, input, pluginId }` answers `{ result }` or
  `{ error: { code, message } }`. Codes: `not-declared`, `not-allowed`, `no-runtime`, `too-large`,
  `not-json`, `timeout`, `extension-error`.
- The daemon emits `{ id, input }` on `<channel>:request` and waits for `{ id, result }` or
  `{ id, error }` on `<channel>:response`; 20 s without an answer is `timeout`, under the 25 s the
  web process gives the daemon. A request does not open a runtime that is not open: `no-runtime`.
- Limits, both directions: JSON only, 64 KiB a value in bytes. Events: 20 a second a channel; the
  next event carried says how many were dropped, and a burst with nothing after it is not reported.
  States: a channel carries at most four frames a second, the latest value last, since a value can
  be 64 KiB and the stream keeps 256 frames to replay. An event channel at its limit still fills
  that replay buffer in about thirteen seconds, after which a page that lost its stream reads
  everything again instead of replaying.

### Modules

- `daemon/extensionBus/sessionExtensionBus.ts`: states, events, requests and the revision; it knows
  channels and their readers, not what a plugin is.
- `daemon/extensionBus/busDeclarations.ts`: a package's channels and the plugins it declares.
- `shared/extensionBusFrames.ts`: the frame, snapshot and answer shapes and their parsers.
- `client/src/runtime/sessionBusHost.ts`: the handle above over the session's stream; it holds one
  session's states, the one on screen, with the scope they were read for.

### Open

A channel is declared by the package of the extension that emits on it. A plugin that fronts an
extension it does not own (one published by someone else) therefore sees none of its channels unless
that package declares them.

## Resources

Status: built. Owner, 2026-12-02: an extension should know which files exist and decide, through the
bus, when to give the page what; previews of what the agent shows (a video, a photo, a PDF) must load
the way the browser loads any file, lazily and with seeking.

A JSON value cannot feed a `<video>`: a media element needs a URL it can ask byte ranges of. So a
fourth kind, `resource`, is a request whose answer names a file, and the bytes travel the session's
HTTP path rather than its stream.

- **The extension decides.** It answers `{ id, result: { path } }` on `<channel>:response` to each
  `{ id, input }` on `<channel>:request`, exactly as a request; `path` is absolute, on its machine,
  anywhere the extension can read (an output in `/tmp`, not only the workspace). The page never names
  a path: it hands the extension an input, typically an id the extension gave out.
- **The page gets a URL, not an answer.** `bus.resourceUrl(channel, input, { download? })` builds
  `sessions/:id/bus/resource?cwd&channel&pluginId&input[&download]` under the machine's prefix; nothing
  is asked until the browser loads it, and every load asks again, so what is served is the
  extension's answer of now.
- **The web process serves.** It asks the daemon (`POST sessions/:id/bus/resolve`, the daemon's
  request machinery with the answer checked for an absolute path), opens the file, checks it is a
  regular file and answers with the host's file reply: one byte range, `Last-Modified`, exact length.
  How it may be shown is PI WEB's rule by the file's extension, shared with the workspace file
  preview: inline under that type's Content Security Policy, or only as a download.
- **Through the gateway** the route is relayed like a workspace file preview, with the range headers
  passed on. The remote names the file in `x-pi-web-resource-name`, and the gateway applies the policy
  of that name, never the remote's own headers; a name it cannot show is refused.
- **Access** is a request's: `own` channels for the package's plugins, a session that is not open
  answers `no-runtime` (503), an extension that does not answer in 20 s `timeout` (504).

Transcript rows can use it too: a tool renderer and a message renderer are handed `session`, the
session the row belongs to with its bus read as that plugin.

### Not in this step

Reading another session's bus; a retained event; streaming values on the session's stream (a file
travels as a resource instead); a server part's access to the bus (it has `operations`).

## What changes for existing plugins

- `backgroundWork` (a server part's count) stays one release as a shim: its number becomes a declared
  state named `background` owned by that plugin.
- `background-runs`, `subagents`, `workflows`, `goal`: the extension publishes its runs or goals as
  `state`; the web part draws them; requests replace the web part's writes into another package's
  directory.

## Not in this proposal

- Extension-to-extension calls across sessions or machines.
- Binary payloads or streams on the session's stream (files travel as resources).
- Persisting bus state in PI WEB.
