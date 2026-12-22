# PI WEB plugin API reference

This page is the complete contract between PI WEB and a plugin: package metadata, the browser entry (API v2), the server entry (API v1), every contribution, context member, limit and error. For a walkthrough, start with the [plugin authoring guide](plugin-authoring.md); for the rules a published plugin follows, see [plugin conventions](plugin-conventions.md). Installing and operating plugins is covered in [PI WEB plugins](plugins.md).

The TypeScript declarations are the source of truth for shapes: `@gang-of-beads/pi-web/plugin-api` (browser) and `@gang-of-beads/pi-web/server-plugin-api` (server). This page says what the host does with them.

> **Host-internal, unstable: may change without notice.** Members marked this way exist in the published declarations because PI WEB's own bundled plugins (Workspaces, Machines, Updates) use them. They are not part of the plugin contract. A third-party plugin that uses one must expect it to change shape or disappear in any release.

## Contents

- [Packages and entrypoints](#packages-and-entrypoints)
- [Versions and compatibility](#versions-and-compatibility)
- [Package metadata](#package-metadata)
- [Browser entry](#browser-entry)
- [Contributions](#contributions)
- [Contexts](#contexts)
- [Frontends](#frontends)
- [Host UI](#host-ui)
- [Workspace helpers](#workspace-helpers)
- [Server entry](#server-entry)
- [Workspace provider contract](#workspace-provider-contract)
- [Lifecycle guarantees](#lifecycle-guarantees)
- [Limits](#limits)
- [Errors and status codes](#errors-and-status-codes)
- [Manifest and browser assets](#manifest-and-browser-assets)

## Packages and entrypoints

The declarations ship in the PI WEB npm package. Depend on it as a development dependency only; a plugin bundles what it imports at runtime and never imports PI WEB at runtime from the host.

```json
{ "devDependencies": { "@gang-of-beads/pi-web": "^2.202610.5" } }
```

`@gang-of-beads/pi-web` has `node-pty`, a native module a plugin does not need, as an optional dependency. Install with scripts disabled (`npm install --ignore-scripts`, or `ignore-scripts=true` in the plugin's `.npmrc`). A lightweight package, `@gang-of-beads/pi-web-plugin-api`, is published as an alpha (`npm install --save-dev @gang-of-beads/pi-web-plugin-api`) with the same declarations and public runtime helpers and without `node-pty`. The reference plugins still depend on `@gang-of-beads/pi-web` as above. See the [standalone package README](https://github.com/Gang-of-Beads/pi-web/blob/main/packages/pi-web-plugin-api/README.md) for its browser dependency, bundling and compatibility requirements.

| Entrypoint | For | Runtime values it exports |
|---|---|---|
| `@gang-of-beads/pi-web/plugin-api` | browser entries | `CORE_STATUS_FLAGS` (the status-flag ids PI WEB publishes: `core:working`, `core:terminal`, `core:unread`), `workspaceFileRefusalOf(error)`, `SERVICE_RESTART_NOTES` (for each `serviceRestart` state of a PI WEB status component, the sentence the Updates page shows beside that service, or `undefined` where it shows none; it words a withheld restart and does not say whether one is offered: `no-service-installed` has no sentence and no restart either), `pluginsWait(names)`, `daemonRestartEnding(runningSessions)` and `daemonRestartStops(runningSessions)` (the words the strip and the Updates page use for plugins that wait for a session daemon restart and for what that restart stops, from a status's `waitingForDaemonRestart` and `runningSessions`) |
| `@gang-of-beads/pi-web/server-plugin-api` | server entries | `parsePiWebRuntimeResponse`, `SESSION_TRANSCRIPTS_NOT_READY`, `DEFAULT_REMOTE_REQUEST_TIMEOUT_MS`, `DEFAULT_REMOTE_HEALTH_TIMEOUT_MS`, `RemoteMachineRequestError` |

Import types with `import type`. If you import one of the runtime values, your bundler inlines it; the page has no import map. Deep imports (`@gang-of-beads/pi-web/dist/...`, `.../src/...`) and any other subpath are not part of the contract.

## Versions and compatibility

| Version | Value | Meaning |
|---|---|---|
| Browser API | `apiVersion: 2` | The default export of a browser module. Any other value is refused with the expected version. Browser API v1 was removed without a shim. |
| Server API | `apiVersion: 1` | The default export of a server module. |
| Plugin lifecycle | `lifecycleVersion: 1` | The browser manifest's version. A gateway refuses a remote manifest whose lifecycle it does not support. |
| Frontend host | `apiVersion: 1` | The host a [frontend](#frontends) is handed. A host older than frontends ignores the contribution. |

Within these versions the contract grows by adding optional members. A plugin stays compatible with older hosts by feature detection:

- Optional context members (`on`, `sessions`, `machines`, `fleet`, `callOperation`, `presents`, `appearance`, `ui`, `ui.confirm`, `ui.renderList`, `ui.renderButton`, `ui.renderOutput`, `ui.renderMessageField`, `ui.renderExpandableRow`, `ui.renderToggle`, `ui.readFailure`, a workspace page's `session`, its `session.runCommand` and `composer`, a page's `host.shown`, `host.visit`, `host.workspacePanelFullscreenAvailable`, a workspace page's `task`, the composer context's `signal` and others marked optional) are absent on hosts older than the member. Check before calling, and degrade with a sentence the reader can act on ("This page needs a newer PI WEB").
- A browser contribution kind the host does not know is ignored.
- A server activation field the host does not know is ignored and logged: "server plugin activation carries an unknown field; the running host does not implement it".
- A `piWeb.plugins[]` field the host does not know is ignored.
- Enumerated values in facts and results may gain members in later releases: a fact's `kind`, `reason` or `outcome`, a board's `coverage`, a machine's `reachability`, and what `openSession` and the machine management calls answer. Treat a value you do not know as unknown, never as one you know, and give a `Record` over such a union a fallback.

The repository keeps a declaration baseline (`test-fixtures/plugin-api-baseline/`); a change to the published declarations shows up there and is reviewed as a contract change.

## Package metadata

A package declares its plugins in `package.json`:

```json
{
  "name": "@your-scope/pi-web-example",
  "type": "module",
  "piWeb": {
    "plugins": [
      {
        "id": "example",
        "browserRoot": "dist/browser",
        "module": "dist/browser/pi-web-plugin.js",
        "serverModule": "dist/server-plugin.js"
      }
    ]
  }
}
```

| Field | Type | Default | Rule |
|---|---|---|---|
| `id` | string | required | Matches `^[a-z][a-z0-9.-]*$`. `core` and every id starting with `machine.` are reserved. One package owns an id; see [discovery order](plugins.md#where-pi-web-finds-plugins). |
| `module` | string | none | The browser entry, a package-relative path inside `browserRoot`. |
| `browserRoot` | string | none | Required with `module`, refused without it. `.` or a package-relative directory; every file under it is browser-public. |
| `serverModule` | string | none | The server entry, a package-relative path. Imported as a Node ES module: declare `"type": "module"` for a `.js` file, or use `.mjs`. |
| `machineSpecific` | boolean | `true` when both `module` and `serverModule` are set, else `false` | See [machine-specific plugins](#machine-specific-plugins). |
| `runs` | `"daemon"`, `"web"` or `"both"` | `"daemon"` | **Host-internal, unstable.** Which process activates the server entry. `"web"` and `"both"` require `serverModule`. |
| `hostFacts` | `["dockerMode"]` | none | **Host-internal, unstable.** Host facts appended to the browser module's URL query. |
| `sessionCommands` | string[] | none | The extension commands the plugin's pages run in the session on screen, by name without the slash: at most 16 distinct names matching `^[a-z0-9][a-z0-9:_-]*$`. Shown on the plugin's card in Settings. See [Running a session command](#running-a-session-command). |

Each entry needs at least one of `module` and `serverModule`. Module paths and `browserRoot` must be safe canonical relative paths to existing files and directories inside the package: no backslashes, no absolute or drive-qualified paths, and no empty, `.`, `..`, `.git` or `node_modules` segments (`browserRoot` may be exactly `.`). The browser module must stay inside `browserRoot` both as written and after resolving symlinks, and the browser paths must match the directory entries exactly, including case.

`piWeb.plugin` (singular), string entries, `piWeb.id` and packages without `package.json` are refused. `piWeb.title` belongs to Pi extension packages ([the extension's name](pi-extensions.md#the-extensions-name-in-pi-web)). `piWeb.vendorBundles` is read only by PI WEB's own build for its bundled plugins.

### Plugin settings

A plugin's settings live in the PI WEB config under `plugins.<id>.settings` and must be JSON. Both halves receive them (see the contexts below); the browser manifest carries them to every page that opens PI WEB, so never put a secret there that the browser must not see.

A value no browser may read, such as a service key, goes in the private block `plugins.<id>.serverSettings`, which PI WEB keeps out of every browser answer ([Private plugin settings](config.md#private-plugin-settings)). Only the server half receives it, as `context.serverSettings` (see [Server activation context](#server-activation-context)):

```ts
async activate(context) {
  if (context.serverSettings === undefined) {
    context.logger.warn("This PI WEB cannot supply private settings; update it to use a service key");
  }
  const apiKey = context.serverSettings?.["apiKey"];
  // ...
}
```

- Each plugin receives only its own block, as a read-only JSON copy taken at activation; `{}` when none is configured.
- `serverSettings` is `undefined` only on a PI WEB that predates private settings. Treat that as "this host cannot supply a key", not as "no key configured".
- The browser half never receives it: not in its `settings`, not in `settings-changed`, not in the manifest. Do not send it to the browser yourself, in a route answer, an operation result, health details or a log line.
- The value is plaintext on the server: the config file holds it as written, and every trusted server plugin runs in the same process. It keeps a key from browsers, not from the machine.
- Changing a plugin's `serverSettings` takes effect like changing its `settings`: the plugin shows **Restart required**, and its browser half is withheld until the processes that run its server half restart.

### Package size

Discovery hashes the whole package, without entering `.git` or `node_modules`, into one revision. A package is refused when the scan exceeds **4,096 directory entries** or **16 MiB** of file content, including files outside `browserRoot`. Keep caches and unrelated artifacts out of the installed package.

The browser downloads your module once per revision: its URL carries the revision (`?v=`), and the answer for the current revision may be kept for good. Any change to the package gives it a new revision and a new URL. Files your module loads by a relative URL, such as icons, are fetched without the revision and are not kept.

### Machine-specific plugins

With several machines, a page can load the same plugin id from this server (the gateway) and from the selected remote machine.

- `machineSpecific: false`: the gateway's copy serves every machine, and a remote machine's copy of the same id is not loaded.
- `machineSpecific: true`: the gateway's copy appears only for the local machine, and each remote machine uses its own copy.

A dual entry defaults to `true`. It may set `false` when its browser half works against any machine's backend, as the bundled Machines plugin does.

A remote machine's copy is imported into the same page as the gateway's copy, so:

- define custom elements only when the name is free: `if (!customElements.get(tag)) customElements.define(tag, Element)`. Do not use Lit's `@customElement` decorator; a second, unguarded define throws and that copy fails to load;
- the second copy reuses the class defined first, which may be another version of your plugin. Pass everything that belongs to a machine (data, callbacks, `callOperation`) to the element through properties from `render`, give every property a default, and keep nothing per machine in module-level or static state.

## Browser entry

```ts
import type { PiWebPlugin } from "@gang-of-beads/pi-web/plugin-api";

const plugin: PiWebPlugin = {
  apiVersion: 2,
  name: "Example",
  activate: ({ pluginId, runtimePluginId, html }) => ({
    contributions: {
      actions: [{
        id: "workspace.open",
        title: "Open Example",
        run: ({ selectWorkspaceTool }) => { selectWorkspaceTool(`${runtimePluginId}:workspace.example`); },
      }],
      workspacePanels: [{
        id: "workspace.example",
        title: "Example",
        visible: ({ workspace }) => workspace.provider?.pluginId === pluginId,
        render: ({ workspace }) => html`<p>${workspace.label}</p>`,
      }],
    },
    dispose: () => { /* stop timers, sockets and listeners started here */ },
  }),
};

export default plugin;
```

The module's default export has `apiVersion: 2`, a non-empty `name` and `activate(context)`. `activate` runs when a page loads the plugin and again each time it is turned back on while the page is open. It is synchronous: return the contributions and start expensive or asynchronous work from callbacks, custom elements or user actions. `dispose`, if returned, runs when the plugin is turned off or its machine stops listing it; see [lifecycle guarantees](#lifecycle-guarantees).

### Activation context

`activate` receives a frozen `PluginActivationContext`:

| Member | Description |
|---|---|
| `apiVersion` | `2`. |
| `pluginId` | The stable package id, the same locally and through federation. Compare it with `workspace.provider.pluginId` to recognise your own workspaces. |
| `runtimePluginId` | The id the host registered this copy under; a remote machine's copy may be machine-scoped. Use it to build qualified contribution ids such as `${runtimePluginId}:workspace.example`. |
| `html`, `svg` | Lit template tags bound to the host's Lit. |
| `settings` | The plugin's `plugins.<id>.settings` block, or `undefined` when it has none (which is not the same as configured empty). |
| `on(kind, listener)` | Subscribe to a [lifecycle event](#lifecycle-events); returns the unsubscribe function. Optional. |
| `sessions`, `machines` | [Session and machine facts](#session-and-machine-facts): `sessions.onDidCreate(listener)` and the others, each returning its unsubscribe function. Optional. |
| `fleet` | [The fleet](#fleet): every configured machine, its reachability and session board, and the host's navigation to a session on any of them. Optional. |
| `callOperation(name, input)` | Call one of this plugin's own [server operations](#operations) on the machine this copy belongs to; resolves with its JSON result, rejects with the server's error. Optional. |
| `ui` | [Host UI](#host-ui) helpers. Optional. |
| `openPage(pageId)` | Show a page by its qualified id, as Go to does (for example `${runtimePluginId}:global.example`). Optional. |
| `presents(kind)` | Whether this page's frontend brings contributions of this kind to the reader; see [Kinds the page does not present](#kinds-the-page-does-not-present). Optional. |
| `appearance` | [The look of the page](#the-look-of-the-page): the themes on offer, the reader's choice, and choosing one. Optional. |
| `readPiWebStatus()` | **Host-internal, unstable.** The PI WEB status of the machine this copy belongs to. |
| `savePiWebAutoUpdate(enabled)` | **Host-internal, unstable.** Turns the background update of the machine this copy belongs to on or off (its `autoUpdate` config, which a saved `updates.piWeb` overrides). |
| `savePiWebUpdateModes(modes)` | **Host-internal, unstable.** Saves how new versions reach the machine this copy belongs to: `{ piWeb, extensions }`, each `"quiet"`, `"ask"` or `"auto"` (its `updates` config). Rejects when the machine could not save them, such as one older than the modes. |
| `fetchJson(path, init)` | **Host-internal, unstable.** Calls a PI WEB JSON endpoint by its application path. Use `callOperation` for your own server half. |

### Lifecycle events

| Kind | Payload | When |
|---|---|---|
| `session-selected` | `sessionId`, `machineId` | A session was selected. A new session that is still starting is announced once, with its real id, when it has one. |
| `session-left` | `sessionId`, `machineId` | The selected session was left, including for a new session that is still starting. |
| `connection-changed` | `machineId`, `connected` | The selected machine's announcements socket opened or went away, for the machine named. Nothing is announced before it first opens. Selecting another machine announces that machine's socket. |
| `theme-applied` | `themeId` | A theme was applied. |
| `session-activity-settled` | `sessionId`, `machineId` | The selected session's turn ended, or its last background run ended while no turn runs: what a page shows may have changed. |
| `page-shown` | `pageId`, `machineId`, `workspaceId?` | One of this plugin's pages came on screen: [`host.shown()`](#whether-the-page-is-shown) turned true for the page, machine and, for a workspace page, workspace named. Only the plugin whose page it is hears it. |
| `page-hidden` | `pageId`, `machineId`, `workspaceId?` | One of this plugin's pages left the screen: `host.shown()` turned false for it. Only the plugin whose page it is hears it. |
| `settings-changed` | `settings` | The plugin's settings changed. A browser-only plugin hears it as soon as the change is saved through Settings or the config API; a plugin with a server half is withheld from the page until the session daemon restarts with the new settings. |

Listeners are dropped with the plugin whether or not `dispose` removes them. A listener that throws is logged in the browser console and the other listeners still hear the event.

### Session and machine facts

`context.sessions` and `context.machines` announce what happened, for a plugin that reacts to it: a notifier, a log, a page that reads again. Each `onDid*` method takes a listener and returns its unsubscribe function; every subscription is dropped with the plugin.

| Method | Payload | When |
|---|---|---|
| `sessions.onDidCreate` | `session` | A session was created on a machine the page hears. |
| `sessions.onDidRename` | `session`, `name` | A session was renamed; `name` is `undefined` when the name was cleared. |
| `sessions.onDidReplace` | `from`, `to`, `reason: "new"` | `/new` ran on the session on screen and its runtime moved on to `to`. |
| `sessions.onDidStartRun` | `session` | A run started that the page saw start. |
| `sessions.onDidEndRun` | `session`, `outcome`, `askedBy` | A run the page saw going ended. |
| `machines.onDidAdd` | `machine` | A machine joined the machine list after the list first loaded. |
| `machines.onDidRemove` | `machineId`, `name` | A machine left the machine list. |
| `machines.onDidChangeReachability` | `machine`, `previous` | The host's answer about a machine changed, for example from `online` to `offline`. `checking` is not an answer, so going to or from it announces nothing. The first plugin to listen makes the host check every machine's reachability once, as a Machines list coming into view does; nothing checks on a timer, so call `fleet.refreshMachine(id)` when the reader asks for a newer answer. |

`session` (and `from`, `to`) is a scope: `machineId` and `sessionId` always, and `cwd`, `projectId` and `workspaceId` when the page knows them. A missing member means the page does not know it. `machine` is a [fleet machine](#fleet).

Facts are announcements, never hooks:

- **Not awaited.** A fact reaches listeners shortly after the change, never in the middle of it, and the host does not wait for them.
- **Contained.** A listener that throws is logged in the browser console. The other listeners still hear the fact.
- **Frozen.** A fact is frozen all the way down and shared by every listener.
- **Not replayed.** A plugin that subscribes late hears nothing about earlier changes. Read [the fleet](#fleet) for state, and use facts only to learn that something changed.
- **Only what the page hears.** Session facts come from the announcements of each listed machine not known to be down, and from the stream of the session on screen. `onDidReplace` is heard only for the session on screen. A machine the page cannot hear produces no facts. Silence is not evidence that nothing happened.

`outcome` says how a run ended as far as the page can tell. The page announces a start only when it knew the session was idle before, so a run already going when the page began listening has no start, but its end is announced. Every start is followed by exactly one end. When the page may have missed a machine's announcements (its connection dropped, or the machine left the list), every run of that machine it saw going ends at once on what the page heard of it; a run that is in fact still going is then heard again as a run already going, so its end is announced a second time, without a start.

`outcome` uses the same words as the [server facts](#server-facts) and the transcript:

| `outcome` | Evidence |
|---|---|
| `stopped` | The reader's Stop cut the run: the page heard a stop by the reader, or the run's last reply was stopped by the reader. |
| `interrupted` | The run was cut otherwise: the run's last reply was interrupted, or the page heard the session's runtime close under the run. |
| `failed` | The run ended on an error pi did not retry: its last reply ended in an error, or the session's activity was an error when the run settled. |
| `completed` | The page heard the whole run on the session's own stream: it began and ended there with no announcement of it from its machine in between, the stream had no gap while it ran, its last reply finished, and the page heard no stop. |
| `unknown` | Anything else. This includes every run of a session that was not on screen and did not end on a stop or an error, and a run whose stream had a gap without a stop or an interruption heard after it. A gap is a lost connection (a session-daemon restart, for example), frames the page could not replay, or the page leaving the session. |

An error the page heard mid-run that the run went on past, such as an extension error or a model default that was not saved, does not make the run `failed`.

`askedBy` says which device sent the newest user message the run took, that is one the agent had not yet taken when the page saw the run start. A plugin can then act only on the device that asked, for example to play a sound when a run finishes:

| `askedBy` | Meaning |
|---|---|
| `this-device` | This browser profile sent it. Every tab of one profile is the same device. |
| `another-device` | Another browser profile sent it. |
| `unknown` | Anything else. This includes a run whose start the page did not see, a run that took no user message (one an extension started), a message from the terminal or an extension, a session that was not on screen or whose transcript was not loaded, and a machine running a PI WEB too old to record the device. Hosts older than `askedBy` leave it out; read that as `unknown`. |

The device is the random id each browser profile already sends with its messages; the machine records it on each message it receives from a browser, so other browsers of the machine can read it in the transcript.

Archiving, restoring and deleting a session have no facts: no announcement carries them, and a fact limited to this page's own actions would miss every other device.

### Contribution ids

Every contribution has a local `id` matching `^[a-z][a-z0-9.-]*$`, unique within the plugin. The host qualifies it as `<runtimePluginId>:<id>`; that qualified id is what `selectWorkspaceTool`, `openPage`, `refreshWorkspacePanels`, shortcut preferences and route aliases use. An invalid or duplicate id fails the plugin's registration ("Invalid contribution id", "Duplicate contribution id").

The entries a contribution returns, a list action's menu entries and a list section contribution's sections, get a composed id `<runtimePluginId>:<contribution id>/<entry id>`; the host remembers a section's fold under it. A `sessionSections` entry is one section under its own id, so its composed id is `<runtimePluginId>:<id>/<id>`.

## Contributions

Where the list contributions draw:

| Surface | Kinds |
|---|---|
| Navigate → Machines, Projects | `listLabels`, `listActions`, `listSections` naming `machines` or `projects` |
| Navigate → Sessions | `listLabels`, `listActions`, `listSections` naming `sessions`; `sessionSections` |
| Legacy workspace list (retired; no default surface) | `workspaceLabels` |
| The session search | `listSections` naming `sessions`; `sessionSections` |

`activate` returns `{ contributions }`, an object with any of these arrays:

| Kind | Adds |
|---|---|
| [`actions`](#actions) | Entries in the action palette, with optional shortcuts. |
| [`workspacePanels`](#workspace-panels) | Pages of a project, listed in Go to. |
| [`globalPanels`](#global-pages) | Pages needing no project, about the machine on screen or about every machine. |
| [`workspaceLabels`](#workspace-labels) | Legacy workspace-list labels; accepted for compatibility, with no default display surface. |
| [`sessionSections`](#session-sections) | Sections in every list of sessions; kept for compatibility. |
| [`listLabels`](#list-labels) | Content on one line of every item of a Navigate list (machines, projects, sessions), or a state mark on a session tile. |
| [`listActions`](#list-actions) | Entries in the menu of every item of a Navigate list. |
| [`listSections`](#list-sections) | Sections of a Navigate list; for sessions, of every list of sessions. |
| [`activityNotes`](#activity-notes) | A short line beside a session's activity state. |
| [`composer`](#composer-controls) | Controls in the message composer. |
| [`settingsSections`](#settings-sections) | Sections in the Settings dialog. |
| [`themes`, `themePairs`](#themes-and-theme-pairs) | Themes and light/dark pairs. |
| [`messageActions`](#message-actions) | A button on each transcript message of the roles it names. |
| [`messageRenderers`](#message-renderers) | The drawing of custom transcript rows of one type. |
| [`toolRenderers`](#tool-renderers) | The drawing of one tool's calls in the transcript. |
| [`codeFenceRenderers`](#code-fence-renderers) | The drawing of one fenced code language. |
| [`frontends`](#frontends) | A drawing of the whole page that the reader can choose in place of PI WEB's own. |
| [`navSections`](#navigation-sections) | **Host-internal, legacy.** Reserved project/workspace sections; no default navigation surface. |

Every kind but the two legacy ones (`workspaceLabels`, `navSections`) reaches the reader under PI WEB's own frontend. A [frontend from a plugin](#frontends) presents fewer; see [Kinds the page does not present](#kinds-the-page-does-not-present).

Contributions are scoped to their machine: a remote machine's contributions appear only while that machine is selected. Besides [fleet pages](#global-pages), the Machines list of `listLabels`, `listActions` and `listSections` is an exception: only this PI WEB's own plugins draw on it, whichever machine is selected (see [List labels](#list-labels)). `drawerSections` was removed; returning it fails registration.

### Kinds the page does not present

The reader may have chosen a [frontend from a plugin](#frontends) to draw the page. Such a frontend is handed pages (`workspacePanels`, `globalPanels`), the plugins' `actions`, and what draws a row or a block of code (`messageRenderers`, `toolRenderers`, `codeFenceRenderers`). Contributions of every other kind are registered and neither shown nor offered on that page: it has no composer of PI WEB's, no Settings, no Navigate lists. One thing still takes effect there: the theme the reader chose, and its partner, are painted under every frontend; what such a frontend lacks is the picker, which a plugin may draw ([the look of the page](#the-look-of-the-page)).

`context.presents(kind)` says which case a page is in, by the kind's key in `contributions`: `true` when the page's frontend draws or lists contributions of that kind or, for `themes` and `frontends`, offers them to choose from; `false` when it does not. PI WEB's own frontend answers `true` for every kind but the two legacy ones it no longer draws, `navSections` and `workspaceLabels`. A plugin whose function lives in a kind that is not presented can offer it another way, with the kinds every frontend is handed:

```ts
activate: (context) => ({
  contributions: {
    settingsSections: [{ id: "settings", title: "Example", render: renderSettings }],
    globalPanels: [{
      id: "settings-page",
      title: "Example settings",
      scope: "fleet",
      // Offered only where no Settings dialog draws the section above.
      visible: () => context.presents?.("settingsSections") === false,
      render: (page) => renderSettings(page),
    }],
  },
}),
```

Ask when a page or an action is drawn (`visible`, `enabled`, `render`), not once in `activate`. On a host from before `presents` the member is absent, and every kind that host knows is presented.

### Actions

Actions appear in the action palette and can carry a keyboard shortcut.

```ts
interface PluginAction {
  id: string;
  title: string;
  description?: string;
  shortcut?: string;
  shortcutAliases?: QualifiedContributionId[];
  group?: string;
  enabled?: (context: PluginRuntimeContext) => boolean;
  disabledReason?: (context: PluginRuntimeContext) => string | undefined;
  run: (context: PluginRuntimeContext) => void | Promise<void>;
}
```

- `enabled` is evaluated when the palette asks for actions. A disabled action with a `disabledReason` stays visible with that explanation.
- `run` receives the [runtime context](#runtime-context).
- `shortcut` is a default. The reader can rebind or clear it in **Settings → Keyboard**, where their key wins. A shortcut must start with Ctrl/⌘ (`mod`) or Alt; plain keys are refused so typing is never captured. Sequences are allowed, such as `mod+g p`. Avoid keys PI WEB uses (`mod+shift+p` opens the action palette). A keybinding needs an action: there are no standalone plugin key handlers.
- `shortcutAliases` lists former qualified action ids whose saved shortcut preference should still apply to this action.
- **Host-internal, unstable:** PI WEB runs the active action with local id `add-project` from its Add project buttons and the one with id `add-machine` from Add machine; the bundled Workspaces and Machines plugins contribute them. The version strip restarts PI WEB itself, restarting only what has to restart.

### Workspace panels

A workspace panel is a page of a project, listed in Go to; on a desktop it fills the right-hand column.

```ts
interface WorkspacePanelContribution {
  id: string;
  title: string;
  icon?: TemplateResult;
  order?: number;
  routeAliases?: string[];
  visible?: (context: WorkspacePanelContext) => boolean;
  fronts?: string;
  badge?: (context: WorkspacePanelContext) => string | number | TemplateResult | undefined;
  onInvalidate?: (context: WorkspacePanelContext) => void | Promise<void>;
  toolbar?: (context: WorkspacePanelContext) => TemplateResult;
  fullscreen?: boolean;
  render: (context: WorkspacePanelContext) => TemplateResult;
}
```

- `icon` is drawn in compact tab bars. Use an SVG from the `svg` tag with `currentColor` so themes apply; without one the title's initials are used.
- `toolbar` draws the page's controls at the top, always visible; `render` draws everything below. PI WEB draws no title row (the app bar names the page), so a page says its own status in its toolbar or content. `summary` is still accepted so older plugins type-check, but is not drawn.
- `visible` hides the page for a workspace it does not apply to. `badge` puts a short count or mark on its entry.
- `fronts` names the agent-side surface the page stands for, as the plugin's server half declares it in [`agentFacts.surfaces`](#agent-facts). Go to leaves the page out while the session on screen reports that surface absent, and keeps it when the surface failed to load or nothing is known yet.
- `onInvalidate` runs when an action or the host calls `refreshWorkspacePanels()` for this page; refresh the page's data there and call `host.requestRender()`.
- `routeAliases` are other names that open this page: former URL values, and host slots such as `core:global.terminal`. When pages of two plugins answer the same alias, the address opens neither until the reader picks one under [Display choices](plugins.md#when-two-plugins-draw-the-same-thing); a page's own id always opens that page. The same holds for a global page's `routeAliases`.
- `fullscreen: true` lets the page take the whole app canvas on a wide window. PI WEB draws no enter or exit control for it: draw an enter control while `host.workspacePanelFullscreenAvailable?.()` is true that calls `host.setWorkspacePanelFullscreen(true)`, and an exit control while `host.workspacePanelFullscreen()` is true. PI WEB ignores the request from a page that did not declare `fullscreen`, gives the canvas back when the reader opens another page, Chat or Sessions, and keeps the request while the window is too narrow. The bar above the page keeps the app's corner keys: Back returns to the Go to list, Go to folds the page column away and keeps the request until the column opens again, and over the list the grid key gives the canvas back and opens the navigation panel. Hosts older than `workspacePanelFullscreenAvailable` lack it: offer no enter control there.

What `toolbar` and `render` return is drawn inside the host's panel, which carries the panel styles: classes such as `toolbar`, `viewer`, `empty-state` and `muted` apply to it. Inside your own element's shadow root those styles do not reach; adopt `ui.workspacePanelStyles` there (see [Host UI](#host-ui)).

### Global pages

A global page needs no project. It is about the machine on screen, or with `scope: "fleet"` about every machine. Contribute it under `globalPanels`; a plugin may bring both kinds.

```ts
interface GlobalPanelContribution {
  id: string;
  title: string;
  icon?: TemplateResult;
  order?: number;
  routeAliases?: string[];
  scope?: "machine" | "fleet";
  visible?: (context: GlobalPanelContext) => boolean;
  fronts?: string;
  badge?: (context: GlobalPanelContext) => string | number | TemplateResult | undefined;
  toolbar?: (context: GlobalPanelContext) => TemplateResult;
  render: (context: GlobalPanelContext) => TemplateResult;
}
```

Go to lists the pages of the scope the reader is looking at. On the Navigate page its switch decides: a project offers that project's pages, `All projects` offers the global pages. Elsewhere Go to follows what is open: a project's session or page offers its project pages; nothing open, or a global page, offers the global pages. In a project's scope a global page also appears when its plugin brings no project page. Global pages are never drawn on the whole canvas. The [global page context](#global-page-context) has no workspace, files or prompt, so a global page cannot reach a project by accident.

`scope` says what the page is about. `"machine"` (the default) is a page about the machine on screen: each machine's copy of the plugin brings its own page, shown while that machine is selected. `"fleet"` is one page about every machine. The copy of the plugin this PI WEB serves itself brings it, so it is listed once whichever machine is selected and keeps its id when the selection changes. A remote machine's copy of a fleet page is ignored while this PI WEB has the plugin; a plugin installed only on remote machines brings it from the first remote copy the page loaded, listed once too. A fleet page takes its machines from [`context.fleet`](#fleet), never from `context.machine`.

### Workspace labels

**Legacy; no default display surface.** The built-in workspace-management sheet has been retired. `workspaceLabels` remains accepted for compatibility, but the standard Navigate lists do not render it. Use [`listLabels`](#list-labels) for the existing Navigate lists, or a plugin-owned [`workspacePanels`](#workspace-panels) page for labels, trust controls and management of the selected workspace.

The legacy contract below describes short inline items asked with a workspace's context, its machine, its files and the host. Existing directories, Git worktrees, sessions and saved trust decisions are unchanged by the UI retirement.

```ts
interface WorkspaceLabelContribution {
  id: string;
  order?: number;
  visible?: (context: WorkspaceLabelContext) => boolean;
  items: (context: WorkspaceLabelContext) => WorkspaceLabelItem[];
}

type WorkspaceLabelItem =
  | { type: "text"; text: string; title?: string }
  | { type: "link"; text: string; href: string; title?: string; target?: "_blank" | "_self" }
  | { type: "render"; render: () => TemplateResult };
```

`items` is synchronous: return cached items (or `[]` for nothing), start any read from the callback, and call `host.requestRender()` when the cache changes. Items are sorted by `order`, then id. PI WEB adds `rel="noopener noreferrer"` to `_blank` links and draws `javascript:` and `data:` links as plain text. A `render` item draws custom inline UI, typically a custom element that owns its own loading.

```js
const cache = new Map();

function devUrl(context) {
  const key = `${context.machine.id}:${context.workspace.id}`;
  if (!cache.has(key)) {
    cache.set(key, { read: "reading" });
    context.files.readFile(".env.local").then(
      (file) => { cache.set(key, { read: "ready", url: file.content.match(/^DEV_URL=(.+)$/m)?.[1] }); context.host.requestRender(); },
      () => { cache.set(key, { read: "failed" }); context.host.requestRender(); },
    );
  }
  return cache.get(key);
}

workspaceLabels: [{
  id: "dev-url",
  items: (context) => {
    const known = devUrl(context);
    return known.url === undefined ? [] : [{ type: "link", text: known.url, href: known.url, target: "_blank" }];
  },
}]
```

### Session sections

Session sections are kept for compatibility; [`listSections`](#list-sections) naming `sessions` is the spelling to use. Each session section is one section of the sessions list, under the same rules, with the claim seeing a session in the shape below.

```ts
interface SessionSectionContribution {
  id: string;
  title: string;
  order: number;
  foldedByDefault?: boolean;
  claims: (subject: { sessionId: string; machineId: string; cwd: string; name: string | undefined; pinned: boolean; archived: boolean }) => boolean;
}
```

Every list of sessions (the Navigate page, the session search) is built from sections. PI WEB's are Pinned (`order` 100), Active (500) and Archived (900). A session lands in the first section, by `order`, whose `claims` returns true; a claim that throws claims nothing. `archived` is whether the session is shown archived: archived, or its folder is gone, which PI WEB lists in Archived without archiving it. Inside a section the host orders sessions by what they need from the reader (failed, asking, unread, running, the rest), then by last activity. Sections fold, and the host remembers each list's folds on the device; `foldedByDefault` starts a section folded.

### List labels

The Navigate page has three lists: Machines, Projects and Sessions. Three contributions reach them, each naming one list: `listLabels` draw on every item, [`listActions`](#list-actions) add entries to every item's menu, and [`listSections`](#list-sections) section a list. PI WEB ships no tags or groups of its own; a plugin decides what it draws, offers and groups, and keeps whatever it needs in its own storage. The host keeps the tile, the menu, folding and reordering.

| `list` | Where it draws | Items |
|---|---|---|
| `machines` | Navigate → Machines | every machine of this PI WEB's machine list |
| `projects` | Navigate → Projects | the projects of the machine on screen |
| `sessions` | Navigate → Sessions; sections also in the session search | sessions |

Labels and actions draw on the Navigate page's lists only; the session search shows sections only. The legacy [workspace-label contract](#workspace-labels) has no default display surface. Settings → Machines and the machine switcher take none of them.

```ts
type ListKind = "machines" | "projects" | "sessions";

type ListItem =
  | { list: "machines"; machine: FleetMachine }
  | { list: "projects"; machineId: string; projectId: string; name: string; path: string | undefined; pinned: boolean }
  | { list: "sessions"; machineId: string; sessionId: string; cwd: string; name: string | undefined; pinned: boolean; archived: boolean };

interface ListItemContext { readonly item: ListItem; readonly requestRender: () => void }

interface ListLabelContribution {
  id: string;
  list: ListKind;
  order?: number;
  render?: (context: ListItemContext) => TemplateResult | undefined;
  state?: (context: ListItemContext) => ListItemState | undefined;
}

interface ListItemState { label: string; tone: "accent" | "success" | "warning" | "danger" | "muted" }
```

`machine` is the [fleet](#fleet)'s `FleetMachine`. A session's `archived` is whether it is shown archived, as section claims see it: archived, or its folder is gone. Every member of an item is read-only.

- The label is drawn on one line under the item's name and status, inside the tile: a tap on it is a tap on the item, so put commands in `listActions`.
- The label renders inside the Navigate page's shadow root: your plugin's stylesheets do not reach it, and the page's own class names may. Style it inline, or render a custom element of your own that styles itself in its own shadow root (adopting the host's sheets with `ui.adoptSheets` where you want them).
- Once any item of a list has a label, every tile of that list reserves the line, so the tiles keep one height. The line has a fixed height and clips what does not fit; the labels of several plugins sit side by side by `order`, then id. `undefined` draws nothing on that item.
- `render` is synchronous and called on every draw: return what you have cached, start any read yourself, and call `context.requestRender()` when your data changes (as for [workspace labels](#workspace-labels)). Every draw hands a fresh, frozen item, so key a cache by ids (`machine.id`, `machineId` and `projectId`, `machineId` and `sessionId`), never by the item object.
- A `render` that throws draws nothing for that item; it is logged in the browser console once.
- Scope: `machines` contributions come only from the plugins this PI WEB serves itself, since the list is this PI WEB's own; a remote machine's copy of a plugin never draws on it, even for a plugin this PI WEB does not have. `projects` and `sessions` contributions come from the machine an item belongs to: the machine whose lists are shown.
- `state` gives a session a state of your own instead of, or beside, a line: PI WEB draws it where the tile's own state mark goes, as a ring in the tone's colour whose name is `label`. It shows while the session is idle or its state is not known, in the idle dot's place; opening, asking, an error, work and "work still running" come first. Nothing is reserved for it, so tiles keep their height, and it suits a phone, where a line of text clips; the words are the ring's tooltip, which a touch screen cannot open. It is read like `render`: synchronously on every draw, so answer from what you have cached. One that throws, or answers something that is not `{ label, tone }`, draws nothing and is logged once. The first contribution in `order` that answers wins. Only session tiles draw it; on `machines` and `projects` it is not asked. A PI WEB before 2.202611.13 requires `render`: give `render: () => undefined` beside `state` to load there too. The bundled Goal plugin marks a session with an open goal this way.
- A `list` that is not one of the three, or a contribution with neither `render` nor `state`, fails the plugin's registration.

For example, a health plugin shows disk use or a pending update on each machine tile, and a CI plugin shows each project's build state.

### List actions

Entries in the menu (⋯) of every item of a Navigate list. The items and the scope rule are those of [List labels](#list-labels).

```ts
interface ListActionContribution {
  id: string;
  list: ListKind;
  order?: number;
  actions: (context: ListItemContext) => ListItemAction[];
}

interface ListItemAction { id: string; title: string; run: () => void | Promise<void> }
```

- The entries come after the host's own and before its destructive ones (Remove, Close project, Archive, Delete permanently), by `order`, then id. The menu shows whenever it holds more than Open, and is hidden while the reader selects rows.
- `actions` is asked as the item's menu opens, and the entries it returns stay until the menu closes, so an entry your plugin reads in later never moves Archive or Remove under the reader's finger. A row whose own menu holds only Open is also asked on each draw, to know whether to show the ⋯ key. Return what you have cached, as for labels.
- The menu closes before `run` is called. A `run` that throws or rejects is logged in the browser console and the reader sees "<title> failed: <reason>".
- An `actions` that throws, or returns something other than an array of `{ id, title, run }`, offers nothing on that item; it is logged once. A missing `actions` or an unknown `list` fails registration.

For example, "Copy SSH command" on a machine, "Open in editor" on a project, "Export transcript" on a session.

### List sections

Sections of a Navigate list, read on every draw. The scope rule is that of [List labels](#list-labels).

```ts
interface ListContext { readonly list: ListKind; readonly requestRender: () => void }

interface ListSectionContribution {
  id: string;
  list: ListKind;
  sections: (context: ListContext) => ListSection[];
}

interface ListSection {
  id: string;
  title: string;
  order: number;
  foldedByDefault?: boolean;
  claims: (item: ListItem) => boolean;
}
```

- An item lands in the first section, by `order`, whose `claims` returns true. A `claims` that throws claims nothing; a `sections` that throws, or returns something other than an array of `{ id, title, order, claims }`, contributes no section. Both are logged once. A section id a contribution returns twice keeps its first. A missing `sections`, an unknown `list` or the `workspaces` list fails registration.
- `sessions`: the sections join PI WEB's Pinned (100), Active (500) and Archived (900) and the `sessionSections`, in every list of sessions (the Navigate page and the session search), under the [session sections](#session-sections) rules.
- `machines` and `projects`: sections appear only once some item lands in a plugin's section; until then the list looks as it always did. PI WEB then adds Pinned (100, projects only: the pinned projects) and Other (900: only what no other section claims, so a section ordered after Other still receives its items). A section with nothing in it is not shown.
- Section titles, folding and the count a folded section shows look like the session sections; the host remembers each list's folds on the device. Dragging reorders a machine or a project within its own section (a project among the section's pinned or unpinned projects, as without sections), and the host saves the list's whole order with the section's items in their new order.
- `sections` is synchronous: return what you have cached and call `context.requestRender()` when your grouping changes.

For example, machines by location, projects by client.

### Activity notes

An activity note is a short line beside a session's own activity state, for work the session's turn does not cover (a background run still going).

```ts
interface ActivityNoteContribution {
  id: string;
  order?: number;
  note: (context: { sessionId: string; machineId: string; sessionCwd: string | undefined; status: unknown; idle: boolean }) => string | undefined;
}
```

Return `undefined` for no note. `idle` says whether the assistant's own turn is idle; `status` is the session's status frame, to be read defensively.

### Composer controls

```ts
interface ComposerContribution {
  id: string;
  slot: "leading" | "trailing";
  title: string;
  icon?: TemplateResult;
  order?: number;
  available?: (context: ComposerRuntimeContext) => boolean;
  enabled?: (context: ComposerRuntimeContext) => boolean;
  disabledReason?: (context: ComposerRuntimeContext) => string | undefined;
  status?: (context: ComposerRuntimeContext) => { text: string; severity: "info" | "problem"; dismiss?: () => void | Promise<void> } | undefined;
  presentation?: (context: ComposerRuntimeContext) => { title?: string; icon?: TemplateResult; pressed?: boolean } | undefined;
  run: (context: ComposerRuntimeContext) => void | Promise<void>;
}
```

- `available: false` removes the control: use it for a capability the machine lacks. `enabled: false` greys it out: use it for "not right now", with a `disabledReason`.
- `status` is a status line the composer shows for the control (a dictation in progress, or why it stopped). An optional `dismiss` callback adds a close control. The host calls the `dismiss` of the status it drew, so keep the status object you returned and ignore a call for one you have since replaced. The plugin owns retiring the status and requesting a redraw; the host does not change plugin state or impose a timeout. A returned promise is awaited before focus moves on; a callback failure is logged without hiding the status. Older hosts ignore `dismiss` and draw the status as before.
- `presentation` is the control's live state, read on every redraw: `pressed` draws the control as a toggle (`aria-pressed`, the pressed style), and `title` and `icon` replace the declared ones while the state lasts, for example "Stop" while something the control started is going. Call the context's `requestUpdate()` when the state changes. A `presentation` that throws is logged in the browser console and the control is drawn with its declared title and icon. Hosts older than `presentation` ignore it and draw the declared title and icon.
- The context carries `sessionId`, `machineId`, `draft`, `busy`, `signal` (optional), and `insertText`, `replaceDraft`, `notify(message, severity)`, `requestUpdate()` and `send()` (optional).
- `send()` presses Send for the context's session: the draft on screen and its attachments go exactly as the Send button sends them, a steer while a turn runs and a follow-up otherwise. Put the words in the draft first with `replaceDraft`, where the reader sees them and can change them; a composer control's `send()` sends only the draft on screen, never words of its own. (A [page](#writing-the-draft-and-sending-from-a-page) can send words of its own, marked with the plugin that sent them.) It answers `"sent"`, `"empty"` (nothing to send), `"left"` (the composer no longer shows that session; nothing was sent, and a stored draft is never sent) or `"not-stored"` (this browser could not store the message, which stays in the composer). A file still being attached, or a send still being written, is waited for first. The message records which plugin sent it: its details show "Sent with <plugin name>" on every device. A message the reader sends with the Send button carries no such mark, even when a plugin wrote the draft. Hosts older than `send` do not supply it: check for it and ask the reader to tap Send instead.
- A context belongs to the machine and session the composer showed when it was made. The composer is reused across sessions, so work that outlives the click, such as a dictation still streaming, has to stay with that session:
  - A new session is shown while it is still starting, under a temporary id. When it gets its real id, a context made before then reports the real id in `sessionId`; it is the same session, and nothing else about the context changes. This happens at most once per context, so read `sessionId` when you need it, for example to find your work for the session on screen, instead of keeping a copy from the click.
  - `signal` is an `AbortSignal` that aborts when the composer leaves the session (the reader switches session or machine, or the composer unmounts); a new session getting its real id is not leaving it. It is already aborted if that happened before your code received the context. Stop the work when it fires. Hosts older than `signal` do not supply it: check for it, and on such a host keep the work bound to the context without stopping it.
  - `insertText` and `replaceDraft` called after the composer left the session write to that session's stored draft, which the reader finds on going back, never to the session now on screen. A context made before the composer had a session has no stored draft, so those late writes are discarded. Use the context each `run` receives: a context kept from an earlier `run` still writes to that earlier session.

### Settings sections

```ts
interface SettingsSectionContribution {
  id: string;
  title: string;
  order?: number;
  render: (context: PluginRuntimeContext) => TemplateResult;
}
```

A section of the Settings dialog, for the selected machine's copy of the plugin, ordered by `order` (default 1000), then title.

### Themes and theme pairs

```ts
interface ThemeContribution {
  id: string;
  replacedBy?: string;
  name: string;
  description?: string;
  order?: number;
  colorScheme: "dark" | "light";
  tokens: ThemeTokens;
}

interface ThemePairContribution {
  id: string;
  name: string;
  description?: string;
  order?: number;
  light: string;
  dark: string;
}
```

Themes appear in **Settings → Appearance** of PI WEB's own frontend, and in whatever a plugin draws from [the look of the page](#the-look-of-the-page). `tokens` sets every `LegacyThemeToken` (the CSS custom properties `--pi-bg`, `--pi-surface`, `--pi-text`, `--pi-accent` and the rest of the type) and may set the surface ladder (`--pi-surface-canvas`, `-panel`, `-card`, `-raised`, `-active`, derived from the legacy tokens when absent) and `--pi-on-accent`. It may also colour the conversation's messages by who wrote them: `--pi-msg-user-bg`, `-border` and `-header-bg` and the same three for `assistant` and `system`. Each one it leaves out is derived from its own tokens: user messages from `--pi-selection-bg` and `--pi-accent-border`, assistant messages from `--pi-surface` and `--pi-border`, and system messages from the purple family (`--pi-purple-surface`, `--pi-purple-border`) so they read apart from the assistant's. An assistant or system header fill it leaves out follows that message's own background, so a theme can recolour a card with one token. A theme pair names a light and a dark theme of the same plugin by local id; the reader can let the system's preference choose between them. `replacedBy` names another theme by qualified id (`core:material-dark`, `core:material-light` or `<plugin>:<theme>`): when that theme exists and declares no `replacedBy` of its own, Settings hides this entry and a saved choice of it moves to the target. Otherwise the entry stays selectable with its own tokens, so hosts that predate the field keep working. A `replacedBy` that is not a qualified id fails the plugin's registration, like an invalid theme id. Themes from a remote machine are ignored, because a theme applies to the whole app. Keep `--pi-accent` at least as contrasty against your surface ladder as `--pi-text` is, or a question card's hover edge reads weaker than its resting border.

### The look of the page

The host paints the reader's theme under every frontend and keeps the choice in this browser. `context.appearance` is for a plugin that draws a way to choose it: PI WEB's own frontend has one in Settings, a [frontend from a plugin](#frontends) has none unless it or another plugin draws one (`context.presents("themes")` answers `false` there).

| Member | Description |
|---|---|
| `read()` | What is on offer, chosen and painted now. The same object until something it reports changes. |
| `chooseTheme(themeId)` | Choose a theme by its qualified id. It is painted and remembered, and stops following the system, as a pick in Settings does. `false` for a theme that is not on offer; nothing changes then. |
| `followSystem(follow)` | Follow the system's light and dark with the chosen theme and its partner, or stop. A theme without a partner stays as it is. |
| `onDidChange(listener)` | Called after anything `read()` reports changed, and possibly when nothing did: read and compare. Returns the unsubscribe function. |

| Snapshot member | Description |
|---|---|
| `themes` | Every theme the reader may choose, PI WEB's own two first: `{ id, name, description?, colorScheme, partnerThemeId?, tokens }`. `partnerThemeId` is the theme it changes places with while the system is followed. `tokens` are the ones the theme declares, enough to draw a sample; those it leaves out are derived when it is painted and are not listed. |
| `chosenThemeId` | The reader's choice. It need not be among `themes`: a theme whose plugin is not loaded stays chosen. |
| `appliedThemeId` | The theme painted now: the chosen one, its partner while the system is followed and prefers the other side, or PI WEB's own look while the chosen theme is not loaded. `undefined` before the first paint of a page whose chosen theme has not loaded yet. |
| `followsSystem` | Whether the choice follows the system's light and dark: it does until the reader picks a theme or switches it off. `true` also for a chosen theme without a partner, where nothing switches. |
| `sharedAcrossBrowsers` | Whether this PI WEB keeps one choice for every browser that opens it (**Same theme on every device** in Settings): a choice made here is then made for all of them. A choice this PI WEB could not keep for them is taken back here too: the page returns to what the config holds, and `onDidChange` tells. `undefined` until its config has been read. |

The look belongs to the browser's page, not to a machine: every copy of a plugin reads the same one.

### Message actions

A message action is a button on transcript messages, such as "Translate this reply" or "Save to notes".

```ts
interface MessageActionContribution {
  id: string;
  title: string;
  icon: TemplateResult;
  roles: readonly ("assistant" | "user")[];
  order?: number;
  available?: (row: MessageActionRow) => boolean;
  presentation?: (row: MessageActionRow) => { title?: string; icon?: TemplateResult; pressed?: boolean } | undefined;
  run: (row: MessageActionRow) => void | Promise<void>;
}

interface MessageActionRow {
  readonly machineId: string;
  readonly sessionId: string;
  readonly cwd: string | undefined;
  readonly messageId: string;
  readonly role: "assistant" | "user";
  readonly text: string;
  readonly streaming: boolean;
  readonly requestUpdate: () => void;
}
```

- The button is drawn left of Copy, in the same box and with the same visibility as the message's own buttons: always shown on a touch screen, on hover or focus with a mouse. It appears only on messages Copy is offered for, that is user and assistant messages with words in them.
- `title` is the button's accessible name and tooltip; `icon` is drawn inside the host's box, which the plugin cannot resize.
- `row` carries the message's scope (machine, session, folder when known), `messageId`, which identifies the row across redraws, and `text`, exactly what Copy takes: the text parts, trimmed, with a blank line between them. `streaming` is true for the reply still being written; `text` is then what has arrived so far.
- One exception to a stable `messageId`: a reply that is still being written before the provider sends its id is known by its place in the transcript, and its `messageId` changes once, when the id arrives. State kept under the earlier value, such as a pressed toggle, is not found under the new one.
- `available: false` removes the button from that row. `presentation` is read on every redraw: `pressed` draws the button as a toggle (`aria-pressed`), and `title` and `icon` replace the declared ones while the state lasts, for example a stop icon while something plays. Call `row.requestUpdate()` after state only the plugin sees changed.
- Only the selected machine's registrations draw buttons. One action per plugin per role: two actions of one plugin that name the same role fail its registration.
- A `run` that throws or rejects is logged in the browser console and the reader sees "<title> failed: <reason>". An `available` that throws is logged and the button is not drawn on that row. A `presentation` that throws is logged and the button is drawn with its declared title and icon.

### Message renderers

A message renderer claims one custom payload type in the transcript: the custom messages an extension sends with that type and the custom entries it records with it.

```ts
interface MessageRendererContribution {
  id: string;
  tag: string;
  render: (view: MessageRendererViewModel) => TemplateResult;
}
```

The view carries `sessionId`, `messageId`, `tag`, `payload` (the extension's data; read it defensively), `streaming` and `createdAt`, and optionally:

- `kind`: `"message"` or `"entry"`;
- `drawn`: the lines the extension's own Pi renderer draws for the row, when one is available;
- `followingUserTexts`: the reader's later messages in the loaded transcript, oldest first, so a card can tell it was answered;
- `followingRows`: the later custom rows (`tag`, `kind`, `payload`), so a card can tell what became of what it shows;
- `insertIntoComposer(text)`: put text in the composer for the reader to edit and send;
- `sendMessage(text)`: send text to the session as the reader, exactly as typing it would;
- `session`: the session the row belongs to, `{ id, cwd, path?, bus }`, with the [extension bus](#reading-the-sessions-extensions) read as this plugin; absent on older hosts.

The host draws the card chrome around `render`'s output. An unclaimed type is drawn by the extension's own renderer or as Pi's default. When several plugins claim the same tag, PI WEB keeps them active and shows the basic content until you select a renderer in **Settings → PI WEB Plugins → Display choices**. Choices apply to this machine in this browser. Removing a preferred renderer restores basic content, not a different plugin. Reinstalling the same provider restores the choice. Choose **Automatic** to reset it.

### Tool renderers

```ts
interface ToolRendererContribution {
  id: string;
  toolName: string;
  render: (view: { toolName: string; status: "running" | "success" | "error" | "interrupted"; args: unknown; details: unknown; resultText: string | undefined; session?: PluginPanelSession }) => TemplateResult | undefined;
}
```

A tool renderer draws one tool's calls in the transcript, claiming the tool by the name the agent calls it. `details` is what the tool's last update or its result carried, so the drawing follows the call live; read it defensively. `session` is the session the row belongs to, with its [extension bus](#reading-the-sessions-extensions) read as this plugin: a row can follow what its extension publishes, ask it, and load the files it names with `session.bus.resourceUrl`. It has no `runCommand` (a row draws, a page acts) and is absent on older hosts. `interrupted` is a call the turn left unfinished. Return `undefined` for a call you cannot draw yet, and the host's tool card draws it; a `render` that throws does the same and is logged, so a tool row is never empty. Competing renderers use the same display choices as message tags. [pi-web-workflows](https://github.com/Gang-of-Beads/pi-web-workflows) draws the pi-dynamic-workflows `workflow` tool this way.

### Code-fence renderers

```ts
interface CodeFenceRendererContribution {
  id: string;
  language: string;
  render: (source: string) => Node | Promise<Node>;
}
```

Claims one fenced code language (matched lowercase). Once a code block has settled, `render` receives the fence's source and returns a DOM node drawn in the block's place; the source block stays underneath for copying. Only a reply the agent is still writing waits for its text: earlier replies, and a reply whose tools are running, are settled while the session works. A thrown error or rejected promise leaves the plain code block. If several plugins claim a language, the source remains visible until you choose a renderer. The bundled `mermaid` plugin is the reference.

### Navigation sections

**Host-internal, legacy; no default navigation surface.** The retired context sheet used `navSections` under the reserved ids `projects` and `workspaces`. The contract and registrations remain for compatibility, but session titles and navigation controls now open standard Navigate instead. New workspace-management features should own a plugin page, not depend on this retired sheet. Generic [workspace providers](#workspace-provider-contract) and project pages remain available.

## Contexts

### Runtime context

Actions and settings sections receive a `PluginRuntimeContext`:

| Member | Description |
|---|---|
| `state.selectedMachine` | `{ id, name, kind }` of the selected machine. |
| `state.selectedWorkspace` | The selected [workspace](#workspace), if any. |
| `state.selectedSession` | `{ id, cwd, path }` of the selected session, if any. |
| `state.status` | `{ isStreaming, backgroundRunCount? }` of the selected session, once read. |
| `state.workspaceTool`, `state.mainView` | The open page and main view. |
| `state.piWebStatus` | The selected machine's PI WEB status. |
| `prompt` | The [prompt editor](#prompt-editor). |
| `openActionPalette()`, `focusPrompt()`, `openThemePicker()`, `reloadPage()` | Open or focus parts of the app. |
| `selectMainView(view)` | `"navigation"`, `"chat"` or a qualified page id. |
| `selectWorkspaceTool(id)` | Open a workspace page by qualified id. |
| `openTerminal({ terminalId? })` | Open the Terminal page, optionally on one terminal. |
| `refreshFiles()`, `refreshAppData()` | Read files or the app's data again. |
| `refreshWorkspacePanels(panelId?)` | Call `onInvalidate` of every workspace page, or of one qualified page. |
| `addProject()`, `startSession()`, `archiveSession()`, `stopActiveWork()` | The app's own commands. |
| `configureAuth()`, `logoutAuth()` | Sign-in commands. |
| `checkForPiWebUpdates()` | **Host-internal, unstable.** Optional. |
| `createProject`, `createMachine`, `removeMachine`, `refreshMachine`, `openMachine`, `renameMachine`, `projectDirectories`, `projectTrust`, `projectFolders` | **Host-internal, unstable.** The add-project and add-machine dialogs of the bundled plugins. A page manages machines through [the fleet](#fleet). The `projectFolders()` face's optional `projectAt(path)` names the project its machine already has at exactly that folder, from the host's project list for that machine, or is `undefined`. |

`state` is a snapshot taken when the context was built. Other `state` fields may exist at runtime; they are not part of the contract.

The members that open or focus a part of the app are surfaces of PI WEB's own frontend. Under a [frontend from a plugin](#other-plugins-views) some of them do nothing.

### Prompt editor

| Method | Description |
|---|---|
| `insertText(text)` | Insert at the cursor, replacing a selection; focuses the editor first. Does nothing when no editor is mounted. |
| `getText()` | The prompt text, or `""`. |
| `getSelection()` | `{ start, end, text }`, or `null`. |

Panel contexts target the selected session's editor. Insert text from explicit user actions, such as a button.

### Workspace

```ts
interface Workspace {
  readonly id: string;
  readonly projectId: string;
  readonly path: string;
  readonly label: string;
  readonly isMain: boolean;
  readonly provider?: {
    readonly pluginId: string;
    readonly capabilities: { readonly request: boolean; readonly remove: boolean };
    readonly metadata?: JsonObject;
  };
  readonly removal?: { readonly actionLabel: string; readonly confirmation: string };
  readonly cwdMissing?: boolean;
}
```

Use `label` for presentation. `provider.pluginId` is the owning plugin's stable id; `provider.metadata` is the provider's browser-public metadata, which only that provider's code should interpret. `capabilities.remove` describes this workspace only. `cwdMissing` is true when the folder is gone.

### Workspace page and label contexts

Workspace panels receive a `WorkspacePanelContext`; workspace labels receive a `WorkspaceLabelContext`, which has the same members except those marked panels only.

| Member | Description |
|---|---|
| `machine` | `{ id, name, kind }`: the machine this page is for. Key every cache by it. |
| `workspace` | The [workspace](#workspace) shown. |
| `state` | The [runtime state](#runtime-context) snapshot. |
| `files` | [Workspace files](#files), bound to this machine and workspace. |
| `backend` | [Paired backend](#paired-workspace-backend) requests; present only when this browser entry has an active paired server half. |
| `host.requestRender()` | Re-evaluate `visible`, `badge`, `items` and `render` after your own state changed. |
| `host.workspacePanelFullscreen()`, `host.setWorkspacePanelFullscreen(on)`, `host.workspacePanelFullscreenAvailable?()` | See `fullscreen` under [workspace panels](#workspace-panels). |
| `host.refreshAppData?()` | Ask the host to read the project and workspaces again after the page changed them on disk (a worktree added). |
| `host.visit?` | An `AbortSignal` for a workspace visit. It ends when the reader leaves the workspace or disables the plugin, not when a panel is hidden. Check it before applying late results. |
| `host.shown?()` | Whether this page is on screen now. Pages only. See [Whether the page is shown](#whether-the-page-is-shown). |
| `task?()` | The same workspace's `files`, `backend` and terminal commands for work that goes on after the reader leaves the page. Panels only. See [Work that goes on after a page](#work-that-goes-on-after-a-page). |
| `prompt` | The [prompt editor](#prompt-editor). Panels only. |
| `terminal` | [Workspace terminals](#terminals). Panels only. |
| `session?` | The session on screen, for every page of the workspace it belongs to: `{ id, cwd, path?, runCommand? }`. `cwd` is the session's working directory and `path` its session file, when PI WEB knows it. `runCommand(request)` is present only when the package declares `sessionCommands`; feature-detect it. Absent with no session open, while the session on screen is another workspace's, while its folder is not known yet, and on older hosts. Unlike `state.selectedSession`, which is the open session wherever it lives, `session` belongs to this page's workspace. Panels only. See [Running a session command](#running-a-session-command). |
| `composer?` | The draft and Send of the session on screen, for any page: `{ draft(), setDraft(text), insertText(text), send(text?) }`. Absent with no session open, for an archived session, and on older hosts. Panels only. See [Writing the draft and sending from a page](#writing-the-draft-and-sending-from-a-page). |

Use the context from the latest render. After leaving a workspace, old file and backend calls are refused even on returning to that folder. `previewUrl` and `stagedFile` throw synchronously when called after the visit ends. Previously started uploads keep their batch handle and progress across navigation. Cancel explicitly to stop the remaining transfers. If the browser’s connection target changes, the batch stops rather than sending the next file there. A workspace label follows the listed folder it describes, not the currently selected sibling.

### Whether the page is shown

PI WEB keeps the selected page drawn while the phone shows the chat, so a `render` is not a look. A page that reads or polls only while someone looks at it asks the host instead of watching its own element.

```ts
context.on?.("page-shown", ({ pageId }) => { if (pageId === myPageId) startPolling(); });
context.on?.("page-hidden", ({ pageId }) => { if (pageId === myPageId) stopPolling(); });
```

- `host.shown()` on a workspace or global page's context is true while all of these hold: the page is the selected page, the browser tab is visible, and the page's column is on screen: not behind the phone's chat, under a dialog or other modal (one the page opened too), under the Go to list or one of PI WEB's full-screen pages (Navigate, a machine access request), or in a folded column.
- A workspace page answers for the workspace its context was built for: once the reader switches to another workspace, a context kept from the old one answers false.
- `page-shown` and `page-hidden` (see [lifecycle events](#lifecycle-events)) announce each change of `host.shown()`, once per change, with the page's qualified id, the machine it is drawn for and, for a workspace page, the workspace. Switching the workspace under the same page sends `page-hidden` for the old workspace, then `page-shown` for the new one. Only the plugin whose page it is hears them. Read `host.shown()` from the current context. An expired context always answers false. Disabling a plugin ends its visit without a final visibility event; release resources on disposal too.
- Start reads or timers on `page-shown` and stop them on `page-hidden`. When the page's element connects, read `host.shown()` for where it starts; a page opened while hidden hears `page-shown` later.
- While the page stays drawn, PI WEB also calls its `render` again after each change, so a page that reads `host.shown()` while it draws, and hands the answer to its element, sees every change without subscribing. A page replaced by another is removed instead: stop reads when its element disconnects, too.
- Hosts older than these lack `host.shown` and the events: keep your own fallback there, or count the page as shown.

### Work that goes on after a page

PI WEB has no background policy of its own. Where a piece of work runs decides how long it lives, and the plugin chooses:

| Where it runs | Lives until | Use it for |
|---|---|---|
| A page's context (`files`, `backend`, `terminal`, `session`, `composer`) | The reader leaves the workspace (`host.visit`); `session` and `composer` end with their session | What the reader does on the page. An upload or a terminal command it already started still finishes. |
| `context.task?.()` on a workspace page | The plugin is turned off, the tab closes, or the machine is removed or reached another way (`task.ended`, one signal for all the plugin's tasks on that machine) | Follow-up steps the page started: a build that then runs the tests. |
| The browser half's activation ([`on`](#lifecycle-events), [`sessions` and `machines`](#session-and-machine-facts), [`fleet`](#fleet), `callOperation`, module state) | The plugin is turned off or the tab closes (`dispose`) | Work across machines or sessions that needs no page. |
| The [server half](#server-entry) (`start`, `stop`, [facts](#server-facts), [storage](#storage), [operations](#operations)) | The plugin is turned off or the session daemon stops | Work that must go on with no browser open. |
| A Pi extension | Its session's runtime closes | Work that belongs to one session. It talks to the page over the [extension bus](#reading-the-sessions-extensions). |

`task()` returns the same workspace's `files`, optional `backend`, and `terminal.runCommand` and `terminal.sessions`, bound once to that machine, project and workspace:

```ts
const task = context.task?.();
const build = await context.terminal.runCommand({ title: "Build", command: "pnpm build" });
void build.completed.then(async (run) => {
  if (run.status !== "succeeded" || task === undefined) return;
  await task.terminal.runCommand({ title: "Test", command: "pnpm test" });
}).catch(() => undefined);
```

A task never opens, selects or focuses anything, so `open: true` on its commands is ignored and the reader stays where they went. Each `runCommand` starts its own shell: a later step inherits no directory or environment from an earlier one, so chain what must share them in one command, or keep one shell with `task.terminal.sessions`. `completed` rejects when the run can no longer be followed, so handle that as "outcome unknown". Keep the outcome in your plugin's own state and call `host.requestRender()` on the latest context it was drawn with; while none of its surfaces is on screen, the outcome shows the next time one is drawn. Nothing in the browser survives the tab. Work that must belongs in the server half, with its progress in `storage`. Hosts older than `task` lack it: finish there with what the page's own context still allows.

### Running a session command

A page runs one of its package's declared extension commands in the session on screen, as typing it would. `context.session.runCommand` is present only when the package declares [`sessionCommands`](#package-metadata), so feature-detect it:

```ts
const outcome = await context.session?.runCommand?.({ sessionId: rowsReadFor, name: "deploy-stop", args: deploy.id });
```

- `sessionId` is the session the page's rows were read for. Leaving that session or disabling the plugin before dispatch refuses the command (`session-changed`), even if the same session or plugin returns while the host checks the command list.
- The host builds the text, `/name args`, and runs it through this device's outbox like a typed command: at most once, and kept sending while the machine cannot be reached (the promise stays pending). No command row is drawn in the chat; the extension's own notices still appear there.
- While the machine holds the command before running it (during a compaction, for example), the page that ran it does not list it among the reader's queued messages, and Stop or Clear queue there does not put it in the reader's composer. Stop and Clear queue drop it like the rest of the queue, and the promise resolves `refused` (`machine-refused`) if it has not resolved yet.
- Only extension commands by their invocation name are run. A built-in (`/new`, `/compact`, even when an extension registers the same name), a skill, a prompt template, a name two extensions share (pi lists them as `name:1`, `name:2`), a name the package did not declare and words with a line break are refused before anything is sent.
- The promise resolves once:

| `kind` | Meaning |
|---|---|
| `ran` | The command's handler returned. `notices` are the `notify` lines it showed the reader while it ran, oldest first; an empty list means it said nothing, not that it succeeded. |
| `waiting` | The machine took the command and no answer came within 10 seconds: the session is compacting, the handler waits on a dialog, or the machine's PI WEB is older. It also means another tab of this browser profile took the command over (yours had not been answered for 15 seconds) and this page did not hear the machine's answer. Read your own state for what happened. |
| `refused` | Not run. `reason` names why (`not-declared`, `not-extension-command`, `commands-unknown`, `session-changed`, `no-session`, `args-not-one-line`, `not-stored`, `machine-refused`) and `words` say it to the reader. Later releases may add reasons. |
| `unknown` | The machine took the command and its answer was lost. Read your own state. |

The declaration and the checks are a contract the host keeps and shows, not a sandbox: a browser plugin is trusted page code and can already call the host's endpoints with `fetchJson`.

### Reading the session's extensions

A page reads what the Pi extensions of the session on screen publish, and asks them, through `context.session.bus`. The extension's package declares each channel in its `package.json` and uses `pi.events`, which costs nothing in the terminal:

```json
{ "piWeb": { "bus": { "deploy:runs": { "kind": "state" }, "deploy:done": { "kind": "event" }, "deploy:stop": { "kind": "request" }, "deploy:log": { "kind": "resource" } } } }
```

```ts
// In the Pi extension
pi.events.emit("deploy:runs", runs);
pi.events.on("deploy:stop:request", ({ id, input }) => { pi.events.emit("deploy:stop:response", { id, result: stop(input) }); });

// In the page
const bus = context.session?.bus;
const runs = bus?.state("deploy:runs");
const off = bus?.onState("deploy:runs", (state) => { if (state.known) draw(state.value); });
await bus?.request("deploy:stop", { id });
```

| Kind | The extension | The page |
|---|---|---|
| `state` | emits the whole value on each change; PI WEB keeps the last one while the session is open | `state(channel)` answers `{ known: true, value }` or `{ known: false }`; `onState(channel, listener)` hears each change |
| `event` | emits; nothing is kept | `on(channel, listener)` hears `(value, dropped)`; at most 20 a second are carried, and `dropped` counts the ones that were not since the last one that was; a burst with nothing after it is not reported |
| `request` | answers `{ id, result }` or `{ id, error }` on `<channel>:response` to each `{ id, input }` on `<channel>:request` | `request(channel, input)` resolves with `result`, or rejects with an `Error` whose `code` says why |
| `resource` | answers a request the same way, with `result: { path }`, an absolute path of a file on its machine | `resourceUrl(channel, input, { download? })` gives a URL to load the file from; see below |

- A channel is `<owner>:<name>` in lower case. By default only the plugins declared in the same `package.json` may read or ask it; `"access": "public"` opens it to every plugin.
- `{ known: false }` is not empty: nothing was published since the session was opened or its extensions were reloaded, the page's first read has not answered yet, the session is not open on its machine, the machine's PI WEB is older than the bus, or the channel is not this plugin's. The host draws the page again when a state changes. If the channel stops including the plugin, `onState` receives `{ known: false }` even when the published value stayed the same.
- A fast state is carried at most four times a second, the latest value last.
- The handle belongs to one visit and one plugin activation. Leaving the session or disabling the plugin ends both reads and subscriptions for that handle. It reads unknown and new requests reject with `session-changed`. Even when returning to the same session, read `context.session.bus` again from the new context. A request already sent still resolves with that session's answer.
- Keep each unsubscribe function and call it when the page goes away. Closing a panel alone does not end a session visit.
- A request rejects with `timeout` after 20 seconds without an answer, `no-runtime` when the session is not open (asking never opens it), `not-declared`, `not-allowed`, `too-large` or `not-json` (a value is JSON of at most 64 KiB, both ways), `extension-error` when the extension answered `error` (a string, or an object with a `message`), and `unreachable` when the machine did not answer at all.
- Access is a contract the host keeps, not a sandbox: a request names the plugin that asks.
- Values are not stored: after a session-daemon restart the extension publishes again when its session starts.
- `bus` is absent on a host older than this contract.

#### Files an extension names

A `resource` channel lets an extension serve a file without the page ever naming a path: the extension decides which file an input means and when, and PI WEB serves it the way it serves a workspace file.

```ts
// In the Pi extension: only what it chose to show, by an id it gave out
pi.events.on("deploy:log:request", ({ id, input }) => {
  const path = logs.get(input?.run);
  pi.events.emit("deploy:log:response", path === undefined ? { id, error: "No such run" } : { id, result: { path } });
});

// In the page
const url = bus?.resourceUrl?.("deploy:log", { run: "r1" });              // nothing is asked yet
html`<video src=${url} preload="none" controls></video>`;               // asked when the browser loads it
html`<a href=${bus?.resourceUrl?.("deploy:log", { run: "r1" }, { download: true })}>Download</a>`;
```

- Nothing is asked until the browser loads the URL, and every load asks again, so the file served is the extension's answer of now: a video that seeks asks once per range.
- The file streams with byte ranges and `Last-Modified`; `Cache-Control: private, no-cache`. Put a version in the input when the file changes under one name.
- What may be drawn is PI WEB's rule, by the file's extension, as for a workspace file preview: images, audio, video, PDF and sandboxed HTML inline, under the same Content Security Policy. Any other type answers 415 `{ code: "download-only" }` inline and is served only with `download`.
- The input is JSON of at most 8 KiB, in the URL. Refusals answer with a status a loader can act on: 404 `not-declared` or a missing file, 403 `not-allowed`, 503 `no-runtime`, 504 `timeout`, 422 `extension-error` or not a regular file.
- The URL names its session, so unlike `request` it keeps working once another session is on screen. Through the gateway a remote machine's file streams under the limits of a workspace file preview (512 MiB for audio and video, 10 MiB for other inline types, none for a download).
- `resourceUrl` is absent on a host older than resource channels.

### Writing the draft and sending from a page

A page writes the draft of the session on screen and sends to it as the reader, whether or not the composer is drawn: on a phone the page replaces the chat and the composer is not there, and the session's stored draft is used instead; the reader finds it in the composer on going back.

```ts
const composer = context.composer;
if (composer === undefined) return;
composer.setDraft(transcript);
const sent = await composer.send();
```

- `context.composer` belongs to the machine and session on screen when the context was made. After leaving that visit or disabling the plugin, even after returning, `setDraft`, `insertText` and `send` do nothing and answer `"left"`; `draft()` still reads that session's draft. Use the context each `render` receives.
- `draft()` is the session's draft: the composer's while it shows the session, else the stored one.
- `setDraft(text)` replaces the draft and `insertText(text)` appends to it after a space, as a composer control's `replaceDraft` and `insertText` do. They answer `"written"`, `"left"`, or `"not-stored"` (this browser could not store the draft).
- `send()` sends the session's draft and its attachments and clears them, as the Send button does. `send(text)` sends those words as a message of their own and leaves the draft alone.
- Either goes through this device's outbox like the Send button: at most once, kept sending while the machine cannot be reached, a steer while a turn runs and a follow-up otherwise. Its details show "Sent with <plugin name>" on every device.
- A page's send never runs a command. Words whose first character is `/`, or a `!` shell command, are not sent and answer `"command"`, and the draft is left as it was; run a declared extension command with [`session.runCommand`](#running-a-session-command).
- `send` answers what a composer control's `send()` answers, and `"command"`:

| Answer | Meaning |
|---|---|
| `sent` | The message is written to the outbox and on its way. |
| `empty` | Nothing to send. |
| `left` | Another session is on screen; nothing was sent. |
| `not-stored` | This browser could not store the message, or could not read the draft's attachments it keeps just now; the draft and its attachments stay. |
| `command` | The words would run a command; nothing was sent. |

Later releases may add answers: treat one you do not know as not sent. A file still being attached in the composer, or a send still being written, is waited for first; two sends of the stored draft go one after the other, so a draft goes once.

### Global page context

| Member | Description |
|---|---|
| `machine`, `state`, `host` | As for workspace pages. |
| `terminal.sessions` | The machine's own terminals, in its home folder: `list`, `start`, `close`, `closeAll`, `continue`, `rename`, `attach`, `connect`. |
| `terminal.open({ terminalId? })` | Show the global Terminal page. A [frontend from a plugin](#other-plugins-views) that shows no page for it only chooses the terminal. |
| `terminal.runInNewTerminal({ title, command })` | Start a shell in the home folder, type the command once the shell has drawn its prompt, and show it. The machine's session daemon types it; an older one leaves it to the page. Resolves once the machine has the command, or the page has typed it, not when it finishes. Rejects with what became of a command that was not typed; PI WEB's own frontend has told the reader by then, as follows, and [another frontend](#other-plugins-views) has not. In the notice row: the machine refused the shell (nothing ran), or gave no answer or a server error (the command may have started; the Terminal page opens, while that machine is still on screen, to look before running it again). In a dialog: the page could not type it (the dialog names the machine and shows the command with a copy key; Open Terminal moves to that machine and shows the shell). |
| `terminal.selectedId`, `terminal.autoStart`, `terminal.select(id)` | The terminal selection. |
| `fleet` | [The fleet](#fleet), the same as the activation context's. Optional. |
| `checkForPiWebUpdates()`, `openUpdateCommandSetting()` | **Host-internal, unstable.** Optional. |

### Fleet

`context.fleet` (on the activation context and the global page context) is every configured machine as this page holds it: the machine list, each machine's reachability, each machine's session board (the one the Navigate page lists), and the host's own navigation to a session. Reads are synchronous snapshots, frozen all the way down and shared by every plugin. Each `onDidChange*` method calls its listener with the new snapshot whenever it changes and returns its unsubscribe function; every subscription is dropped with the plugin.

| Member | Description |
|---|---|
| `machines()` | `{ loaded, machines }`. `loaded` is false until the machine list first answers, so an empty list says nothing before that. |
| `onDidChangeMachines(listener)` | The first listener makes the host check every machine's reachability once, as a Machines list coming into view does; nothing checks again on a timer. Subscribe while the page is shown. |
| `sessions(machineId)` | `{ machineId, coverage, sessions, error? }`: one machine's session board. |
| `onDidChangeSessions(machineId, listener)` | While any listener is subscribed, the host keeps that machine's board read, and a board that did not answer whole is read again by itself. |
| `refreshSessions(machineId, signal?)` | Read the board whole now. Resolves when the read settles. Aborting the signal rejects the call with the signal's reason, and the read goes on for the host's other readers. A machine not in the machine list is not read: the call resolves at once. |
| `openSession({ machineId, sessionId })` | Open a session through the host's navigation, moving to its machine first, as a tap in Navigate does. Before the machine list first loads, it waits for it, up to 10 seconds. Resolves to a `FleetOpenResult`. |
| `addMachine()`, `renameMachine(id)`, `removeMachine(id)`, `openMachine(id)`, `refreshMachine(id)` | Machine management through the host's own dialogs: add, rename, remove after the host's confirmation, open a remote machine's own PI WEB in a new tab, and check reachability again without selecting the machine. `refreshMachine(id)` is a reader action: call it when the reader asks, never on a timer. Each returns at once: `"started"`; `"machineUnknown"` (the loaded machine list does not have it); `"machinesUnloaded"` (the machine list has not loaded yet, so nothing is known about the machine; call again once `onDidChangeMachines` reports `loaded`); or `"unsupported"` (no add dialog is installed, or the local machine cannot be removed or opened). |

A machine is `{ id, name, kind, selected, reachability, reason? }`. `reachability` is one of:

| Value | Meaning |
|---|---|
| `checking` | The machine has not answered the host's latest check yet, or nothing shows the machines now (no Machines list on screen and no listener). A state remembered from earlier, in this browser or from an earlier check, is not an answer: the Machines lists may show it meanwhile, the fleet does not report it. |
| `online` | The machine's PI WEB answered and reported no fault. |
| `daemonDown` | The machine's PI WEB answered with a component down or an error; `reason` says which. |
| `offline` | The machine did not answer within 8 seconds, twice in a row, or could not be reached at all. |
| `unknown` | An answer came back that cannot say. This PI WEB no longer reports it: an answer that leaves out its components reads `online`. Older hosts may still send it. |

A session is `{ machineId, sessionId, cwd, title, updatedAt, projectId?, workspaceId?, streaming?, archived?, remembered? }`, identified by the pair `machineId` and `sessionId`. `streaming` is present only when the page has heard whether a turn runs. `remembered: true` marks a row that comes from this browser's memory of the board (kept up to a week) for a listing that did not answer now; it may since have been deleted or moved from another device. `coverage` says how much of the board answered:

| `coverage` | Meaning | `sessions` |
|---|---|---|
| `unloaded` | Nobody asked for this board yet. | empty |
| `loading` | Asked, and no answer yet. A lost read is read again by itself. | empty |
| `partial` | Some listings answered; the rest are read again. | what answered, and the `remembered` rows for the rest |
| `complete` | Every listing answered. | the whole board |
| `failed` | The machine refused (`error` says why), or it is not in the machine list. | empty, or the last rows this page held for the machine |

Only `complete` lets a missing session mean "not there". Never show `unloaded`, `loading`, `partial` or `failed` as an empty machine.

`openSession` answers with the app's own verdict once the open settled:

| Result | Meaning |
|---|---|
| `opened` | The session is on screen, including one the machine located in another folder than its board row said. |
| `machineUnknown` | The loaded machine list does not have the machine (removed, or never listed). Nothing opened. |
| `machinesUnloaded` | The machine list had not loaded within 10 seconds, so nothing was decided. Nothing opened; try again once `onDidChangeMachines` reports `loaded`. |
| `machineUnreachable` | The machine did not answer for the session. Nothing opened. |
| `sessionGone` | The machine says the session does not exist. The app shows that. |
| `refused` | The machine refused to say: it asked to sign in, or it forbade the read. The app shows that. |
| `notListed` | The machine cannot locate sessions (an older PI WEB) and its listing lacks this one. That does not make it gone. |
| `folderMissing` | The session exists, but its folder does not, so the app does not open it. |
| `superseded` | Another navigation took over, including an open already under way. |

The session opened is the one the machine's board lists, or else the one the machine locates by id. A plugin keeps its own pins (in browser storage, or its own server storage) as `{ machineId, sessionId }` pairs and opens them through `openSession`. It never builds a URL for a session.

## Frontends

A plugin can draw the whole page in place of PI WEB's own frontend. Contribute it under `frontends`:

```ts
interface FrontendContribution {
  id: string;
  title: string;
  description?: string;
  mount: (host: FrontendHost) => void | Promise<void>;
}
```

The frontend decides its pages, addresses, history, layout and keys. PI WEB keeps running everything under it: the link to each machine, the delivery of what the reader writes, recovery after a lost connection, and the other plugins. `mount` receives one host to read and act through. The rest comes from the plugin's [activation context](#activation-context): [the fleet](#fleet) for machines, session boards and opening a session, the [session and machine facts](#session-and-machine-facts), `on`, `fetchJson`, `callOperation` and `ui`.

```ts
activate: (context) => ({
  contributions: {
    frontends: [{
      id: "plain",
      title: "Plain",
      mount: (host) => {
        const rows = document.createElement("pre");
        host.container.append(rows);
        const draw = () => {
          const snapshot = host.conversation.current()?.snapshot();
          rows.textContent = snapshot === undefined ? "No conversation" : snapshot.messages.map((row) => row.role).join("\n");
        };
        const stop = host.conversation.onDidChange(draw);
        host.signal.addEventListener("abort", stop);
        draw();
      },
    }],
  },
}),
```

Only a plugin served by the PI WEB the page was loaded from brings a frontend; a remote machine's copy does not. A frontend is trusted code like any plugin.

### Choosing a frontend, and the way back

- The reader chooses under **Frontend** in **Settings → PI WEB Plugins**, in PI WEB's own frontend. The choice is kept in this browser and takes the page at the next load; closing Settings after a choice reloads the page.
- `mount` draws in `host.container` and resolves once the reader can use the page. A throw, a rejection, a chosen frontend that no loaded plugin brings, or no answer within 20 seconds of the page's start reloads the page with PI WEB's own frontend for that one load, which says why. The choice stays, and the next load tries the frontend again.
- `?frontend=default` in the address runs PI WEB's own frontend for as long as the address says so. An explicit change to a plugin frontend in Settings removes that override on close.
- An address that names the page on which this machine approves another machine's access (`?machine-access=`) is drawn by PI WEB's own frontend for that load, whatever is chosen.
- `host.useDefaultFrontend()` reloads the page with PI WEB's own frontend for one load, which tells the reader that the next load is the frontend's again. It is the way to what only PI WEB's own frontend has, Settings among it. `host.useDefaultFrontend({ forget: true })` also clears the choice, and says nothing.
- Turning the frontend's plugin off while it has the page hands the page back the same way.
- Nothing else watches a frontend after it mounted: the reader is the recovery. One that breaks later is left through `?frontend=default` in the address or, where the address cannot be edited (an installed app), by turning its plugin off from another browser, which hands the page back at once or at its next load. Offer `useDefaultFrontend` where the reader can always reach it.

### Frontend host

The host is frozen. Its `apiVersion` is `1`, a version of its own beside the browser API's: version 1 gains members and never changes one. What a call answers with, a part's `type` and a question's `kind` gain values the same way: treat one you do not know as not done, or as something the host draws.

| Member | Description |
|---|---|
| `container` | The element the frontend draws in: empty, as tall as the page, and the frontend's alone. |
| `signal` | Ends when the page is handed back to PI WEB's own frontend. |
| `place` | [Where the page is](#place): one machine, one project and one folder at a time. |
| `conversation` | [The conversation](#conversation) open at that place. |
| `views` | [What the other plugins draw](#other-plugins-views): their pages, rows, code blocks and actions. |
| `notices` | [What PI WEB tells the reader](#notices). |
| `useDefaultFrontend(options?)` | Hand the page back; see above. |

Every `onDid…` member takes a listener and returns the function that removes it.

### Place

`host.place` is the one place the page is at. Every machine and its sessions are read from [the fleet](#fleet); `fleet.openSession` moves the place to the session's machine, project and folder by itself.

| Member | Description |
|---|---|
| `read()` | `{ machineId, projects, projectId, workspaces, workspaceId }`, frozen, and the same object until something in it changes. `projects` is the machine's projects as `{ id, name, path }`; `workspaces` is the chosen project's folders. A listing that has not answered is `undefined`, never an empty list. |
| `onDidChange(listener)` | Called with the new snapshot. |
| `openMachine(machineId)` | Move to a machine of the machine list; its projects are read. |
| `openProject(projectId)` | Move to a project of `projects`, and to the folder of it the reader used last. The project already open stays as it is, with its folder. |
| `openWorkspace(workspaceId)` | Move to a folder of `workspaces`. |

A move to where the place already is changes nothing and resolves to `true`. Any other move leaves the conversation that was open and opens none, and resolves to `false` when its target is not in the listing in hand or another move took over.

### Conversation

`host.conversation` is the conversation open at the place.

| Member | Description |
|---|---|
| `current()` | The visit to the conversation on screen, or `undefined` while none is open. Read it again after every change. |
| `onDidChange(listener)` | Called after another conversation came on screen, the one on screen was left, or anything its snapshot reports changed. |
| `start()` | Start a new conversation in the folder of the place and open it: `"started"`, `"noFolder"` when the place has no folder, `"folderMissing"` when the folder is gone from the machine's disk. |
| `close()` | Leave the conversation on screen without opening another. |
| `onDidReceiveWords(listener)` | Words for the place the reader writes in; see below. |

A visit lasts from the moment a conversation came on screen until the reader left it. Coming back to the same conversation is another visit, with another object. After a visit ended its `snapshot()` is `undefined` and its calls do nothing, so work that outlasts the visit cannot act on the conversation that replaced it.

| Visit member | Description |
|---|---|
| `snapshot()` | The conversation as the page holds it now. |
| `send({ text, behavior? })` | Write a message as the reader. Resolves to `{ kind: "written", clientMessageId }` once this browser stored it; delivery follows by itself, across a reload too. `"empty"`, `"left"` (the visit had ended) and `"notStored"` (this browser could not store it, so nothing will be sent) write nothing. While a turn runs, `behavior: "steer"` (the default) reaches the agent between its steps and `"followUp"` waits for the turn to end; with no turn running `behavior` says nothing, and the message starts a turn or waits for a compaction that is running. A line that starts with `/` or `!` is a command, as in PI WEB's own composer. One of the commands a page answers itself (`/model`, `/scoped-models`, `/thinking`, `/login`, `/logout`, `/settings`, `/hotkeys`, `/resume`, `/copy`) is not sent: the call resolves to `{ kind: "pageCommand", command, argument }` (`command` is the name without its slash, `argument` what followed it), for the frontend to answer with its own interface or with `host.useDefaultFrontend()`. Later releases may add kinds: treat one you do not know as not written. |
| `takeBack(clientMessageId)` | Take back a message this browser wrote that the agent has not taken yet. `"withdrawnHere"`: the machine had not confirmed it; its words come back at once and the machine is told to drop it. `"sentToMachine"`: the machine holds it and was asked; its row reads `takingBack` until the machine answers, and the words come back then. A message the agent took first stays in the transcript. `"notWritten"`: this browser could not store the request. `"left"`: the visit had ended. |
| `stop()` | Stop the running turn. Messages still queued come back as words. |
| `earlier()`, `newer()`, `newest()` | Read the rows before the window in hand, after it, or the newest. |
| `answerDialog(dialogId, answer)`, `cancelDialog(dialogId)` | Answer a question the frontend drew itself, or close one unanswered. [`views.drawDialog`](#other-plugins-views) draws a question and takes the reader's answer. |
| `draft` | The session's draft as this browser keeps it; see below. |

The snapshot is frozen and replaced by a new object on every change. A row that did not change is the same object as before, so a frontend may key its drawing by it. Members this page does not name may be present on the snapshot, a row or a part, and may change; do not read them.

| Snapshot member | Description |
|---|---|
| `machineId`, `sessionId`, `cwd`, `projectId`, `workspaceId` | Which conversation it is. |
| `pending` | A new conversation the machine has not created yet. `sessionId` is this page's own until it has; what the reader writes meanwhile waits and is sent then, in the same visit. |
| `archived` | An archived conversation takes no message. |
| `opening` | The transcript is being read for the first time: `messages` says nothing yet. |
| `transcriptFailed` | Why the transcript could not be read. `messages` says nothing then: an empty list is not an empty conversation. |
| `messages` | The rows in hand, oldest first. |
| `start`, `end`, `total` | The window in hand, counted in the machine's entries, not in rows. Earlier ones exist while `start > 0`, newer ones while `end < total`. |
| `status` | `{ isStreaming, isCompacting }`, or `undefined` until it has been read, which is not "idle". `statusReadFailed` says why when it could not be read. |
| `pendingDialogs` | The questions its extensions wait on: `{ dialogId, kind, title, message?, options?, placeholder?, prefill? }`. [`views.drawDialog`](#other-plugins-views) draws any of them. A frontend that draws one itself answers `confirm` with `true` or `false`, `select` with one of `options`, and `input` and `editor` with a string. A `custom` one is a screen the extension draws or [a card it declared](pi-extensions.md#interactive-cards), which only the host draws. |

A row is `{ role, parts, meta? }`. `meta.delivery` is present on a message this browser wrote: `{ clientMessageId, state, kind? }`, where `sending` and `takingBack` are this device's until the machine answers and `received`, `queued` and `delivered` are the machine's. A part is one of:

| `type` | Members |
|---|---|
| `text`, `thinking` | `text` |
| `toolExecution` | `toolName`, `summary`, `status` (`pending`, `running`, `success`, `error`), `args?`, `resultText?`, `details?`, `toolCallId?` |
| `custom` | An extension's custom message or entry: `tag`, `kind` (`message` or `entry`), `payload`, `text?`, `drawn?` (the lines the extension's own pi renderer draws) |
| `image`, `skillInvocation`, `skillRead`, `toolCall`, `toolResult`, `extensionNotice`, `empty` | Not described by this version. |

The list of part types may grow. For a type the frontend does not know, draw the part's `text` when it has one, and nothing otherwise.

Words reach the place the reader writes in through `onDidReceiveWords`, as `{ machineId, sessionId, reason, text }`:

| `reason` | Meaning |
|---|---|
| `returned` | The reader's own words came back: a message taken back or refused, or a queue that Stop returned. They belong where they can be edited and sent again. |
| `insert` | A card or an extension offers text at the cursor. |
| `replace` | An extension sets the whole text. |

`machineId` and `sessionId` name the conversation the words belong to, which need not be the one on screen any more. While nobody listens, returned words are kept in their session's draft; offered text is written there too for a frontend that follows the draft of the conversation on screen (a browser that cannot store it loses that text and says so in a [notice](#notices)), and is otherwise dropped, with no card offered `insertIntoComposer`. Returned words that carry attachments go to the saved draft whoever listens: this version carries no attachments.

A visit's `draft` is the draft PI WEB keeps for the session in this browser, across reloads. Pages and plugins write the reader's words there ([a page's composer](#writing-the-draft-and-sending-from-a-page): a dictation, a draft a plugin proposes), a page's Send sends and clears it, and the reader's own words go there when they come back with nobody listening. A frontend that shows it in the field the reader writes in, and writes what the reader types to it, has one draft with every plugin.

| Draft member | Description |
|---|---|
| `read()` | The draft now; empty when there is none, and once the visit is over. |
| `write(text)` | Replace the draft: `"written"`, `"left"` (the visit is over and nothing was written) or `"notStored"` (this browser could not keep it). |
| `onDidChange(listener)` | Called after another hand than this `write` changed the draft, and possibly with the draft unchanged: read it again. Returns the unsubscribe function. |

`send` on the visit leaves the draft alone: write the empty draft once the reader's words were written. The draft here is its text: files that came back with the reader's words are held beside it while this page lives and leave with a page's Send, and this version does not show them.

### Other plugins' views

`host.views` places what the frontend does not draw itself: the other plugins' pages, rows, code blocks and actions, and the questions of the session's extensions. The host draws into the elements the frontend names and keeps the drawing current; the frontend never handles a plugin's template. Give the host an element of its own for each drawing.

| Member | Description |
|---|---|
| `pages()` | The pages offered where the page is, the folder's first: `{ id, title, scope, badge? }`, with `scope` `"workspace"` or `"global"`. |
| `showPage(pageId, element)` | Draw a page in `element`, replacing what it holds, until the returned function is called. One page is on screen at a time: a call ends the page shown before, whatever becomes of the call. A page that is not there for the place (a folder's page with no folder, another machine's page) is not drawn, and one on screen is ended when the place leaves it; `shownPage()` tells. A global page of the machine is drawn even while it keeps itself out of `pages()`: a plugin may ask for it through `onDidRequestPage`. The page comes with the styles it has on PI WEB's own frontend, and its plugin hears [`page-shown` and `page-hidden`](#whether-the-page-is-shown) while the tab is visible, `element` is in view and no plugin dialog covers it; an overlay the frontend draws itself is not known to the host. A page cannot take the whole canvas: its `host.workspacePanelFullscreenAvailable?.()` answers `false`. |
| `shownPage()` | The id of the page the host draws now, or `undefined`: none was shown, it is not there for the place, it was ended, the place left it, or its element is out of the document. |
| `onDidRequestPage(listener)` | A plugin asked for a page to be on screen: a terminal it opened, an action that shows its page. While nobody listens nothing is shown. |
| `drawPart(element, part)` | Draw a `custom` or `toolExecution` part of the current snapshot as the [message](#message-renderers) or [tool renderer](#tool-renderers) chosen for it draws it. Answers `"drawn"`; `"none"` when no plugin draws it now (none claims it, several do and the reader has not chosen, or the plugin leaves this one to the frontend); `"failed"` when the plugin chosen for it threw. For anything but `"drawn"` the host leaves nothing of its own in `element`, and the frontend draws the part itself. Call it again whenever `onDidChange` or the conversation reports a change. The host draws the plugin's content only; the card around it is the frontend's. |
| `drawDialog(element, dialogId)` | Draw a question of the snapshot's `pendingDialogs` as PI WEB's own frontend draws it, and take the reader's answer: every kind, a `custom` screen or card included. Answers `"drawn"`, or `"none"` when the conversation on screen has no such question open, which also clears a drawing of it left in `element`. Draw the snapshot's questions again whenever the conversation reports a change, each in an element of its own, and drop the element of one that closed. With several open, a tap aimed at one must not land on the next: keep a closed one's room while a finger is down, as PI WEB's own frontend does. |
| `drawCode(language, source)` | The node the [code-fence renderer](#code-fence-renderers) chosen for a language draws, as a promise, or `undefined` when none is. A rejection leaves the plain code standing. |
| `actions()` | The [actions](#actions) plugins offer where the page is: `{ id, title, description?, group?, shortcut?, enabled, disabledReason? }`. `shortcut` is the key the plugin suggests; the frontend decides whether to bind it. |
| `runAction(actionId)` | Run an action of `actions()`. One that is not there or not enabled does nothing; one that throws is said on the [notices](#notices). |
| `onDidChange(listener)` | What `pages()` or `actions()` answer may have changed, or a part may draw differently: read and draw again. |

Plugin dialogs (`ui.showDialog`, `ui.confirm`) are drawn by the host over the page, on the surface PI WEB's own frontend uses. Which plugin draws a row, a tool or a code language that several claim is the reader's [display choice](plugins.md#when-two-plugins-draw-the-same-thing), made in PI WEB's own frontend.

A page, a row and an action are handed the same contexts as on PI WEB's own frontend, with these differences:

- An action's context members that name a surface of PI WEB's own frontend do nothing: `openActionPalette`, `focusPrompt`, `openThemePicker`, `configureAuth`, `logoutAuth`, `archiveSession`, and `selectMainView` with `"chat"` or `"navigation"`.
- `selectMainView(pageId)`, `selectWorkspaceTool`, `openTerminal` and a page's `terminal.open` ask the frontend for the page through `onDidRequestPage`; with nobody listening a terminal is only chosen.
- `terminal.runInNewTerminal` rejects with what became of a command that was not typed, and tells the reader nothing itself.
- A page's `composer` works on the session's saved draft: the visit's [`draft`](#conversation), which a frontend shows only if it follows it. A page's `prompt` reads that draft; text it inserts goes where a card's offered text goes (to the frontend when it listens for words, else into the draft it follows, else nowhere), and it reports no selection.
- `fleet.renameMachine` and `fleet.removeMachine` answer `unsupported`: they are dialogs of PI WEB's own frontend. `fleet.addMachine` opens the add-machine dialog of the plugin that brings one, and `openMachine` and `refreshMachine` work as everywhere.
- `actions()` holds what plugins contribute. PI WEB's own commands (its palette, pickers and Settings, its session and folder commands) belong to its own frontend and are not among them.
- A folder's Terminal page does not start a shell by itself: its `terminal.autoStart` is `false`.

### Notices

`host.notices` is what PI WEB has to tell the reader: a read that failed, a refusal, something it could not keep. There is one notice at a time, about the page, the machine on screen or the conversation on screen.

| Member | Description |
|---|---|
| `read()` | `{ text, tone }` with `tone` `"error"` or `"info"`, or `undefined`. |
| `onDidChange(listener)` | Called with the notice to show now, or `undefined`. |
| `dismiss()` | The reader has seen it. |

### What this version does not hand a frontend

Version 1 hands a frontend the place, the transcript and its delivery, the session's draft, the questions a session asks, and other plugins' pages, renderers, actions and dialogs. What follows stays with PI WEB's own frontend, and `host.useDefaultFrontend()` takes the reader there: a reload, which keeps the draft as text.

- **In the conversation:** attachments and images; the model and the thinking level; what a session command answers, and the pickers `/tree` and `/fork` open; the commands a page answers itself, which `send` resolves to `pageCommand`; completion of commands and of `@` files; tokens, cost and context use; the status lines, working message, tab title and shortcuts an extension sets; sending an earlier message again.
- **Around it:** the session lists as PI WEB draws them, with unread marks, pins and interrupted runs (`fleet.sessions` lists a machine's sessions without them, and a session read under a frontend from a plugin is not marked read); renaming a session other than with `/name`, archiving or deleting it; renaming or closing a project and removing a folder; quick open; PI WEB's own commands; PI WEB's address format.
- **Of PI WEB itself:** Settings (which plugins are on, the choice of frontend, the display choices, sign-in to a provider, keyboard shortcuts), the notice that a newer PI WEB is waiting, and the page that approves another machine's access, which PI WEB's own frontend draws under any choice.
- **From other plugins:** composer controls, settings sections, list labels, list actions and list sections, the choice of theme, activity notes and message actions. Each plugin is told so ([`presents`](#kinds-the-page-does-not-present)) and may offer its function on a page of its own.

The host paints the `--pi-*` design tokens of the reader's theme on the page ([the look of the page](#the-look-of-the-page)), for the pages it draws and for a frontend that styles itself with them. A frontend that needs one of the above today can call PI WEB's JSON endpoints through `fetchJson`. They are not a stable contract, and what the page already holds (its lists and statuses) does not follow a change made that way.

## Host UI

`context.ui` (optional) gives a plugin the host's own pieces, so its surfaces match the built-in ones.

| Member | Description |
|---|---|
| `confirm({ title, message, confirmLabel, tone? })` | Ask on the host's dialog. Resolves `true` only for the confirming key; Cancel, Escape, the backdrop, the back gesture and your plugin being turned off resolve `false`. It waits its turn like `showDialog`. Name the thing in `title`, the consequence in `message`, and use `tone: "danger"` for what cannot be undone. Optional. |
| `showDialog({ label, content, presentation?, onClose? })` | Present your own dialog over the app's modal layer; returns `{ close() }`. While another plugin's dialog is open, yours waits its turn, first asked first shown; a dialog you open from your own open dialog stacks on it. `onClose` runs once however the dialog ends, including when your plugin is turned off before a waiting dialog was shown. Ask through the `ui` of the current activation: a dialog asked through an earlier activation's `ui` is still shown, but ends only when the reader closes it. `presentation` is `"overlay"` (default), `"alert"` (the compact card, at most 480px wide) or `"fullscreen"` (edge to edge; the content must draw its own close control). |
| `registerModal({ element, … })` | Register a modal you render yourself with the app's focus and stacking. |
| `renderList(model)` | Draw a status list the way every status page draws it. See [Drawing a status list](#drawing-a-status-list). Optional. |
| `renderButton(button)`, `renderOutput(view)`, `renderMessageField(field)`, `renderExpandableRow(row)`, `renderToggle(toggle)` | The host's button, output view, one-line message field, row that opens and labelled checkbox, each usable on its own. See [Building a row](#building-a-row). Optional. |
| `readFailure(error, attempt)` | What a failed read means. See [When a read fails](#when-a-read-fails). Optional. |
| `copyText(text)` | Copy with the host's clipboard fallbacks; resolves whether it worked. |
| `describeError(error)` | The host's words for an error. |
| `renderMarkdownHtml(markdown)` | Sanitized HTML, as the transcript renders it; style it with `textStyles`. |
| `surfaceStyles`, `listStyles`, `workspacePanelStyles`, `textStyles`, `actionMenuStyles?` | The host's CSS for interactive surfaces, lists, panel bodies (toolbar, viewer, empty states), formatted text and the ⋯ menu. Adopt them per element instance in `createRenderRoot`. |
| `adoptSheets?(root, groups)` | Adopt CSS groups into a shadow root through the host's mechanism. |
| `renderDisclosureIcon?(collapsed)`, `renderCloseIcon?()`, `placeActionMenu?(trigger)` | The host's disclosure chevron, close mark, and ⋯ menu placement. |
| `breakpoints` | Media queries: `coarseOrMobile`, `mobileNavigation`, `desktopSideBySide`, `shortViewport`. |
| `query.read(namespace, key)`, `query.write(namespace, key, value, { replace? })` | Namespaced query-string state kept with the app's route; use it for deep links. |

### Drawing a status list

A page that lists things (runs, services, records) hands its rows to `ui.renderList(model)` and puts the returned template in its render.

```ts
render: (context) => ui?.renderList === undefined
  ? html`<p>This page needs a newer PI WEB.</p>`
  : ui.renderList({
      read: "ready",
      words: { empty: "No runs yet.", reading: "Reading runs…", failed: "Could not read the runs.", stale: "Could not refresh - showing the last read." },
      groups: [{
        id: "running",
        heading: "Running",
        rows: [{ id: "a1", title: "pnpm test", status: { label: "running", tone: "good" }, detail: "started 12:41 · 1m 52s" }],
        actions: [{ id: "stop", label: "Stop all", run: () => { stopAll(); } }],
      }],
      notes: ["3 older runs not shown"],
    }),
```

- `read` is `"reading"`, `"ready"` or `"failed"`. A list with no rows draws one centred box with the matching words, so "not read yet", "none" and "could not read" never look alike. Rows from an earlier read stay on a failed read, under the `stale` line.
- A status `tone` is `"good"`, `"attention"`, `"problem"` or `"neutral"`. Use `value` instead of `status` for a plain fact such as a version.
- Groups with neither rows nor actions are left out. Titles wrap to two lines.
- An action takes the [button](#building-a-row) fields: `tone: "danger"` and `busy`. A group's `headingAction` is one button at the right of its heading line; when the line is too narrow for both, the button moves under the heading.
- A row with `expansion: { expanded, onToggle, body }` opens; it is drawn by the element `renderExpandableRow` uses, so a list row and a standalone row are one anatomy.
- The list scrolls as the whole page and draws no scrollbar, like every PI WEB page. Return it as the page's content, not inside a box of its own.
- A row may end in its own control: `action` is one button (the [button](#building-a-row) fields) for what acts on that row alone, which a screen reader names by its label followed by the row's title, and `toggle: { checked, onChange, disabled?, busy? }` is a checkbox whose label is the whole row, with the title as its name and the detail as its description. The control takes the row's right end, so the row's `status` or `value` moves to the start of its detail line. A row that opens draws neither, and a row with both draws the checkbox.

- A row may instead choose one of a few options: `choice: { options: [{ id, label, disabled? }], selected, busy?, onSelect }` draws the options at the row's right end as joined buttons, the selected one in the accent colour, over native radio inputs named by the row's title, so arrow keys move the choice. Say why an option is `disabled` in the row's detail. `busy: true` holds every option while a choice is saved. A host older than `choice` draws the row's `value` instead, so set `value` to the selected option's label. A row draws its controls in this order: opens, `toggle`, `choice`, `action`.

```ts
rows: [
  { id: "web", title: "deploy web", status: { label: "2 commits behind", tone: "attention" }, detail: "main", action: { label: "Deploy", run: () => { deploy("web"); } } },
  { id: "notify", title: "Notify when a deploy ends", detail: "On this machine", toggle: { checked: notify, onChange: (checked) => { setNotify(checked); } } },
],
```

### Building a row

Five components, each usable without the others: inside or outside `renderList`, on a workspace page, a global page, a settings section or a dialog. Each returns a template that draws a host element carrying its own styles; the element's tag name is the host's and may change, so call the function, never write the tag.

| Function | Draws |
|---|---|
| `renderButton({ label, run, primary?, disabled?, tone?, busy? })` | A button the way the host's lists draw theirs. `tone: "danger"` draws danger ink, for what stops or removes something. `busy: true` puts a spinner before the label, disables the button and sets `aria-busy`; the width does not change. At least 36px tall on every pointer (taller when the label wraps); on a coarse pointer its touch target reaches 44px without growing the drawn box, overhanging 4px above and below, so give wrapped rows of buttons a gap of at least 8px. |
| `renderOutput({ label, read, text, words, cutAbove?, size? })` | Monospace text with its own scroll, held at the bottom as the text grows until the reader scrolls up; scrolling back to the bottom holds it again. `read` and `words` work as in a list: no text draws the box with the state's words, and a failed refresh keeps the text under the `stale` line. `text` is drawn as text, never HTML, with terminal escape sequences removed. `cutAbove` is one muted line above the text when you cut it ("Showing the last 8 KiB"). `size: "tail"` (default) is at most 12 lines tall; `"fill"` takes its container's height, for a fullscreen dialog. `label` names the scroll region. The view does not announce changes to a screen reader. |
| `renderMessageField({ label, placeholder, sendLabel?, disabled?, send })` | One line of text and the composer's send key at its far right. Enter sends unless an input method is composing. `send(text)` gets the trimmed text: resolve `true` to clear the field, `false` to keep the words; a rejection keeps them. The key does nothing while the text is empty or a send is in flight; the field stays editable meanwhile. The field never says why words were kept: say it yourself. The draft lives in the element, so it is lost when the element goes away (a row closed, a page left). The field and its key are 36px tall, the height of a button beside them; on a coarse pointer the touch targets of both reach 44px, overhanging 4px above and below. |
| `renderToggle({ label, description?, checked, onChange, disabled?, busy? })` | A checkbox and its label, the way Settings draws its checkboxes. The label and the description under it are the target. `checked` is yours: after a click the checkbox shows the reader's choice until you draw again, and then shows `checked`. In `onChange(checked)`, draw the choice with `busy: true` while you save it, then the saved state, or the old one with a word when saving failed. `busy: true` disables the checkbox, dims it under the host's spinner and sets `aria-busy`. At least 36px tall, reaching 44px on a coarse pointer. |
| `renderExpandableRow({ title, status?, value?, detail?, expanded, onToggle, body })` | A row that opens. The whole header is one disclosure button with the chevron at its right edge, at least 44px tall. `expanded` is yours: keep which rows are open by your own scope (machine, session, row), so an open row never shows under another session. `body()` is called only while the row is open. |

What a row's body draws lands inside the host's element, so raw markup there gets only the host's base text style. For your own arrangement (a button on the right, two lines), put one custom element of your own in the body and lay the host components out inside its shadow root.

```ts
const row = ui.renderExpandableRow({
  title: "deploy web",
  status: { label: "running", tone: "good" },
  expanded: open.has(key),
  onToggle: () => { toggle(key); host.requestRender(); },
  body: () => html`<deploy-detail .ui=${ui} .deploy=${deploy}></deploy-detail>`,
});
```

All four functions and the list's `expansion`, `headingAction`, `tone` and `busy` arrive in the same release: a host with `ui.renderOutput` draws the list fields too. An older host has none of them and draws list rows flat; say so in a sentence there rather than drawing nothing.

`renderToggle` and the list row's `action` and `toggle` arrive in a later release, together: a host with `ui.renderToggle` draws the row controls. An older host leaves them out, so offer the same actions another way there, such as the group's `actions` or its `headingAction`.

### When a read fails

Pass the error and the number of misses in a row (from 0) to `ui.readFailure(error, attempt)`:

- `{ kind: "retry", delayMs, reason? }`: no answer, or a server error. Keep what is known for the same key, read again after `delayMs` (1, 2, 4, 8 s, then every 15 s) and sooner when the page comes back into view, and say at most "Reconnecting…".
- `{ kind: "final", words }`: a refusal the server stated, such as signed out or gone. Stop retrying and show `words`.

An action the reader started (start, close, rename) is not a read: when it gets no answer, read the state again to learn whether it happened before repeating anything that is not safe to repeat.

## Workspace helpers

### Files

`files` is bound to the callback's machine and workspace and works the same for local and remote machines. Paths are workspace-relative; the host refuses paths that leave the workspace.

| Method | Description |
|---|---|
| `readFile(path)` | `{ path, content, truncated, binary, size, modifiedAt, encoding, language?, mediaType?, mimeType? }`. |
| `listFiles(path)` | `{ path, entries, scannedAt, truncated }`; each entry is `{ name, path, type: "file" \| "directory" \| "symlink", size?, modifiedAt? }`. `""` is the workspace root. When `truncated`, the listing is partial. |
| `writeFile(path, content, { createDirs = true, overwrite = true })` | Write a string or `Uint8Array`; `{ path, size, modifiedAt, created }`. |
| `deleteFile(path)` | Idempotent: `{ path, existed }`. Deletes a symlink itself, never its target; refuses a directory. |
| `moveFile(from, to, { createDirs = true, overwrite = false })` | Rename or move within the workspace; refuses an existing target unless `overwrite`. |
| `uploadFiles(files, { destinationFolder?, createDirs?, overwrite?, onProgress? })` | Upload `File`s one after another, each to `<destinationFolder>/<file.name>`; returns `{ promise, cancel() }`. `onProgress` reports per-file and batch progress. |
| `previewUrl(path, { modifiedAt?, download? })` | A browser-ready URL to stream or download a file. Never build one yourself. |
| `limits` | `{ inlinePreviewBytes, mediaPreviewBytes }`: files above the inline limit go through `previewUrl`; audio and video play up to the media limit. |
| `stagedFile(path, { version, stages })` | A file's preview stages, loaded by the host in order; see [Preview stages](#preview-stages). |
| `uploadFolder` | The workspace's configured default upload folder. |

After a write, delete, move or upload, the Files page updates by itself. A rejected call carries a refusal code when the path is missing or not a directory; `workspaceFileRefusalOf(error)` returns `"path-missing"`, `"path-not-a-directory"` or `undefined`, so an optional directory can be told apart from a failure:

```ts
import { workspaceFileRefusalOf } from "@gang-of-beads/pi-web/plugin-api";

async function listOptional(files, path) {
  try {
    return { read: "ready", entries: (await files.listFiles(path)).entries };
  } catch (error) {
    if (workspaceFileRefusalOf(error) === "path-missing") return { read: "ready", entries: [] };
    return { read: "failed", error };
  }
}
```

Workspace files can hold secrets (such as `.env`); a browser half that reads them exposes them to the page.

#### Preview stages

`stagedFile` shows a file in stages, so a slow link shows something at once. `version` is `{ size, modifiedAt }` from the listing, and `stages` lists `{ name, kind }` in order: `info` (the file's `width`, `height`, `durationS` and its blurred look), `image` (a small image the route makes, such as `thumbnail-512` or `poster-512`), `original-image` (the photo itself) or `original-stream` (audio or video, played as it streams). Call `observe(element)`: the host loads the stages once the element is on screen, never one before those above it, stops when it leaves and goes on when it returns. Facts, small images and a photo's original load by themselves; audio and video wait for `advance()`. A stage the machine cannot make or show is skipped with its reason, so the file itself still loads. When the machine does not answer, the host asks again by itself after 1, 2, 4 and 8 seconds, then every 15, and keeps what is shown. `cancel()` stops for good and releases the images.

Draw from `state` and `subscribe(listener)`: `status` (`idle`, `loading`, `retrying`, `shown` or `unavailable`), `shown` (the latest stage, with `url` for an image), `info`, `placeholder` (a data URL of the blurred look), `next` (the stage loading or waiting, with its size, how much of it has arrived and how long the rest would take: from its own transfer once enough has arrived, before that from the speed this page measured, and before anything was measured from the browser's estimate of the link) and `reason` (why a stage could not be made or shown, or, while `retrying`, why the machine did not answer). `unavailable` means nothing could be shown; `advance()` while `retrying` asks again at once. The workspaces plugin's stages are `info`, `thumbnail-512` for photos and `poster-512` for videos.

### Terminals

`terminal.sessions.attach?.(id, { ready, message, closed }, size)` returns one reader. `message` receives a JSON frame as text. Call `input(text)` or `resize({ cols, rows })` while connected; false means the frame was not sent. `detach()` disconnects this reader without closing the shell. Older hosts only have `connect`, which returns a WebSocket. A workspace visit ends on leaving its folder, while a machine terminal follows the machine across folder changes. Both detach on plugin disposal. After the visit ends, `attach` and `connect` throw `AbortError` synchronously. Other new operations reject, including `runInNewTerminal` while it is still checking the machine before dispatch.

`terminal` on a workspace page runs in the current workspace on the page's machine.

| Member | Description |
|---|---|
| `runCommand({ title, command, metadata?, open? })` | Start a command run in a terminal of the workspace; resolves with `{ run, completed }`, where `completed` resolves when the run ends. `open: true` shows it if the reader has not moved on. Leaving the workspace does not stop the command. `completed` rejects if its record becomes unavailable or the plugin stops observing it; that does not mean the command failed. |
| `open({ terminalId? })` | Show the Terminal page. A [frontend from a plugin](#other-plugins-views) that shows no page for it only chooses the terminal. |
| `sessions` | The workspace's terminals: `list`, `start`, `close`, `closeAll`, `continue`, `rename`, `attach`, `connect`, `listCommandRuns`, `cancelCommandRun`. |
| `activeCount`, `selectedId`, `autoStart`, `select(id)` | The terminal state of the workspace. |

Commands are shell source, typed into a terminal as written.

### Paired workspace backend

`backend.request(operation, input)` calls `request()` of the [workspace provider](#workspace-provider-contract) that owns the callback's workspace, when that provider is this plugin's own active server half.

```js
if (context.backend === undefined) return html`<p>The workspace backend is not available.</p>`;
const summary = await context.backend.request("summary", { includeIgnored: false });
```

The host binds the call to the plugin's id and active backend revision and to the callback's machine, project and workspace, resolves the workspace's owner again, and dispatches only when the same active plugin still owns it. Operation ids match `^[a-z][a-z0-9.-]*$` and are at most 128 characters. Inputs and results are JSON only. A missing or inactive backend, a stale revision or workspace, a change of owner, an unsupported operation, invalid JSON, a failure or a timeout rejects the promise with an attributed error.

## Server entry

```ts
import type { PiWebServerPlugin } from "@gang-of-beads/pi-web/server-plugin-api";

const plugin: PiWebServerPlugin = {
  apiVersion: 1,
  name: "Example",
  activate: (context) => ({
    operations: {
      "items.list": async (input, { signal }) => ({ items: await readItems(context.storage, signal) }),
    },
    stop: async () => { /* release what start or activate acquired */ },
  }),
};

export default plugin;
```

The default export has `apiVersion: 1`, a non-empty `name` and `activate(context)`, which may be async. Server entries run in the session daemon. They also run in the web server when the entry declares `runs: "web"` or `"both"` (host-internal); today the session daemon activates such an entry too, so its callbacks run once per process.

### Server activation context

| Member | Description |
|---|---|
| `apiVersion` | `1`. |
| `pluginId` | The plugin id. |
| `packageRoot` | The package's canonical directory. |
| `settings` | A JSON copy of `plugins.<id>.settings` taken at activation (`{}` when none). |
| `serverSettings` | A JSON copy of this plugin's private `plugins.<id>.serverSettings` taken at activation (`{}` when none); `undefined` on an older PI WEB that does not supply private settings. See [Plugin settings](#plugin-settings). |
| `logger` | `debug`, `info`, `warn`, `error(message, details?)`, attributed to the plugin in `pi-web logs`. |
| `storage` | [Plugin storage](#storage). |
| `execFile(request)` | [Bounded command execution](#execfile). |
| `ports` | [Host ports](#host-ports). Optional. |
| `events` | [Server facts](#server-facts): `on(kind, listener)`. Undefined on a host that cannot deliver facts. |
| `signal` | The signal of this `activate` call: aborted when activation times out or settles. It is not a plugin-lifetime signal. |

### Storage

`storage` keeps JSON documents in the plugin's own directory, `$PI_WEB_DATA_DIR/plugin-storage/<plugin-id>/`.

| Member | Description |
|---|---|
| `read(key)` | The document, or `undefined` for a key never written or a document that cannot be parsed. `undefined` means "nothing stored", not "empty". |
| `write(key, value)` | Write through a temporary file, so a crash never leaves half a document. |
| `remove(key)` | Remove the document. |
| `directory` | The directory path. |

Keys match `^[a-z0-9][a-z0-9._-]*$` (case-insensitive); other keys are refused.

### execFile

`execFile({ file, args?, cwd?, env?, unsetEnv?, timeoutMs?, signal })` runs a program with an argument list, without a shell, and resolves with `{ exitCode, signal, stdout, stderr, stdoutTruncated, stderrTruncated }`. The host caps the timeout at 30 seconds and each output stream at 2 MiB. Pass the signal of the callback you are in.

### Host ports

Ports are optional services a host hands its plugins. A host that cannot supply one leaves it undefined; a plugin that needs it reports an unhealthy `health()` instead of failing.

| Port | Supplied by | Description |
|---|---|---|
| `sessionTranscripts` | session daemon | Read-only access to this machine's session transcripts: `listSessions(cwd)` and `readMessages({ id, cwd }, { before?, limit? })` (100 messages by default, at most 500). `readMessages` answers `undefined` when the file is gone or unreadable. While the daemon's session service starts, every method throws an `Error` whose message is `SESSION_TRANSCRIPTS_NOT_READY`: retry later, never read it as "no sessions". |
| `models` | session daemon, for a plugin the owner granted models | Calls, with optional tool calls, to the models named in `plugins.<id>.models`, through this machine's model registry and logins; see [Models](#models). |
| `workspaceCatalog`, `piWebConfig` | web server | **Host-internal, unstable.** Resolve a workspace to its paths; read a project's path-access config. |
| `machinesStorePath`, `localRuntime`, `machineRegistry` | web server (`machineRegistry`: none today) | **Host-internal, unstable.** For the bundled Machines plugin. |

### Models

`ports.models` lets a server half call a model, for example to summarise a reply, draft a commit message or name a session, without ever seeing a key. The owner names the models a plugin may call in the global config, by exact `provider/model-id`:

```json
{ "plugins": { "example": { "models": ["example-provider/small-fast-model"] } } }
```

A plugin without that list, a plugin running in the web server, and a host older than the port get no `models` port. Say so on the plugin's own surface ("Needs plugins.example.models"). A changed list takes effect at the next session-daemon start, and the card says **Restart required** until then.

```ts
interface PluginModelPort {
  list(): Promise<readonly { model: string; name: string | undefined; reasoning: boolean | undefined; state: "ready" | "no-auth" | "unknown-model" | "not-ready" }[]>;
  complete(request: {
    model: string;
    system?: string;
    messages: readonly { role: "user" | "assistant"; text: string }[];
    reasoning?: "off" | "minimal" | "low" | "medium" | "high";
    maxTokens?: number;
    tools?: readonly { name: string; description: string; parameters: Record<string, unknown> }[];
  }, signal: AbortSignal): Promise<PluginModelReply>;
}

type PluginModelReply =
  | {
    kind: "answered";
    text: string;
    stopReason: "stop" | "length" | "toolUse";
    usage: { input: number; output: number; reasoning?: number; costUsd?: number };
    toolCalls?: readonly { name: string; arguments: unknown }[];
    droppedToolCalls?: readonly { name: string; reason: "not-offered" | "unreadable-arguments" }[];
  }
  | { kind: "refused"; reason: "not-granted" | "unknown-model" | "no-auth" | "not-ready" | "busy" | "tools-out-of-bounds" }
  | { kind: "failed"; message: string };
```

- `list()` answers every granted model with whether this machine can call it now: `ready`, `no-auth` (its provider has no login or key here), `unknown-model` (this machine's registry does not know it) or `not-ready` (the session daemon is still starting).
- `complete` never rejects. `refused` means nothing was sent: the model is not in the grant (`not-granted`), not callable now (`unknown-model`, `no-auth`, `not-ready`), the plugin already has two calls in flight (`busy`), or `tools` is outside the bounds in [Tool calls](#tool-calls) (`tools-out-of-bounds`). More reasons may be added: read an unknown one as "nothing was sent". `failed` means the request was not valid (the message says which field), the provider answered with an error, the call was aborted through `signal`, or it ran past 60 seconds.
- The host bounds every call: no images, `maxTokens` 1024 by default and at most 4096, a 60-second deadline, two calls in flight per plugin. `reasoning` defaults to `"off"`, which asks the model not to think.
- `usage.costUsd` is present only when the provider reported a cost.
- The session daemon logs each call with the plugin id, the model, the outcome and the tokens, and counts each plugin's calls and tokens since it started. The plugin's card in **Settings → PI WEB Plugins** shows them, with the cost as reported or "cost not reported".
- The grant is consent, not a security wall. A server plugin is trusted code running inside PI WEB, and a browser half can reach the config API.

#### Tool calls

To get structured output or actions from a model without asking it for JSON in its text, offer it tools. The model answers with calls; your plugin decides what to do with them. Every host with `ports.models` takes `tools`. In the example, `models` is `context.ports.models`, already checked to be present.

```ts
const reply = await models.complete({
  model: "example-provider/small-fast-model",
  messages: [{ role: "user", text: transcriptExcerpt }],
  tools: [{
    name: "name_session",
    description: "Give the session a short title.",
    parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  }],
}, signal);
if (reply.kind === "answered") for (const call of reply.toolCalls ?? []) handle(call.name, call.arguments);
```

- A tool is `{ name, description, parameters }`. `name` matches `^[a-zA-Z][a-zA-Z0-9_-]{0,63}$` and is distinct within the request; `description` is at most 1024 characters; `parameters` is a JSON Schema with `type: "object"`, in plain JSON, at most 8192 bytes when written as JSON. At most 8 tools. A request that breaks a bound is refused `tools-out-of-bounds`; a tool that is not shaped like this (for example `parameters` that is not an object schema) fails as an invalid request.
- The host never runs a tool and never calls the model a second time: one `complete` is one answer. `answered.toolCalls` lists the calls the model made, in order, whenever the request offered tools, and is empty when it made none. Text and tool calls may both be present. `stopReason` is `"toolUse"` when the model stopped to have its tools run; only a request that offered tools can see it. An empty `tools` list offers none.
- `arguments` are what the provider parsed from the model's reply, not checked against your schema: validate them before acting. The host guarantees only that `name` is a tool you offered. A call to any other name, or one whose arguments were not a JSON object, is left out of `toolCalls` and listed in `droppedToolCalls` with `reason` `"not-offered"` or `"unreadable-arguments"`. More reasons may be added.
- There are no tool-result messages. To continue after acting on a call, send a new request and describe in the message texts what was called and what came of it.

### Server facts

`events.on(kind, listener)` tells a server half what happened to this machine's sessions, after the session daemon decided it. It returns a function that stops listening.

```ts
activate: (context) => {
  const stopListening = context.events?.on("run.ended", async (fact, signal) => {
    if (fact.outcome === "failed") await notify(`${fact.session.sessionId} failed: ${fact.error ?? "unknown error"}`, signal);
  });
  return { stop: () => { stopListening?.(); } };
}
```

| Kind | Fields besides `kind` | When |
|---|---|---|
| `session.created` | `session`, `reason` | A session exists: `start` for one started from a working directory (the browser, a spawn, a subsession), `new`, `fork` or `clone` for one that replaced another in its runtime. |
| `session.archived`, `session.restored`, `session.deleted` | `session` | The archive changed: archived, restored, or an archived session deleted. |
| `run.started` | `session` | The agent started working. Retries of the same run do not start another. |
| `run.ended` | `session`, `outcome`, `error?` | The run settled: `completed`, `stopped` (the reader's Stop or `/new` cut it), `interrupted` (any other abort, such as its session closing under it) or `failed` (the last reply ended on an error pi did not retry; `error` is its message when pi gave one). |
| `message.accepted`, `message.withdrawn` | `session`, `clientMessageId` | A message a device sent with an id was accepted into the session's inbox, or taken back, cleared or returned by Stop or `/new` before the agent read it. |
| `facts.resumed` | `gap: true` | Web server only: the relay from the session daemon was down, so facts may be missing. It comes before any later fact. |

`session` is `{ machineId: "local", sessionId, cwd, projectId?, workspaceId? }`. A missing `projectId` or `workspaceId` means the daemon could not attribute the directory, not that it has no project.

- Facts are announcements, never hooks: a listener cannot change, delay or refuse anything. Listeners run in parallel and the session does not wait for them.
- Each call gets a signal aborted when the listener settles, at the lifecycle timeout, or when the plugin stops. Await the work that uses it: a listener that returns before its request is sent aborts that request. A listener that throws or rejects is logged and contained.
- A fact may repeat, for example `session.archived` for a session archived again, or `message.withdrawn` twice when Stop races a message being handed to the agent. Treat facts as idempotent.
- When the plugin stops, its listeners are dropped, running ones are aborted, and the host waits for them up to the lifecycle timeout.
- Facts are not stored or replayed: a fact decided while the plugin was off, or before a restart, is gone. Read [`sessionTranscripts`](#host-ports) for history.
- A run still open when the session daemon shuts down ends `interrupted`, or `stopped` if the reader's Stop or `/new` already cut it. Before it stops, the daemon hands that fact to its own plugins and, while the web server is connected, to the relay, waiting at most 2 seconds. A fact whose directory the daemon cannot attribute by then goes out without `projectId` and `workspaceId`.
- A server half the session daemon runs hears facts directly. One the web server runs (`runs: "web"` or `"both"`) hears the same facts relayed from the daemon, only while the web server is connected to it. When the connection comes back, after a session-daemon restart too, the plugin hears `facts.resumed` first; a web plugin that started before the connection was up hears it once the connection comes up. The announcement waits for a `facts.resumed` listener: a plugin that subscribes only after the connection came up, during a slow activation for example, hears it before the next fact. A connection the session daemon stops answering is cut once it misses a ping, within 30 seconds, and counts as down.
- `events` is undefined on a host that cannot deliver facts at all, such as an older PI WEB. A plugin that depends on them says so in `health()`.

### Activation result

| Field | Description |
|---|---|
| `operations` | [Named JSON operations](#operations). |
| `workspaceProvider` | One [workspace provider](#workspace-provider-contract). |
| `agentFacts` | [Facts about the agent-side feature](#agent-facts) the plugin fronts. |
| `backgroundWork(session, signal)` | [Background runs](#background-work) the plugin knows a session still has going. |
| `start(signal)`, `stop(signal)` | Acquire and release resources; each call is bounded by the lifecycle timeout. |
| `health(signal)` | `{ status: "healthy" \| "degraded" \| "unhealthy", message?, details? }`. Checked once while the daemon builds its workspace authority at start: an unhealthy provider is left out, a degraded one stays eligible. |
| `routes` | **Host-internal, unstable.** [HTTP routes](#routes). |
| `machineRegistry` | **Host-internal, unstable.** The machine registry the bundled Machines plugin owns. |

A plugin contributes at most one `workspaceProvider`; returning `workspaceProviders` is refused.

### Operations

`operations` maps names to handlers. The host serves each at `api/plugins/<plugin-id>/<name>` on its machine; a browser half calls it with `context.callOperation(name, input)`, which also reaches a remote machine's copy through the gateway.

```ts
type ServerPluginOperation = (input: unknown, context: { signal: AbortSignal }) => JsonValue | Promise<JsonValue>;
```

- Names match `^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$`, such as `goals.list`. An invalid name fails activation.
- `input` is the JSON request body (at most 256 KiB), unvalidated: check it. The result must be JSON; `undefined` answers `null`.
- The signal fires when the caller goes away and when the plugin is turned off. Operations run in the session daemon; the host imposes no deadline of its own, so bound long work yourself.

### Agent facts

```ts
interface ServerPluginAgentFacts {
  surfaces?: { surface: string; tools: string[] }[];
  injectedTurns?: { id: string; marker: string; producer: string }[];
  workPaths?: { root: "cwd" | "session-dir" | "session-stem"; path: string }[];
}
```

- `surfaces` names an agent-side surface and the tools that back it; any one of the tools registered by a loaded Pi extension backs the surface. A browser page names the surface in `fronts`, and the extension that registers those tools brings no Go to key of its own for its widgets.
- `workPaths` lists directories the plugin's extension writes background work into. `root` is the session's working directory (`cwd`), the directory holding its transcript (`session-dir`) or the directory named after the transcript file (`session-stem`); `path` is relative, stays inside the root, and may be empty only under `session-stem`. While the plugin runs, the daemon watches each directory and its parent and recounts the session's background runs when they change; the Files and Git pages ignore writes under the `cwd` directories.
- `injectedTurns` is validated and recorded, but the current host does not act on it.

The daemon reads agent facts when it starts and again after each live toggle.

### Background work

`backgroundWork(session, signal)` answers `{ running }`, how many runs the plugin knows a session still has going after its own turn. The daemon adds every running plugin's answer into the session's "N background runs", shown in the status line and waited on by goal continuation. `session` is `{ sessionId, cwd, sessionFile, parentActive }`. The daemon asks while background work is known or being watched for, so keep a zero answer cheap; `running` is a non-negative integer. A failed or late answer keeps the last count. The call is bounded by the lifecycle timeout. [pi-subagents](https://github.com/Gang-of-Beads/pi-subagents) and [pi-web-background-runs](https://github.com/Gang-of-Beads/pi-web-background-runs) count their runs this way.

### Session states from an extension

A Pi extension can say what a session is doing beyond its own turn without a PI WEB server entry. It declares the channel in its `package.json` and publishes on `pi.events`, the bus Pi already gives every extension:

```json
{ "piWeb": { "bus": { "piweb:states:my-runs": { "kind": "state" } } } }
```

```ts
pi.events.emit("piweb:states:my-runs", [{ id: "runs", label: "2 runs going", tone: "accent", busy: true, count: 2 }]);
pi.events.emit("piweb:states:my-runs", []);
```

Each state is `{ id, label, tone, busy, count? }`: `tone` is `accent`, `success`, `warning`, `danger` or `muted`, and `busy: true` means work is going on that the reader may be waiting for. A session whose turn has ended but which has a busy state is shown as still busy in the lists and in the chat status line, in the extension's own `label`. Publish the whole list each time; an empty list clears it. At most eight states per channel, labels up to 80 characters, ids in lower case.

PI WEB carries only declared channels, keeps the last value per session while the session is open, and does not store it: after a daemon restart the extension publishes again when its session starts. In the terminal the same `emit` reaches nobody and costs nothing. A list PI WEB cannot read is dropped whole, the previous value stays, and the daemon log says so once. The design, and the channel kinds that are not carried yet, are in [the extension bus](design/extension-bus.md).

### Routes

**Host-internal, unstable.** A route is `{ method, path, handle(request, reply, context) }`, with `method` one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE` and `path` starting with `/`. Only the web server mounts routes, under `/api` and `/api/machines/local`, and only those of entries that declare `runs: "web"` or `"both"` and were active when it started. A route that collides with an existing one is refused and logged. The handler's signal fires when the client disconnects or the plugin is turned off.

The reply is `{ code, header, send, sendFile, sendStage }`. `send` takes a string, bytes, or a Node `Readable`, which the host destroys when the client leaves (a HEAD request reads it to its end instead). Answer a file with `await reply.sendFile(handle)`, not as a stream through `send`. The route opens and validates the `FileHandle` and owns it until the call, so a route that ends without calling `sendFile` closes the handle itself. The route sets the file's `Content-Type`. From the call on the host owns the handle: it sets `Last-Modified` from the file, answers the one byte range a GET asks for with 206 unless an `If-Range` names another version, sets `Content-Length`, never sends more than the file's length at the call, fails the answer if the file shrinks, and closes the file however the answer ends. Like every answer, a compressible type goes out compressed, without `Content-Length`, to a client that accepts that; an answer with `Content-Disposition: attachment` is never compressed, so a download keeps its `Content-Length`.

`await reply.sendStage({ file, path, stage, version?, contentType, produce })` answers with a derived stage of a file the route opened and validated, such as a thumbnail. The host caches stages by plugin, `path`, the file's size and modification time, and `stage`, up to 256 MB per machine with the least recently used going first. A missing stage is made by `produce({ output, tools, signal, thumbHash })`, at most two at a time and each stopped after ten seconds; concurrent requests for one stage share one `produce`. `tools` names this machine's `ffmpeg`, `ffprobe` and ImageMagick when it has them; run them with `context.execFile` and `signal`, name each input's decoder rather than let a tool guess it from the content, and let ffmpeg open local files only. `produce` answers `{ made: true }` once it has written `output`, or `{ unavailable: reason }` when this machine cannot make the stage, also when a tool ran but could not read the file, which answers 422 `{ stage, reason }`; the browser then goes on to the next stage. A stage answer carries a strong `ETag` and a year-long cache header, since a changed file asks for other stages; a `version` other than the file's current `<size>-<ms>` (`ms` being the modification time a listing's `modifiedAt` shows) answers 409 `{ error, version }`, and a failed `produce` 500 `{ stage, reason }`. The host closes `file` in every case.

## Workspace provider contract

The session daemon is the single authority for a project's workspaces. One active provider owns a project; see [which provider owns a project](plugins.md#git).

```ts
interface WorkspaceProvider {
  fallback?: boolean;
  probe(project: ProjectInput, signal: AbortSignal): Promise<"claim" | "pass">;
  list(project: ProjectInput, signal: AbortSignal): Promise<ProviderWorkspace[]>;
  request?(context: ProviderRequestContext): Promise<JsonValue>;
  prepareRemove?(context: ProviderRemoveContext): Promise<WorkspaceRemovePlan>;
  relocate?(context: ProviderRelocateContext): Promise<void>;
}

interface ProviderRelocateContext {
  from: string;
  to: string;
  signal: AbortSignal;
}

interface ProviderWorkspace {
  key: string;
  path: string;
  label: string;
  isMain: boolean;
  data?: JsonValue;
  publicMetadata?: JsonObject;
  removal?: { actionLabel: string; confirmation: string };
}
```

- `ProjectInput` is `{ id, name, path }`.
- `probe` returns only `"claim"` or `"pass"`. Claim conservatively. Leave `fallback` unset for a provider that should be asked before the bundled Git provider.
- `list` runs only for the owner. Return stable provider-local keys, accessible absolute directory paths, unique keys and paths, non-empty labels, and exactly one main workspace.
- `data` is handed back to the provider privately during the same resolution. `publicMetadata` becomes `workspace.provider.metadata` and is visible to all browser code and API consumers: never put secrets in it or in removal wording.
- `request` receives `{ project, workspace, operation, input, signal }`, with a frozen, host-validated workspace, and returns JSON. It answers [`backend.request`](#paired-workspace-backend).
- `removal` is display text and requires `prepareRemove`; it advertises removal for that workspace only.
- `prepareRemove` returns `{ title, command }` for a visible host terminal run. Returning the plan approves the removal; it is not done yet. `command` is shell source run by the host's login shell in a safe directory outside the target, so use the supplied absolute `workspace.path`, shell-quote it, and keep the removal in the foreground. The host records completion when the shell exits, exit status 0 meaning success.
- `relocate` runs after a [project rename](plugins.md#rename-a-project) moved the folder `from` to `to` (same parent, new name): once per move, on every provider that has it, whether or not it owns a project there. Repair what your tool keeps under the old absolute paths anywhere inside the folder; the host gives it five minutes, because a repair may have to read the whole folder. Throwing puts the rename back. When a rename is put back the host calls it again with the paths swapped, after its other steps are put back, and again on each later try if putting back has to be tried again; a throw then is reported to the reader, or written to the session daemon's log when the daemon puts a rename back at its start or on a later try. One move can reach `relocate` more than once, so repair in a way that can be repeated. The bundled Git provider looks through the whole folder and runs `git worktree repair` where the move broke a link between a repository and a linked worktree and every other link of that repository points back to it; a repository with a link that points elsewhere, such as a copied repository's, is left whole.
- A claimant that fails `list` is reported as degraded; it does not let a fallback take over in the same resolution.
- A plugin that supplies a workspace provider takes effect at the next session-daemon start, not on a live toggle.

The bundled `git` plugin and [`examples/workspace-provider-plugin`](../examples/workspace-provider-plugin/) implement this contract.

## Lifecycle guarantees

A server half can rely on these:

- `activate`, `start`, `stop`, `health` and `backgroundWork` are each bounded by the 10-second lifecycle timeout, and receive a signal scoped to that one call. Do not keep a signal as a plugin-lifetime notification; release resources in `stop`.
- `stop` runs exactly once after every `start` that resolved, whether the plugin is turned off or the process shuts down. A `start` that fails is rolled back with `stop`.
- No operation or route handler starts after `stop` begins; calls still running are aborted and given up to the lifecycle timeout to settle first. The same holds for [fact listeners](#server-facts).
- Turning the plugin on again calls `activate` again; nothing the earlier activation returned is reused. A process keeps a module it imported for the same revision, so module-level state outlives a toggle: keep per-activation state inside `activate`.
- A `stop` that throws or times out leaves the plugin `failed` in phase `stop`.
- Plugins activate in id order and stop in reverse.

A browser half can rely on these:

- `dispose` runs at most once per `activate`, when the plugin is turned off or its machine stops listing it. Closing or reloading the page does not call it.
- Listeners registered with `on`, `sessions`, `machines` and `fleet` are dropped with the plugin, and the host stops the board reads they kept going.
- A `dispose` that throws is reported in the browser console, and the plugin is removed anyway.
- Turning the plugin on again calls `activate` with a new context. The page keeps an evaluated module for as long as it is open, so module-level state outlives a toggle.
- A module that fails to import, an `activate` that throws, or contributions the host refuses leave nothing of the plugin on the page; its card in Settings says "Did not load in this browser" with the reason.
- While a plugin stays on, a newer revision of its browser module is used only after the page reloads.

The host contains every callback it calls while it draws, so a plugin that throws there leaves the rest of the page working. A predicate fails closed: an action's `enabled` or a composer control's `enabled` that throws disables it (the action palette leaves out a disabled action that gives no reason), and a `visible`, `available` or `claims` that throws hides the page, label or control or claims nothing. A `badge`, `toolbar`, `disabledReason`, `status`, `note`, workspace label `items` (also when they are not an array of text, link or render items) or a navigation section's `render` that throws draws nothing in its place, and a workspace label's `render` item that throws draws that item empty. A page's or a settings section's `render` that throws draws "<title> could not be drawn: <reason>" instead. Each failure is logged in the browser console once per contribution and member. The message, tool and code-fence renderers fall back to the host's own drawing, as their sections say, and are logged the same way. A template that the callback returns but that throws while Lit commits it to the page is not contained.

What toggling does, step by step, is in [PI WEB plugins](plugins.md#what-happens-when-a-plugin-is-turned-on-or-off).

## Limits

| Limit | Value |
|---|---|
| Package scan | 4,096 directory entries, 16 MiB of file content |
| Lifecycle callbacks (`activate`, `start`, `stop`, `health`, `backgroundWork`, module import) | 10 seconds each |
| `execFile` | 30-second maximum timeout; 2 MiB per output stream |
| Operation request body | 256 KiB |
| Workspace backend: input / result | 256 KiB / 8 MiB of JSON |
| Workspace backend: provider callback / whole dispatch / through a gateway | 10 s / 25 s / 30 s |
| Workspace backend operation id | 128 characters |
| Plugin id, contribution id | `^[a-z][a-z0-9.-]*$` |
| Operation name | `^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$` |
| Storage key | `^[a-z0-9][a-z0-9._-]*$`, case-insensitive |

## Errors and status codes

Operation calls (`callOperation`, `api/plugins/<plugin-id>/<operation>`):

| Status | `code` | Meaning |
|---|---|---|
| 200 | | The handler's JSON result. |
| 400 | `plugin-operation-refused` | Invalid plugin id or operation name. |
| 404 | `plugin-operation-refused` | No active plugin of that id, or no operation of that name. |
| 409 | `plugin-not-active` | The plugin is turned off, failed or waiting for a restart; `state` says which. |
| 500 | `plugin-operation-refused` | The handler threw; `error` carries its message. |
| 502 | `daemon-unavailable` | The web server could not reach the session daemon. |

Routes of a plugin that is not active answer `409` with `code: "plugin-not-active"`; a route new since the web server started answers `404`.

Registration errors appear in **Settings → PI WEB Plugins** and the browser console: invalid plugin or contribution id, duplicate contribution id, unsupported API version, a repeated claim on a message tag, tool name or code-fence language within one plugin, a removed contribution kind. Package errors appear on the plugin's card and in `pi-web logs`: an invalid or reserved id, a missing module, an unsafe path, a browser path that does not match the package's directory entries exactly, `runs` without `serverModule`, an unknown host fact, a package over the size limit, a duplicate id.

## Manifest and browser assets

The page reads `pi-web-plugins/manifest.json`, which lists each browser module PI WEB offers:

```json
{
  "lifecycleVersion": 1,
  "plugins": [
    {
      "id": "example",
      "module": "/pi-web-plugins/example/dist/browser/pi-web-plugin.js?v=<content-revision>",
      "backendRevision": "<active-server-revision>",
      "source": "npm:@your-scope/pi-web-example",
      "scope": "user",
      "machineSpecific": true
    }
  ]
}
```

- `source` is where the plugin came from (`bundled`, `local`, `dev` or the Pi package source); `scope` is `bundled`, `local`, `user` or `project`.
- A server-only entry has no manifest record. A dual entry is listed only while the session daemon runs the same package, settings (private ones included) and revision, and its backend is not unhealthy; `backendRevision` pairs the two halves.
- A remote machine's manifest is served through the gateway, and its modules are rewritten to gateway-scoped URLs under machine-scoped runtime ids.

A file under `browserRoot` is served at `pi-web-plugins/<plugin-id>/<package-relative-path>` under the PI WEB address. Files outside `browserRoot`, including a server module, sources, metadata and dependencies, are not served. `browserRoot: "."` makes almost the whole package public: prefer a narrow output directory, and never place secrets in it. `.js` and `.mjs` are served as JavaScript; JSON, CSS, HTML and SVG with their types; anything else as `application/octet-stream`. PI WEB serves the files that exist in the package; it runs no build and copies no `public/` directory.

Reference assets relative to the module, never by an absolute path:

```js
const iconUrl = new URL("./assets/icon.svg", import.meta.url);
```

A bundled module is one file, so `import.meta.url` is the entry's URL everywhere in it; place assets relative to the entry. Module-relative URLs keep working on remote machines and under a reverse-proxy path prefix; a hard-coded `/pi-web-plugins/...` path does not.
