# PI WEB Plugin API

Lightweight browser and server plugin contracts for [PI WEB](https://github.com/Gang-of-Beads/pi-web). This package contains TypeScript declarations and the public runtime constants and helpers, not the web app, session daemon or `node-pty`.

## Install

```sh
npm install --save-dev @gang-of-beads/pi-web-plugin-api
```

Browser plugins also install `lit@^3`: the browser declarations use Lit's template and style types, including when rendering through the host's `context.html`. Server-only plugins do not need Lit; their declaration dependencies are included.

## Use

```ts
import type { PiWebPlugin } from "@gang-of-beads/pi-web-plugin-api/plugin-api";
import type { PiWebServerPlugin } from "@gang-of-beads/pi-web-plugin-api/server-plugin-api";
```

Public runtime exports use the same entry points:

```ts
import { CORE_STATUS_FLAGS } from "@gang-of-beads/pi-web-plugin-api/plugin-api";
import { parsePiWebRuntimeResponse } from "@gang-of-beads/pi-web-plugin-api/server-plugin-api";
```

Bundle runtime imports into each plugin half: PI WEB loads plugin modules as they are, and the browser page has no import map. Type-only imports are erased during compilation.

Members newer than a host are absent on it: check optional context members such as `context.fleet`, `context.sessions` and `context.machines` before use, so the plugin still loads on an older PI WEB.

## Compatibility

`0.1.0-alpha.12` adds optional plugin presentation checks (`context.presents`), theme selection (`context.appearance`), scoped workspace tasks and detachable terminal streams. PI WEB `2.202612.9` is the first release with these additions. Check each capability before using it on an older host. Browser plugins still declare `apiVersion: 2` and server plugins `apiVersion: 1`.

`0.1.0-alpha.11` adds to alpha.10 extension-bus resource channels and the session for transcript renderers: a session's extension can answer a `resource` channel with a file on its machine, and a plugin gets a URL the browser loads it from, with byte ranges and under PI WEB's preview rules, also from a remote machine (`PluginSessionBus.resourceUrl`, optional); tool and message renderers receive the session on screen with its bus (`ToolRendererViewModel.session`, `MessageRendererViewModel.session`, optional); and a transcript page read without the session's runtime says so (`MessagePage.undrawn`). PI WEB `2.202612.3` is the first release with them; on an older host both members are absent. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.10` adds to alpha.9 a close control on a plugin's composer status line (`ComposerStatusLine.dismiss`): the host draws the control only for a status that supplies `dismiss`, awaits a returned promise before focus moves on, and leaves retiring the status to the plugin. PI WEB `2.202611.0` ships alpha.9's declarations and draws no close control; the first PI WEB release after it draws one. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.9` contains the declarations shipped by PI WEB `2.202610.27`, adding to alpha.8: a project's trust read and set from a navigation section (`NavSectionContext.projectTrust`, with `NavProjectTrustActions`); the machine's default for a folder with no saved decision (`PluginProjectTrustRead.defaultTrust`, with `ProjectTrustDefault` and `PROJECT_TRUST_DEFAULTS`); renaming a project from a navigation section (`NavSectionContext.renameProject`, with `renameProjectUnavailable` saying why it is not offered); a workspace provider's repair after a project rename moved a folder (`WorkspaceProvider.relocate`, with `ProviderRelocateContext`), called once per move on every provider that has it; and the `projects.rename` capability. The package ships a NOTICE file beside its license. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.8` contains the declarations shipped by PI WEB `2.202610.25`, adding to alpha.7: a server route that hands the host an open file to answer with (`reply.sendFile(file)`, which serves ranges and closes the file), with `reply.send` now taking a Node `Readable` rather than any async iterable; file previews made in stages on the machine that holds the file (`reply.sendStage(request)`, with `ServerPluginStageRequest`, `ServerPluginStageJob`, `ServerPluginStageMaking` and `ServerPluginMediaTools`, on the server; `files.stagedFile(path, request)`, with `StagedFile`, `StagedFileRequest`, `StagedFileStage`, `StagedFileStageKind`, `StagedFileState` and `StagedFileInfo`, in the browser); request headers on a machine request (`MachineRequestOptions.headers`); and the project a machine already has at a folder (`PluginProjectFolders.projectAt`, optional). `files.limits.streamPreviewBytes` is renamed `mediaPreviewBytes`. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.7` contains the declarations shipped by PI WEB `2.202610.19`, adding to alpha.6: entries in the Navigate page's Machines, Projects and Sessions lists (`listLabels`, `listActions` and `listSections`, with `ListKind`, `ListItem`, `ListItemContext`, `ListContext`, `ListItemAction` and `ListSection`), of which a `sessionSections` contribution is now one `listSections` section of the sessions list; whether a page is on screen (`host.shown()`, and the `page-shown` and `page-hidden` lifecycle events delivered to the page's own plugin, naming the page, its machine and, for a workspace page, its workspace); `context.session` (`id`, `cwd`, `path`) on every workspace page while the session on screen is its workspace's, with `runCommand` now optional and present only for a package that declares `sessionCommands`, so a plugin that calls it writes `context.session?.runCommand?.(...)`; and machine reachability checked once when a Machines list comes into view or the first plugin listens to the machines, and again on `fleet.refreshMachine`, instead of every 15 seconds. A contribution that throws while the page draws is left out and logged once; a page or settings section that throws says it could not be drawn. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.6` contains the declarations shipped by PI WEB `2.202610.17`, adding to alpha.5: a checkbox drawn the way Settings draws one (`context.ui.renderToggle`); a list row that ends in its own button (`action`) or checkbox (`toggle`), which plugins detect through `renderToggle`; `SERVICE_RESTART_NOTES`, the sentences PI WEB shows where a machine's services offer no restart, with each status component's `serviceRestart` state and the session daemon's `ownService`; the Pi package updates in the PI WEB status (`piPackages`); `isStopping` on a session's status while a stopped run is still ending; and the capability and refusal codes for joining a session that is still being created, start commands typed by the machine, and the access token. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`.

`0.1.0-alpha.5` contains the declarations shipped by PI WEB `2.202610.15`, adding to alpha.4: fleet pages (`scope: "fleet"`, `context.fleet`); session facts for server plugins (`context.events.on`); granted model calls with tool calls (`context.ports.models`, only for models listed under `plugins.<id>.models`); message buttons (`messageActions`); composer controls with live state that can press Send; a workspace page's `context.composer` to write the draft and send for the session on screen; the shared components in `context.ui` (button, output view, message field, expandable list rows); declared `sessionCommands` run through `context.session.runCommand`; and `askedBy` on run-end facts. Browser plugins declare `apiVersion: 2`; server plugins declare `apiVersion: 1`. The existing `@gang-of-beads/pi-web/plugin-api` and `@gang-of-beads/pi-web/server-plugin-api` entry points remain available.

This is an alpha release. Host-internal members marked unstable are not a supported third-party contract.

See the [API reference](https://github.com/Gang-of-Beads/pi-web/blob/main/docs/plugin-api.md), [authoring guide](https://github.com/Gang-of-Beads/pi-web/blob/main/docs/plugin-authoring.md) and [plugin conventions](https://github.com/Gang-of-Beads/pi-web/blob/main/docs/plugin-conventions.md).

## License

MIT.
