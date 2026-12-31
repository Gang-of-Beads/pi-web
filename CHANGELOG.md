# @gang-of-beads/pi-web

## 2.202701.0

### Patch Changes

- e5866c8: Update the es-toolkit dependency used by Mermaid to 1.54.0 to address GHSA-mc5p-3gj7-h877.
- 317e6dc: Update minimatch and its matching helpers in Nix and source builds to address excessive CPU use when compiling certain glob patterns (GHSA-p9q2-3w37-w9wr). npm installs keep the version Pi pins until Pi updates it.
- c2bfb48: Update the WebSocket library to `ws` 8.23.4 for new security advisories. Nix and source builds also get patched file matching (`glob` 15). npm installs do not yet.
- e5866c8: Keep the Clear queue row steady as messages arrive. Put returned messages and attachments before the draft you are typing.
- 07c36b2: Show in the README how to extend PI WEB with plugins and how to build your own browser application on PI WEB Core and the UI kit.
- e5866c8: Manage user and trusted workspace packages separately in Settings and Updates. Reload the current session, selected sessions or a workspace, or leave changes for newly opened sessions. Busy sessions now apply queued reloads when idle and show failures. Workspace plugins follow the session, and compatible machine plugins can update without a restart.
- e5866c8: Fix a session daemon crash when opening a long conversation with many images. Images and history pages that load at the same time now share one read of the session file.
- 901fe44: Stop retrying a compaction summary that OpenAI ended at its 15-minute limit for one response. Each retry sent the whole history again and ended at the same mark, so the failure took an hour and four requests to show. The conversation now says so after the first one.
- e5866c8: Take a message back while Pi is compacting history before sending it. The summary can finish without sending the withdrawn message or leaving a sync indicator over another conversation.

## 2.202612.9

### Patch Changes

- 34cbbbf: Keep both replies visible when an extension triggers a follow-up without a new user message, such as when a subagent finishes. The live chat now keeps the earlier reply just as reopening the conversation does.
- 34cbbbf: Browser applications can use `visit.bus()` to read public Pi extension state, listen for events, make requests and open resources without loading a browser plugin.
- 34cbbbf: Build an independent browser application with `createPiWebClient` from `@gang-of-beads/pi-web/core`. It uses PI WEB's existing session connections, message delivery and recovery without mounting the default interface or loading browser plugins. The application owns its routes, controls and layout. See [PI WEB Core](https://github.com/Gang-of-Beads/pi-web/blob/main/docs/core.md).
- 34cbbbf: Keep late session creation and dialog responses on the machine they came from. Prevent an old chat view from paging or answering a dialog in another session.
- 34cbbbf: Core applications can list slash commands, show receipts, answer command choices and use the session tree. Choices stay with their original conversation. A late fork answer no longer switches a different conversation or puts the draft on the wrong machine.
- 34cbbbf: Core applications can send and recover attachments. Choose inline images or explicitly save a batch to the workspace. Files are validated before sending, and a later message no longer overtakes an attachment write on the same visit. A delayed upload never uses a different session's selected workspace.
- 34cbbbf: Core applications can read the current model, thinking level, token use, cost and context, and list the machine's models and thinking levels. When switching, choose whether to change just this session or also remember the choice. The official application keeps remembering your selections.
- 34cbbbf: Core applications can browse folders, manage projects, inspect and change workspace trust, start and monitor workspace removals, and edit public settings. Real folder moves require a current preview. The application decides when to navigate or confirm an operation.
- 34cbbbf: Independent Core applications can follow unread marks and pins, mark sessions read, pin, rename, archive, restore, copy and delete archived sessions. A failed rename on a different machine no longer changes the open conversation's title.
- 34cbbbf: The activity, unread marks and pins of the machines you are not on keep arriving after the network changes. Only the selected machine's connection was checked for having gone silent, so a connection to another machine that the network dropped without closing looked open until the page was loaded again.
- 34cbbbf: When automatic compaction fails, the agent stops instead of continuing with the full history and trying the same summary at every step. Waiting messages return to the composer in order, including messages with attachments. A successful `/compact` or a change of model or thinking level enables threshold compaction again. Recovery from a context overflow is still available. Pressing Stop during a tool no longer starts another threshold compaction on the way out.
- 34cbbbf: The official Add project and Add machine buttons now use only their enabled bundled actions. Non-bundled actions with the same local IDs remain available in the action palette, where plugin actions in each group have a stable order by title and ID. Keyboard priority is unchanged.
- 34cbbbf: The official conversation and independent browser applications now use the same Core snapshots, question controls and command choices. New messages keep unchanged dialog and status data stable.
- 34cbbbf: Use the native message editor from `@gang-of-beads/pi-web/ui/composer` with a Core conversation visit. The application chooses how to handle local commands, model selection and attachment delivery. The official app keeps its existing attachment policy.
- 34cbbbf: Browser applications can use the official command and model pickers and their scoped theme tokens without loading the PI WEB application. Import them from `@gang-of-beads/pi-web/ui/pickers` and `@gang-of-beads/pi-web/ui/tokens.css`.
- 34cbbbf: Browser applications can use `@gang-of-beads/pi-web/ui/sessions` to show live session lists with the official row titles and status marks. The application decides which session to open and when to mark it read.
- 34cbbbf: Browser applications can embed the General settings forms from `@gang-of-beads/pi-web/ui/settings` and choose when to save. Core settings now show which gateway fields the environment overrides and let you reset the saved host or port to its default.
- 34cbbbf: Use the official chat transcript in an independent application with `@gang-of-beads/pi-web/ui/transcript`. Core visits now expose complete message parts, queue and screen actions, history protection, and a notification when the visit ends.
- 34cbbbf: With PI WEB open in more than one tab of a browser, a `!` command no longer reads "Not confirmed yet" after it ran, and a typed command such as `/session`, `/tree`, `/fork` or `/compact` answers in the tab you typed it in. Every open tab used to send each message, and whichever heard the machine first settled it, so the tab you were in often did nothing. The tab you act in now sends what you wrote there, and keeps doing so across a reload; another tab sends it after 15 seconds without an answer, for a tab that was closed or cannot reach the machine. A tab still running an older PI WEB keeps the old behaviour until it is reloaded.
- 34cbbbf: When several plugins answer an old page link, the official app now offers their pages in place instead of showing an unrelated panel. Your choice is remembered for this machine in this browser and can be changed in Settings.
- 34cbbbf: PI WEB now builds and tests against Pi 1.12.0. Existing installations keep the same supported Pi peer ranges.
- 48c270a: Install `@gang-of-beads/pi-web-plugin-api` without a tag to get the newest release, including prereleases. New versions use `latest` and no longer move the separate `alpha` alias.
- 34cbbbf: Browser plugins can use `context.appearance` to read available themes, follow the current selection and choose a theme in this browser.
- 34cbbbf: Two plugins that draw the same message type, tool or code language no longer stop the second one from loading. PI WEB's own content shows until you choose one in Settings → PI WEB Plugins → Display choices, and the choice is kept while its plugin is away. The same choice settles a page address that two plugins answer. Dialogs from different plugins take turns instead of covering each other.
- 34cbbbf: When an application closes while its plugins are still loading, late results no longer register plugins or overwrite the next page’s theme.
- 34cbbbf: Plugin authors can check `context.presents(kind)` to see whether the application presents a kind of contribution before offering a fallback.
- 34cbbbf: Keep an extension’s queued follow-up when automatic compaction fails before the agent can read it. Recovered text stays a message even if it starts with a command name. If an image payload is missing or empty, PI WEB reports the affected message and recovers the others.
- 34cbbbf: Clear the top loading bar when the machine starts answering again, even between tool calls. A heartbeat can clear a connection warning without waiting for another message or a page refresh. Missing chat updates and unconfirmed sends are still checked separately.
- 34cbbbf: When two open sessions change the enabled models, keep both edits. Remembering a model now makes it available to new sessions even if another session disabled it while the picker was open.
- 34cbbbf: Plugin pages on a machine reached through another PI WEB can run their session commands. The gateway dropped the commands a plugin declares from that machine's plugin list, so a page such as Goals said the PI WEB there was too old to run them.
- 34cbbbf: Distinguish refused access, unsupported session lookup, and missing folders from an unreachable machine when a plugin opens a session. Ignore late answers after navigating elsewhere.
- 34cbbbf: Keep your place when scrolling back and forth through long conversations. Loading history no longer removes the reply you are reading when many tool events fit into a few folded rows.
- 34cbbbf: Prevent old plugin pages from accessing a reopened session. Stop extension channel retries when the last plugin leaves and clear retained values when their audience changes.
- 34cbbbf: A skill file the agent reads is one row. "Loaded ask-user" now holds what the read returned, behind a disclosure, as the file is written. The read used to leave a second row, "read result", inside the next events group, and its text went through the Markdown renderer, so the skill's front matter was drawn as a large heading. A read that failed says "Could not load ask-user" and opens on the tool's error. The result is in that row both while the agent works and after a reload. A tool result whose call is not on the page is drawn as plain text as well.
- 34cbbbf: Scrolling through a question in a long chat no longer repeatedly loads history above it. If a page arrives while you are choosing an answer, the card stays in place. Scrolling back through a new reply also keeps it in view.
- 34cbbbf: Stop pressed while the agent compacts its history in the middle of a turn gives back every waiting message, including the ones the agent had already picked up for its next step. Those used to be written into the conversation with no reply: "This turn was stopped", then your queued messages, then "Interrupted before it finished". They now return to the composer with the rest, in the order you sent them, and the conversation ends on the one "This turn was stopped". `/new` during such a compaction moves them to the new session the same way.
- 34cbbbf: Keep terminal streams, selections and late command responses with their original machine and workspace. Plugins can detach a terminal reader without closing the shell.
- 34cbbbf: Keep delayed sends, take-backs and Stop responses with their original conversation, including when a new session receives its permanent ID during an attachment write.
- 34cbbbf: A plugin page can go on working in a workspace after you leave it. `context.task()` gives the page that workspace's files, backend and terminal commands for follow-up steps, such as running the tests once a build it started has finished. They last until the plugin is turned off or the tab closes, and never move you to another page.
- 34cbbbf: Keep file and plugin backend operations with their original workspace. Cancel now stops the upload rather than only changing its label, and a late upload no longer selects a file after you leave.

## 2.202612.8

### Patch Changes

- 6f1eb35: Vite 8.3.7 fixes a critical vulnerability in network-exposed development servers. Production PI WEB does not run Vite. The pnpm lockfile also updates semver, minimatch and Zod. For a source checkout, run `pnpm install --frozen-lockfile` and restart any development server. On Nix, upgrade the profile. Restart the web server and, once idle, the session daemon. npm and production Docker installs do not use this lockfile; pi 1.10.0 still pins older semver and minimatch versions there.
- dce14d3: One click on New session makes one session again. On a slow machine a read of the new session could answer "not found" while it was still starting; the page took that for a session a daemon restart had lost and made another, three to five per click. Making a new session again now repeats the request that created it, so a machine that still has the session answers with it; the page keeps that request on the cached new session record, so a reload or another tab repeats it too.
- be7883e: The page no longer says "PI WEB is now X (was Y) …" after an update; the Updates page shows which version runs.
- 1eac4f3: PI WEB builds against pi 1.10.0. Its sessions get pi's changes: GPT-6.3 Astra on the `openai` and `openai-codex` providers (its thinking cannot be turned off, and the composer's thinking gauge now shows its lowest level as one bar rather than as off), Qwen Token Plan models keep thinking `off`, the system prompt names the model after a switch for extensions too, and a codemode script no longer waits for every MCP server first: a call to a server still connecting waits for it, a minute at most. They need pi 1.10.0 installed and a restart of the session daemon.
- 16f9dc6: A late response from a startup dialog check no longer makes the page create a second session, even in a tab left open across a session daemon upgrade.
- 87b9fb8: A streaming reply no longer flickers at the bottom of the conversation on a phone. Each new line used to paint the transcript pushed down under the activity strip for a frame before it sprang back, and the jump-to-bottom key blinked: a tapped thinking block or button kept focus and pulled every bottom hold back to it, and from the second reply of a turn on, a row that replaced another was not watched for growth.
- 9bc4eca: The Update button runs the update with the Node.js that runs PI WEB. It used to find node and npm again in a bash login shell, which on macOS puts `/usr/local/bin` first and elsewhere can miss a version manager set up in another shell, so an older Node.js could install the release and then fail to restart it. An update to a release that needs a newer Node.js than the one running PI WEB is no longer started: the Updates page says which Node.js it needs, the installed version keeps running, and the background update waits for a newer release or the next day.

## 2.202612.7

### Patch Changes

- 205ec53: An update that Auto installs by itself no longer shows "Updating PI WEB … in the background…" at the top of the page; an update you start still says it is under way.
- 311c820: In the wide layout, clicking the session name at the top of the chat opens its rename dialog. On a phone a tap still opens navigation and holding the name renames it.
- 725ebf9: Pages load faster on a busy machine: PI WEB no longer reads and hashes every file of every plugin package on each plugin list request. It checks the files' sizes and times and hashes a package again only when it changed, so an update is still noticed as before.
- fea429f: The thinking level you choose is remembered for the session's model: a new session on that model, or a switch to it, starts on the level you last used with it (pi's `modelThinkingLevels`), unless the model's level is pinned in `enabledModels` or a trusted project's settings. Restart the session daemon.

## 2.202612.6

### Patch Changes

- 56a693a: Security updates: ws 8.23.1 (with @fastify/websocket 11.3.8), dompurify 3.5.1 (used by the Mermaid diagram plugin) and cross-spawn 7.1.2 (development tooling), closing the open advisories for these packages. The session daemon uses ws too, so restart it (or let it restart by itself when idle) to run the new version.
- 74b1773: On the wide layout, the key that closes the page column is now a cross instead of the menu icon, and Go to opens the column again on the page it was closed on (on the Go to list only if the list was showing). Go to list rows are 44 px high, as on a phone, instead of 56 px.
- cc7ce2c: Live events open the way you last left them: fold a live events group and later live events in that session start folded; open one and they start open. A session where you have not touched one yet follows your last choice in any session. Stored in this browser.
- 7368861: A new session you are typing in no longer disappears when its machine's session daemon restarts before the first message. The page used to switch to "This session no longer exists" and leave a stray "New session" row; it now starts the session again in place, keeping what you typed.
- e45fa6a: The progress line at the top of the page no longer runs every time a session opens or catches up. It appears only when the server is not answering: an open still waiting after 10 seconds, or a request unanswered for 10 seconds. A quick open shows on the tapped session alone.
- 78c051d: PI WEB builds against pi 1.9.1. Its sessions get pi's fixes and changes: the system prompt names the model it is sent to, MCP servers that leave a process behind no longer hang a reload, and Radius sign-in appears in the login list. They need pi 1.9.1 installed and a restart of the session daemon.
- 3a9bf38: PI WEB builds against pi 1.9. The model picker shows pi's model labels next to the provider (for example `preset` or `hf cache` for llama.cpp models), matches them in search, and lists search matches in pi's rank order, so a preset comes before its cached copy and draft models. pi 1.9's new sign-ins, such as Google AI Ultra, appear in PI WEB's login list. Both need pi 1.9 installed and a restart of the session daemon.

## 2.202612.5

### Patch Changes

- 1b07548: PI WEB on Auto now installs new releases by itself on machines whose extensions are on Auto too. The extension updater runs on the same hourly beat, so the PI WEB update found it under way every hour and waited for the next one, without end; it now tries again every five minutes until the extension update is over. A machine already on an affected version gets this release by itself after its web server restarts once: its first check, two minutes after it starts, comes before the extension updater's. On 2.202612.4 use **Restart the web server** on the Updates page, which keeps sessions running; on older versions restart the `pi-web` service, or run `pi-web restart`, which restarts the session daemon too.
- 5fc0edc: The Gang of Beads installer preset no longer installs `@gang-of-beads/pi-updater`, and it is removed from the packages list. PI WEB's Updates page handles PI WEB and extension updates; earlier preset installs can remove it with `pi remove npm:@gang-of-beads/pi-updater`.

## 2.202612.4

### Patch Changes

- 631fe52: A page left open now notices a server update by itself and reloads when nothing is in the way. It used to ask for the server's version only when it loaded and when its tab came back, so a page that stayed on screen through a background update kept the old build, and a reload held back by open Settings was not tried again when Settings closed. The page now asks again every five minutes while visible and retries the reload when Settings closes.
- 928ab86: "New session in <project>" no longer opens that project's latest session first. On a slow machine the older session was on screen with a working message box for a few seconds before the new session replaced it, and a message sent then went to the older session.
- 3256dac: Updates and restarts: an open page notices an updated web server as soon as it reconnects, not at the next five-minute check. A restart started from the Updates page counts as done only once the restarted process is a new one, so the buttons no longer come back early and a request that never arrived is no longer taken for a restart; a restart that was taken and not seen back says "The restart did not finish", and the rows say "Restarting…" only after you confirm. A development install's web service is restarted by the restart route, and a PI WEB in a container no longer offers restarts that are refused.
- cc6e0c3: Two automatic actions can no longer repeat without end. On Auto, the session daemon is restarted once for each reason (a PI WEB version, a waiting extension) and for the same reason again a day later; a daemon that comes back still waiting was restarted every five minutes while nothing ran. And a page reloads itself once for each server version, and only where the browser can remember that it did, so neither blocked tab storage nor two installations answering different versions can make it reload again and again.
- 31e2a76: Updates: the restarts you start by hand are on the page itself, under This machine, as three rows: the web server (sessions keep running), the session daemon, and both. The one key was inside About this machine and restarted both; the daemon's and the one of both still ask first and name the sessions they stop.
- d4cedff: A program that starts sessions through `POST /api/sessions` can now say what each one loads: `launch.extensions` (only these extensions; an empty list loads none of the installed ones), `launch.tools` and `launch.excludeTools`, and `launch.appendSystemPrompt`. They mean what the same `pi` flags mean. The session keeps its launch across a daemon restart, a fork and `/new`. A machine that reads `launch` lists the capability `sessions.launch`; restart the session daemon once after updating. Without `launch`, a session starts as before.
- 4ad6f97: Termux: commands PI WEB starts on a phone can run `#!/usr/bin/env` scripts again. The services run without the termux-exec preload a Termux shell has, so `pi-web` itself failed with "bad interpreter" from a PI WEB terminal or an agent's shell, and an update from the Updates page installed the new version and then failed at `pi-web restart`. PI WEB now gives the processes it starts the same preload Termux's login does.
- 650657a: After PI WEB was updated, the first page a browser opens says so once: both versions and what restarted (where the session daemon had not answered yet, what became of it is added once it does). The line leaves after five seconds, or stays to be copied once you press it. And a session daemon that is still a build behind a day after an update, because something was always running, is now asked for with the restart strip and a number on Updates instead of waiting unseen.

## 2.202612.3

### Patch Changes

- 7638178: Extensions can now let the page load files they choose: a new `resource` bus channel answers with a file on the session's machine, which a plugin shows or offers for download through `session.bus.resourceUrl`, streamed with seeking and under PI WEB's usual preview rules, also from a remote machine. Transcript tool and message renderers now receive the session, with its bus, so a row can show what its extension published.
- 7638178: Opening a session that was not running no longer leaves out the rows its extensions draw, such as their custom entries, until a reload: the page reads the newest messages again once the session has started.
- 762d0df: With PI WEB on Auto, the Updates page now has **Update now** beside a release that waits for the next hourly check, so it can be installed at once. Extensions on Auto already keep their **Update** key.

## 2.202612.2

### Patch Changes

- 54a6576: Updates on Auto now finish by themselves: after a background update leaves the session daemon on the old version, or an extension update leaves a plugin waiting only for it, PI WEB restarts the session daemon itself once nothing would be cut off: no session running (no turn, no background run, none opening) and no PI WEB terminal open, since a restart closes the terminals. It checks every five minutes and again right before the restart; until then the Updates page asks for the restart as before. On Windows, where an update stops PI WEB, an update now also waits until no terminal is open. A session still opening (for example waiting on a question its extension asks at start) now counts as running wherever PI WEB names the sessions a restart would stop.
- f9e17a9: Termux: the Updates page offers Restart and Update again where PI WEB's services could not find `/usr/bin/env`, which exists on Android only through termux-exec; without it the page said "This page cannot restart it here" and Auto was refused. PI WEB is now built and tested against pi 1.8.0. With PI WEB on Auto, a session daemon too old to say what is running (the first update into this behaviour) now gets a Restart to finish row and counts on the Updates badge, instead of waiting unseen; and the Restart key stays held until the daemon is back on the installed version, so a restart that is still draining a turn cannot be started twice.
- dddbaff: Termux: PI WEB's terminals and the commands it runs in them start again. They ended at once with "execvp(3) failed: No such file or directory" when `SHELL` was not set for the services, because `/bin/bash` exists on Android only through termux-exec; the shell is now Termux's own bash.

## 2.202612.1

### Patch Changes

- 1a6549f: Extensions on Auto now include git checkouts: a new commit is installed in the background like a new npm version, checked that it loads, and put back to the previous commit when it does not. A checkout with changes of its own (uncommitted, untracked or ignored files, or commits not pushed) is not updated in the background; the Updates page and the pop-up mark it "has local changes", and its Update… says first that the changes will be lost.
- b93e753: The "Compacting history · message will be queued" line above the message box is gone: the compaction card in the chat and the line above the box already say it, and a queued message says so itself.
- b93e753: A plugin whose page went missing because the session daemon still runs an older copy of its server half (after a PI WEB or pi package update) is now named: the strip at the top says which plugins wait for the session daemon and asks for its restart, and the Updates page says it in a message of its own. Once the daemon has restarted, from the strip, the Updates page or a terminal, the pages come back without reloading the tab and the strip goes away; a closed strip shows again when a plugin waits again later. The Updates page itself no longer depends on the session daemon, so a daemon left on an older build cannot hide it; the answers you gave its pop-up are kept.
- 2d1bf04: On the Updates page, Update and Try again now say "Starting…" until the machine reports the update, and an update that is running or did not install opens to show the update command's last lines (up to 60), so the reason for a failure can be read in full. A failure no longer stays on the page after its version was installed another way and PI WEB restarted on it, and a page read before that can no longer start a needless reinstall. An update started from the pop-up now shows at once too.
- 04782c2: Updates is simpler. For PI WEB and for its extensions you now choose how new versions arrive, on the Updates page: Quiet (listed on the page only), Ask (a pop-up offers each once, the default) or Auto (installed in the background; what cannot be installed that way is asked about). Your earlier background-update switches and pop-up choice carry over. The page shows a "Restart to finish" group only while a restart is due, with one Restart that restarts only what is needed and names the running sessions it would stop; extensions with nothing new fold into one row; install details sit under "About this machine". The pop-up offers Not now (tomorrow), Skip these versions and "Install new versions automatically", and a machine that updates by hand shows its command with Copy. The strip says one sentence with at most one button and stays away while the Updates page is open. The number on Updates counts only what needs you: failures, due restarts and new versions in groups set to Ask. Mobile data is no longer a setting: on a phone, background installs wait for Wi-Fi, and an Update on the Updates page or in the pop-up asks first while the phone is on mobile data. The background-update checkboxes in Settings → General are gone; the update command stays there.
- e662a98: Windows: the Updates page updates an npm install of PI WEB, and Auto installs new releases there. Because Windows keeps the terminal module locked while PI WEB runs, the update runs only while no session is running (Auto waits until none is). It stops PI WEB, installs the new version and starts it again; if the new version does not install or start, it puts the previous one back. A session whose turn has ended but which still has background runs now counts as running wherever PI WEB names the sessions a restart would stop.

## 2.202612.0

### Patch Changes

- 172fa54: Pi packages (extensions) can be updated in the background too, under their own `autoUpdatePackages` switch in **Settings → General → Updates**, apart from PI WEB's own: npm packages of your own scope with a newer version are installed one by one through pi's package manager, and a new version is loaded once in a throwaway process the way a new session loads it. A version that fails to install or to load is put back exactly (pi installs the previous version again, without touching your settings); each version gets three tries a day, five minutes apart, and a failure that remains is shown on the Updates page with npm's reason until that package changes. The update pop-up no longer offers what the background installs. An extension update applies from the next session, so nothing running is interrupted; on Termux a phone off Wi-Fi waits; and it waits while a PI WEB update runs, as a PI WEB update waits for it.
- 87e8e47: On the desktop, Select now lets you choose archived sessions too: an empty selection takes the group of the first row you choose (before, the Select key always meant live sessions, so archived rows could not be chosen at all), rows of the other group are drawn disabled once one is chosen, and Select all on an empty selection takes the group you are looking at. With a mouse the selection header no longer leaves a dark box over the list's header: the actions sit in the tools card, which says "Choose the rows to act on." until something is chosen; the phone is unchanged. The Machines and Projects search starts empty for each list and machine, says when nothing matches, opens the only match with Enter and clears with Escape, and reordering waits until the search is empty. A long waiting or busy line above the composer ("Running ask_user: …") now uses the chat's full width before it is cut, instead of stopping at 420px.
- 1e26520: The Machines and Projects lists have a search box like the Sessions list: it narrows by name (a project also by its path), shows only what matches, as the Sessions list does, and starts empty when you switch lists.
- 172fa54: The Updates page's **Downloads → On mobile data** row appears only on a phone (Termux), where mobile data is actually spent by that machine; on a desktop it never changed anything.
- 0b6b569: Open session (Cmd/Ctrl+P) now searches every machine, like VS Code's quick open: an **All machines** key narrows it to the selected machine and is remembered; rows come at once from what the browser knows and are refreshed from each machine without moving the rows on screen; with nothing typed the keyboard starts on the session you opened before, so Cmd+P, Enter goes back to it; with a query the best match comes first (title start, a word start, the title, the project or machine, the first message, then how recently you opened it). Up and down move, Enter opens, also on another machine; until you move the keyboard, it goes on looking for the session you opened before as slower machines answer. A machine that has not answered is named under the list, and an empty list says "so far" instead of a plain no; it is read again while the sheet stays open. Rows of every machine name their project, and archived sessions and those whose folder is gone come up when you type.
- a8a2403: PI WEB's own update, reviewed as a whole: the **Update** key of the Updates page and of the pop-up works on the machine you opened PI WEB on (it answered 501 there); the page follows a run under way and shows its end within seconds instead of reading "updating" for a quarter of an hour; one run at a time whoever starts it, and none while a pi package change runs; a run that ends without the new version installed stays a failure instead of being retried every hour; a command that cannot be started is shown as a failed run with the reason; a newer release is offered even while the session daemon does not answer; a machine that cannot start its own update (Docker, `pi-web run`, Windows) shows the command to run there instead of an Update key that is refused; the Update button shows why an update did not start; the version strip only speaks about the server the page came from, and its close button works; the page no longer reloads itself in a loop, or while a sheet, Settings, a draft or a turn in another session is open; and Settings no longer offers Update for a machine that only needs a restart.

## 2.202611.16

### Patch Changes

- The version strip drew "PI WEB is installed, but this server still runs ." with both versions empty whenever the **session daemon** was one build behind, because it read a daemon restart out of the version answer as a web restart. Restarts now come from the machine's state, which carries both versions and knows whether a daemon restart is needed at all; a daemon the web build does not need no longer raises a strip (owner's D2).
- When a process and the page are both behind, one key now restarts everything and loads the page, beside a second key that only loads the page.

## 2.202611.15

### Patch Changes

- A review of 2.202611.14 found real defects in the update state; this fixes them. Updates started from the Updates page and the pop-up now run as tracked updates instead of a terminal command (so the strip says "Updating…", another tab cannot start a second one, and a failure offers **Try again**); one start at a time across the route, the background updater and the fleet; a finished run is cleared only when it is still the one on record; a session daemon that does not answer reads `unknown` rather than current; the page reloads itself only when it is older than its server and a daemon restart is announced in the strip only when the web build needs it; the strip no longer disappears under the phone's navigation page.

## 2.202611.14

### Patch Changes

- dc93ff7: Updating PI WEB is one state per machine that every surface reads: under way, failed (with the command's last lines), waiting for a web or session-daemon restart, installed in the background, available, or by hand. The strip, the update pop-up, the Updates page and Settings can no longer contradict each other, and each update - the background update and the reader's alike - is followed to its end instead of vanishing once its command starts. The pop-up asks only while a release waits for the reader, and never for a version already on its way. A page whose build is newer no longer waits for a tap: it reloads itself when nothing is in the way (no running turn, nothing typed, no open dialog), and shows the Reload strip when something is. Restarting the session daemon is asked only when the web build needs a newer daemon. A pi package update that could not reach the machine says so instead of "Failed to fetch".

## 2.202611.13

### Patch Changes

- 9ce763f: A session with an open goal shows it as a small ring where the tile's state mark goes, instead of a line of text under every tile: amber when a goal waits for you (review, clarification), grey when it is paused or ready to run, and the working colour when a goal says it is running while the session is idle. The goal's state and progress are the ring's tooltip, and on the Goals page. Tiles are one line shorter again and nothing clips on a phone. Plugins can do the same through `state` on a `listLabels` contribution.
- d2dd0e3: A stopped turn's row reads "This turn was stopped." instead of "You stopped this turn.": the same row is written when another device stopped it or a new session was started, so "You" could be untrue.

## 2.202611.12

### Patch Changes

- 49bc751: A machine can update its own PI WEB in the background, without a question or a pop-up. It is off until you turn it on: tick "Update PI WEB in the background from now on" in the update pop-up, or use **Background updates** on the Updates page or **Settings → General → Updates**. An npm install updates by itself; a machine with an update command runs that command with `PI_WEB_AUTO_UPDATE=1` set. Running sessions are not interrupted: the session daemon keeps the old version until you restart it. On Termux a phone that is not on Wi-Fi waits.
- 265bb26: A Stop that arrives late no longer cuts the wrong turn. The page says where it stood in the session when Stop was pressed; if that turn (or `!` command, or compaction) has since ended, the Stop stops nothing, so a turn you started afterwards is not ended and recorded as "You stopped this turn". Every Stop is written to the session daemon's log.

  A turn that was running when the session daemon restarted, crashed or lost power now says so in its transcript: "This turn was interrupted: the session daemon stopped while it was running." The row is permanent and shows on every device. Idle sessions get none.

## 2.202611.11

### Patch Changes

- 95402a4: The authoring guide marks pi-web-goals as archived: PI WEB's bundled `goal` plugin draws the same pages and cards, so installing both gives two pages for one extension. It also points at the merged pi-subagents package for subagents.
- 7483a48: On a phone, Back from a session you picked in the Navigate list returns to that list and stays there; Back again returns to the session you were in before. It used to skip the list, show it for a moment while the earlier session loaded, and then jump into that session. A session being opened by Back, Forward or a link now shows "Opening session…" instead of the list, and going back to a page with no session no longer leaves the last one selected.
- cfe7299: The default light theme is brighter and easier to read: cards, messages and fields are almost white instead of grey, and body, secondary and placeholder text are a step darker. The sign-in page follows.
- d23ef15: A plugin page reads and asks a session's extensions on another machine too. The extension bus routes were missing from the list a machine forwards, so on a remote machine a page saw nothing published and its requests failed.
- 45cdfa7: The default light theme, Material Light, has a clean white background. Its page, panels, cards and borders used Material's lavender-tinted greys, which made the whole app look hazy; they are now pure white and neutral greys. Borders and dividers stand out about as clearly as before inside question and dialog cards, and more clearly on the page, panels and cards and under skill, tool and shell message headers. In every theme, hovering an option in a question card, selecting a line in an extension's dialog and pressing another line now show an accent edge or a pressed fill, where the new light cards hid the fill (the pressed fill is fainter than before on the dark card); in an extension's screen, a line holding a selection highlight takes the selected line's edge and a search match is underlined. The accent colour and the text colours are unchanged; the strip at the top of your own messages shifts slightly with the new hover grey. The sign-in page follows the same palette, and the browser's bar now takes the theme's background instead of staying dark.
- fd8d45b: Raise `minimatch` to 11.0.9 and `glob` to 14.0.6 with workspace overrides, clearing the two moderate Dependabot advisories (a glob-pattern denial of service, and an `AbortSignal` cancellation bypass). Both were reached through dev tooling (eslint, typescript-eslint) and `@fastify/static`. The full suite, the static checks and the build are unchanged.
- 1d7cb02: The desktop navigation panel is easier to scan. The list switch, the project scope and the search float as one card over the list; search, "+ New" and Select share one line; a session row is one line of title over its project, so about one more session fits per screen than before; and the controls there read at one text size. With a mouse, the composer's buttons and a page's toolbar buttons are a step smaller, with slightly larger text. Phones are unchanged.
- 209c083: With a mouse, a row's Actions key in the Machines, Projects and Sessions lists sits on the title's first line beside the state dot, with a larger, brighter glyph, and tree rows in the Files page are 25px tall instead of 32px. Touch screens keep the sizes they had.
- e3b717e: A Pi extension can now tell PI WEB what a session is still doing after its turn ends. It declares a `piweb:states:<name>` channel under `piWeb.bus` in its `package.json` and publishes a list of states on `pi.events`; the session lists and the chat status line then show the session as busy, in the extension's own words (for example "2 runs going") instead of a bare "idle". No PI WEB server plugin is needed, and the same extension is unaffected in the terminal. Subsessions and the background runs plugins already report are shown the same way. Restart the session daemon after upgrading.
- 229b9d7: Fixes from a review of the session lists and the chat view. A session shown under "Project removed" opens on a tap again and keeps its usual menu, and a session that is still running stays reachable when its folder is deleted, so it can be read and stopped. On Windows, a folder's subfolder sessions are listed again and a project path with a trailing separator still claims its sessions. Switching to another view and back keeps the transcript in place however long you stay away, no longer puts one session's position into the next one you open, and resumes loading history that arrived meanwhile. A field in a tall dialog card stays in view while the keyboard opens.
- 8e46116: A wrong access token no longer locks anyone out. PI WEB used to refuse every token from an address for up to ten minutes after 20 wrong ones, so a page that still held a machine's old token used up the allowance in one load and the right token was then refused; 200 wrong tokens from anywhere stopped new sign-ins for everyone. Tokens have at least 32 characters and cannot be guessed over the network, so wrong ones are now simply refused.
- 16daa1b: A PI WEB that reaches another machine for you no longer stops contacting it for 10 minutes after that machine refuses its access token. It keeps asking, so a corrected token works on the next check instead of after a wait or a manual refresh. The machine card still says the token was refused.
- a52c105: A PI WEB plugin page can read what the Pi extensions of the session on screen publish, and ask them, through `context.session.bus`: retained states, events and request/response over the channels the extension's package declares under `piWeb.bus`. See "Reading the session's extensions" in the plugin API reference. The session daemon needs a restart.
- 7ad8f1d: PI WEB is built and checked against pi 1.7. A `!` command whose full output could not be saved now says why, and a session daemon started from a terminal that resumes programs no longer hands that terminal's resume token to agent processes.
- e4cbb8d: Settings → PI WEB Plugins also lists the installed Pi packages that have no PI WEB part, under a **Pi extensions** heading: their name, source and scope, read-only. Before, a package such as a web-search extension appeared nowhere on that page, as if it were not installed. Install, update or remove them in Settings → Pi Packages as before.
- a4901e9: The Gang of Beads preset installs background tasks as one package: `@gang-of-beads/pi-web-background-runs` 0.2.0 loads `pi-background-tasks` itself, so the installers no longer add it separately. An existing installation keeps working and should remove the separate copy with `pi remove npm:pi-background-tasks`; the Background page says so until it is gone.
- 5c6ca6d: A message you send is drawn as what it will become (said, or Queued while the agent is replying) for up to 10 seconds while the machine has not answered, up from 1.5. After that it reads "Not confirmed yet" instead of "Sending…": it is still being tried, and only a machine that says no makes it "Not sent". On a slow or reconnecting link, sends no longer flash a mark and change it back.
- 9a32511: In the Sessions list, a row's state dot no longer sits under the outline of its Actions button: the row now leaves room for the button's inset as well as its width.
- 32f7503: Text that starts with `/` is read as pi reads it. Only an exact pi built-in command, its bare name or its name with the words pi takes after it, runs as a command; everything else is sent as an ordinary message with its normal numbering, queue place and own Take back, and pi decides when the message reaches it: a registered extension command, skill or prompt template runs, and any other text, such as a path like `/home/me/notes.txt`, a name that is no command, or a built-in followed by words pi does not take, goes to the model. Before, such text without attachments was handled as a command (only `/new` followed by words already went as a message): an unknown name answered "Unknown command" and nothing was sent, `/reload now` reloaded the session, `/settings please` was refused, and `/logout openai` signed out of that provider at once. Typed extension commands, skills and templates now show as ordinary message rows instead of command rows. A skill message shows as one message with its arguments and attachments, and Edit and send again puts the `/skill:` name back in front of its words. Built-in commands that only work in pi's terminal stay unavailable instead of reaching the model.

## 2.202611.10

### Patch Changes

- 4dd9814: The Updates page has a **Downloads → On mobile data** row. It defaults to asking before an update downloads on mobile data; **Download automatically** skips the question and **Only on Wi-Fi** labels the Update button with the connection it will use. Wi-Fi and wired connections never ask. The choice is kept in that device's browser storage, so it follows the phone rather than the machine.

## 2.202611.9

### Patch Changes

- 178d0f9: A machine that requires an access token can be added with **This browser**. Paste the token in the Add machine dialog; the page then sends it in the path of every request to that machine, including WebSockets, images, file previews and plugin modules. Before, such a machine only worked with **This server**, and one forced onto **This browser** showed "requires an access token" from time to time and lost its live updates.
- f757b15: The version strip changes announced in 2.202611.5 to 2.202611.7 are in this release; those packages did not contain them. Reload now gets a fresh page past a cached one. When a server process is older than the installed PI WEB, the strip offers Restart alone, restarts that process, and loads the page again once it is current; restarting the session daemon asks first, because it stops running sessions. The sign-in cookie lasts a year, renewed each day you use PI WEB.

## 2.202611.8

### Patch Changes

- A machine's access token now survives the page reading its roster: the list parser dropped the field, so every request the page sent the machine itself still went out unnamed and was refused, however the token was stored.

## 2.202611.7

### Patch Changes

- The version strip asks for one thing, not two: a stale process gets Restart (Reload stays for the page-is-older case), and a restart loads the page again by itself once the process reports itself current. The access cookie now lasts a year and still renews daily while in use, so a browser signs in once.

## 2.202611.6

### Patch Changes

- The version strip restarts the process it names by itself. Reload cannot finish an installed update whose web server is already current: the page stays, the stale session daemon stays, and the strip comes back. Where no plugin contributes the restart action - and on a page reaching this server from another machine - the strip now restarts just that process (`POST api/pi-web/restart` takes `web`, `sessiond` or all).

## 2.202611.5

### Patch Changes

- Reload on the version strip goes past the cache: it navigates to the page with a fresh query string instead of `location.reload()`, which an installed PI WEB answered with the same cached shell, so the strip came back and offered the reload again.

## 2.202611.4

### Patch Changes

- d0e574a: A chat attachment goes into the workspace as a raw upload instead of riding the prompt as base64, so an APK or a video larger than about 48 MiB is no longer refused with 413. The message carries the workspace path instead, and a page without a workspace warns when its attachments exceed the request ceiling. A 413 now says the machine's limit in MiB, and a refused send returns the words and files to the composer whether or not a draft was already typed.
- 0ee4108: A card of several questions that you leave and come back to, by opening another session or reloading the page, continues at the first question you have not answered yet. It used to open on its first question again: the answers you had given were kept, but it looked as if they were gone.
- c1870b3: A conversation whose rows are short enough to fit several screens of history in less than a phone screen no longer makes the page jump. The reader's window kept only 400 rows, which on such a session was shorter than the top prefetch, the viewport and the bottom prefetch together, so both ends stayed "near" at once: reaching the bottom loaded the tail and trimmed the top, reaching the top pieced the earlier rows back and trimmed the bottom, for ever. The window now keeps up to a thousand rows, which leaves room for both ends, so a session that reached both stops asking. Long histories still trim.
- c3b9569: A machine this page reaches directly can be given its access token, so a page and a machine that both require a token can still talk: the token travels as an Authorization: Bearer header, since a cookie does not cross origins. The machine dialog asks for it on either connection, and the address of a page no longer needs to be trusted on its own.
- 8ead74a: The transcript starts reading earlier messages six screens above the reader instead of three, so the next page arrives before the reader reaches the top.
- Report an unconfirmed fleet operation honestly when its response is lost, rather than claiming the server did not start it.
- 478a9ce: A session whose folder is gone is now listed in Archived, pinned or not, with "Folder missing" under its name: in Navigate instead of among your active or pinned sessions, where it could not open, and in session search, which did not list it at all. Nothing is moved: its pins and files stay, and it returns to its place once the folder is back. Tapping it opens its menu, which offers **Continue in another folder…**: the whole conversation is copied as a new session into a folder of the project you choose that exists - a project whose own folder is gone is offered too, for a live folder of its own, and the copy opens once it is written, leaving the original where it is. In Navigate the menu also keeps its pins and offers Mark as read when it is unread, which is new, and Archive when it can be archived; once archived it opens read-only, as any archived session does. Session search's menu offers Continue and its global pin. To a plugin's sections and labels such a session reads as archived, as it is listed. A session saved by an older pi is upgraded in the copy. A folder PI WEB cannot look at, such as one on a network mount that stopped answering, no longer counts as gone: its sessions stay where they are, and starting, continuing or opening a terminal there says the folder could not be looked at.
- 9da31ab: Opening the keyboard keeps a transcript that was at the bottom at the bottom, and no longer loads newer messages as you type. The resize now lands in the same turn instead of waiting for a frame that a recent tap could cancel.
- 52dedaf: Tracking pi 1.6.0 (from 1.5.2) for the coding agent and its AI package.
- cc5394e: The plugin-API declaration baseline now compares every emitted file, where three of twelve were held before, so a change to the other nine no longer passes unseen. The two unreachable `plugin-api.d.ts` / `server-plugin-api.d.ts` shims are gone from the repository and the tarball, `alpha` follows each plugin-API publication instead of naming an old build, and the plugin-API package's own `build` script runs the root command instead of repeating it.
- 858c3fc: The Gang of Beads preset installs `@gang-of-beads/pi-subagents` alone for subagents. Its PI WEB half moved into that package, so `@gang-of-beads/pi-web-subagents` is deprecated and no longer part of the preset; installing both loads the same extension twice.
- d6d5130: A session recorded in a folder inside the one you are looking at opens from the list that shows it. A project's list covers its whole directory tree, so such a row was listed under the folder above it, but opening it looked for the session only in that folder's own directory and answered "Session not found". A session recorded in the folder itself still wins over one in a subfolder of it.
- 15c7dd5: A session no listed project holds any more shows in Archived, the way a session whose folder is gone does, and says "Project removed" under its name instead of listing under no project at all.
- 5c38199: Wrap long skill names and paths inside their cards without truncating the text.
- 6fd6af0: Long sessions hold up the session daemon less. Each status built the session's whole context twice to report its context usage, and copied every entry just to count them; it now builds the context once and asks pi for the count. On a copy of a 67,000-entry session, the pause between a tool's result and the next model request fell from about 530 ms to about 375 ms, and the longest stall other sessions waited behind fell from about 510 ms to about 340 ms. Every value a status shows is computed exactly as before. Restart the session daemon after updating to apply this fix.
- cc5394e: Releasing now refuses a tag that disagrees with `package.json` in the core workflow too, as the plugin-API one already did, so a tag pushed on the wrong commit cannot publish and label a different version. Release jobs also pin every third-party action to a commit and no longer keep the git token in the checkout, and the plugin-authoring example says which surface and storage pi-goal 1.0 uses and that the bundled `goal` plugin supersedes the separate package.
- 8ead74a: Tool outputs, diffs, thinking, skill bodies and the model error detail keep their open state while the transcript is rebuilt. Reading earlier messages rebuilds rows; a diff held in the card reopened itself on every rebuild and an output the reader had opened closed again. Their state now lives in the transcript beside the message group disclosure (r218).
- 23e526c: Switching the view away and back keeps the transcript where it was and loads nothing: a scroller with no box is remembered (a follower comes back at the bottom, a reader at their place) instead of reading as an unfilled viewport that pulls an earlier page.

## 2.202611.1

### Patch Changes

- 7a31a29: Allow plugins to offer a close button on their composer status messages. Plugins keep control of when a message is dismissed or expires; messages without a dismiss action are unchanged.
- 85ff4a8: When the main pointer is a mouse or trackpad, Enter sends and Shift+Enter starts a new line at any window size or zoom; a narrow or zoomed-in computer window no longer turns Enter into a new line. Where the main pointer is a touch screen, Enter keeps starting a new line, because a touch keyboard has no Shift+Enter. An Enter Key Behavior chosen in Settings → Keyboard still applies.
- 7154e44: The Git page no longer offers New worktree. The checkout it made was listed nowhere on a touch screen since the workspace sheet was retired, so the button goes with it. Worktrees you already have stay as they are, and the Git plugin's server side is unchanged.
- 495fe30: Require Pi Coding Agent 1.5.2 or newer, including large-file tool, session lifecycle, OAuth and provider fixes. The session daemon waits for pending credential writes before orderly exit so refreshed tokens are not lost.

  Follow Pi's new idle cache-warming default: eligible caches may be refreshed for up to 30 minutes between runs; explicit global Pi settings still take precedence. Warming costs are retained without making untouched sessions recent in the list or invalidating an open session-tree action when only warming records changed, and /tree opens on the most recent real entry, when there is one, rather than a warming record. Keep each queued message's sender on Pi 1.5.2, including photos sent together without captions and messages that image resizing or an extension rewrites; a message whose sender cannot be proven stays unlabeled instead of taking another message's. Taking back one queued message keeps the others in their order; while the agent works they are handed to it to read at its next step, like any message sent while it works.

  Increase the repository's Compose stop allowance and deployment examples to the drain time plus 20 seconds (80 seconds with the default drain), leaving time to save refreshed credentials. Existing containers need an explicit update/recreation to adopt the new allowance.

  After installing the update, restart the session daemon and the web service in an idle window, and reload open pages.

- 834b608: On a touch screen, text selected in a message no longer leaves its handles and Copy bar over the session list, Settings, an expanded page or another page once you leave the conversation, and coming back no longer brings the old selection back. The earlier fix never worked for a selection made by hand, because Chromium reports one inside the app's components as collapsed.
- 55cb6bc: Open standard navigation from the session title instead of a separate project picker, using the side panel on desktop and the navigation page on phones. The title entry follows the same list layout preferences, including two tiles per row, and navigation overlays keep focus inside and close with Escape.

  Retire the legacy built-in workspace-management sheet: its list of a project's workspaces and worktrees, removing a worktree, and its workspace labels and per-worktree trust/details controls. Another folder of a project is still listed in keyboard session search; on a touch screen, add it as a project. Existing folders, Git links, sessions and saved trust decisions are unchanged; plugins can provide their own workspace pages through the existing generic APIs.

- 7ec29db: The list of all sessions on a machine, which a phone opens on, ranks sessions with replies you have not opened first, as a project's list does; they were ordered as if read. The session search ranks them the same way.

## 2.202611.0

### Patch Changes

- c7b5500: Speed up session-board refreshes on machines with many workspaces and stored sessions by sharing only in-flight store scans and checking folder presence once per matching folder, while keeping each workspace's own session-directory snapshot current. Restart the session daemon after updating to apply this fix.

## 2.202610.27

### Patch Changes

- 011ad0d: Long-pressing the empty composer on Chrome for Android opens Paste above the composer again. Before, the press often placed the caret with no Paste to tap, or selected the "Message pi…" hint and opened Paste in the top-left corner of the screen.
- e8a4f0a: The license file names the Gang of Beads contributors. The MIT notice for code PI WEB carries over from earlier work is in a new NOTICE file, which ships with the package.
- 7dc8f88: Rename a project from its **⋯** menu: a project's name is its folder's name, so **Rename** renames the folder. Its sessions, archived sessions, unread marks, saved trust decisions and any project inside it follow, and the links between Git repositories and their worktrees are repaired where the move broke them, for every repository inside the folder, a project or not. The dialog lists what has to stop first (a working session, an open terminal) and refuses a name already taken, or a change of letter case alone on a disk that ignores case while workspaces are inside the folder; a rename that fails partway puts everything back, the folder's name included. Plugin authors: a workspace provider may implement `relocate` to repair its own links after a rename. Restart the session daemon after updating; a machine whose daemon was not restarted shows **Rename** disabled and says why.
- b2b57ea: A project you open is trusted unless you say otherwise: in the Add project dialog, **Trust this project** starts checked for a folder with no saved trust decision, and adding the project saves the choice. Each project's **⋯** menu has a **Trusted** switch, as each workspace's menu does, and a workspace's menu opened with a long press or a right-click now shows its trust instead of an unset switch.
- 9f921ce: On a machine whose `defaultProjectTrust` is `never`, the Add project dialog's **Trust this project** box starts unchecked for a folder with no saved trust decision, and adding the project saves nothing unless you check it. Other machines keep the box checked by default.

## 2.202610.26

### Patch Changes

- 8ecff4e: Dependencies with published security fixes are updated: diagrams draw with mermaid 12.2, which brings KaTeX 0.18 and DOMPurify 3.4.17; the web service and the session daemon run fastify 5.12.8 with fast-uri 3.1.9 and 4.2.3; the client is built with Vite 8.3. Restart the session daemon and the web service, and reload open pages.
- 5e1776c: PI WEB now runs sessions on Pi 1.5 and needs Pi Coding Agent 1.5.0 or newer: a "Do not trust" saved for a project folder holds even when the folder has nothing that needs trust, extension renderers get pi 1.5's `keyText` and `keyHint`, TypeBox features outside JSON Schema (`Type.Refine()`, codecs) no longer constrain extension tool arguments, a model whose arguments are rejected reads pi's new wording, and a session with no saved or scoped model starts on OpenAI's new default, `gpt-6.1-sol`. Restart the session daemon and the web service, and reload open pages.
- ec60605: A text file that is not UTF-8, such as a `.txt` saved as Windows-1252 or UTF-16, now uploads to a workspace with its bytes unchanged. Before, the upload was refused. Restart the web service.

## 2.202610.25

### Patch Changes

- dc25e32: A compaction that fails now stays in the conversation, after a reload and on every device, with pi's reason and how full the context still is. Before, an automatic compaction that failed left nothing on the page, and a failed `/compact` left two rows that a reload dropped.
- 8411a0d: On Android, the composer now tells the keyboard where its caret is when the caret sits on an empty line or the composer is empty, also after the composer scrolls, instead of reporting the top-left corner of the screen.
- 13b2f11: When a session opens, the composer shows its model and thinking-level buttons at once with a loading spinner until the session's status arrives, instead of an empty row that filled in later; if the status cannot come (for example a new session the machine refused to start), the buttons stay still and read "Model unknown" and "?".
- 86c44dd: The Add project dialog has a search field that finds folders in the current folder and up to three levels further down, and marks folders that are already projects with an **Already a project** button that opens them. Adding a folder that is already a project keeps that project in its place in the list instead of moving it to the end.
- 6ca97db: A conversation you follow now stays at the newest messages when several arrive at once, such as follow-ups answered together, instead of stopping about a screen short with the rest piling up below. Only your own scrolling stops following (a wheel, a drag, the keys, or keyboard focus moved up into the conversation); a jump that comes with no input of yours, such as find in page, is brought back to the newest messages.
- 1d52e52: On macOS and Windows, the session daemon starts again after a reboot that gave its old process id to another program (#73). Before, it took that program for the previous daemon and refused to start until its ownership marker was removed by hand, so every session page answered with errors. It now watches the marker's heartbeat and takes over once the heartbeat has not changed for 30 seconds.
- ff5da34: On Windows, the session daemon now waits a moment when another program, such as a virus scanner or a second daemon checking ownership, has its ownership marker open. Before, it missed that heartbeat, could fail to start while taking over a stale marker, and could leave its marker behind when it stopped.
- 32b599f: Plugin routes answer with a file through `reply.sendFile(handle)`: PI WEB sets `Last-Modified`, answers byte ranges (whole files when `If-Range` names another version), sends exactly the file's length, and closes the file when the answer ends or the browser leaves. `reply.send` takes a string, bytes, or a Node stream; other async iterables are no longer accepted.
- d19ef92: Stopping a streamed file preview (a video or audio clip, or a download) before it starts playing no longer crashes the web process on Node.js 25 and marks the local machine offline; the file is closed as soon as the browser leaves instead of on garbage collection.
- 3b39519: The Files page shows photos, videos and audio in stages, so a slow link shows something at once: a photo appears as a blurred outline, then a small image, then whole; a video shows its cover, length and size and starts on ▶; audio shows its length and size. The outline, small image and cover are made with the machine's own ImageMagick or ffmpeg and cached; a machine without them, or a file they cannot read, still opens whole, and a preview that does not arrive is asked for again by itself. Previews from remote machines stream as they arrive, so a slow machine's photo no longer has to arrive whole within 30 seconds, and videos there no longer fail above 10 MB and can be seeked. Downloads are no longer compressed, so the browser shows their size and progress. Plugins get `files.stagedFile` in the browser and `reply.sendStage` on the server, and `files.limits.streamPreviewBytes` is renamed `mediaPreviewBytes`.
- 3740cf0: The README now says that your phone, tablet and laptop reach the same sessions remotely over your tailnet, wherever you are.
- 9cc3965: Coming back to a session you left partway through its history, by switching sessions (also from another project) or reloading the page, returns you to the message you were reading instead of the newest messages. Messages that arrived meanwhile are below it, counted when they are not loaded yet, and scrolling down reads on to them. A session you left at its newest messages still opens at the newest.
- f7606fc: When a newer PI WEB is installed but the server has not been restarted (for example after `npm install -g` without `pi-web restart`), the strip above the session now says so, naming the web server or its session daemon, and offers Open Updates to restart (with another machine selected, it names the machine serving the page instead), instead of an endless Reload. The strip keeps its Reload button, and you can close it until the versions change.
- 24993fe: On a touch screen, text selected in the conversation is let go when the navigation page, Go to, the context sheet or the session switcher opens over it, so its selection handles no longer stay on screen over the page that covered it.
- dc43b4e: On Termux, an octal `umask` line after the exports in a PI WEB service's run script no longer stops `pi-web restart` and `pi-web doctor`, and `pi-web install` keeps it when it writes the script again, as long as the rest of the script is PI WEB's own.
- b70a8e8: On Windows, PI WEB no longer fails to save its own state when something has the file open for a moment, such as PI WEB itself reading it, an antivirus scan, the search indexer or a backup tool: the save waits up to about a second. Before, a message sent while the agent worked could stay waiting instead of reaching it, and saving unread marks, archived sessions, projects, pins, plugin storage or machine access could fail the same way.

## 2.202610.24

### Patch Changes

- 1e73a36: `pnpm dev` and the screenshot capture script no longer crash on startup with `Cannot access 'PINCH_ZOOMED_SCALE' before initialization`: the constant is declared before the class that reads it while the element upgrades.
- 411150b: Scrolling through a long session no longer jumps between the beginning and the end. Scrolling down through history reads the next page and extends the window instead of replacing it with the newest messages; only the jump to the newest still does. An earlier page that arrives after the window has moved keeps the window instead of collapsing the transcript, and a refresh or reconnect no longer pulls a reader who is reading history down to the newest messages. The captions say "loading" only for the page on its way: above the window, "Earlier messages load as you scroll up", and below it, how many newer messages are there.

## 2.202610.23

### Patch Changes

- 0ae8d7d: Without a service manager, `pi-web doctor` now warns when the data directory, the config file or the pi agent directory is on the container's own filesystem or in memory: such a directory is writable, so it passed the check before, but its contents are lost when the container is recreated. Mount a persistent volume there, or point `PI_WEB_DATA_DIR`, `PI_WEB_CONFIG` or `PI_CODING_AGENT_DIR` at one. When the mount table cannot be read, doctor says it could not tell.
- c8278cc: The install guide now says how to keep `pi-web run` running under a process manager such as PM2 or supervisord: one copy, the stop signal to `pi-web run` only, and enough time for the session daemon's drain, with a PM2 command that sets this up (`--interpreter none`, without which PM2 reports PI WEB online while it never starts) and the supervisord settings.
- eda3b73: On Termux, when `pi-web restart` or `pi-web doctor` refuses a termux-services run script that was edited, it now names the line that does not fit, such as an added `umask 077` or a line PI WEB writes differently, and says where a line of your own belongs instead: in the startup file of the login shell the service starts through. The FAQ has the repair steps.

## 2.202610.22

### Patch Changes

- b147f0d: Scrolling back through a session with long agent turns holds your place better when a page of history lands. An earlier page is now at most about two pages instead of the whole rest of a long turn, so it loads faster and no longer pushes the rows you are reading out of the window in the long sessions we tested, and rows that join an open group of tool steps above you no longer push you down. On a phone, the transcript no longer jumps under your finger when rows leave the top of the window.
- a8db7be: The README's "Why PI WEB?" now says that your Pi packages, extensions, skills and prompt templates work in PI WEB as they are, that PI WEB plugins extend the page, and that machines in different places work together on one page over Tailscale, each opened over HTTPS from any of your devices.
- f974852: Leaving the update pop-up no longer stops **Update all** after the package already updating: the other Pi packages keep updating, and that machine's Updates page shows how each one went.

## 2.202610.21

### Patch Changes

- 869a8ae: Dropping a file on the message box attaches it and nothing else: a dropped HTML, Markdown or other text file no longer also pours its contents into the message. Text dragged from a page still lands in the box.
- 081598d: Scrolling up through a long session no longer throws you back to the newest messages or leaves you at "Loading earlier messages", and the conversation no longer pulls back against your wheel or swipe for half a second after each page of earlier messages arrives.
- 8d30173: Scrolling up through a long session no longer stalls on pages with images you sent: those images load when they come into view, as tool-result images do, and earlier messages start loading three screens before the top, the next page as soon as one arrives. Edit and send again and the composer's history still bring the images back, fetched when you use them: Edit and send again brings the words back at once and the images join when they arrive. Opening an archived session to look at its images no longer starts it. This changes the session daemon: restart the session daemon and the web service, and reload open pages.
- e355bb4: The Goal plugin's docs point to pi-goal's new home, [Gang-of-Beads/pi-goal](https://github.com/Gang-of-Beads/pi-goal), installed with `pi install npm:@gang-of-beads/pi-goal` (1.0.0 or later). Versions up to 0.2.2 were published as `@light4/pi-goal`.
- baaf5f6: Reopening PI WEB no longer downloads each plugin's module again before the session appears: the browser keeps a plugin's module for its content revision and fetches it again only when the plugin changes. Another machine's plugins are kept once that machine runs this version. On a slow phone link (1.6 Mbps) a relaunch now shows the session in about a second instead of five. Restart the web service and reload open pages.
- e355bb4: The Gang of Beads preset no longer installs `@gang-of-beads/pi-web-goals`: it was written for the earlier pi-goal and reads goal files pi-goal 1.0.0 no longer writes, and PI WEB's bundled Goal plugin now draws pi-goal's pages. Remove it from an existing install with `pi remove npm:@gang-of-beads/pi-web-goals`, then restart the session daemon.
- 07d2afc: A message you send shows in the conversation at once like any other message. "Sending…" appears only when the machine has not answered within 1.5 seconds, with Take back, and "Queued" shows only while the session is working; "Received" is gone. Take back stays on a message until the agent has it, whether or not it wears a mark. Your messages keep the order the agent takes them in, including two sent quickly where only one has been confirmed. The first message to a session after the session daemon starts no longer waits for the session's extensions to load: the machine takes it at once and opens the session afterwards, and if the session cannot open, the message comes back to the composer with the reason. Restart the session daemon and the web service, and reload open pages.

## 2.202610.20

### Patch Changes

- d4451b6: Add the bundled Goal plugin for the pi-goal extension: a Goals page per project that lists goals with their TODO progress and adds, runs, pauses and reports on them through `/goal`, a read-only All goals page, the open goal on each session tile, and transcript cards for pi-goal's tools. It needs pi-goal 0.2.2 or later.

## 2.202610.19

### Patch Changes

- 0717a70: A browser plugin that throws while the page draws no longer stops the page from updating: its own part is left out, or a page or settings section shows "could not be drawn" with the reason, and the error is logged in the browser console once.
- fdadb5b: With machines that do not answer, the Machines list no longer marks working machines Offline when the page is reached over plain http: what the page reads on its own about a machine you are not browsing gives up after 8 seconds, and a check that got no answer is checked once more before it reads Offline. The machine you are browsing keeps its longer limits, so if that machine is one that does not answer, the page can still wait on it. Over plain http, where a page gets six connections to the PI WEB server, what the page reads on its own about machines now uses at most one connection per machine and four in all, so at least two of that page's connections to the server stay free for what you open, and a read that runs out of time ends that machine's other waiting reads of this kind. Over HTTP/2 nothing is held back.
- 846ffc2: Machine cards show one of three states: Online, Offline or a red Error, with the reason on hover. A Machines list checks every machine once each time it comes into view, and a check finishes even after you leave the list, so the next visit opens on fresh answers. A machine that does not answer within 8 seconds reads Offline at once; the yellow "Trying to sync" and the "Checking…" ring are gone, and nothing checks on a timer. Browser plugins listening to the fleet's machines now start one round of checks instead of keeping them running; `fleet.refreshMachine` checks a machine again.
- 00c9fb9: Browser plugins can now add to the Navigate page's Machines, Projects and Sessions lists: draw their own line on every tile (`listLabels`), add entries to every tile's menu (`listActions`), and group a list into sections (`listSections`). A plugin decides what it draws, offers and groups, for example disk use on a machine, "Open in editor" on a project, or projects by client; PI WEB keeps the tiles one height, puts plugin entries before Remove, Close project, Archive and Delete permanently, and folds and reorders the sections as it does the session sections. Session sections also apply in the session search. The Machines list takes only the plugins this PI WEB serves itself. With no such plugin, the lists look as before.
- 3b34a7a: Browser plugin pages can now tell whether they are on screen: `host.shown()` answers it, and the `page-shown` and `page-hidden` events tell the page's own plugin when it changes (another page selected, the phone showing the chat, a dialog or the Navigate page over it, another workspace, a hidden browser tab). Files, Git and Terminal poll only while their page is shown. Every workspace page now gets `context.session` (`id`, `cwd` and the session file `path`) while a session of its workspace is open; `context.session.runCommand` is now optional and present only for a plugin that declares `sessionCommands`, so a plugin that calls it writes `context.session?.runCommand?.(...)`.
- 9b21254: PI WEB now runs sessions on Pi 1.4 and needs Pi Coding Agent 1.4.0 or newer. With it, a session opened again, or moved in its session tree, gets the tools of extensions installed after it started; a session keeps working after pi recovers from a reply cut off at the model's output limit; and compaction and branch summaries no longer fail when the model reasons at length. Pi's `codemode` tool now waits up to a minute for a free worker instead of failing, and every session on the machine shares the workers: `PI_CODEMODE_MAX_WORKERS` in the session daemon's environment raises the limit of two. Restart the session daemon and the web service, and reload open pages.
- b66ef11: Browser plugins' session sections (`sessionSections`) now follow the same rules as `listSections` on the sessions list: one ordering and scope, and a claim that throws is left out and logged once. The plugin API reference maps which entry points draw on which list, and says why workspace labels stay the way to label the workspace list.

## 2.202610.18

### Patch Changes

- 40132b6: Plugins that draw code blocks, such as diagrams or media players, draw them while the session is still working: in earlier replies, and in a reply whose tools are running. Only a reply the agent is still writing waits until its text is complete; before, every claimed block in the conversation stayed plain code until the turn ended (#60). Plugin message buttons also learn which reply is still being written (`row.streaming`), as documented.
- ed02634: On a phone, the page stays as wide as the screen. After Back, Chrome on Android could lay the page out wider than the screen: Settings and other pages ran off the right edge until they were dragged sideways or reloaded. Pages, dialogs and menus now fit the part of the screen that is visible.

## 2.202610.17

### Patch Changes

- 8fecf5f: Add an optional access token for the web/API. With `PI_WEB_ACCESS_TOKEN`, `PI_WEB_ACCESS_TOKEN_FILE` or `access.tokenFile` set, PI WEB serves only a sign-in page and its PWA metadata until a browser signs in (a 30-day cookie renewed on use) or a program sends the token as a bearer or `X-PI-WEB-Access-Token` header. Rotating the token through the token file needs no downtime, `pi-web doctor` reports the gate, and a gateway reaches a gated machine with This server and that machine's token.
- 4d6c627: Archiving an idle session no longer makes the next session daemon restart report it as an interrupted run, and sessions archived on an earlier version are not reported once more after the upgrade.
- cfa0b38: Keep a new session creating when its machine takes longer than the request deadline to start it, for example while a startup extension waits on a question. The row keeps saying it is creating, its startup question stays on screen and answerable, and the page asks again under the same creation instead of reporting a failure; after a reload, a new session still being created comes back the same way, even one with nothing typed yet, and a link to a new session this page is not starting says so instead of saying the session no longer exists. A session being created is also listed under All projects and in the quick switcher, and opening it there moves the page to its project. The machine answers every repeat with the one session it is making, so retries no longer create extra sessions, and the first message is sent once, to that session. A refusal, or a machine that no longer lets the page in, still says it failed and why. Restart the session daemon to apply; until it is restarted, a create that outlasts the deadline fails as before.
- d0b7658: An open file no longer slides its first lines under the file's header when it changes on disk, and the view stays on the line you were reading, also in files with Windows line endings and when one write changes lines above and below it. HTML and PDF previews now fill the viewer instead of a short strip.
- 23d4b4f: A tool-result image that cannot load no longer makes the transcript jump. The image keeps one box while it loads, retries or fails, and the box says what is happening. Retries wait 2, 4, 8, 16 and 32 seconds and pause while the machine is unreachable. When the machine is back, every image that did not load tries once more by itself. After the last try the box says "Did not load". Tapping a box that says the image did not load tries again at once. Before, the page fetched the image again many times a second while the machine was down.
- 92f18a6: Offer to install PI WEB as an app on phones and tablets. A dialog, like the update offer, opens once per page load when no other dialog is open: on Android it opens the browser's install prompt, on iPhone and iPad it shows the Home Screen steps and points at the Share button, and on a plain-HTTP address it explains that installing needs HTTPS (iPhone and iPad still get the Home Screen steps, with a note that HTTPS works better). "Later", or closing the dialog, hides it for 7 days; "Don't show again" hides it for good.
- b663a05: The Machines lists in Navigate and Settings now open with each machine's last known state from this browser instead of "Checking…". The state stays as it was while the first check runs and changes only when the machine answers, answers with an error, or goes Trying after 10 seconds and Offline after 30 seconds without an answer; a remembered Offline, Unknown or error does not turn to Trying before the machine has answered. Trying is remembered too, so a machine that stopped answering opens on Trying next time, not Online, and leaving the list and returning keeps each machine's state. "Checking…" appears for a machine with no state kept in this browser for its current address on this PI WEB server, or none from the last 7 days. Browser plugins still see a machine as `checking` until it answers the page's check, including while the checks are paused. In both lists Offline now reads in grey rather than red, and "Checking…" shows a hollow ring in the theme's accent colour.
- 2c963e8: Draw no scrollbar on any page that scrolls as a whole: the session list, the pages plugins draw, Settings, Go to, the session tree, Clean up sessions and the full-screen sheets, as the conversation already did. On Windows, Linux and Macs set to always show scrollbars the rail pulled each page's right edge in from the bar above it; on phones the scroll indicator no longer crosses the content. Wheel, trackpad, touch and keyboard scrolling are unchanged; code blocks, tables and other boxes inside a page keep their scrollbars, and Windows high-contrast mode keeps every scrollbar. A session list column narrowed below one tile's width now fits its tiles instead of cutting off their right edge.
- 70a05a1: The installers, the Updates page's update command and `pi-web doctor` pass `--allow-scripts=node-pty` only when the host's npm knows that option (npm 11.15 and later, and npm 12, which needs it), so updating with npm 11.6 to 11.14 no longer prints npm's "Unknown cli config" warning. An npm that could not be asked still gets the flag.
- 72a76e3: The Updates page now lists the pi packages installed for the machine's user, says which have a newer version, and updates them from each row's own Update key or all at once. One pop-up per machine, "Updates on" and its name, now offers both PI WEB's own update and pi package updates, with "Remind me in" 1 hour, 1 day or 1 week, "Don't remind me about these versions", and a per-machine checkbox for the package lines. Plugins can end a list row in its own button or checkbox, and draw a checkbox on its own with `ui.renderToggle`.
- 3061c1a: Draw plugin buttons and plugin message fields 36px tall on phones too, the height of the bar and composer keys, instead of 44px. On a touch screen each button, message field and send key still answers a 44px touch, and buttons have slightly narrower side padding, so plugin status pages look like the rest of the app. A button label in a narrow row now wraps between words instead of splitting a word such as "Stop" across two lines.
- cc9224e: Installing PI WEB with npm no longer lists PI WEB's own `prepare` script among the install scripts npm warns about: the published package carries no install scripts of its own.
- 94509dc: Archive, restore, delete permanently, close project, remove machine, remove Pi package, remove page access, session cleanup and remove workspace now act at once with an Undo bar instead of a confirmation dialog. The item moves where it will be (an archived session into Archived) and goes back with the machine's reason if it refuses; everything that cannot be undone on the machine is held for the five-second Undo window and sent only when it ends, with any warning (such as uncommitted work in a workspace) shown in the bar. Archiving the session you are reading, directly or through a session cleanup, keeps it open, read-only, with its Restore strip.
- d5781af: Run PI WEB in a single container without a service manager. `pi-web run` starts the session daemon, waits until it is ready, then starts the web/API server, and stays in the foreground: a stop signal drains the sessions, a web/API server that exits is started again while sessions keep running, and a session daemon that exits ends the run with a non-zero status. On Linux without a running systemd, `pi-web install`, `start`, `stop`, `restart`, `status` and `logs` now say how to run PI WEB instead of failing on `systemctl`, the Updates page no longer offers a restart or an update it cannot perform, and under `pi-web run` it says on the page to update the image or package and restart the container or the `pi-web run` process; on Windows it says how to update there. `pi-web doctor` there checks the data, config and agent directories, the session daemon's socket, PID 1 and the bind address instead of a service plan. A missing terminal module (`node-pty`) no longer stops the session daemon: terminals say they are unavailable while sessions keep working, `node-pty` is an optional dependency so a failed native build no longer fails the whole npm install, and doctor warns instead of failing and names the build tools it needs. An npm update whose `node-pty` build fails therefore completes too, and PI WEB restarts without terminals until the build tools are installed and PI WEB is reinstalled. See "Run in a container" in docs/install.md. Restart the session daemon to apply the terminal change.
- 629f1ad: Stop a session daemon in one container from taking over a data directory that a running daemon in another container still uses. The owner now records its host and PID namespace and refreshes a heartbeat every 10 seconds; a daemon in another container that finds a live owner exits with an error naming that host, and takes over only after the heartbeat has stopped for 30 seconds. A clean stop still lets the next container start at once, and a daemon on an ordinary Linux, macOS or Windows host or in a WSL distro starts as before. Linux systems that run in their own PID namespace, such as ChromeOS Linux, LXC, Incus, Proxmox and NixOS containers, and Flatpak or firejail sandboxes, are treated as containers: they wait about 1 second at every start and about 30 seconds after an unclean stop. A daemon that finds another daemon recorded as the owner stops serving at its next heartbeat and exits with an error naming it, so hosts that share or sync one data directory now refuse to start or stop each other; never sync a data directory between hosts. The bundled Docker setup now gives the session daemon 70 seconds to stop, enough for its shutdown drain. Restart the session daemon to apply the ownership changes; for the bundled Docker setup, run `pi-web-docker update`, which also applies the longer stop time.
- 315b793: Offer restarts only when the services installed for this user run that PI WEB: Restart web and Restart session daemon on the Updates page, and Restart in Settings → Machines, whose rows show only the keys the machine offers and say why for the others, and whose Update every machine and Restart every machine send only the machines that offer them. A second PI WEB on the same account, started by hand or from a terminal, no longer offers a restart, a computed update, or an update command inherited from the installed services that would restart the other installation and stop its sessions; it says to restart it the way it was started. Development installs (`pi-web install --dev`) restart and update with the CLI.
- f5cd4ce: Answer a message sent right after Stop. While the stopped reply or tool call is still ending, a new message now waits in the queue and starts its own turn once the stop has finished, instead of being handed to the turn being stopped, where it could get no answer. The status line says "1 message starts a new turn after the stop" meanwhile. An extension command sent then still runs at once. Messages that were already waiting when Stop was pressed still come back to the composer. Restart the session daemon to apply.
- 6454f42: System messages in the default dark and light themes are now a quiet grey-blue instead of dark red (pink in the light theme), so a system message no longer looks like an error.
- fd3354d: The browser now reads only the typed answers a machine gives for a missing session, a folder it cannot add as a project, a refused workspace file and a route it does not have. A machine running PI WEB older than 2.202610.1 shows its raw error text for these instead; update PI WEB on that machine.
- 4312e21: Run the Updates page's update and restart commands even over a slow connection. The machine now types the command into its new terminal itself, once the shell has drawn its prompt, instead of waiting for the browser to reach the terminal, so a phone on a slow link no longer opens an empty shell that says "did not run: The terminal did not open in time". A machine that refuses the terminal says why; when the machine does not answer, the page says the command may have started and opens the Terminal page to check before running it again. Restart the session daemon to apply; until then the page types the command as before, waits longer for the terminal, and when it still cannot, says so in a dialog that names the machine and shows the command, wrapped between its words and ready to copy, with Open Terminal to take you to that machine's shell.
- 6f7ed85: Keep the session daemon and the web server running when a client hangs up on a WebSocket upgrade before it is answered. An upgrade to a route the process did not have (for example a newer web server reaching an older session daemon) could crash the daemon and stop every session on the machine. Both processes now guard every upgrade socket, and the lockfile moves `@fastify/websocket` from 11.3.0 to 11.3.4, which guards the same socket upstream (since 11.3.2): Nix and other builds from `pnpm-lock.yaml` were still pinned to the unguarded 11.3.0, while npm installs already resolved a guarded release.

  A web server newer than its session daemon no longer retries the daemon's missing server-facts route every few seconds: it checks the daemon's version first, backs off to once every five minutes, and connects as soon as the daemon restarts onto a version that has the route.

- 93585a7: On Linux, the session daemon no longer freezes or grows to gigabytes of memory when a large folder such as `node_modules` is deleted or installed inside an open session's folder. It now watches only the folders whose changes the file and git panels show, instead of every file, so it stays responsive and light. Those panels still refresh on their own when files or git state change.

## 2.202610.16

### Patch Changes

- b4bf4c3: While a dialog or sheet is open, the page behind it can no longer be reached by keyboard, by screen reader or by assistive clicks. With a dialog open over a sheet, only the dialog responds. The status row and the spoken connection and navigation announcements stay live.
- bc21b05: `/changelog` now shows each of pi's three newest versions folded under its version heading, so the answer stays short on a phone. Tap a heading to open its entries; the line about older entries stays below.
- 87ef609: `/copy` shows nothing when the copy works. When it fails (the browser refused the clipboard, no reply yet, or the session still opening), the message shows only in the session where you typed `/copy` and goes away after three seconds.
- d77673c: Screen readers now announce the Go to destinations and the projects in the "New session in…" sheet as buttons in a list. They were announced as list items, with no sign they could be pressed.
- b648d4c: Switching a session to another model no longer puts "Earlier thinking from another model is not sent to the new model; it stays visible here." above the chat. The thinking still stays visible; the line just appeared on nearly every switch.
- aebafdc: Expandable plugin rows, such as a long-running task with a timer, now keep a fixed accessible name: the row's title. The ticking elapsed time stays on screen and is read as the row's description, so screen readers no longer re-read the row every second.

## 2.202610.15

### Patch Changes

- c8513f1: Adding a machine from **This browser** no longer stays on "Asking…" forever when the machine never answers: after 15 seconds the dialog says it can't reach the machine and lets you check the URL or choose **This server**. Closing the dialog while it asks cancels the request.
- 1722bd3: A problem line above the composer, such as a dictation error, is drawn in the problem colours again instead of the green used for information.
- 5937556: An extension command typed while the agent works no longer reads "Queued · Runs after the current reply finishes": it runs at once, as in pi's terminal, and its row reads Running until the command's handler returns. If the session refuses the command before it runs, the row says it failed and why. A plugin page that ran a command hears what the handler said.
- c8513f1: Typing `/login` or `/logout` (with or without a provider id) in the composer opens the sign-in dialog again, whether the agent is idle or working. It was sent to the session instead and refused as "not implemented in the web UI yet".
- 52fbd20: A session with no model configured shows "Not configured" on the model button with a warning border, instead of "unknown/unknown". Tapping it still opens the model list.
- d55f1e1: Messages with attachments no longer get stuck at "Sending…". A message whose attachments the browser could not keep in its attachment store is now sent with them, instead of holding up every message after it. When this browser no longer has a queued message's attachments, for example after its site data was cleared, the message is not sent as text alone. PI WEB first asks the machine whether it already has the message: if the agent has it, it stays sent and nothing comes back; otherwise its words go back to the composer, which says it was not sent and to send it again with the files. The messages after it go on. While the attachments only can't be read for a moment, the app row says so. Switching sessions or typing on while a large attachment is being saved no longer leaves the sent message in the composer to be sent twice, and pressing Enter again during that save sends the new words once it is done. Taking a message back now restores its attachments from the message in the transcript when this browser's copy can't be read. A draft, a take-back, or words returned to another session's draft that the browser refuses to store now say so. When a refused message's attachments can't be read for a moment, the composer says they could not be read rather than that the browser has no copy. Taking back a message whose attachments the browser lost, while the row still shows them, returns them with the words. Attachments of messages that have left this browser are removed soon after, instead of being kept for at least 30 days.
- 89e0de7: Bring pi's built-in slash commands to the web UI. `/settings`, `/hotkeys`, `/model [search]`, `/scoped-models`, `/thinking [level]`, `/resume`, `/copy`, `/login` and `/logout` open or act on PI WEB's own controls at once, even while the agent works. `/export [path]`, `/changelog` and `/trust` now run in the session. `/share`, `/import`, `/bug` and `/quit` say they are not available instead of "not implemented", and the `/` menu lists only the commands that work, with pi's descriptions and argument hints.
- dd06c7e: A plugin's composer control can show its live state: drawn pressed while it is on, and with a title and icon that follow what it does now, such as Stop while something it started is going. Hosts and plugins without this keep the control's declared title and icon, and a control whose state fails to read is drawn with them instead of breaking the composer.
- 5845b1b: A plugin's composer control can press Send for the session it belongs to: the draft on screen goes exactly as the Send button would send it, and only while that session is on screen. Such a message shows "Sent with <plugin name>" in its details on every device and after a reload; a message you send with the Send button carries no mark, even when a plugin wrote the draft.
- 72629a0: Browser plugins can build fleet-wide pages. A global page declared with `scope: "fleet"` is listed once whichever machine is selected. Through the new `context.fleet` it reads every configured machine with its reachability, and each machine's session board with how much of it answered. It opens a session on any machine through PI WEB's own navigation, and it adds, renames, removes, opens or rechecks machines through PI WEB's own dialogs.

  Plugins can also subscribe to read-only session and machine facts:

  - `context.sessions`: `onDidCreate`, `onDidRename`, `onDidReplace`, `onDidStartRun` and `onDidEndRun`.
  - `context.machines`: `onDidAdd`, `onDidRemove` and `onDidChangeReachability`.

  While a plugin listens to `onDidChangeReachability`, PI WEB keeps checking every machine's reachability, one read per machine every 15 seconds. A run ends `stopped` when you stopped it, `interrupted` when it was cut otherwise, the same words as the transcript and the server facts, and `failed` only when it ended on an error pi did not retry. A run is `completed` only when the page heard it whole on the session's own stream; across a gap, such as a session-daemon restart, it ends `interrupted` when the page hears that, and `unknown` otherwise. Snapshots and facts are frozen, and enumerated values may gain members in later releases.

  PI WEB now also sends four lifecycle events that `context.on` documented but never delivered: `session-selected`, `session-left` and `connection-changed` (both of which now carry `machineId`) and `theme-applied`. A new session that is still starting is announced as selected once, with its real id.

- 5b0fd8b: Server plugins can call a model through the machine's own model registry and logins, without seeing a key, when you grant them one. List the exact `provider/model-id` names in `plugins.<id>.models` in the global config; a plugin without the list gets no model access. Calls are bounded (at most 4096 output tokens, 60 seconds, two at a time per plugin) and may offer the model tools: the plugin gets the model's tool calls back and acts on them itself, since PI WEB never runs them. The session daemon logs each one, and the plugin's card in Settings shows each granted model's calls, tokens and the cost the provider reported since the session daemon started. A changed list takes effect after a session-daemon restart.
- 61e3843: Browser plugins can put a button on transcript messages with the new `messageActions` contribution. The button sits left of Copy in the same box, on user or assistant messages with words in them, and receives the message's text (what Copy takes) with its machine, session and folder. A plugin can show the button's live state, such as pressed while something plays, and a failing button tells the reader instead of breaking the message.
- ab48b4f: A plugin's workspace page can now write the draft of the session on screen and send it as the reader, through `context.composer` (`draft`, `setDraft`, `insertText`, `send`). It works on a phone too, where the page replaces the chat and the composer is not shown: the session's stored draft is used, and the reader finds it in the composer on going back. A page's message goes like one sent with the Send button, at most once and kept sending while the machine can't be reached, and its details show "Sent with" the plugin. A page cannot run a command this way: words starting with `/`, or a `!` shell command, are not sent. See the plugin API reference.
- 3fc09a7: Plugin pages can open a list row to a body of their own, and build it from the host's button (with a danger tone and a busy state), a scrolling output view held at the bottom, and a one-line message field with the composer's send key. A status list's group can carry a button beside its heading.
- 4197403: Browser plugins can tell which device asked for a run: `onDidEndRun` now says `askedBy`, `this-device` or `another-device` from the newest user message the run took, for a run of the session on screen whose start the page saw, and `unknown` otherwise (including a run an extension started), so a notification can ring only on the device that sent the message. To do this, the machine records the sending browser's device id (a random id per browser profile) on each message it receives from a browser.
- 45bf0f1: A plugin page can run the extension commands its package declares (`sessionCommands`) in the session on screen and hear how it went; the plugin's card in Settings lists those commands. Built-in commands (even when an extension registers the same name), skills, prompt templates and undeclared commands are refused. While the machine holds such a command before running it, for example during a compaction, it is not shown as your queued message, and Stop or Clear queue does not put it in your composer.
- 7d29b03: Remove the built-in Workspace Tasks plugin: a project no longer has a **Tasks** page, and the **Open Tasks** action is gone. PI WEB no longer reads a project's `.pi-web/tasks.json`; the file can stay where it is and is ignored. A `workspace-tasks` entry left under `plugins` in the config does nothing: **Settings → PI WEB Plugins** lists it as configured only, with no package; delete the entry from the config file to drop the card. There is no replacement task runner: run those commands on the project's **Terminal** page, or ask the agent to run them.
- 59f5e74: Server plugins can listen for facts about this machine's sessions through `context.events.on(kind, listener)`: a session created (started, `/new`, fork or clone), archived, restored or deleted, a run started and ended (completed, stopped by you, interrupted or failed), and a message accepted or withdrawn. Each fact names its session, working directory and, when known, its project and workspace. Plugins in the session daemon hear the facts directly; plugins in the web server hear them relayed from the daemon and are told `facts.resumed` when the relay comes back after a gap, such as a session-daemon restart. A run still open when the session daemon shuts down ends `interrupted`, and the daemon delivers that fact to its plugins and the web relay before it stops. Facts are announcements, never hooks, may repeat, and are not replayed. See [Server facts](docs/plugin-api.md#server-facts).
- 7d3cbe5: On Linux, when the kernel's out-of-memory killer ends a program an agent started, the session daemon and its other sessions now keep running: the session daemon's systemd unit, from `pi-web install` and from the Home Manager module, sets `OOMPolicy=continue` (systemd 243 or later). This does not cover systemd-oomd, which some distributions enable: it kills whole cgroups, so it can still end the session daemon. Existing installs get the setting the next time `pi-web install` runs; updating with `npm install -g` and `pi-web restart` alone leaves the unit unchanged.
- 27a7d37: `/new` starts a new session from the web UI, at once, as in the terminal, even while the agent is working. Unless an extension cancels it, the reply in progress stops as it would on Stop and stays in the old session, and everything queued goes back to the composer of the browser that sent `/new`. Every browser showing the session then moves to the new one with its draft, and the returned messages move with it. `/new` with words after it is sent to the model as an ordinary message, as in the terminal. If an extension cancels `/new` or the new session cannot be created, the `/new` row says it failed and why; a cancelled `/new` stops nothing.

  A fork or clone that fails after the old session was already closed for it no longer leaves that session silently dropping the next message: it opens again from its file. While a fork, clone or `/new` switches the session, a message or a read for the old session no longer reaches the new one. A queued command (a skill, an extension command) shows once on the device that sent it, as its command row.

- c8513f1: Pressing Stop while a tool is running now reads "You stopped this turn." instead of "The model provider returned an error", live and after a reload. A provider error that happened before the Stop still shows as a provider error.
- d4dcad5: While PI WEB is trying to reach its server, trying to sync with a machine, catching up on what it missed, or retrying after a connection problem, the top row no longer shows a connection notice ("Trying to reach…", "Trying to sync with…", "Syncing with…", "Connection problem. Retrying in the background…" or "Previous request was interrupted…"). The thin progress line at the top of the window sweeps instead, the same one shown while a session opens, and it stays visible above open dialogs. Screen readers still hear the sentence. Errors and other notices still show as text in the row.
- 64fa033: A reply that thinks in several steps (OpenAI Responses models send several reasoning items) shows one thinking section, the steps a blank line apart, as pi's terminal does, instead of one section per step once the reply ends. A reply in progress shows the same section, and thinking separated by text or a tool call stays separate.
- c2e8b99: `pi-web uninstall` run in a PI WEB terminal on Linux or macOS now finishes: it hands the work to a transient systemd user unit or a one-shot LaunchAgent job outside PI WEB's services, which writes to `~/.pi-web/logs/uninstall.log`, instead of stopping the session daemon under itself halfway through. It returns before that work ends, so wait for the log before running `npm uninstall -g`. On Linux without a user service manager, such as WSL without systemd, it refuses inside PI WEB and asks to be run outside; Docker deployments uninstall in place as before.
- f2b6f2c: Stop drawing empty assistant bubbles between tool steps when a model answers with only blank lines before calling a tool (seen with Qwen models), both while the reply streams and when the session is reopened. The model's stored reply is unchanged.

## 2.202610.14

### Patch Changes

- d8c4d41: Both installers now pick the Gang of Beads preset from `PI_WEB_PRESET=gang-of-beads` in the environment, so the Windows command stays a plain `irm … | iex`: `$env:PI_WEB_PRESET = "gang-of-beads"; irm https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.ps1 | iex`. `--preset gang-of-beads` and `-Preset gang-of-beads` keep working. The README lists the Windows commands with and without the preset next to the Linux and macOS ones.
- 328bab8: The Machines list no longer shows a machine as Online after it went away. While a Machines list is open in Navigate or Settings, PI WEB checks every listed machine right away, then rechecks an Online machine every 15 seconds and a machine that does not answer sooner, backing off from 1 second up to 15 seconds; a machine that stops answering shows Trying 10 seconds and Offline 30 seconds after the check that got no answer (up to 25 and 45 seconds after the machine went away, since a healthy machine is rechecked every 15 seconds), and turns Online again once it answers. Online now means both the machine's web/API server and its session daemon answered, also without the Machines plugin and in the fleet report; an answered error shows its reason instead. Checks pause while the list is hidden or covered by another dialog, and they do not change the chat's connection notices. The composer's attachment preview now counts as a dialog, so keyboard shortcuts and Machines list checks pause while it is open.
- d8f56e9: On Termux, the session daemon no longer fails to start once a plugin has private settings (`serverSettings`, such as the Voice key): Android does not allow the hard link PI WEB used to create its settings revision key there, and the key is now written directly instead.
- 1d7483a: PI WEB can start at boot on Windows, whether or not anyone is signed in: `pi-web install --at-boot`, run from an administrator account in PowerShell opened as administrator, registers the two scheduled tasks to start when Windows starts, as your account without a stored password, the Windows counterpart of `loginctl enable-linger` on Linux. The tasks, and PI WEB's terminals and agents, then run with your full administrator rights, because Windows does not limit tasks that run without a sign-in; the install and `pi-web status` say so. Any program running as your account, even in an ordinary window, can then use PI WEB's tasks and files to get these rights without a UAC prompt; use `--at-boot` only where that is acceptable. `pi-web stop`, `start`, `restart`, `uninstall` and `install` then need PowerShell opened as administrator and refuse in an ordinary window before changing anything; restarts from the Updates page or a PI WEB terminal, and uninstalls from a PI WEB terminal, keep working. The install checks that PowerShell is elevated and that your account can log on as a batch job before it changes anything, and a later `pi-web install` keeps the mode; `pi-web install --at-log-on` goes back to starting at sign-in, and either switch is refused inside PI WEB. Under the default mode, `pi-web install` now says at once when nobody is signed in to Windows, where it used to wait for a probe to time out.

## 2.202610.13

### Patch Changes

- ead31af: Browse folders in **Add project**: the dialog opens on the selected machine's home folder, shows the current folder's path as clickable steps, opens a subfolder with one tap, and adds the current folder. **New folder** names a folder that is created only when the project is added. Folders that cannot be read, that do not answer in time, or that hold more subfolders than the list shows say so. Typing a path stays available behind the pencil beside the path, and every listing and the final add stay on the machine the dialog was opened for.
- 9992452: Run each separately sent extension command, skill or prompt template while the agent is busy, even when its text matches one already waiting; a resend of the same command still runs it once. An extension command sent first in a new session no longer names the session or sends its arguments to the title model.
- 6a2f84c: Text a composer plugin writes after you switch session or machine, such as a dictation still streaming, now goes into the draft of the session it started in instead of the one on screen. A new session getting its id after it starts is not a switch: a dictation begun while it was still starting keeps writing into it, and words Stop hands back land in it. Composer plugins also get an optional `signal` that aborts when the composer leaves that session, so they can stop their work.
- b358ba1: `pi-web doctor` no longer reports a failure on a fresh macOS install because node-pty's `spawn-helper` is not executable yet. When the helper belongs to you, the session daemon makes it executable before it opens the first terminal, so doctor now notes that instead; it still suggests `chmod +x` when the helper belongs to another user and cannot be repaired that way.
- 637de87: The curl installer now checks what it needs before installing anything: Node.js 22.19.0 or newer, an npm that can install global packages as your user, and on Linux python3, make and a C++ compiler for the terminal's native module. When something is missing it says what to install or change, instead of failing halfway through npm with a long build or permission error. The installation guide lists the same requirements, how to use a distribution's Node.js without `sudo`, and the `dbus-user-session` package minimal Debian and Ubuntu images need for user services.
- 29d1e2f: Say once, when a session switches models, that thinking from an earlier model is not sent to the new model and stays visible in the transcript. Shown only when the conversation holds such thinking.
- 96cce85: Taking a message back while its new session is still starting now takes it back from that session, instead of leaving the take-back where the session no longer looks. When a new session's start failed and sending a message starts it after all, the draft and attachments typed into it move to the started session with its messages.
- 900a7d4: Keep private plugin settings away from the browser. A plugin's `serverSettings` block in the PI WEB config is now left out of every config answer, including the shared-theme save and other machines' config and workspace listings; answers only say which plugins have one. Ordinary settings saves keep stored private settings. Settings has no control for them yet: change them in the config file, or through the config API with an explicit replace or clear operation, which PI WEB forwards only to machines that support it. Update a machine your browser reaches directly before you give it private settings. A config file PI WEB creates is readable by its owner only.
- 3fbc16c: Give server plugins their private settings. A plugin's server half now receives its own `serverSettings` block as `context.serverSettings` when it is activated, in the web/API process and the session daemon alike; its browser half and every browser answer still never see it. Changing a plugin's private settings marks it **Restart required**, like changing its public settings, and the fingerprint used for that comparison is keyed with a random host-local key so it cannot be used to check a guessed secret.
- c7e4766: Opening a session now shows its opening state until the session is ready: the tapped row's "Opening…" and the progress line stay until the transcript, the model, the thinking level and the token counts have arrived (or failed to load), instead of ending before the composer footer filled in.
- 81720fb: The top row no longer keeps saying "Trying to sync with" a machine you switched away from: a notice about one machine's link shows only while that machine is selected, and shows again when you go back to it until the machine answers, unless a newer notice has replaced it meanwhile.
- 5cb1c62: Keep a message's attachments when it comes back to the composer. Taking a message back, Stop, Clear queue and aborting a tree navigation now return its images and unsaved files, not just its words, and the Stop shortcut no longer drops queued messages. Prompt history remembers the attachments of recent inputs, including image-only ones, for the arrow keys and the history sheet. When this browser has no copy of a message's images (one queued from another device), the composer says how many did not come back instead of returning the words as if that were all.
- 4cd46b3: PI WEB now installs and runs natively on Termux (Android). The curl installer works there, checks for the Termux packages it needs and names the `pkg install` command for any that is missing, and writes `~/.gyp/include.gypi` when it is absent so npm can build the terminal module. `pi-web install` runs the session daemon and web/API server as termux-services services, and writes a Termux:Boot script so they start when the phone boots; it also takes a Termux wake lock so Android does not suspend them, and `pi-web uninstall` releases it; `start`, `stop`, `restart`, `status`, `logs`, `doctor`, `version`, `uninstall` and the Updates page's restart work there too (an uninstall started from a PI WEB terminal finishes in a detached process that logs to `~/.pi-web/logs/uninstall.log`), and `install` and `doctor` say when the Termux:Boot app is missing. The fleet restart and update endpoints now answer with an error when they cannot start their command, instead of reporting a restart that never began; on macOS the fleet restart, which could never run there, now restarts both LaunchAgents with `launchctl kickstart -k`.
- 96cce85: The Updates page no longer offers "Restart web" where its only command, `pi-web restart`, would restart the session daemon too and interrupt running sessions. "Restart session daemon" stays.
- 8ce0ad5: The Voice plugin no longer ships with PI WEB. It now lives in its own package; to keep the composer's **Dictate** control, install it with `pi install npm:@gang-of-beads/pi-web-voice` (the installer's Gang of Beads preset now includes it), then restart the session daemon and reload the page. Its plugin id stays `voice`, so existing `plugins.voice` settings and `serverSettings` keep applying unchanged. Its setup is documented in the [pi-web-voice README](https://github.com/Gang-of-Beads/pi-web-voice#readme).
- c1557b4: Voice, now the separate `@gang-of-beads/pi-web-voice` package, keeps the Azure Speech key on the server. Put it in `plugins.voice.serverSettings.azureSpeech.key`; a key still in `plugins.voice.settings` keeps working, but the plugin's health now says browsers can read it and where to move it. Recorded dictation on an Azure install is uploaded with the same short-lived token live dictation uses, so it no longer fails with 401, and `streaming.tokenEndpoint` is no longer needed. A `streaming` setup that cannot stream now says why instead of quietly recording a clip: this includes a missing `url` and the `browser`, `openai-realtime` and `deepgram` protocols, which the package does not stream to, so installs that named one of those no longer fall back to recorded dictation. A dictation and its status line stay with the session it was started in, and switching session or machine stops it and releases the microphone.
- 79c2428: Fix native Windows runtime basics: the session daemon listens on a named pipe derived from the data directory instead of a socket file Windows cannot open, the web server reaches the daemon even when the data directory path contains a space, terminals start PowerShell (`pwsh.exe` when installed, otherwise Windows PowerShell) when `SHELL` is not set, a project added by a Windows path is named after its folder, and the manual-run advice names the installed `pi-web-sessiond` and `pi-web-server` commands for an npm install, in PowerShell syntax on Windows.
- db5b96b: PI WEB installs on Windows. `pi-web install` registers the session daemon and the web server as per-user scheduled tasks, named after your Windows account so each account on a PC gets its own, that start when you sign in, run without a console window, restart after a failure and write their logs to `~/.pi-web/logs`, with no administrator rights. `uninstall`, `start`, `stop`, `restart`, `status`, `logs`, `doctor` and `version` work there too; a restart or uninstall started from a PI WEB terminal finishes in a short-lived scheduled task. A new PowerShell installer (`irm https://raw.githubusercontent.com/Gang-of-Beads/pi-web/main/install.ps1 | iex`) checks the requirements, installs the package and runs `pi-web install`. Restarting from the Updates page restarts both services there through a short-lived scheduled task, and answers with an error when the PI WEB tasks are not installed or that task could not be started; the page offers no separate web restart there, since it would stop the session daemon too. Applying an update from the browser is not available on Windows yet, and a saved update command is not offered there. A config file saved with a byte order mark, as Windows PowerShell 5.1 writes it, is now read instead of rejected as invalid JSON.

## 2.202610.12

### Patch Changes

- 99d75f6: Line up the conversation's messages with the context bar and composer on every platform. The transcript no longer draws a scrollbar or reserves room for one, which on Windows, Linux and Macs set to always show scrollbars pulled the messages' right edge in from the controls around them. The reload notice lines up with the messages too. Wheel, trackpad, touch and keyboard scrolling are unchanged.
- 791c27f: Keep the navigation key in the window's top-left corner and Go to in its top-right on every layout, whether or not a session is open. Go to opens the Go to list and closes whatever it shows, the list or a page, and the next Go to starts from the list again; on a wide desktop window the list and its pages sit in the column beside the conversation, and on narrower windows the list is a menu and its pages take the conversation's place. A page opened from Go to has a Back key in its top-left corner that returns to the list; on a phone it takes the navigation key's place, and the Go to menu carries the navigation key. A page shown full-window keeps these keys, so there is always a way back. Settings' back key on a phone looks the same. The arrows on the desktop side panels' edges are gone: drag a panel's edge to resize it, or double-click the edge to reset its width. On a phone with no conversation open, the navigation key stays in its corner. The keys in every top bar now line up with the messages' edges.
- 5cea1f3: Accept audio and video file previews from the server. The plugin API already declares these media types and the server already returns them, but the browser refused the response with "Invalid file media type", so a plugin could not preview audio or video files.
- 0701520: Add an opt-in Gang of Beads installation preset with recommended agent tools and Web plugins, including multi-account and updater, while keeping the default installation unchanged.
- 045c2ab: Keep the full-screen navigation header outside phone safe areas.
- dda0d77: Show the selected machine's full session list after switching machines instead of retaining the previous machine's project filter or briefly showing its sessions under the new machine.
- 9d06923: Use Material Dark and Material Light as the built-in appearance. A saved Pro or Pro Light choice moves to the matching Material side, and Pro now ships in the Themes plugin. Plugin themes can declare `replacedBy` so an older entry gives way to a newer one without appearing twice in Settings. Update the Themes plugin to 0.1.1 or later so Material is listed once.
- be35e16: Give system messages their own colour so they no longer look like assistant replies: a tinted card with its own border. Themes can now colour user, assistant and system messages separately with the new `--pi-msg-*` tokens; a theme that leaves them out gets them derived from its existing colours.
- 2e61a20: Open PI WEB in the theme you chose instead of showing the default theme for a moment first. The last applied colours are remembered in the browser and painted before the app loads, and a plugin theme that is still loading keeps them rather than falling back to Material.
- 4e27914: Update the embedded Pi SDK to 1.3.0 and remove the unused experimental Pi server dependency. Pi Coding Agent 1.3.0 or newer is now required. Restart the session daemon to apply.
- e7b29d8: A plugin theme can set the shape and typography tokens (`--pi-font-ui`, `--pi-font-display`, `--pi-font-mono`, `--pi-radius-xs` to `--pi-radius-xl`) without a type error: the public `ThemeTokens` in `@gang-of-beads/pi-web/plugin-api` now accepts them, as the host already applied them and its internal type already allowed them.
- 91116ba: Keep model buttons readable: show full names when they fit, abbreviate the provider only when at least one complete character and an ellipsis fit beside the full model name, otherwise show the model alone and truncate its end only when needed. Older browsers without grapheme segmentation show a provider only when its full name fits.
- aa50ef8: Tidy the Settings pages. Every section is a card with its title and buttons inside it, words outside a card line up with the words inside the cards, and a page's own button sits at the end of its title row, in line with the cards' edge. Section titles share one size, and page and section titles use title case ("General Configuration", "PI WEB Plugins").
- 5469b96: Add **Same theme on every device** to Settings → Appearance. When it is on, the theme is kept in PI WEB's config, so every browser that opens this PI WEB uses it and a theme picked on any of them changes it for all. Off, each browser keeps its own theme as before.
- d35b44c: Prevent streamed Markdown from temporarily adding an extra line or paragraph gap before formatting catches up. Keep safe text appends inside their actual block and reuse unchanged Markdown DOM during canonical updates. Preserve code-copy content and reject stale asynchronous code-fence drawings.
- d8b711d: Keep user message bubbles the same color while sending, queued, and delivered to prevent brief color flashes. Preserve delivery indicators, queue counts, and take-back actions.
- 74ebe25: Use the desktop layout on a touch screen 1080px wide or more, such as an iPad held landscape, instead of the phone layout. Tablets held upright and phones keep the phone layout, and touch targets keep their finger size on every layout.
- 9d06923: Use one pi mark everywhere. The browser tab icon now draws the app's pi mark in the active theme's accent on its background, instead of a typed pi character, and a theme's own icon still replaces it. The installed app icons and the first-paint icon keep the same shape in the default Material Dark colours.

## 2.202610.11

### Patch Changes

- 012d64f: The `/pi-web` commands load again where the Pi extension is linked into `~/.pi/agent/extensions`, as the Nix and Home Manager installs do. In 2.202610.10 the extension imported a package that does not resolve from there, so it failed to load and every session daemon logged "Cannot find module 'undici'".

## 2.202610.10

### Patch Changes

- ab67728: PI WEB can serve HTTPS itself. Set `tls.certFile` and `tls.keyFile` in the global config (or `PI_WEB_TLS_CERT` and `PI_WEB_TLS_KEY`) to a certificate and key you provide, such as one from `tailscale cert`; WebSockets follow as `wss://`. A certificate that cannot be used keeps the web/API from starting instead of falling back to plain HTTP, a renewed certificate in the same files is picked up within 10 minutes without a restart, and `pi-web doctor` checks it.
- 1df5e27: The install guide now recommends Tailscale Serve for opening PI WEB from a phone or another device: PI WEB stays on loopback and Tailscale publishes it over HTTPS to the tailnet, which the microphone, clipboard and HTTPS machines need. The README links to it from the quick start.

## 2.202610.9

### Patch Changes

- 100f71f: Updates stays in Go to after switching machines. Switching cleared the machine's PI WEB status without asking for the new one, so Updates disappeared until the next check about 15 minutes later; a failed status read is now asked again after 15 seconds instead of 15 minutes.

## 2.202610.8

### Patch Changes

- dfa6c36: Messages to a session started in a subfolder of the open project are delivered again. Opening such a session from the parent project sent the project's folder instead of the session's own, so every message came back "Not sent: Session not found" until the page was reloaded.

## 2.202610.7

### Patch Changes

- a53cdef: Large image and file attachments send again. A message's attachments are kept in the browser's IndexedDB while it waits to be sent, instead of in local storage, which could not hold a multi-megabyte image and refused the message with "This browser could not store the message". When local storage is full, cached transcripts and session lists make room before a draft or an unsent message is refused.
- 4f416f6: Document the lightweight plugin API package, its bundling and type dependencies, and its separate approval-gated alpha release workflow.

## 2.202610.6

### Patch Changes

- 3915eb8: Machines on the Navigate page have the same ⋯ menu as sessions and projects: switch to the machine, rename it, or remove it (any machine but this one), with the confirmation Settings → Machines shows. Before, a machine could only be renamed or removed in Settings.
- cd9de8c: Remove the "pi-web update available" banner and the git-checkout self-update behind it, which only worked for one maintainer's setup. A machine updates from the Updates page or through a configured update command; a git checkout updates by pulling and restarting. Installed services no longer record `PI_WEB_UPDATE_REPO`.
- The documentation is Markdown in the repository and the npm package: installation, FAQ, remote access, machines and configuration, the plugin docs split into pages for users, pi extension authors, plugin authors (a guide, an API reference and the conventions a plugin follows), and an architecture overview, with CONTRIBUTING and SECURITY guides. The HTML docs site is gone, and the docs no longer claim a plugin toggle needs a reload or restart when it applies at once.

## 2.202610.5

### Patch Changes

- 2d3d982: The Background runs plugin no longer ships with PI WEB. It now lives in its own repository; to keep the Background tab and the running count for pi-background-tasks, install it with `pi install npm:@gang-of-beads/pi-web-background-runs`, then restart the session daemon and reload the page. Its plugin id stays `background-runs`, so an existing `plugins.background-runs` setting keeps applying.
- 09fd822: A machine can be reached from this browser instead of through the PI WEB you opened. Add machine asks "Connect from: This browser / This server"; This browser (the default) asks that machine for access, shows a pairing code and a link to the machine's own approval page, and adds the machine once it is approved there; a request that runs out is asked again by itself with a new code. The page then talks to that machine directly - requests, live updates and its plugins - so a machine this device can reach works even when the server cannot reach it. A machine with a token or headers stays on This server.
- e90d613: Browser plugins now receive their own `plugins.<id>.settings`. The page never handed them over, so the voice plugin's microphone stayed hidden even where dictation was configured. A running plugin also hears when its settings change.
- f07bd8e: A multi-step extension menu, such as pi-multi-account's `/accounts`, no longer loses its next step. Answering one dialog could hide the dialog the extension opened right after it until the page was reloaded, most often over a slow connection.
- cb8a4f7: Go to lists the pages only: Sessions and Chat are gone from it, since the grid key opens the session list and the way back returns to the chat. On the wide layout the page column beside the chat has a bar naming its page, and the chat bar's Go to key opens the list inside that column, expanding it first when collapsed; a second press or Escape closes it, and picking a page changes only that column. The chat title no longer repeats the page name there. Every bar and dialog key now looks the same: one 36px box with an 18px glyph, reachable as 44px on a touch screen, and a sheet dropping over the bar puts its key exactly on the one that opened it. The session list's header is the same height as the chat bar.
- 785f8af: The Goals plugin no longer ships with PI WEB. It now lives in its own repository; to keep the Goals tab and the goal event rows for pi-goal, install it with `pi install npm:@gang-of-beads/pi-web-goals`, then restart the session daemon and reload the page. Its plugin id stays `goals`, so an existing `plugins.goals` setting keeps applying.
- 9df2afc: A new session nobody has written in yet stays in the session list after you leave it, on every device, marked "not started". pi writes a session's file only at its first message, and the list was read from those files, so a new session disappeared from the list once you left it. Such a session lives only in the session daemon until its first message: a daemon restart drops it.
- 77144ca: Another machine's PI WEB page can now be approved from this machine. Its link opens an approval page that names the asking page's address and shows a pairing code to compare with the code on that page, with Approve and Deny. Settings → Machines lists the pages approved so far, each with Remove.
- cc9f8aa: A web page from another site can no longer make PI WEB act. Before, any page open in the same browser could send a body-less request (for example, stop a session) to a PI WEB it could reach; the browser sent it and only the answer was hidden. Such a request is now refused unless this PI WEB approved the page's origin. Groundwork for connecting to other machines from the browser: another machine's PI WEB page can request access, this machine approves it, and approved pages can then use this machine directly. The approved origins are kept in `machine-access.json` in the PI WEB data directory.
- adca80d: The Navigate page always shows the Machines tab, even when PI WEB knows only its own machine, and the Machines list offers a "+ Add machine" button, as the Projects list offers "+ Add project".
- 755a7d4: A message never fails any more. It reads "Sending…" until the machine has it, and is sent again by itself, with the same identity, until it arrives - there is no "Not received", no Retry and no Discard. Everything a browser asks a session to do - messages, take-backs, slash commands and `!` commands - goes in order, in batches: what waited while the machine was not answering leaves in one request, the machine runs it in order and stops at the first thing it cannot run, and nothing runs twice. Sending continues in the background when you leave the session, across a reload, and from any tab of the same browser. A message still waiting can be taken back at once, its words back in the composer; one the machine already has is taken back by the machine. A slash command's result that needs the page waits until you return to its session. Notes about one message ("Already with the agent", "Not sent: …") show under that message instead of on the top row. The top row now says "Trying to sync with <machine>…" only when something sent to that machine has gone unconfirmed, and "Syncing with <machine>…" when the page knows it missed something and the fetch takes more than a second; a list drawn from memory no longer says "Syncing…". A message's time is the moment the agent got it; a waiting message shows no clock. The session daemon must be restarted, and pages and machines updated together: the old single-message routes are gone.
- 755a7d4: Every New session entry says where the session will start before you press it: "New session in <project>" when the list is narrowed to a project, and "New session… Choose a project" under All projects, with no project open, or when browsing another machine; it no longer starts silently in the project selected before. Choosing asks in a dialog that offers a new project first and lists the machine's projects as the Projects page does, the one used last first; a new project opens its first session itself. A new session is created on the machine as soon as it opens, so its model, thinking level and commands are there at once, and its title and empty page name its project and machine. An empty session is listed "not started" and can be archived like any other; restoring it brings the empty session back. Choosing a machine on the Navigate page switches to it.
- 33a70a6: An extension's notice line is now selectable text, and the web addresses in it are links that open in a new tab. A login URL that pi-multi-account shows can be opened or copied directly. A line longer than three lines ends with Show all instead of the whole line being one button, and the hover tooltip that repeated the text is gone.
- 5adf2c0: The Git panel no longer shows a red error when a status or diff read gets no answer; it says "Reconnecting…" where nothing is known yet, keeps what it showed, and its regular read tries again. Plugins get the same rule through `ui.readFailure(error, attempt)`, which says whether to retry quietly or show a refusal the server stated.
- 755a7d4: Reads that did not answer are read again by themselves instead of offering Retry: the session status bar, Git history and diffs, file previews, the project folder search and the Settings lists.
- dec2a8a: The bundled Agent Events plugin is removed. Conversation messages it summarised in one line (pi-web-access search results, legacy agent-browser script sessions, account selections) are now drawn as pi's terminal draws them: with the extension's own drawing when it registers one, otherwise as their type and content.
- c58873f: The bundled Relays plugin is removed: projects no longer have a Relays tab or an Open Project Relays action. Files under `.pi-web/relays/` are left untouched.
- bc670f0: The Subagents plugin no longer ships with PI WEB. It now lives in its own repository; to keep the Subagents tab and the supervisor-request card for pi-subagents, install it with `pi install npm:@gang-of-beads/pi-web-subagents`, then restart the session daemon and reload the page. Its plugin id stays `subagents`, so an existing `plugins.subagents` setting keeps applying.
- 99b5d6c: The top sync row no longer shows a Retry button. It only reports that the page is trying to sync with a machine, in the sync colour, and goes away by itself once the page is in step.
- 840a457: The top status row now uses one colour for every sync message: "Syncing…" is no longer grey while "Trying to sync with …" is yellow.
- beff91f: The terminal page works the way phone terminals do. A shell tab is its name and a close button; right-click a tab on a desktop to rename or close it, and long-press it on a phone to rename it. On a phone, long-press the terminal's text to select a word with the system's handles and Copy menu, and tap to return to the live terminal; a key pressed while text is selected still goes to the shell, and the selection highlight no longer hides the text under it. The extra keys always show on touch screens, and a floating button raises the phone's keyboard and hides while it is open. The Select and Keys buttons are gone. When the machine does not answer, the page keeps the shells it shows, says "Reconnecting…", and tries again by itself instead of showing a red error, and a dropped shell connection reconnects.
- 15c986f: Actions → Select theme offers Pro and Pro Light, the app's own looks, beside any plugin themes, and a pick there is a choice as it is in Settings; Auto now switches the native pair with the system too. In Settings → Appearance a theme card says "chosen, but following your system" only when it is the chosen one and the system is showing the other. On a phone the search boxes no longer name a keyboard shortcut.
- e249322: The Workflows plugin no longer ships with PI WEB. It now lives in its own repository; to keep the pi-dynamic-workflows progress card, install it with `pi install npm:@gang-of-beads/pi-web-workflows` and reload the page. Its plugin id stays `workflows`, so an existing `plugins.workflows` setting keeps applying.

## 2.202610.4

### Patch Changes

- 3b768d6: A dialog an extension opened leaves nothing in the chat once it closes, as in pi's terminal: the "Cancelled", "Timed out" and "Answered" cards that sat at the bottom of the chat under every later message are gone. When a tool asked, the tool's own row says what happened: the result an extension draws for its tool (such as "Cancelled") now shows under the call, as pi's terminal shows it, instead of inside the folded Details, which keeps the tool's raw output. Reload the page to apply.
- 394b6e5: A screen an extension draws for pi's terminal is now drawn at the width of its card, as pi's terminal draws at the terminal's width, so the extension cuts its own long lines instead of their ends wrapping onto the next line on a phone. With the same screen open on two devices, it follows the one last opened, resized or used. Restart the session daemon to apply.
- ce711d9: A screen an extension draws for pi's terminal (`ctx.ui.custom` with nothing declared for PI WEB, such as pi-prompt-history's picker) no longer looks like a terminal in the conversation. Its text is drawn in the app's font, with the extension's own emphasis (its accent, dim and selected rows) in the app's colours. The box drawing and key-hint row are left out, and the card is headed by the extension's name instead of "Extension screen". Tapping a line now selects the item you tapped, including an item drawn on two lines and the last item of a list; a tap on no item selects nothing. Cancel first sends the screen Esc, as pi's terminal would, so an extension that closes its screen on Esc no longer asks the same question again through its fallback dialogs. Restart the session daemon to apply.
- fff4d02: The text field under a screen an extension draws for pi's terminal now types into it as you type: each character reaches the screen at once and deleting sends Backspace, so a picker that searches as you type (pi-prompt-history's) filters while you type, and Send presses Enter. An extension's `getEditorText` now answers empty after you send a message or command, as pi's editor empties on submit, so pi-prompt-history opens on your whole history instead of only the prompt it last loaded. Restart the session daemon to apply.
- e899e36: An extension's `ctx.ui.custom` screen can be declared as a generic interactive card, `web: { kind: "card", fields }`, with text, choice, input and confirm fields, required fields, and `custom()` resolving with `{ values }` keyed by field id. It replaces the questions-only `kind: "questions"` declaration, which PI WEB no longer draws: a screen still declaring it shows its terminal frame. Session daemon restart needed.
- a01b783: The Navigate Machines list says under each machine's name whether it answers (Online, Offline with the reason, Checking…, Unknown), and Settings > Machines shows the same words beside its dot; before, an unreachable machine looked exactly like one in use.
- 6bcb432: A tool call another tool makes (a codemode script's reads and commands) no longer appears as its own card that vanishes on reload; as in pi's terminal, the calling tool's card lists the calls it made.
- c19ec1c: PI WEB no longer has an `ask_user` tool of its own: a question tool comes from a pi extension you install, such as pi-ask-user, and its questions show as extension dialog cards. The `askUser` setting and `PI_WEB_ASK_USER` are retired; a config file that still sets `askUser` loads, and the key has no effect. Settings no longer has a Session daemon section, since its only setting was that switch. An old conversation shows a past `ask_user` call as an ordinary tool row and its answers as an ordinary message. Restart the session daemon to pick this up.
- 03ef76f: A session being opened no longer reads as working. Its row in the session list and the quick switcher, and the chat's status line, show the spinner the tap already shows until the session's extensions have loaded, instead of the working dots, and it stays out of the working group. A reload or a fork, which start the session again, read the same way, and a duplicate send or a recall no longer flashes a session as working. Restart the session daemon and reload the page to apply.
- 92385e6: Sessions load pi's built-in extensions (codemode, tool search, MCP) as the pi CLI does, so `"defaultTools": ["+codemode"]` gives a PI WEB session the `codemode` tool. The new `piBuiltInExtensions` config key turns them off; it is on by default.
- 86b3e8b: The README lists the Pi packages maintained alongside PI WEB (themes, goal mode, ask_user, multi-account, updater, background bash and code review), each with what it adds and the source to install it from.
- 7108e0d: A sent message the server has not confirmed yet reads "Sending…" instead of "Receiving…", which read as receiving a reply; its tooltip still says it was sent and is being checked, and Retry and Discard stay.
- c1ed80e: An extension status that colours its text for the terminal now reads as its words in the status bar: pi-background-tasks' status showed `[48;2;183;223;255m bg 3 done …` instead of `bg 3 done …`. The same goes for a working message, a working indicator's frames, the hidden-thinking label and the title an extension sets. Restart the session daemon to pick this up.
- a895ef7: The "Trying to reach…" and "Trying to sync with…" row now waits 10 seconds instead of 4, and counts only the time the page is on screen. Coming back to the browser after a while no longer shows it while the page reconnects: the reads and the reconnect a return sends get the full 10 seconds to answer, and a connection waiting to retry retries at once. Reload the page to apply.
- d27f79e: The top row now says one thing per state while the link is down. It says "Trying to reach <machine>…" when the page cannot reach the machine that serves it, and "Trying to sync with <machine>…" when it reaches it but the machine on screen does not answer. A machine is always named, and nothing says "the server". The row also goes away as soon as anything arrives from the machine again, instead of saying "Trying to sync" while messages are already coming in. Reload the page to pick this up.
- cf19e48: An extension's terminal screen that is not a menu now has a text field instead of the ▲ ▼ ⏎ Esc keys. Send types what you wrote into the screen and presses Enter, an empty field just presses Enter, and an input method (Chinese, Japanese, a phone keyboard) composes in it as in any other field. Tapping a line still selects it. Keys now reach a terminal screen the way pi's terminal sends them, so a real list such as pi-prompt-history's picker moves and selects instead of ignoring every key. Restart the session daemon to pick this up.
- a9982d2: A reloaded tool card whose result has several text parts (a codemode run) no longer leaves a stray "result" row after it; the whole result shows in the card, as it does live.
- e677c19: A `workflow` tool call (the pi-dynamic-workflows extension) is drawn as a progress card in the conversation: the workflow's counts and a bar, then each phase with its agents and a status for each (a failed agent shows its error when the extension reports one; pi-dynamic-workflows 1.0.1 does not yet). It follows the call live. Plugins can draw any tool's rows the same way with the new `toolRenderers` contribution. Reload the page to pick this up.

## 2.202610.3

### Patch Changes

- 8cdc1a9: The session list, Go to and archived sessions now count a session's messages the way its conversation does, so the number no longer changes when you open a session. A closed session used to count every message line in its file, including replies on branches you left and failed attempts pi retried, and it left out the compactions and extension messages the conversation shows. On a large session store the first session listing after the session daemon starts takes a little longer (about 1.5 s more for 7 GB of sessions). Restart the session daemon to pick this up.

## 2.202610.2

### Patch Changes

- 4a1bdfd: An answer to a question card no longer disappears while the agent is busy. It now shows in the conversation as your answers, marked Queued, from the moment you send it, and the agent reads it as soon as it finishes its current step instead of after all its remaining work (the audit saw an answer go unseen for 23 seconds, and answers have waited up to 26 minutes). Notices that a sub-session finished travel the same way. Stopping a reply, or closing the session, no longer loses an answer still waiting: it is written into the conversation without starting a new reply.

  Restart the session daemon to pick this up.

- 0cfbb12: Stopping a reply while an answer to a question card is still waiting no longer drops a message you send in that moment, and shutting the session daemon down no longer loses a waiting answer: it is written into the conversation, as on Stop and close.

  Restart the session daemon to pick this up.

- b8ec59f: The notice row at the top ("Reconnecting…", a machine that stopped answering, a failed action) now stays visible above an open dialog such as Settings, which moves down to make room. It has no close button any more: a connection notice leaves when the connection is back, and a notice about an action leaves after ten seconds, keeping its Retry while it shows. When a machine's session daemon stops while PI WEB itself keeps running, the row now says "<machine> is unavailable; reconnecting…" instead of staying empty or asking you to reconnect, and the page waits up to five seconds between attempts instead of retrying twice a second, which also kept the logs from filling with failed requests. Reload the page to pick this up.
- f5833b0: The "Trying to sync with the server…" row sits under the header on the phone's Navigate page, as it does under the chat's header, instead of above it; and while Navigate is open over a session the row shows under Navigate's header instead of behind it. Restart the web service to pick it up.
- d235ef5: `ask_user`, the tool that lets an agent post a question form to your browser, is now an optional extension and is off by default. To keep using it, turn on **Settings → Session daemon → Allow agents to ask questions** (or set `askUser` to `true`), then restart the session daemon. A machine that already sets `askUser` keeps that setting.
- b05e3ac: Images and files attached in the composer but not yet sent are now kept in this browser, so a reload, closing Settings, or a phone closing the tab no longer loses them. Like the text you type, they stay on the device that added them. An attachment added while a new session was still starting no longer disappears when the session starts. Reload the page.
- d282896: Back keeps each place you opened. Opening a session right after going back to the list adds its own step instead of replacing the list's. A session that turns out to live in another workspace is opened there without an extra step. Opening a workspace from another machine's tab keeps that machine in the address even when its sessions could not be read. Switching machines keeps your previous place one Back away, and a tap you overtake with another no longer leaves a step of its own. A session found in another place after you went back no longer pulls you to it. A browser reload picks this up.
- 2708111: A session's "N background runs" now counts subagent runs through the Subagents plugin, so turning that plugin off stops them counting at once, and turning it back on counts them again without waiting for anything to change on disk. Server plugins can add their own runs to the count with the new `backgroundWork` activation hook. Restart the session daemon to pick it up.
- d3dae18: Background shell tasks (pi-background-tasks' `bg_run`) are now read by the Background runs plugin instead of PI WEB itself. The Background panel lists the same tasks; a newly started task is counted in "N background runs" within about half a second. Turning the Background runs plugin off removes its panel, stops counting its tasks, and lets the Files and Git panels refresh on the task output it writes under `.pi/tasks`. For plugin authors: the browser plugin state no longer carries `backgroundTasks` or `backgroundTasksRead`; read tasks through the Background runs plugin's `tasks.list` operation. Restart the session daemon and reload the page to pick it up.
- f88524f: The Anthropic subscription billing warning now appears exactly when pi's terminal shows it: for a session on pi's own `anthropic` provider with a subscription credential. PI WEB no longer guesses that a provider whose name starts with `anthropic-` is Anthropic; a provider an extension registers is that extension's to warn about. Restart the session daemon.
- 2e83155: A session that failed before you opened the page is marked as failed in the session lists. Before, the Go to page and the quick switcher said it was done until something else happened in it. A browser reload picks this up.
- 0709966: A conversation you are following at the bottom keeps following when the panel below it changes height, for example when a question card docks. It used to stop following by itself, so new messages could appear below the screen. A browser reload picks this up.
- 2b5953b: Scrolling over a long question card carries on into the conversation once the card's text reaches its end, instead of stopping dead over the card. A browser reload picks this up.
- 9012de8: A question card that closes while your finger is on the conversation stays in place until you lift it, now also when another card is still open beside it, and it no longer answers: lifting the finger on its Send key sent an answer to a question that was already closed, and with two cards open the other card slid under the finger and took the tap. A browser reload picks this up.
- 5e14b56: A command you type while the agent is running a tool stays after the messages you sent before it once the turn ends. Before, it moved above the tool run and above those messages. A browser reload picks this up.
- 194dd87: A dialog an extension command opens no longer closes by itself when an unrelated reply finishes. Typing a command such as `/goal-clear` while the agent was working opened its question, then closed it within a second when that reply ended, so the command went ahead as if you had cancelled. A command's dialog now stays open until you answer or cancel it; dialogs the reply itself opened still close when it ends or is stopped.

  Restart the session daemon to pick this up.

- 065c446: A slash command typed while the agent was working stays where it was typed. Its row used to be placed by time, and a tool run carries the time it ended, so a command typed during a bash run was drawn above that run. A command now stays after the row that was last on the page when it was issued. Restart the web service.
- f572e73: A command you type while messages are waiting is drawn after them, in the order you issued it, instead of above them. A message that failed and was sent again after more conversation now appears where the agent read it, after the replies since, instead of jumping back to where it first stood. A browser reload picks this up.
- 531629b: The message box's editor now loads with the page. It used to be fetched separately when a session opened, and if that one download failed (for example while the server was restarting) the tab showed no message box at all until it was reloaded. Reload the page to pick it up.
- e773d1f: Deleting an archived session for good, deleting a workspace, closing a project, removing a machine, running session cleanup and running a task that asks first now confirm in PI WEB's own dialog, which names what is about to change, instead of the browser's confirm box. Plugins can ask for the same dialog through `ui.confirm`. Reload the page to pick this up.
- 71e6280: A message an extension's input handler or command takes without writing it to the conversation no longer stays "Received" under later messages until a reload: its row goes as soon as the session daemon says the message was consumed, and asking again after a dropped connection gets the same answer. Restart the session daemon.
- 5cb02f5: The context meter now reads like pi's footer: amber above 70 % of the model's window and red above 90 %, including the share over 100 % that follows a switch to a smaller model until pi compacts before the next send. When pi cannot tell the share, the meter says "ctx ? of 32k" instead of the bare window size. Reload open pages.
- 41280cf: A new session can now start from an existing one. On the Navigate page's Sessions list, tap "+ New session", choose "Continue from…", then tap the session to continue (the button reads "✕ Continue from…" until you do; tap it to cancel), and a new session opens that carries that session's whole conversation, while the original stays as it was. A session that is still working is refused with a message saying so; stop it first. Restart the web service and the session daemon to pick it up.
- fe5a57f: A session's message count now includes its compacted-history and branch-summary rows, which the conversation draws, so the count in the lists matches the one above the conversation. Restart the session daemon.
- b6f1438: An extension that asks its questions as a PI WEB card, such as pi-goal's goal questions and its task confirmation, shows that card again, once. Since the pi 1.0.4 update the extension could no longer tell that PI WEB draws such cards, so each question first appeared as a terminal screen, whose Confirm did nothing, and the real card appeared only after Cancel. Restart the session daemon to pick it up.
- 38ecdac: A half-typed answer in an extension's text question (pi's `input` and `editor` dialogs) is now kept in this browser, so a reload or closing Settings no longer loses it. It goes away when the question is answered or closed. Reload the page.
- 833a049: A question an extension asks (a select, confirm or input) now always shows, as it does in pi's terminal, instead of being refused for its content. A missing title gets a generic heading, a select with no options says so and offers Cancel, repeated and blank options are listed as given, and there is no limit on how many options a select shows. A title or message longer than 32,000 characters is cut, and the cut says how much is missing. Restart the session daemon and reload the page to pick this up.
- afa289a: The machines on the Navigate page can be dragged into your own order, this machine included. On a phone, hold a machine for half a second, then drag it. The order is kept with the machines list, so every device that opens this PI WEB shows it. Restart the web service to pick it up.
- 7ce1111: The Pinned sessions on the Navigate page can be put in your own order by dragging. On a desktop, press a pinned session and drag it; a click still opens it. On a phone, hold a session until batch mode opens and keep dragging, or in batch mode rest a finger on a pinned session for a moment and then drag. The order is kept on the machine, so every device shows it, and a pinned session no longer moves when it works or has a new reply. Restart the web service to pick it up.
- 88e9a47: The projects on the Navigate page can be dragged into your own order too, with the same gestures as the pinned sessions. Pinned projects keep the order you give them on this device; the other projects keep theirs on the machine, so every device shows it. Restart the web service to pick it up.
- ee1915a: Files can be dropped anywhere in the chat, not only on the message box: while files are dragged over the chat a dashed frame says "Drop files to attach", and the dropped files join the message's attachments as they would from the box. A file dropped anywhere else on the page no longer opens in the browser in place of PI WEB. Restart the web service to pick it up.
- 2d2d015: The plugin API no longer has `machineSections`: no part of PI WEB ever drew a contributed machines section, so a plugin that declared one showed nothing. The Navigate page lists the machines itself. Restart the web service to pick it up.
- 8b01d4f: Pi extensions' autocomplete providers (`ctx.ui.addAutocompleteProvider`) now complete in the PI WEB composer: where pi's editor would ask them (a `/` opening a line, or `@`, `#` or the provider's own trigger characters opening a word), their suggestions show in the composer's list, ahead of PI WEB's own, and picking one inserts it the way the extension does in pi's terminal. Restart the session daemon and reload the page.
- aec00a4: Pi extensions can now use `ctx.ui.editor()`, which opens a card with a multi-line text box holding the extension's text; Send returns the edited text and Cancel nothing, and Enter behaves as it does in the composer. `setEditorText` and `pasteToEditor` now write the session's composer in every browser showing it, and `getEditorText` returns what the session's extensions wrote. Restart the session daemon, then reload the browser.
- 2788388: Shift+Enter in an extension's editor card now does what it does in the composer on a narrow window or a touch screen with a keyboard. An extension that writes the composer while a new session is starting now reaches it. The docs give the right default for `extensionDialogsTimeoutMs` (it waits until answered). Restart the session daemon, then reload the browser.
- 804a6b9: Pi extensions' custom header and footer (`ctx.ui.setHeader`, `ctx.ui.setFooter`) now show in PI WEB: on the extension's page in Go to, with its widgets, the header first and the footer last, following every update. A footer gets the git branch, the extensions' statuses and the provider count as in pi's terminal. Restart the session daemon and reload the page.
- 64cf676: Pi extensions' markdown transformers (`registerMarkdownTransformer`) now apply in the conversation, as in pi's terminal: a finished user message, assistant reply and its thinking are drawn as the extensions change them, live and after a reload. Copying or quoting a message still takes what was said, and a reply in progress shows its own text until it ends. Restart the session daemon and reload the page.
- 325793c: An extension's terminal menu now shows as radio choices with Confirm and Cancel, starting on the option the extension had selected; nothing is chosen until you press Confirm. An extension that wants a different look can declare its screen.

  A browser reload is enough.

- 45c61ac: Pi extensions' own message and entry renderers now draw in the conversation, as in pi's terminal. A custom message an extension draws with `registerMessageRenderer` shows that drawing; one without a renderer shows its type and its content instead of "Unrecognized message". A custom entry an extension draws with `registerEntryRenderer` (for example pi-subagents' "reply sent to" rows) now shows, live and after a reload. A PI WEB plugin that draws the type still draws it its own way, and plugins now learn whether a row is a message or an entry and what the extension drew. Rows read before a session runs in PI WEB show the plain content until the page reads the session again. Restart the session daemon and reload the page.
- afcc657: An extension screen built from pi's own components (a bordered loader, key hints) now draws instead of failing with "Theme not initialized". Restart the PI WEB session daemon to pick this up.
- 3fd29ce: Extension screens no longer look like a terminal dump, and no longer hide other dialogs. When an extension draws its own terminal screen that is a menu, it now shows as the same card as other choices: the screen's own first line as the heading, its options as buttons with the current one marked, and Cancel. Tapping an option selects it. Only a screen that is not a menu keeps its text and the key buttons.

  Every open dialog now shows at once, oldest first, so a dialog waiting behind another (an update prompt, say) no longer appears only after the first one is closed. A screen's card also follows the extension as it redraws.

  A browser reload is enough.

- 1233751: Pi extensions' keyboard shortcuts (`registerShortcut`) now work in PI WEB: each shortcut of the open session is an action in the Actions palette under Extensions, named by its description and its extension, and running it runs the extension's handler as in pi's terminal. Its key is bound too, unless PI WEB already uses it, it has no Ctrl, Cmd or Alt, or it has Ctrl or Cmd alone (those belong to the browser); Settings → Shortcuts can give it another. A handler that fails says so in the conversation. Restart the session daemon and reload the page.
- 1675b43: Pi extensions' standing UI now shows in PI WEB, as it does in pi's terminal: `setStatus` texts get a footer line of their own (tap it to read them in full), `setWidget` blocks sit above or below the composer with "Show all" past 10 lines (6 on a phone), the working row takes an extension's words and mark, a folded thinking block takes its label, and `setTitle` names the browser tab while that session is open. The session daemon holds these values, so every open browser sees them and a reload reads them as they stand. Restart the session daemon, then reload the browser.
- 407ca5f: Extension statuses set with pi's `ctx.ui.setStatus` (for example ponytail's mode or pi-goal's focus) are shown again in the session's bottom line, as pi's terminal shows them. The line reads, from the left: tokens in and out, the context, the statuses, and the cost at the right edge. Statuses are cut with "…" when the line runs out of room and left out when there is no room for them, as on a phone with long numbers. Hover the line to see them in full. Extension boxes set with `setWidget` are still not drawn. Restart the session daemon and reload the page to pick it up.
- 01140f9: A tool a pi extension draws itself (with `renderCall`/`renderResult` on the tool, or a `registerToolRenderer` resolver) now shows that drawing in its tool card in the conversation, as in pi's terminal: the call's lines as its input and the result's lines as its result, live and after a reload. pi's built-in tools keep PI WEB's own cards. Restart the session daemon and reload the page.
- 66c6b3e: A pi extension that expands tool output (`ctx.ui.setToolsExpanded`, pi's Ctrl+O) now opens the session's tool cards in PI WEB, and what it draws from then on is drawn expanded, as in pi's terminal; `getToolsExpanded` answers what was set. An extension that tries to switch the theme (`setTheme`) is told PI WEB draws with its own themes, chosen in Settings, instead of "UI not available". Restart the session daemon and reload the page.
- 8a95b5c: Extension UI fixes from review. An extension widget drawn by a component no longer runs on every status update (a long shell output used to redraw it once per chunk in the session daemon); it redraws when it asks, at most once a second otherwise, and its cut note now counts the lines it cut. A notify with a level other than info, warning or error shows as an info line instead of vanishing; a warning or an error that arrives while you read older messages appears when you return to the latest. Reloading a session's extensions clears their statuses and widgets as the reload starts, closing a session stops showing them, and hiding the working row keeps the turn clock. The status line's open list scrolls within 40% of the screen and folds when you open another session, a notice line lines up with the messages and has a full tap target, and an extension's tab title keeps the π mark. Restart the session daemon, then reload the browser.
- 2dfd108: A pi extension that draws with `ctx.ui.setWidget` now gets its own key in Go to, and that key opens a page showing what the extension draws, as the terminal draws it above the composer. Nothing is drawn in the conversation or around the composer. The key is named after the extension: `piWeb.title` in its package's `package.json` if set, otherwise the package's name. An extension that a PI WEB plugin's page already fronts gets no extra key; pi-goal's widget, for example, belongs to Goals. Restart the session daemon and reload the page to pick it up.
- cfbb185: Pi extensions that listen for Esc (`ctx.ui.onTerminalInput`) now hear it in PI WEB: Esc pressed in the chat view that nothing on the page used (no open dialog, menu or completion list) reaches the session's extensions as in pi's terminal, so for example pi-subagents can cancel a running `/subagent` and pi-goal can stop an audit. Other keys are not passed on. Restart the session daemon and reload the page.
- ea91772: A reply that failed while pi was about to retry it now shows when no retry replaced it, with a line after it saying why: "Retry cancelled" when you press Stop during the wait, the compaction's error when pi could not make room to retry, or that the run ended, the session closed, or the session was opened again first. Before, it stayed hidden, and a turn could end with nothing to show for it. A failure that a retry did replace stays hidden, and when every retry fails only the last failure shows. A reply pi takes back to compact the conversation and try again is now hidden while you watch, as it already was after a reload. Restart the session daemon and reload open pages.
- a70bab6: The Files page keeps up more reliably while you watch it. A file open in the viewer no longer jumps back to the top when the agent rewrites it; your place and selection stay. Deleting a folder you had expanded no longer freezes the tree. A file that failed to load once is tried again. "Out of date" now stays until a read has actually brought the current files, instead of going away after a read that failed. On a slow machine, reads no longer pile up and overtake each other.

  A browser reload is enough.

- a9968cd: The Files page refreshes by itself every few seconds while it is on screen, as Git already did, so a change shows even when the file watcher misses it. A file open in the viewer now shows its new content when it changes on disk. Neither reads while the page is off screen or the tab is hidden.

  A browser reload is enough.

- f0af1a9: Adding a project with "Create the folder if it does not exist" ticked used to say "That folder cannot be read with this account's permissions" when the folder could not be created. It now says "That folder could not be created there. Check the path and this account's permissions." A file standing in the path is reported as "That path is a file, not a folder." Restart the web service to pick this up.
- 9827e64: Question forms stay with their own session. After moving from a session with open questions to another one, the first session's question cards no longer show, answerable, in the second session's conversation while it loads. A browser reload picks this up.
- 37c96bb: A session PI WEB was still looking for when you switched machines no longer opens on the machine you switched to. Reload the browser to pick this up.
- 1225491: Goals and Subagents appear in Go to only when the session on screen has loaded the pi extension behind them (pi-goal, pi-subagents). Before, both keys showed even where the extension was never installed. A load error keeps the key so its page can say what went wrong, and with no session on screen the keys stay, since PI WEB cannot tell yet. A plugin's page can now say which extension surface it fronts (`fronts`, matching the surface its server plugin declares in `agentFacts.surfaces`) and is hidden the same way. Restart the session daemon and reload the page to pick it up.
- a617500: Global pages review fixes. The machine's own terminals now work on remote machines too (they answered "Not Found" there); update the remote as well. Updates' Run opens the Terminal page at once, and if the command cannot be typed the shell is closed and the app row says so. "Go to terminal" (its shortcut, the action palette, a command's open link) opens the Terminal page again instead of Files. Switching machines no longer leaves another machine's page in charge of the right-hand column, a chosen global page shows even before it is offered (Updates while the status is still loading), and the desktop's panel edge control matches an open column that shows a global page. Restart the web process, then reload the browser.
- dd22bd1: Plugins can now bring global pages: pages about the machine on screen that need no project, beside the project pages they had. Go to offers the pages of what you are looking at: on the Navigate page its switch decides (a project, or All projects), and anywhere else what is open decides (a project's session or page offers its project pages; nothing open, or a global page, offers the global pages). On a desktop the right-hand column opens for a global page even with no workspace selected. The machine also gets terminals of its own, in its home folder, for global pages. Restart the web process, then reload the browser.
- ddd27d0: On a phone, Go to now acts on what you are looking at. Choosing a view from Go to while the Navigate page is open closes Navigate and shows that view, where it used to change the page hidden underneath and seem to do nothing. And while Navigate lists all projects, Go to offers no pages that need a project (Files, Git, Terminal and the like); narrow Navigate to a project, or open Go to from a chat or a page, to reach them. Reload the browser.
- 7ad433b: The Goals page now lists the goals pi-goal writes. It read each goal file as plain JSON, but pi-goal writes a readable copy of the goal after the JSON, so every goal was skipped and the page said "No goals in this workspace" while goals were open. Restart the session daemon to pick it up.
- dbee6cd: The Goals panel no longer says "No goals in this project" when the project has goal files it could not read: it says how many could not be read. Restart the web service.
- 9bdb3ce: Typing `#` in the Navigate search now suggests the tags your sessions carry, with how many sessions carry each; tap one to search by it. Sessions are also tagged `working`, `idle` and `archived`, so `#idle` or `#archived` finds them (`#running` is now `#working`, the word the row shows). Restart the web service to pick it up.
- 258e1d0: A working session no longer sends its whole status to every open page when nothing in it changed. It used to send one every two seconds during a long tool call, and one for every piece of a tool call the model was still writing and every line a running command printed: a single small bash call sent 218 statuses, 207 of them the same as the one before (about 390 KB), on the session's connection and again on every machine connection; it now sends 15 (25 KB). Now a status goes out only when something in it changed. Restart the session daemon to pick it up.
- 4ba0147: A message held back because you switched sessions before it went out now reads "Not sent" and marks its session as needing you, instead of looking like it was still being received. A waiting message whose stored time cannot be read is still shown with Retry and Discard. A browser reload picks this up.
- 6957d11: Scrolling a reopened conversation with the keyboard or the scrollbar while it is still finding your place now stops it there, as a wheel or a finger already did, so it no longer pulls you back once the older page arrives. A wheel spent inside a long tool output or a card no longer counts as moving the conversation. Reload the page to pick it up.
- 7f1cff1: In the light look, the lines around cards, lists and keys are darker and easier to see, and the header of your own messages is a clearer amber that stands apart from the assistant's white card. The dark look is unchanged. Restart the web service to pick it up.
- 2f42c88: The line at the top now tells a connection problem from a failed action by what actually happened, no longer by how the error was worded. When the web process cannot reach its session daemon because nothing is listening, or the gateway cannot reach a remote machine, the error answer now says so in a `transport` field. The page shows "Trying to sync…" for those, and for a dropped connection or a request that ran out of time, and clears the line once the link answers again. Any other failure keeps its own words, even when they happen to mention a timeout. Machines running an older PI WEB are still recognised by their wording. Restart the web service to pick this up.
- 4af4da3: The Navigate page's buttons now go from the widest scope to the narrowest: Machines, Projects, Sessions. Reload the page to pick it up.
- 14990de: Choose one or two tiles per row for the Sessions, Machines and Projects lists in Settings → Appearance → Lists, separately for the phone layout and the desktop layout. The choice is kept in PI WEB's config, so clearing the browser's data keeps it. Until you choose, lists fit the width as before. Restart the web process, then reload the browser.
- 1b67ddc: Saving the gateway server settings in Settings → General no longer erases your Lists choice or a hand-set `logging`, and saving any settings card no longer erases a hand-set `environmentFacts`. The Lists card marks nothing until you choose, so either option can be picked from the start; after a failed save it goes back to the saved choice and shows its own error. Restart the web process, then reload the browser.
- 668d72b: The session list now waits up to half a second for the machine's answer when the page opens. If it arrives in time, the current list is drawn straight away, with no remembered list replaced in front of you. If it takes longer, the list this browser remembered is drawn with "Syncing…" in the top row, and the answer slides in when it lands. When a project or workspace does not answer, its remembered sessions stay in the list until it does. Reload the page to pick it up.
- 82798be: The Navigate session list and session search now draw the sessions this browser saw last time as soon as the page opens, instead of waiting for the machine to answer, and replace them with the machine's answer when it arrives. In Navigate, sessions that move, appear or leave because of the server now slide or fade into place briefly; your own actions, searches and scope changes still apply at once, and nothing moves when the system asks for reduced motion. The remembered list stays in this browser for up to a week. Reload the page to pick it up.
- 85834f9: Session lists are sectioned and ordered the same way everywhere. The Navigate page and the session search show Pinned, Active and Archived, each foldable and remembered per list; Archived always shows its count, even at zero. Inside a section, sessions that failed come first, then those asking for you, then unread replies, then running sessions, then the rest, newest activity first; a running session keeps its place until its run ends, and a list never re-sorts under your finger. Plugins can add their own sections.

  The grid key goes back to the page you came from, and is only a "you are here" mark when there is nowhere to go back to. A `<project> | All projects` switch narrows or widens the list in one tap. On a phone, a chosen project's Navigate page has the same Go to menu as a chat, which also gains an Actions… line that opens the action palette. The desktop start page says "Open a session on the left, or start a new one." with a button that starts a session in your most recent project, or asks for a project first. Reload the page to pick this up.

- ed3f6df: Log trimming now works when `PI_WEB_DATA_DIR` is set only in your shell profile. `pi-web install` records where the service writes its logs, and PI WEB trims those files. Run `pi-web install` again so the existing services pick this up.
- 69f85d4: The web and session daemon logs no longer write two lines for every request. By default they record failed and slow requests only, and a log file larger than 50 MB is trimmed, keeping three older copies (`web.log.1` and so on). Settings → General → Logs changes what is recorded (failures and slow requests, every request, or debug) and the size and number of copies, per machine, within a minute and without a restart. Restart the PI WEB web service and session daemon to pick this up.
- efe20ab: Opening something while a machine you just chose is still returning you to where you were there no longer adds a second history entry after yours: Back goes where you expect, and the address names what you opened rather than the place being restored. Reload the page to pick it up.
- 95c2d6a: The machine PI WEB runs on is now named after the computer (its host name, such as "Studio-Mac") instead of "Local", wherever machines are listed and in the path at the top. Rename it in Settings → Machines; the new name is kept on that machine, so every device browsing it sees the same name. Restart the web service to pick this up.
- 96d2514: A machine connection that stops delivering without closing is now noticed within the same quiet window as a session's (15 seconds by default, the "Check for missed updates after" setting): the page then reads again what that connection keeps live (pins, unread marks, session states and names), instead of waiting up to 42 seconds. A remote machine still on an older PI WEB keeps the old behavior. Restart the session daemon and the web service to pick it up.
- 04d9249: A message keeps the time it was sent. Every device, and the same page after a reload, shows the moment its sender pressed send; it no longer changes to the moment the agent read it, which made messages sent during a reply all show the same later time. A message retried from the outbox keeps the time it was first sent.

  The session daemon needs a restart for this, then a browser reload.

- f913afd: Messages that are still waiting stay in the order you sent them. A message whose send could not be confirmed is no longer drawn above a queued message you sent before it: every message the agent has not taken yet sits below the conversation, the queued ones first in the order the agent will read them, then the rest by the time you sent them. A browser reload picks this up.
- a41d105: A project whose folder no longer exists is now listed after the others, with its second line reading "Folder missing" before the path, in the Projects list and the project menu of the path at the top; in the Projects list it is also greyed. It stays listed in case the folder comes back; "Close project" in its ⋯ menu removes it from PI WEB without touching anything on disk. Before, it looked like any other project, and choosing it only showed a red message. Restart the web service to pick it up.
- fa4461e: A saved theme that no loaded plugin offers any more now shows PI WEB's own look, as pi falls back to its default theme, instead of switching to another plugin's "Classic" theme. Reload the page.
- 31937a3: If pi cannot save the model you switched to as the default (a settings file it cannot read or write), the conversation now says so instead of the next session quietly starting on the old model. A switch no longer undoes a model-scope change made meanwhile in another session. Back on a phone closes the model picker without moving to another session, and enabling a model in the picker no longer repaints a picker reopened for another session. Restart the session daemon, then reload the browser.
- fbbad11: A reply that ends in a model error now reads as one plain sentence: a temporary provider error, a conversation too long for the model, or an error the provider returned, each ending "Send a message to try again." The provider's own text sits behind a Details disclosure under it. Which kind it is comes from pi's own classifiers, so an error whose text mentions "aborted" is no longer shown as interrupted. The old thinking-block hint that pointed at /tree is gone. Reload the page to pick it up.
- d0e4276: After you choose another machine on the Navigate page, what you do there happens on that machine. New session lists that machine's projects and starts the session in the one you pick, instead of creating it on the machine you left. Add project opens on that machine, and Copy path copies its path. Reload the page to pick it up.
- 8c82bbf: A new session now starts on the model you last switched to. Switching a session's model (the model picker, or cycling models) saves it as pi's default model on that machine, as pi's own "set as default" does; existing sessions keep their own models. The `pi` terminal on that machine opens on the same model. Restart the session daemon.
- 8fcc415: Scrolling back down through a long conversation no longer jumps you to the end when the next part loads; you stay where you were reading and scroll on from there, also when you reach the end before the next part arrives. A browser reload picks this up.
- 52cd500: The Nix package works on Linux again. Since 2.202610.0 the session daemon exited at startup with "Failed to load native module: pty.node", so the web UI answered every request with 502: the package never compiled node-pty's terminal module on Linux, where node-pty ships no prebuilt copy. The build now compiles it and fails if the module is missing.

  Update to pick this up; the session daemon starts on the next switch.

- e2d818a: Extensions' `setWidget` boxes and `setStatus` texts are no longer drawn: the box above the message box (such as pi-goal's "Goal focus required") and the extension status line above the session's numbers are gone, as before 2026-10-05. Both calls are pi's headless no-ops again; the working row, folded-thinking label and tab title an extension sets still apply. Restart the session daemon and reload the page.
- 781e7c8: A PI WEB without the Machines plugin (turned off or not installed) no longer says "This machine runs an older PI WEB that cannot do this yet" at the top of the page, and stops asking for the machine list every few seconds: it lists this machine alone. Restart PI WEB's web service to pick it up.
- d15204f: An extension's notifications now look like they do in pi's terminal. An info message is one dim line at the end of the conversation, and the next info message replaces it instead of stacking another card; a long one shows three lines and opens fully when tapped. Warnings and errors are appended as one line each, prefixed "Warning:" or "Error:", and the same one again within ten seconds counts up ("×2") on its line. They are not saved: a reload does not bring them back. Restart the session daemon and reload the page to pick this up.
- d20de07: An old message no longer comes back by itself. When the page loads, reconnects or switches sessions, it now resends on its own only a message that was not sent in the last ten minutes. A message whose delivery could not be confirmed, or anything older, waits for you to press Retry or discard it. Before, a message stuck for hours was sent again the next time the page loaded. A browser reload picks this up.
- bd02651: An action a machine is too old to have now says so: "This machine runs an older PI WEB that cannot do this yet. Update PI WEB there and restart its session daemon." It used to show a parse error ("Unexpected token <") or a bare "Not Found", for example when renaming a shell on a machine that runs an earlier release. Restart the session daemon and the web service.
- bf16c10: A session now shows the same state everywhere. The status line under a conversation, the quick switcher and the Go to page all take it from one place, so the Go to page no longer says "idle" for a session that failed or still has background work while the switcher says otherwise, and its marks use the same colours and words as the switcher. A session whose state is not known yet carries no mark instead of a guessed "idle", and the status line no longer shows working dots for a session whose last word was "stopped" before its status has loaded.

  A browser reload is enough.

- 4a30b5e: Opening a session or a workspace from a list now adds one step to the browser's history. When the session loaded slowly, Back from it could land on an empty chat instead of the list you tapped it on. A browser reload picks this up.
- f82c978: Opening an unread session no longer moves its row. Before, the session counted as read the moment it opened, and the list animated the row you had just tapped down past the others. Now it keeps its place in the session list and the quick switcher while you have it open, and moves to its read place when you open another session or close it. Restart the web service to pick it up.
- d6bea8a: Git's review mode is reachable again on desktop. Git now draws its own Expand key at the end of its toolbar; it opens every changed file's diff in one scroll across the whole window, and the same key reads Exit expanded there. A remembered or shared link that says a page is expanded no longer hides the app bar for a page that cannot expand, on a phone, or while the side panel is folded away (that case showed an empty window), and opening another page gives the window back.

  Git shows its branch and ahead and behind counts (`main · ↑2 ↓1`) at the end of its toolbar, and Git and Files say "out of date" there while their list predates a change, beside the Refresh that clears it.

  For plugin authors: a workspace panel declares `fullscreen: true` to be allowed the whole window, and draws its own enter and exit controls using the new optional `host.workspacePanelFullscreenAvailable()`. PI WEB no longer draws `summary`.

  A browser reload is enough.

- 2703dff: Turning a PI WEB plugin on or off now changes every open page at once, on this device and every other one browsing that machine: the plugin's panels, pages and other pieces appear or disappear without a reload, and closing Settings no longer reloads the page. A machine running an older PI WEB still reloads the page when Settings closes. Restart the web service and the session daemon, then reload open pages once, to pick this up.
- b792230: A long conversation keeps loading earlier and later messages as you scroll after one of those loads fails, and after you reopen it where you left off; a failed load no longer throws away the place you reopened at. A load that keeps failing is retried at a slowing pace instead of many times a second. The back-to-newest button now takes you to the newest messages from anywhere in an older part of the conversation, and tries again by itself if that load fails; before, it did nothing there. Reload the browser to pick this up.
- 94faab0: On a phone, the Navigate page's header is now the path and the Go to key, the same shape as a chat's header, so a project's name is no longer cut short. Go to is there with or without a chosen project and gains a Settings line, which is how the phone reaches Settings. The grid mark that did nothing when there was nowhere to go back to is gone, and so are the full page reload key and the "Full page reload" action: lists and sessions refresh by themselves. Reload the page to pick this up.
- 2e917e8: On a phone, the keys in the chat header, the model chip and the Navigate page's header (back, Go to, path, kinds, scope switch and create) now respond to taps across a full 44px, while looking the same. Restart the web service to pick it up.
- 248db46: Upgrade the Pi runtime and SDK dependencies to v1.1.0 and require v1.1.0 or later Pi peer dependencies. Sessions now run on pi 1.1.0, which among its fixes retries `server_busy` provider errors and counts the cost of long prompts correctly. Restart the session daemon and the web service, and reload open pages.
- 39cccc9: Pi extensions that offer to update pi (such as pi-updater) no longer prompt inside PI WEB sessions: their "Update now" could not work there, and they compared against the pi bundled with PI WEB rather than the one you run. A pi started in a PI WEB terminal still checks for updates as usual, and a `PI_SKIP_VERSION_CHECK` you set yourself is kept. Restart the session daemon to pick this up.
- c0f5792: The model and thinking-level pickers no longer pop up by themselves. They read the session's options before opening, and if you moved on in the meantime (another page, another session, another picker) they used to open anyway, over whatever came next; now they stay closed. Reload the browser.
- c8c26b2: Pinned projects now live on the machine, beside the pinned sessions, so every device browsing a machine shows the same pinned projects in the same order. A browser hands over the projects it had pinned the first time it opens a machine. Each browser now remembers that it already handed its old pins over, so a pin you remove on one device no longer comes back when another device reopens. A machine running an older PI WEB keeps pinned projects in each browser, as before. Restart the web service to pick this up.
- 811f782: Settings → Plugins tells the truth about a plugin. A plugin that failed to load in this browser says so on its card, with the reason. When a toggle cannot be saved, the box goes back to the plugin's real state. A config file PI WEB may not write is reported in a sentence that names the file and how to fix it, instead of a bare `EACCES`. Restart the web service to pick it up.
- 2ee7291: Turning a PI WEB plugin on or off in Settings → PI WEB plugins now takes effect when you close Settings: the page reloads itself then, keeping drafts, form answers and unsent messages. The panel says so instead of asking you to reload the tab. Reload the page to pick this up.
- 207339a: Each shell tab on the terminal page shows its close key (✕) again, so a shell can be closed. The icon had no size inside the terminal page and drew as nothing, which also hid close and expand icons that other built-in pages draw the same way. Restart the web service to pick it up.
- c152d21: Screen readers name each plugin page by its tool, now that the title row above it is gone.

  A browser reload is enough.

- 6cad53d: Server plugins can say where their extension does background work: `agentFacts.workPaths` lists the directories the session daemon watches to recount a session's background runs, and the Files and Git panels ignore the ones under the session's working directory. The Subagents plugin now declares its own; turning it off stops watching its directories. Restart the session daemon to pick it up.
- 69280fe: A plugin whose browser script failed to load (a phone whose connection dropped while the page opened) is tried again: after a short pause, and at once when the page comes back online or into view. Until then, a message that plugin draws says "Not drawn yet" and that a plugin did not load in this tab, instead of "Unrecognized message: Nothing on this machine renders it". Before, every such message stayed "Unrecognized" until the page was reloaded. Restart the web service.
- 84b2f89: Turning a PI WEB plugin on or off in Settings now starts or stops its server part right away, so most plugin cards no longer say "Restart required" after a toggle. A plugin turned off stops taking requests at once (they are refused with `409` and `code: "plugin-not-active"`), any work it was doing is told to stop, and its `stop` runs. Workspaces and Machines, a changed plugin `settings` object, a new version of a running plugin, and a hand edit of the config file still need a session-daemon restart. Plugin authors: `stop` can now run while PI WEB keeps running, and the signal an operation or route receives also fires when the plugin is turned off; see "Turning a plugin on or off" in docs/plugins.md. Restart the web service and the session daemon to pick this up.
- 3c709e2: PI WEB now says "project" where it used to say "workspace": a project has one folder, and the app has no other kind of workspace. For example, "This project's folder no longer exists, so a new session cannot start here.", "No goals in this project.", "Select a project first", and the upload folder setting is now project-relative. The session switcher names the project a session belongs to ("In my-app", "my-app · 3 messages") instead of its folder's label ("In main"). Messages about removing a git worktree still say workspace. Restart the web service and the session daemon to pick it up.
- b95a10a: A session can now be pinned in its project as well as globally. On the Navigate page, inside a project, a session's ⋯ menu offers "Pin in this project": the session then stays at the top of that project's list, on every device that browses the machine. The existing pin is now called "Pin globally" and keeps a session in the machine-wide Pinned group. The two are separate: inside a project, Pinned lists only that project's own pins, and a globally pinned session sits in the project's list like any other. A machine still on an older PI WEB offers only the global pin. Restart the web service to pick it up.
- 2b07178: After you pick another machine on the Navigate page, its Projects list now shows that machine's projects. Before, it kept showing the projects of the machine you were on. Picking one of them moves to that machine and opens the project. Close project is offered only for the machine you are on. Restart the web service to pick it up.
- 2c23c6a: A session marks its state the same way on every list. A session waiting for your answer is marked as waiting even after an earlier failure; before, a page that saw the failure happen said it hit an error while a freshly opened list said it was waiting. A session listed on the Go to page outside the machine's session board, such as one being created or a pinned session whose project is closed, now wears its mark instead of none. While you browse another machine, its sessions no longer borrow this machine's states. A browser reload picks this up.
- 7a27e7e: A queued message now has one take-back key, Recall, which takes it out of the queue and back into the composer. The "Edit and send again" key no longer sits beside it: it copied a message that was still waiting to go, so using it sent the message twice. Reload the page to pick it up.
- bf048dc: An open session now notices within about 20 seconds when its connection has stopped delivering, instead of looking live. When nothing at all has arrived from the session's server for 15 seconds, the page asks the server for anything it missed, and asks again every 15 seconds for as long as the silence lasts. A working connection sends a small heartbeat more often than that, so it never has to ask. Before, a connection that died without closing went unnoticed for about 44 seconds, and a phone that lost its network said "Trying to sync with the server…" only after about 48 seconds; it now says so after about 24. The 15 seconds is a setting of each browser, under Settings → General → This browser ("Check for missed updates after"), so a phone and a computer can each have their own. Reload the page to pick it up; nothing needs restarting.
- e588e58: After the page reconnects, the session lists catch up with what happened while it was away: a session that failed while the connection was down is marked as failed instead of done. A browser reload picks this up.
- e3f8303: When an extension asks something PI WEB cannot show (a kind of question a newer pi added before PI WEB knows it), the row saying so now stays in the conversation: it is still there after a reload and on your other devices. pi's own terminal does not show it and the model does not read it. Restart the session daemon to pick it up.
- 3c85f31: When an extension asks something PI WEB cannot show (for example a question whose text is too long, or a choice with no options), the open conversation now says so, instead of nothing happening on screen. Restart the session daemon to pick this up.
- 89529fb: Reloading a conversation reopens it exactly where you were reading. Leaving the page saved the reading position once more while the page was already being taken down, when some cards above had shrunk, so the reload opened a little further down (about 120 px on a phone). The page now keeps the position it saved when you last scrolled. Restart the web service.
- 413b035: Extension shortcuts, extension autocomplete, Esc for extensions and **Continue from** now work on a remote machine too. The gateway did not forward their requests to the remote machine, so each answered 404 there, and Continue from wrongly said the remote machine needed an update. Restart the web service on the machine you open PI WEB from.
- 50e13da: A shell tab on the Terminal page can be renamed. Double-click it (hold it on a phone) or press F2 to edit the name in place, or open its ⋯ menu and choose Rename…; Enter or leaving the field saves, Escape keeps the old name. The name is kept with the shell, so another device shows it the next time it lists the shells. Restart the session daemon and the web service.
- e7d1a3d: A conversation you left mid-way, further back than its newest page, opens at that spot again when you come to it from a conversation that was following its newest messages, or before its history has finished loading; it used to land at the bottom. Reload the page to pick it up.
- 4832c0a: A conversation you left mid-way opens at that spot again even when it first loads out of sight, for example on a phone reloaded while Files or another page covers the chat: the spot is found once the chat is shown, instead of being dropped. Opening a session no longer carries over the previous session's waiting state. Reload the page to pick it up.
- afc21fc: On the desktop, right-clicking a session, project or machine on the Navigate page opens the same menu as its ⋯ button, where the pointer is, instead of the browser's menu; the quick switcher's right-click menu now opens at the pointer too. Restart the web service to pick it up.
- df11948: A conversation row keeps its place on screen when a row above it changes. A message leaving the waiting block, a retried attempt being hidden, or a withdrawn message used to renumber every row below it: the page rebuilt those rows, and a saved reading position could name a different row. Rows are now named by what they are. After the upgrade, a session's saved reading position opens at the bottom once, and an event group you had opened shows closed once. Restart the web service.
- d302d7b: When a session's subagent run folder cannot be read (for example, permission denied), the Subagents panel now says it could not read the runs, and the session keeps its last background-run count, instead of showing "no runs" and 0 running. Restart the session daemon to pick it up.
- c16fcdb: The Pinned, Active and Archived titles on the Navigate page take less vertical space and sit closer to their own rows; they are still as easy to tap. Restart the web service to pick it up.
- 55b5600: On the Navigate page you can select several sessions or projects and act on them together. On a phone, hold a row for half a second; on a desktop, Shift- or Cmd/Ctrl-click a row or press Select. The selection's keys then lie over the page's header under a dimmed backdrop, and the list stays exactly where it was: a way out (✕, Escape or back), the count, Select all, and the actions that fit (Archive, Pin, Unpin, Mark as read; Restore and Delete permanently for archived sessions; Pin, Unpin and Close project for projects). Delete permanently and Close project ask first. Restart the web service to pick it up.
- 56db73c: A session that just answered now moves to its place in the session lists (Navigate and the quick switcher) as soon as its run ends, including the Navigate list of the project you are in. Before, it went back to where it was before the run and stayed there until the list was read again, so the session you had just talked to could sit below older ones. Restart the session daemon to pick it up.
- c56f2c8: A finished bash or PowerShell command now ends with how long it took ("Took 1.3s"), as pi shows it, and the time stays after a reload. It comes from the duration pi 1.1.0 records, so commands run before the upgrade show none. Extension tool renderers also receive pi 1.1.0's `durationMs` and `outputPad`, as they do in pi. Restart the session daemon and reload open pages.
- a0baeda: A `!` or `!!` shell command now shows how long it has been running, instead of the age of the agent's last turn (a 12 second `sleep` read 3h 1m). Restart the session daemon to pick it up.
- c0e7a54: A slash command runs as a command even when it ends with blank lines, such as the newline Enter adds on a phone before you tap Send. Before, it was sent to the model as an ordinary message. Restart the session daemon and reload the page to pick this up.
- 4620d99: A session's status now reaches open pages as what changed instead of the whole status each time, so a working session costs every open page and every machine connection much less traffic. Restart the session daemon and reload the page.
- d727a88: The status line keeps telling the truth through retries and your own commands: a reply pi retries no longer flashes idle before the retry, the line names a `!` command you run while it runs, and it no longer says "waiting for the model" after a reply was stopped or a compaction finished. Messages sent as follow-ups are said to be read when the agent is done.

  Restart the session daemon to pick this up.

- ad83d24: The status line under a conversation now says what the agent is doing right now and for how long: "Thinking · 4 s", "Running bash: sleep 25 · 12 s", "Retrying, attempt 2 of 3: overloaded". When you have sent messages or an answer while it works, it says when they are read ("1 message is read when these tools finish") instead of a stale "message queued". A session no longer flickers to idle between steps of one reply; it goes idle once, when the reply ends.

  Restart the session daemon to pick this up.

- 4e62ee2: The Background, Subagents and Info pages now draw their rows the same way: each section is one rounded group with a line between rows, a coloured dot and word for a status (green for running, amber for attention, red for a problem), and a muted line under each row. A page with nothing to show says so in one box in the middle of the page. Plugins can draw their own status pages this way through the host's new `renderList`. Reload the page to pick it up.
- 1f8ab48: A very long session no longer slows down the whole machine while it runs. Every status the session daemon sent re-counted the session's messages and context usage over its entire history; on a session with about 93,000 messages that took about 100 ms each time, and a reply sends many statuses, so the daemon spent most of every reply recounting and every other session and browser waited behind it. These figures are now counted once each time the conversation changes. Restart the session daemon to pick it up.
- 65ac17b: The composer's Stop key turns on as soon as the session starts working, like the Stop action already did, instead of waiting for the session's status to catch up. Restart the web service to pick it up.
- 0c7988f: A Stop is drawn after a reload where it was drawn live. A Stop pressed while pi compacted the history after a finished reply now settles when the compaction ends, instead of showing its row only when the next message was sent. A Stop that settled on its own (during a retry wait, say) no longer moves onto a later turn's failed reply after a reload. Restart the session daemon.
- 4fdd20a: Subagent runs are now read only through the Subagents plugin. `GET /api/sessions/:id/subsessions` lists a session's tracked children and no longer includes subagent runs; read those with the plugin's `POST /api/plugins/subagents/runs.list`. The unused `/api/sessions/:id/subagent-runs/:runId/messages` and `/output` routes are gone. Restart the session daemon to pick it up.
- c2e2da7: The Send and "Edit in composer" buttons on a subagent's decision request card work again: Send posts your reply to the session (as a steer while a turn runs), and "Edit in composer" puts it in the composer to edit first. Before, both stayed disabled however much you typed. Restart the web service.
- d289da0: A subagent's question card now says whether your reply reached the subagent. After you send a reply it says it is waiting for the agent to relay it; once pi-subagents records the reply as delivered, it says "Delivered to <agent>", including for a reply you wrote in the composer instead of the card. Before, the card said "Answered" as soon as you sent, and a reply relayed from the composer left the card asking again. Plugin authors: a message renderer now also gets `followingRows`, the custom rows after its own. Reload the page.
- a112db8: On a phone, the terminal's extra keys now sit at the bottom of the terminal, right above the keyboard, in two fixed rows like Termux: ESC, ^C, |, HOME, ↑, END, PGUP over TAB, CTRL, ALT, ←, ↓, →, PGDN. The arrows are always in view instead of off the end of a scrolling row. CTRL and ALT apply to the next key, from this row or from the phone's keyboard (CTRL then C sends Ctrl+C, CTRL then ← moves a word left), and arrows and page keys repeat while held. Reload the page to pick it up.
- 39f3c2d: The terminal's two rows of extra keys (ESC, CTRL, arrows and the rest) are shorter on a phone, 36 px each instead of 44 px, so they take less of the screen above the keyboard. Restart the web service to pick it up.
- 30d1d3c: A session no longer shows "idle" next to a conversation that is missing the reply. The page checks quietly whenever it may have missed something (it came back from the background, its connection dropped or came back, the network came back, a turn just ended) and fetches only what it missed. When the page sent something and the server has not answered for a few seconds, the top row says "Trying to sync with the server…" (or names the remote machine it is trying to reach) instead of "Reconnecting…", and it keeps trying; that row never says "offline". A dropped last batch of messages is now noticed and fetched too. Reload the browser.
- 305deea: An address under `/api` that PI WEB does not serve now answers Not Found, instead of the app page. Restart the PI WEB web service to pick this up.
- a40fb7f: You can now save the command that updates a machine's PI WEB in **Settings → General → Updates**; the Updates page's Update button runs it in a terminal you can follow, and it wins over the services' `PI_WEB_UPDATE_COMMAND`. An install from a nix configuration with no command says so on the Updates page with a **Set an update command** button that opens that field, and a `nix profile install` is now updated with `nix profile upgrade`. The new-version popup no longer offers to copy a command: its **Open Updates** button takes you to the Updates page. Restart the web server and the session daemon, then reload the page.
- a9b9910: Updates is now a global page, reachable without choosing a project, and its Run buttons run the command in a new shell in the machine's home folder on the global Terminal page. Terminal also has a global page: shells in the machine's home folder, offered when no project is in scope; inside a project, Terminal still opens the project's shells. Links to the old Updates page still open it. Reload the browser.
- 4e62ee2: The Updates page no longer hands you shell commands to copy or run. It shows the version you run, the latest release and when it was checked, how PI WEB was installed, and whether the web server and the session daemon run the installed version. Check now, Update to the new version, Restart web and Restart session daemon are buttons: an update or a restart asks first, then runs in a new terminal on the Terminal page so you can follow it. An install from the nix store is now reported as nix rather than as a local checkout; with an update command set for the services (`PI_WEB_UPDATE_COMMAND`), Update runs it, and without one the page says the install is managed by your nix configuration. Restart the web server and the session daemon, then reload the page, to pick it up.
- e7ec027: The header of your own messages no longer has a dark gold stripe on its left edge. Restart the web service to pick it up.
- 466042b: The desktop keys now follow VS Code: ⌘P (Ctrl+P) opens the session switcher, as before, and ⌘⇧P (Ctrl+Shift+P) opens the action palette instead of ⌘K. Each search box shows its key, for example "Search sessions (⌘+P)". Firefox keeps ⌘⇧P for a private window, so there pick another key under Settings → Shortcuts. Restart the web service to pick it up.
- eab2ff5: Fixes in this release's new terminal keys and pages. An armed CTRL or ALT is cleared when you switch to another terminal or hide the key row, so it can no longer act on a different shell; holding an arrow no longer cancels a CTRL you just armed; and CTRL now works with symbols and digits the way a terminal does (CTRL then | sends Ctrl+|, CTRL then / sends Ctrl+/). The Updates page shows the machine's status messages that its rows do not already say, so its badge never counts something the page does not show. Times from another day read with their date ("Oct 6, 14:32"). The "Trying to sync with the server…" row no longer stays up while the server is answering again. Reload the page; restart the web server and the session daemon for the Docker update command change.
- 1843a70: Fixes from reviewing the update-command and extension-page changes:

  - A saved update command is no longer lost when you save another setting in the same Settings visit.
  - Settings no longer jumps to the update command field on a later visit.
  - An extension's page in Go to now survives a reload, even when its widget's name has capitals or spaces.
  - An extension whose plugin page isn't loaded keeps its own key instead of disappearing.
  - A widget that fails to draw still gets its key.
  - Go to now says so when a page isn't available, instead of doing nothing.
  - `nix profile` installs on Nix older than 2.20 are recognised.
  - The bottom line no longer leaves a double gap when no status fits.

  Restart the session daemon and reload the page to pick these up.

- 45e9fa7: Plugins can tell an absent workspace file from a failed read without comparing error text: a refused workspace file call carries a code (`path-missing` or `path-not-a-directory`), and the plugin API exports `workspaceFileRefusalOf(error)` to read it. The bundled Tasks and Relays pages use it. Restart the web service.
- f2bb4c1: A link to a workspace now says where it lands. In the wide layout, the address names the session it opened, so a reload or a shared link shows the same conversation; switching machines or opening a terminal still leaves your previous place one Back away. On a phone or other touch screen it shows the workspace's session list without quietly loading the latest conversation behind it, which made large sessions slow to land. A browser reload picks this up.
- 2b64a08: Tapping a workspace in the session search shows "Opening…" on it while it opens, and "Couldn't open · retry" if it fails, as a session row already did. Reload the page to pick this up.

## 2.202610.0

### Patch Changes

- 40dab1d: The session board loads with one request. To list a machine's sessions, the page used to ask for each project's workspaces and then for each workspace's sessions, which is 14 requests for 6 projects, all competing with the rest of the page for the browser's few connections. The machine now answers the whole board at once. A project or workspace that does not answer is still shown as not answered, never as empty. A remote machine on an older version is read the old way. This machine's web server needs a restart; the session daemon does not.
- 42f7c8b: The session board and the quick switcher now update the moment a session is renamed or started on another device. Before, they kept the old name or missed the new session until the whole board was read again. A rename that arrives while the board is loading is no longer undone by the older answer. Reload the page to pick this up.
- d444a13: Opening the app sends fewer requests. The unread markers and the pinned sessions are read once, when the live connection opens, instead of twice. If that connection does not open within about a second and a half, they are read anyway. A project's workspace deletions are read once when the project is opened. A slow answer for one project no longer shows up after you have moved to another, and a project you open while that answer is still pending is read right away. Reload the page to pick this up.
- 3b00732: Opening an archived session no longer starts it: its transcript and background tasks are read from its file, so it shows at once, without "Opening session: Loading session extensions" or loading every extension for a session that takes no messages. A closed session's background tasks and earlier pages are read the same way. The session daemon needs a restart for this to take effect.
- af070d9: A reply that was cut off now says which of two things ended it. If you pressed Stop, it reads "You stopped this turn". Anything else reads "Interrupted before it finished" (or "Interrupted while running <tool>"), followed by the provider's own words. This replaces the unclear "(the turn was stopped before it finished)". The session daemon records your Stop, so every device shows the same words, and so does the conversation after a reload.
- 4caabf4: Deleting a pinned session in PI WEB now also unpins it, instead of leaving it in the saved pins forever. A pinned session that cannot be found is still never shown under PINNED, and its pin is kept, so a session whose project keeps its sessions in a directory of its own is not unpinned by mistake. Restart the PI WEB web process to pick this up.
- 74b7411: Extension screens can now appear as the native Questions card. An extension that declares its `ctx.ui.custom` screen as questions (`{ web: { kind: "questions", questions } }`) gets the same card `ask_user` uses: real options, a Custom choice when allowed, Back/Next, and Cancel. The terminal frame is no longer shown first and you no longer have to close it. The extension receives the answers you sent, and the transcript names the options you chose. `ctx.ui.piWebScreens` tells an extension which declarations this host draws. The older menu declaration never reached the browser and has been removed. Restart the session daemon to pick this up.
- a783666: A session forked or copied on one device now appears at once in the session board and quick switcher of every other device. Before, it showed up only after the next full reload of the board. A session row that was already listed keeps its title and message count instead of briefly turning blank. A rename the machine refused no longer stays in those lists. The session daemon needs a restart for forks and copies to appear at once.
- 736f366: The Git panel no longer reads the repository's status while you cannot see it. It read every 8 seconds for as long as it was open, including while the phone showed the chat or the tab was in the background. It now reads only while the panel is on screen, and reads at once when you come back to it. A change made while the panel was already reading now shows as well, instead of waiting for the next read. Reload the page to pick this up.
- f44c06b: Goals now opens as its own page from the Go to menu instead of a bar over the conversation. Nothing sits between the header and the conversation any more. A plugin that still asks to draw a bar there is not loaded, and the error in the browser console names the page contribution to use instead.
- 8ac8bfd: Switching machines no longer loses a session rename or new session announced during the switch, a session being started keeps its "Creating session" mark while the page checks the machine's states, and a background tab no longer refreshes panels nobody is looking at after a reconnect. Reload the page to pick this up.
- 3c44954: Pressing Enter to pick a word in a Chinese, Japanese or Korean input method no longer sends the message. The same applies to the search fields, pickers and dialogs that act on Enter: the key that confirms a candidate stays with the input method, and Enter acts only once the word is typed.
- 7956982: A link to a session now always opens that session, or says why it can't. Before, a link to a session that had been deleted quietly opened a different session in the same workspace, while the address bar still showed the deleted one. Now PI WEB checks with the machine. If the session is gone, the page says so and offers a way back to that workspace's sessions. A session recorded in a subfolder of the workspace, or one not yet saved to disk, opens instead of being reported missing. While the machine hasn't answered, the page says the session is loading and keeps asking; it never declares a session gone without an answer. The session daemon needs a restart for this to take effect.
- b3bb3b2: A session no longer keeps showing as working after its live "finished" update was lost: when the page reads the machine's session states again, it also clears a working mark the states show is over, and it keeps any newer update that arrived while it was reading. A burst of lost updates on a poor connection now costs one round of reads instead of one per loss. Reload the page to pick this up.
- 2dcf8ca: When the live connection drops a single update without closing (a pin, a rename, an unread mark, a session's status), the page now notices within about 20 seconds and reads that machine's state again, instead of showing it out of date until the page is reloaded. Restart the session daemon and reload the page to pick this up.
- 02a98d1: When a read of the machine list gets no answer, PI WEB now tries again by itself and shows no "Lost connection" banner. Before, a local page could be left without its machine list until you reloaded. A link to a remote machine now waits for the machine list, keeping the link intact, and opens as soon as the list answers. It no longer gives up with "is still unavailable." after five tries: it keeps trying every few seconds, up to every 15 seconds, for as long as you stay on that link.
- b469d48: A message waiting to hear back from the server no longer raises a red "Reconnecting to update message status…" notice with a Retry button. The message keeps saying "Receiving…", and if the connection does not come back within a moment, the status bar at the top shows "Reconnecting…" in the same style as other connection problems. It goes away once the server answers. Reload the page to pick this up.
- 8550ee1: Messages you send while a reply is still streaming now reach the model together at its next step, in the order you sent them. Before, they could be split across several separate requests, each answered on its own. A message the agent has been given but not yet read also survives a session daemon crash: after the restart it is delivered, once. A message you took back just before the crash stays taken back, and a slash command is never run twice. Only a message sent by a client without message ids, read at the very moment of the crash, can be delivered a second time. A message you send again with the same words as an earlier one is listed as queued, and can be taken back, while it waits. The session daemon needs a restart for this.
- 5df453e: PI WEB now tells a session that is really gone apart from a read that failed for another reason. Before, if reading a session's messages or status failed for any reason, the session was reported as not found. That included a session folder the daemon couldn't read, where PI WEB could even replace a new session that still existed. Now only a session that doesn't exist is reported as not found. Any other failure is reported as an error with its own reason. The session daemon needs a restart for this to take effect. Machines still running an older daemon keep working.
- 337c16b: PI WEB no longer gives agents its own tools for starting sessions. `spawn_session`, `spawn_subsession`, `list_subsessions`, `check_subsession`, `read_subsession` and `yield_to_subsessions` are gone, so an agent no longer fills your session list with sessions it started unasked. Starting sessions is now a session-daemon interface instead: routes to start an independent session, start a tracked child, and check or read a child. A plugin or extension of your own can offer tools built on them. The `spawnSessions` and `subsessions` settings are retired and ignored. Restart the session daemon to pick this up.
- fd7d454: Opening a session is no longer held up by the session list loading in the background. The list used to ask for every workspace's sessions at once. On a machine that had just started, that took over a second and tied up every connection the browser opens to PI WEB, so everything else on the page waited, including the plugins the page loads before it can open the session. The list now asks for two workspaces at a time, and opening a session asks for its conversation first. A large session that was not already open now shows its first messages in about 1.1–1.3 seconds, down from about 2.
- a8b6dc3: Opening a session no longer reads it several times over. A session whose extensions raise a dialog as it starts used to be read five times, and its live stream fetched again five times, in its first seconds: the dialog reached the page before the page's first read answered and made it read again, and dialog frames lost their position in the stream, so the next update looked like a missed one. An open now reads the session once and the dialogs still show.
- 7162cc3: A session deleted while you have it open, for example on another device, now says "This session no longer exists on <machine>." with a way back to the workspace's sessions, instead of "Couldn't load this session." or a notice beside a transcript that could no longer be written to. The same holds when you pick a row from a list read before the session was deleted, and when you press Stop on it. If it was archived rather than deleted, it opens read-only. An archived session now says "This session is archived." with a Restore button where the composer would be, instead of a disabled composer. Stop on a session the machine no longer holds now says so rather than reporting success (this needs the session daemon restarted).
- 782e50e: Opening a session from another project now updates the address bar to that session's project. Before, the page switched to the right project, but the address kept naming the project you had come from, so a reload or Back briefly showed the wrong one. Going back to an address that names only a deleted session now says it is gone, instead of leaving the previous session on screen. Reload the page to pick this up.
- 82c75d5: Pack npm releases with pnpm while keeping npm installs supported.
- 15f8267: Pins no longer cost a request every few seconds while you read. The page read a machine's pins again on any redraw once its last answer was two seconds old, which with the git panel open meant seven or eight requests a minute with nothing happening. It now reads them once, and again when the machine says they changed (a pin or unpin made on another device of the machine that serves the page shows at once), when its connection comes back, or when you return to the tab. The session daemon and the web server both need a restart for this to take effect.
- 8571cf2: A pinned session no longer disappears when you close its project. Pinned used to list only sessions from open projects, so closing a project silently dropped its pinned sessions from the list, even though the pin was still stored. Pinned now finds every pinned session on the machine, and tapping one opens it without reopening its project; the page and its address then name that session alone, not the project you were in, and reloading opens it again. A pinned session that was deleted is not shown. Renaming a session from another machine's list now renames it on that machine. This machine's web server needs a restart; the session daemon does not.
- d085e87: PI WEB now serves the browser files of plugins that run in its web server without waiting for the session daemon. While the daemon was busy, each of those files could take a third of a second; they now take about a millisecond.
- 96e054e: Plugin pages (Files, Git, Tasks, Relays, Goals, Subagents and the rest) no longer draw a second row under the app bar. Their buttons show at the top of the page without a fold, and the desktop Expand panel key is gone. A browser reload is enough.
- bc062c4: Sessions open faster on a slow connection. Each built-in browser plugin now loads as a single file, where before the page fetched about seventy files one after another before it could open a session. With a 100 ms round trip, as over a tailnet, the first message of a linked session now appears after about 1.4 s instead of 2.4 s. A browser reload picks this up after the update.
- 991b5d2: The project list no longer gets stuck on "Couldn't read the projects on this machine." When a read gets no answer, PI WEB tries again by itself and keeps the projects it already knows on screen. If the machine you're using stays unreachable for a few seconds, the app's status row says "Reconnecting…" until it answers. Pages no longer show "Loading projects…" or claim there are no projects before the machine has answered.
- fedf5c4: Pinning a session on another machine now works. When the page browsed a remote machine through this one, its pins could not be read (the list showed only what this browser remembered) and pinning or unpinning one of its sessions failed with an error. The pins of every machine now go to that machine, and a pin made there shows here at once. This machine's web server needs a restart, and the remote machine needs this version for its pins to show at once; a remote machine older than the one that first kept pins per machine still cannot have its pins read or changed from here.
- 70b09ba: Plugins on a remote machine can reach that machine again: its goals list, its voice dictation token and its update offer were refused by the machine serving the page instead of being answered by their own. Restart the web process of the machine you open PI WEB from; remote machines need nothing.
- 8c1fe16: A remote machine's Goals page, terminal, subagents card and project lists load again. A remote machine brings its own copy of these plugins, and that copy failed to load because the gateway's copy had already defined its page elements. A browser reload is enough.
- 95b8e67: When the page's live connection comes back after a drop, sessions started or renamed elsewhere in the meantime now show on the session board, and open workspace panels (such as git status) refresh, without a reload. Reload the page to pick this up.
- 402a9e2: A model error that pi retries automatically no longer shows in the transcript. Only a failure that no retry replaced gets a "Model response failed" row. This applies both live, where the row is taken back when the retry starts, and when the conversation is loaded again. The session list's message count matches what the transcript shows.
- b16bf7b: The status row at the top now says why the machine you're using isn't answering. A server that answers with an error shows its own words, such as "Local: Project store is locked", instead of "Reconnecting…". A remote machine that doesn't answer is named ("prod-8504 is unavailable; reconnecting…"). A dropped connection still says "Reconnecting…". In every case PI WEB keeps retrying and the row goes away once an answer arrives. A remote machine is no longer called unavailable when it was PI WEB itself, or a proxy in front of it, that didn't answer.
- 23f6609: The session daemon now does the work of listing sessions once when several lists are asked for at the same moment. It used to read every session file again for each of them. That made a machine that had just started slow to answer every list, and busy for everything else. The session daemon needs a restart for this to take effect.
- ff2578d: When two machines each bring their own Files, Relays or Tasks plugin, each machine's Refresh, Upload, stale mark and Tasks warning now act on that machine's own panel. Before, the copy loaded second sent them to a panel it could not reach, so they did nothing. A browser reload is enough.
- 2cab847: Sending a message, shell line or command to a session that was deleted elsewhere in the meantime (on another device, with the pi command line, or by removing its file) now says "This session no longer exists, so your message was not sent." at the top and in the transcript, instead of "Session not found". A message's words stay in the composer. Reload the page to pick this up.
- 4263006: The session list on the navigation page and in session search no longer says "No sessions yet." while the machine hasn't answered. It also no longer shows "Loading sessions…" or a failure. It keeps reading by itself and lists the sessions once the machine answers. When one workspace doesn't answer, the other workspaces' sessions still show, and the missing ones appear once it answers. Before, that workspace was quietly left out.
- a97f6c6: Sessions can be archived and deleted again from the Sessions page. A session's ⋯ menu offers Archive. Archived sessions move to a collapsed "Archived (N)" group at the bottom of the list, where each one offers Restore and Delete permanently, which asks first. A second tap on a row's ⋯ now closes its menu on phones as well, instead of closing and reopening it.
- e591358: The page and the updates plugin share one read of PI WEB's status at load instead of asking the machine twice. Plugins can ask for the status of their own machine through `readPiWebStatus` in their activation context. A browser reload is enough.
- 83fa469: Pressing Stop now always leaves one line in the conversation saying "You stopped this turn". This includes a Stop pressed before the reply wrote anything, while a message was being handed over, or while pi was waiting to retry a failed request. A stopped slash command no longer also reports that it finished without output.
- 5fa0739: The subagents panel no longer asks for its list every 3 seconds while nothing is running or nobody is looking. It reads the list while the session works and the panel or its tab is on screen, once when work starts or ends, and once when you come back to it. With a workspace panel open and the session idle, PI WEB used to make 40–47 requests a minute; with the files panel open it now makes none, and with the git panel open 14–16. An open workspace panel now also refreshes when the last background run of the session ends, not only when its turn does. Plugins hear this through `session-activity-settled`, and can read the session's `status` (`isStreaming`, `backgroundRunCount`) from the host state.
- 67d6c60: Opening a session no longer jumps. Tapping a session keeps you where you are while it loads, and the tapped row shows at once that it is opening, with a line running along the top edge. After a second it says "Opening…", and if the session cannot be read it says so and you stay. The list, the header and the conversation then switch together, and a session opened before switches at once. If you go somewhere else while a session is still loading, it no longer takes the page when it arrives. The same holds for restoring a page after a reconnect and for terminal runs that open their terminal.
- 839eeff: Opening a session now shows its conversation without waiting for the agent behind it to load. PI WEB reads the latest messages straight from the session file and loads the agent's status at the same time. On a large session that was not already open, the first messages used to appear only after the status, at about 3 seconds; they now appear at about 2 seconds, before the status. If the status can't be read, the conversation stays on screen and only the status reports the failure. A session that was rewound with the session tree no longer shows its discarded replies to plugins that read transcripts. The session daemon needs a restart for this to take effect.
- ec23091: The update banner is now in English. It reads "pi-web update available: X → Y" when a new version is out, and "Updating pi-web (X → Y)… The page reconnects automatically after the restart." while the update runs. It used to show these messages in Chinese.
- 48c73f2: The PI WEB update popup appears again when a newer release is out. It looked for the running version in a field PI WEB's status never had, so it never knew which version ran and never offered the update. A browser reload is enough.
- af74fb2: Upgrade the Pi runtime and SDK dependencies to v1.0.4 and require compatible v1.0.4 or later Pi peer dependencies.
- c20610a: Messages that wait for the agent now reach it together. When a run ends, or a session reopens after a restart, everything that waited is sent in one request, in the order you sent it, so the agent answers them once instead of once per message. An extension command still waits its own turn.
- 0336f2f: PI WEB no longer floods the machine with Git and file refreshes while an agent works. The session daemon now only reports real changes in a workspace: edits to your files, and commits, checkouts and staging. It ignores Git's internal files, `node_modules` and pi's own logs. Git changes show within a quarter second, and file edits are grouped into one update every few seconds. A hidden browser tab now waits and refreshes once when you come back. The session daemon needs a restart to pick this up.
- ff3ef5b: Opening a project no longer ends at "No workspaces found" when a workspaces read gets no answer. PI WEB tries again by itself and opens the project's workspace once the machine answers. It also no longer shows an error for the lost read, or "Loading workspaces…" and "No workspaces here yet" before the machine has answered. A session opened from another project now moves to its own project and workspace even when the first lookup got no answer.

## 2.202609.28

### Patch Changes

- 2173d96: An image attached in the composer is still there when you switch to another session and come back. It stays with the session it was attached in and never goes out with another session's message. A page reload still drops it.
- 484a437: Background runs have their own list in the ≡ menu, drawn by the background-runs plugin: running work first, then the newest finished runs with name (up to two lines), status, duration and exit code laid out apart, and a long history cut to the newest thirty with the rest counted. The panel is there whenever a session is open, like Subagents and Tasks, and says honestly whether the runs are still being read, could not be read, or are none; nothing is drawn above the composer.
- 2ab0a6c: Messages sent quickly one after another from the same composer reach the agent in the order you sent them: each is saved at once and handed over after the previous one is answered. A message sent while a photo is still uploading is no longer silently dropped, and the send button stays usable. A message retried from the unsent list keeps the attachment handling it was composed with, instead of taking it from whatever the composer holds at the time.
- ba3685a: Messages reach the agent in the order you sent them. While the agent works, every message waits in the session's queue, visible and recallable, and all of them are handed to the agent together at its next pause. A message that arrives while an earlier one is still being handed no longer overtakes it or gets refused. A retry of a message you recalled or stopped does not run it again. Waiting messages survive a daemon restart and are sent without anyone opening the session, and a read-only workspace no longer blocks sending.
- b745994: On desktop, the navigation and Go to buttons at the top of the chat now line up with the left and right edges of the messages, and the composer's button row has equal space above and below it. The phone layout is unchanged.
- efc7b9d: Every row in the Go to menu now has an icon. Subagents and Background draw their own, and a plugin panel that brings no icon of its own shows a neutral plugin mark instead of an empty space.
- 65592b5: An extension screen renders as a card, not as a terminal frame.

  `ctx.ui.custom` drew a framed TUI and the browser repeated it verbatim, so the goal
  plugin's task-list confirmation arrived on a phone as box-drawing characters with a
  key row under them. An extension can now say what its screen _is_ — `ctx.ui.custom(
factory, { web: { kind: "menu", title, body, options } })` — and the browser draws
  its own card: a heading, the proposal text pre-formatted, and the options as real
  buttons with the current one marked. pi ignores the unknown key, so the terminal
  keeps the component.

  A screen that declares nothing is read by shape (a cursor with its sibling rows is a
  menu), and one that matches neither stays monospace text with the key row, which is
  still faithful and still tappable. The goal plugin's confirmation now declares its
  card.

- 4e939e5: A message marked "not sent" because no answer came in time now shows as sent once the server proves it arrived. A message refused while you were looking at another session shows the refusal when you come back. After a reconnect, text the agent streamed while the page caught up is no longer missing, and no longer shows twice.
- dcaada7: On desktop, choosing a tool such as Background or Files from Go to now opens the right-hand panel if you had folded it away. Before, the tool was selected into a hidden panel and nothing appeared to happen.
- d5727ba: The Goals section now says "No goals in this workspace." with a refresh button instead of disappearing. A goal created later in the same session shows up after a refresh.
- 93595fa: `pi-web install` run from a PI WEB chat, including by an update or a Nix switch started there, no longer restarts the session daemon under the conversation. The daemon keeps the previous build and says so. Run `pi-web restart` from a terminal outside PI WEB to move it to the new one.
- 4cace4d: Rows inside live events, tool boxes included, sit 13px inside the group's border again on phone and desktop. The margin template padded each row as if it drew no box, on top of the inset the group body already carries, which pushed them to 23px on a phone and 25px on desktop.
- 4a7f187: A failed send stays in the session it was sent from.

  The resend/discard row could appear in a session the message was never sent from: the send
  captured the right key, then wrote its answer into whatever the editor was showing. A
  pending message now carries its own state and its own scope, the row is a selection over
  the records whose scope matches the session on screen, and a transition table (stored to
  sending to accepted to delivered, with failed and unverified alongside) decides every move
  so an unhandled event fails in tests rather than in a renderer. The composer restore waits
  until the reader is back in that session; a live answer for another one cannot rewrite it.

- 9cbe9b7: The navigation page no longer has a separate › close button. Tapping the grid key takes you back, as does the system back gesture on a phone.
- d8cced6: The README now explains how to install PI WEB with Nix from the public binary cache gang-of-beads.cachix.org. It covers pinning a release tag, trusting the cache, and using the flake's own package with the Home Manager module, so the install downloads instead of compiling. The installation guide's Nix example now does the same.
- 2237ef3: The Nix package now starts terminals on macOS and ships the `/pi-web` extension. Its node-pty spawn helper was not executable, so every terminal failed with "posix_spawnp failed", and `extensions/` was left out of the package.
- 619fa4a: Sent messages now use one set of words on the bubble and in the tray under the composer: Sending…, Receiving… (sent, and the server has not confirmed it yet), Received, Queued, Not sent, and Not received. A message the agent has taken carries no mark, and neither does a slash command that has run; the command's result line is unchanged. A message typed while the browser was offline now reads "Not sent" instead of "may already be running".
- 3178025: A browser plugin that registers an element through a side-effect import (`import "./element.js"`) now loads. The plugin build only followed `import … from` when deciding whether an entry reaches a package and must be bundled, so such an entry shipped with a bare `lit` import the browser could not resolve and the whole plugin silently never activated; the shipped-entry guard had the same blind spot and now walks every import form through the whole graph.
- e723c25: A session request the session daemon does not answer now ends after 25 seconds with a clear "did not answer" error instead of hanging until the browser gives up, and closing the page cancels the request on the daemon side.
- 767c81d: Question and extension-dialog cards are the same width as every message again. The row that holds them was padded as if it drew no box, and the question card padded itself as well, so on a phone it sat 20px narrower on each side than the messages above it; the answered-question record had the same inset.
- b17b771: A panel whose answer starts arriving but then stalls no longer stays on "Reading…": the 30-second request deadline now covers the whole answer, not just its first bytes, so the read fails honestly and can be tried again.
- 07d0a64: The transcript stops bouncing and stop losing the reader.

  Two defects behind the owner's "it occasionally bounces back" and "it jumps to the middle of the session for no reason":

  - A follow scroll wrote its target and the _next_ scroll event adopted it back,
    overruling a pin the reader's own wheel or finger had already dropped. The target
    is now matched by value _and_ freshness, and never against an already-dropped pin,
    so a coincidental equality cannot drag the view down again.
  - Restoring a session whose saved anchor row was no longer loaded retried by fetching
    history even when the reader had been following the bottom. That walked the view up
    to the top of the loaded window - mid-session on screen - and unpinned it. A reader
    who was at the bottom now lands at the bottom.

- 3837bc9: Panels that read from the machine now say what they know:

  - **Subagents panel:** an older answer can no longer replace a newer list, and a slow machine no longer gets a pile of repeated reads. A failed refresh keeps the rows already shown and says it could not refresh.
  - **Goals section:** it follows the selected session within a workspace. If goals could not be read, it says so and offers a retry instead of disappearing.
  - **Links:** a link that names a tool in `view=` opens that tool, even when `tool=` is missing or names another.
  - **Status bar:** if the selected session's status could not be read, it now offers Retry.
  - **Supervisor requests:** a request you already answered shows your answer instead of asking again. Each reply names the request it answers, so two questions from one subagent no longer share an answer.
  - **Stalled reads:** a plugin read whose body stalls now ends at the request deadline.

- 84ec07e: A message you recalled while the connection was down no longer comes back after the reconnect, and a "Not received · Retry" message no longer disappears when the page catches up. Right after a daemon restart, a message still waiting in the queue is no longer briefly marked as not received.
- 41d02fc: A message reading "Receiving…" keeps checking with the server while the connection is down, instead of giving up after three tries. The top of the page says "Reconnecting to update message status…" until a check gets through; the message then shows what the server knows about it.
- 1035a86: After a reconnect, a message still waiting in the queue stays one row and still reads "queued". It no longer shows twice or reads "delivered" before the agent has read it. Also fixed:

  - A reply can no longer appear in the wrong session after you switch sessions during a reconnect.
  - Right after a daemon restart, a queued message is no longer briefly marked as not received.
  - A refused message no longer turns "delivered" because a different message with the same words arrived.
  - Text streamed by a restarted daemon is no longer dropped.

- aa0b9d9: A message the server accepted but Pi then refused (for example, because no model is configured) now reads "Not sent", and Retry sends it again. Before, Retry could not find the message and said it may already have been delivered.
- 6768376: A saved reading position carries its machine, and the ones for sessions that are gone
  are dropped.

  The key was the bare session id, so the same session under two machines shared one
  position, and nothing ever evicted a key: `removeItem` existed and was never called, so
  a deleted session left its entry in localStorage forever. The key now carries the
  machine, and the positions are pruned against the sessions the machine actually lists.

- 3897508: A message whose send ended in a gateway or proxy error (a 5xx) now stays in the conversation marked unanswered, instead of disappearing and being handed back to the composer while the daemon may already be running it. A message the daemon has already confirmed stays even if a later answer disagrees, a timed-out send is marked in the session list like one that failed, and a message that left the queue of an idle session is no longer shown as read until the conversation actually contains it.
- 1da4f66: A session no longer flips back to "idle" while the agent is working because a slow status reply arrived after a newer live update, and a message still waiting in the queue no longer disappears from the conversation when the page catches up after a reconnect.
- 9ce8982: What a session is running reads as one status line. The strip of chips above the activity dock ("Background · 404 finished") is gone, along with the unstyled background-task list it opened over the transcript. Background work now rides the dock's own line in every state ("receiving response · 1 background run") and stays on the dock while a question card is open; at narrow widths the state and the note give way together instead of spilling past the dock. The background-run count was never shown before because the app did not pass plugin notes to the transcript; it does now.
- 9e23ec5: A session's live updates now apply once each and in order when some arrive late or out of order: an update published just before you opened the session, or one missed while the page was catching up, is fetched and put back in its place instead of being skipped or applied twice.
- 5317cb2: After the session daemon restarts, or after it drops the replay buffer of a session nobody was watching, a browser catching up on that session now reloads it instead of silently skipping the messages it missed.
- 7eec600: A subagent's supervisor card shows what the child asked. The card never read the question field pi-subagents writes (`requestBody`), and it knew none of the reasons pi-subagents actually sends except progress updates, so a decision request rendered as a bare "Message from delegate" with only a run id and a reply box. It now reads "Decision request from delegate" (or "Interview request", "Progress update") with the question underneath.
- a6cb47b: A message whose send got no answer no longer waits forever: pi-web asks the session daemon what became of it 5, 15 and 45 seconds later and again when you come back to the tab, then shows it as received, takes it back if it was withdrawn, or offers Retry if the daemon never got it. A message the agent refuses after the daemon accepted it now says so on its own row instead of staying "Queued".
- 64c6ae3: An unsent message shows once. The tray above the composer repeated any outbox entry older than four seconds even while the transcript already showed the same message as "Sending" or "Sent, no answer yet", so one message read as two. The tray now speaks only for a message nothing else shows (one recovered after a reload), and both it and the transcript row offer the same actions: Retry - for that message alone, under the same identity so the daemon deduplicates it, and shown as sending again the moment it starts - when the answer never came or the server says it never arrived, and Discard once no send is in flight. Discard, recall, stop and "edit and send again" all hand the text and images back to the composer without overwriting what you are typing: the returned message goes after your draft. Rows that need a decision keep their actions visible on desktop, and a Retry that cannot start - offline, another retry running, or the message no longer held - says why instead of doing nothing.
- f78dcdf: The transcript stops fetching and moving on its own.

  Four review lanes traced every writer of `chat.scrollTop` and every producer that can
  start a load. The transcript loaded history while the reader was pinned at the newest
  end (nothing above them had changed), the forward end fetched from a render rather than
  a scroll - which slides the window page by page under a stationary reader - and a
  restore that could not find its saved row slammed the view to the top of the loaded
  window, which reads as the middle of the session.

  Now: history answers an upward scroll and nothing else, the forward end answers a
  downward one, an unfilled viewport is the only exception, and a restore that missed
  fetches the page its row lives in and stays put. The jump-to-newest control fetches the
  pages between here and there back to back, so it lands on the newest instead of on the
  boundary of the loaded window.

  The verification wave then found four defects the author had missed, now fixed: the
  policy module was never wired in (only its direction helper was imported) and now runs
  the open, the miss, the growth, the jump and both load ends; a pending jump survived a
  session switch and a machine change saved the old session under the new machine's key;
  `prune` deleted every other machine's saved positions because it judged keys by the
  current machine's session list; and the scroll handler asked the policy _before_
  computing the direction, so it always answered the previous event.

  The policy itself is one pure classifier (`chatViewport/viewportDecision.ts`) over
  (stored open, scroll, growth, jump, page arrival) with an exhaustive cross-product test,
  so the states the owner described - bottom opens at the newest page, a stored spot opens
  at that spot, one page each - are named rather than spelled out at four call sites.

## 2.202609.17

### Patch Changes

- 3792fe6: An extension screen can be driven by touch.

  A TUI component draws a menu and says "Enter to select · ↑↓ to navigate", which is
  true on a keyboard and useless on a phone - a <pre> raises no keyboard, so the
  screen rendered perfectly and could not be moved. That is what the owner hit on
  the goal plugin's task-list confirmation.

  Every line is a row now: tapping one walks the component's own cursor to it and
  selects, and a key row (▲ ▼ ⏎ Esc) covers screens whose choice is not a cursor.

## 2.202609.16

### Patch Changes

- 2d5fc9f: An extension screen says who opened it and where the keys go.

  The surface was a bare "Extension screen" over a raw block, which read as
  something unannounced. It now names the extension that opened it (from the
  factory's own stack frame), says that keys go to it and Esc closes, and draws the
  lines on the terminal-dark pane they came from.

- 12f0fd9: An offline send keeps its row, and the row offers Retry.

  The composer decides between accepted, refused and "the link dropped, keep the
  outbox row" from what the send settles to - and the host fired the send without
  returning its promise, so every failure looked accepted and the outbox entry was
  forgotten. What the reader saw was a normal-looking bubble for a message the
  daemon never got, with no Retry under it.

  The other half was the new reconcile: it counted the optimistic bubble as proof
  of delivery, and then counted the client own "unverifiable" marking from the
  failed send too. Only a state the daemon produced counts now.

## 2.202609.15

### Patch Changes

- 2f4e41e: An extension's own screen reaches the browser, and a dialog that opened before you
  connected no longer disappears.

  ctx.ui.custom was intercepted and cancelled: pi's headless host resolved the
  promise without running the factory, so the pi updater asked for its version
  prompt every session and got nothing but a notice saying so. The factory runs
  now, the component's lines are shown in a modal, keys are forwarded and redraw
  it, and the extension receives the result.

  Two state gaps came with it: the client rejected the "custom" kind it was sent,
  and a dialog opened before the page connected was not read from the status (the
  connection-wide catalog is fetched at boot only), so a reload during an open
  dialog showed none.

- 033ef19: A message the daemon has is no longer offered as unsent.

  The send call and the daemon acceptance frame are two reports of one fact, and
  on a phone over a tailnet both can go missing while the message itself arrives.
  The outbox then kept an "Unsent / Retry / Discard" row under a running turn with
  the message visible in the transcript above it - the reader: if it is running, how
  can there still be retry/discard?

  The transcript is the proof that needs no frame: a delivered message carries the
  id the browser minted, so a stored outbox entry whose id is settled is retired.

- b1490e3: The title in the header opens the scope picker, as its own label promised.

  The context sheet - projects and workspaces with the current one marked - had no
  opener at all: openContextSheet() was called by nothing, so the sheet rendered
  only in tests. The header title has said "Open session selection" in its
  aria-label all along, so its plain click opens the sheet now, and the quick
  switcher keeps Cmd+K on a desktop and the board search on a phone.

## 2.202609.14

### Patch Changes

- f222f5e: A link naming a session opens the conversation on a phone.

  The phone layout returns to the picker when the workspace changes without a
  session under it - correct for a tap, wrong while a route is still restoring,
  which is when the workspace is set before the session it names has been
  selected. At 209ms a shared link flipped from the conversation to the picker,
  while the same link opened the transcript on a desktop.

- 89ac830: An idle page on a git workspace stops asking itself the same question.

  `git status` refreshes .git/index. The workspace watcher sees that write, the
  client refetches the file tree and the status, that status refreshes the index
  again: a loop at the watcher's 250ms debounce. Measured on the owners own
  session: 13 tree and 13 status requests per 4 idle seconds, 18 app renders a
  second, which is what the page was shaking from. `git --no-optional-locks`
  leaves the index alone, which is the canonical fix.

- 9b325a9: The transcript stops re-rendering itself from inside its own render.

  updated() assigned the jump-to-bottom flag on every render, and a @state write
  schedules another render, so each pass re-entered the cycle. While a turn ran the
  page rendered in bursts (30-60 renders a second on the seed session, measured
  with the turn clock instrumented), and on a sixteen-thousand-message transcript
  that is the pulse the page was visibly doing. The flag is assigned only when it
  changes now, and a test pins one nudge to a single render.

## 2.202609.13

### Patch Changes

- 4a7b889: The transcript stops losing the bottom while an answer streams.

  A follow-scroll moved the view 240px down while the answer grew 551px; the
  scroll event it caused was read as the reader moving away, so following stopped
  for the rest of the answer and every later line landed below them. Our own
  follows are now marked, the last row is watched for growth before the paint, and
  a scroll event that did not move the reader no longer demotes the pin.

- ef60e9d: The idle app stops re-rendering and re-asking for pins.

  Reading the machine pins happened while rendering, and every read ended in a
  render that read again: 1,425 requests a second to the pins endpoint and just
  as many full re-renders, which is what made the interface feel busy and kept
  moving the transcript under the reader. A machine that has answered is now
  re-read only once its answer is stale.

- 51a2744: An outbox row tells the truth about itself.

  The row took its state from the composer's global "sending" flag, so an unsent
  row could read "Sending" while a message still on its way could offer "Retry" -
  two states that cannot coexist. The state is per message now, and a message the
  daemon confirmed leaves the outbox rather than lingering with actions that no
  longer apply.

- 6bfdb40: A session reopens where the reader left it.

  Only a position within two pixels of the bottom counted as the bottom; anything
  further up saved an anchor, and an anchor that is not in the loaded window
  sends the restore to the top of the transcript to page history in. So opening
  a session could throw the reader far above and make them scroll all the way
  back. Reading near the bottom now saves the bottom.

- b6e6e88: The failure row says who stopped the turn.

  An aborted turn reported only the provider's "Request was aborted", so a stop
  could not be told from a dropped stream. A deliberate stop names itself - you,
  another device, a reload, a close.

## 2.202609.12

### Patch Changes

- 6d72b7d: A second question form no longer closes the first.

  Asking twice left the earlier form a read-only record, so it could no longer
  be answered. Both stay open now, oldest first, and each closes on its own
  submit.

- 6ac578b: A slash command answer reaches the screen.

  ui.notify from a command wrote to the notification store, and nothing read that
  store - so /goal-list settled to "Read" with no list anywhere. The answer is
  published to the transcript as well, on its own visible row.

- 9da084f: The photo preview zooms under a pinch.

  It opened at fit size only, which leaves a screenshot unreadable on a phone.
  Two fingers zoom around the point between them and a finger drags the picture
  while zoomed; a wheel does the same on a desktop, and a tap still closes it.

- c1522e8: Update the Pi runtime and development dependencies to 0.87.1.

## 2.202609.11

### Patch Changes

- d6049a9: A chat message no longer closes the open question form.

  A message queued before the questions were posted was delivered a second
  after the form appeared and voided it - the reader watched a form they had
  never touched close itself and read "you sent a chat message instead of
  answering". The form now stays: a message neither answers it nor disturbs it,
  and the answers arrive later as their own turn.

- f6a716d: A slash command bubble stays where it was issued.

  It was drawn only in the transcript tail, after every message, so a /goal that
  started the turn sat under the reply it caused and read as something still
  waiting. Commands are placed by issue time now; only one newer than everything
  on screen stays in the tail.

## 2.202609.10

### Patch Changes

- 61aab12: The two header keys mean the same thing on every width.

  A desktop had grown a lone hamburger that toggled a panel, so the same two
  glyphs meant different things depending on the window: the grid opens
  navigation - machine, project, session - and the three bars open Go to,
  everywhere. Opening a tool panel no longer leaves the session without a way
  back: both keys stay in the header while the panel is up.

- 1976bb1: A queued message stops drawing twice.

  The accepted echo carries its minted id on one meta field and the queue
  carries it on another, so the register that exists to make one row per
  message keyed the same message apart and drew it plain and badged at once.

- 336116b: Tool schemas stop carrying the bounds Anthropic refuses.

  A 400 reading "tools.44.custom: For 'integer' type, properties maximum,
  minimum are not supported" killed every turn of a session, because one
  bounded integer property anywhere in the tool list fails the whole request.
  The bounds are now stripped at the boundary that sends schemas, in place, so
  extension tools and MCP servers are covered as well as our own.

## 2.202609.9

### Patch Changes

- 3984096: A project's board shows that project, and a session appears once.

  Pins follow the path: standing in a project lists that project's pinned
  sessions, while the machine-wide board still lists them all. A pinned session
  that is also waiting or working no longer draws a second row - both copies
  carried the open-session highlight - and the working mark has room for its
  three dots instead of being clipped to one and a half.

- 11428a2: Pi 0.87.0.
- 2120cb0: A picked theme outranks the system preference.

  Choosing "Pro (native)" on a device whose system prefers light stayed light:
  the stylesheet's light block overrode the base dark values, and the picked
  look only removed its own. The dark side now sets its values like the light
  one does, with a guard that keeps both copies equal to the stylesheet.

- d674276: A queued message stops bouncing while the answer above it streams.

  Growth during a turn happens inside children that render on their own, so the
  transcript re-pinned its bottom only when a parent update happened to arrive:
  the queued bubble was pushed down and yanked back, chunk after chunk. The
  bottom is now held every frame of a live turn, for a reader aimed at it and
  not while a finger is down.

- 3984096: The status bar says which kind of nothing it has.

  "No session status yet" covered both a read that has not happened and one
  that failed, and the failed one sat there with no way to ask again. A failed
  read says so and carries Retry.

- 11428a2: A transcript reopened later starts from what it already had.

  The cached page lived in sessionStorage, which a phone empties whenever the
  browser reclaims the tab, and expired after half an hour: coming back to a
  conversation therefore rebuilt it from the daemon every time. The cache is
  durable now, and a hit is replayed forward from its watermark rather than
  refetched.

## 2.202609.8

### Patch Changes

- 7a5e801: The navigation board asks for its list on arrival.

  Opening the app on the board showed the pinned rows alone until a path level
  was tapped: the board is mounted rather than opened - the desktop rail always
  is, and the phone boots straight into it - so nothing had asked the machine
  for its sessions.

## 2.202609.7

### Patch Changes

- 5123d8a: The copy control on a code block draws its mark again.

  The mark carries the shared icon class, whose sheet this shadow root does not
  adopt, so nothing gave it a size and the control read as an empty square. The
  stylesheet that owns the control now sizes its own mark.

- a514381: A delivered message stops asking to be sent again.

  When the daemon accepts a prompt the outbox entry is retired, so a send that
  reported a failure while the request actually landed no longer offers Retry
  for a message the agent has already answered. The undelivered strip is also a
  box of its own instead of loose text continuing the transcript.

- cd48c07: The Go to key closes Go to.

  The sheet had no key of its own, so the press that opened it had nowhere to
  land coming back. The key keeps its place in the sheet's header, and the bar
  key is a toggle: a second press closes what the first opened.

- 4a3b03e: A native light theme, and an icon that follows it.

  The core had a light palette all along, reachable only by changing the
  system preference: it is now a card of its own, "Pro Light (native)", so a
  phone in dark mode can pick it. The tab icon follows whichever look is
  active - the pi glyph typeset in the product mono face, coloured by the
  palette - and a theme plugin may declare its own icon instead.

- 47709a5: Pi 0.86.1.

  The agent SDK moved the system prompt into the transcript, so a stream takes
  a normalized context and an agent context no longer carries a prompt field.

- fd56eb5: One update offer per version, for PI WEB, wherever you are.

  The offer is about PI WEB - which carries the pi agent a session runs, rather
  than the pi on the machine's PATH - and it arrives as one host-level popup
  instead of a command dialog inside whichever session happened to be open. The
  machine remembers which versions it has offered, so closing the popup on one
  device settles that version for every device, and the update command is handed
  to a terminal because it restarts the processes that would run it.

- 95258ff: Pins belong to the machine, not to one browser.

  A pin was kept in the browser's local storage, so the phone and the desktop
  each had their own set and neither knew about the other. The machine that
  holds the sessions now holds their pins: every device browsing it reads and
  writes the same set, and the pins a device already had are handed over once
  rather than dropped.

- 89d47b4: Row actions work on the desktop rail.

  Pin, rename and open looked the row up only among the selected workspace's
  sessions, so on the rail - whose rows come from the machine listing - every
  menu action returned silently. The rail also requests that listing now,
  instead of reading "No sessions in this part of the path" on a machine full
  of them.

- 46dd91a: A session row belongs to the machine it was listed under.

  Browsing another machine, the board listed the selected machine's sessions
  under the browsed machine's name, so opening one asked a machine that had
  never heard of it and answered "Session not found". Rows and pins now come
  from the machine being browsed, and a failure the reader has to retire
  carries Retry beside the dismissal.

- 4638759: The browser can see what a session's subagents are doing.

  The subagents plugin now owns the whole feature: it reads the runs a session
  started on its own machine and lists them in a Subagents panel, with the
  working ones counted on the tab. A run that went silent reads as lost rather
  than failed, and "not known yet" is never drawn as "none".

- 86bf198: The transcript stops jolting when a scroll ends.

  The scroll rail grew from nothing to 6px with the gesture and shrank back
  when it retired, so the content box changed width twice and every message
  rewrapped. The gutter is now reserved at all times and only the thumb's
  colour answers the gesture.

- 30c9a8e: Work in progress moves again.

  A session that is working shows the three bouncing dots the transcript
  already uses, instead of a static green pip that was hard to tell from the
  grey idle one. Idle and waiting keep their still dot.

## 2.202609.6

### Patch Changes

- a3eda55: The key that opens navigation is the key that closes it, same glyph.

  After the bar keys traded sides the chat opened navigation with a grid on the
  left, but the page itself kept a different mark in that corner, so the press
  that returns did not look like the press that entered.

- 12cd058: The key that opens navigation closes it.

  Pressed on a narrowed path it still widens to every session on the machine;
  pressed when everything is already listed there is nothing left to widen to,
  so it returns to the session it was opened from.

- 3a051a6: Returning from navigation works on the phone too.

  The key only closed the overlay, so on the phone - where navigation is a main
  view rather than an overlay - pressing it again did nothing. Leaving now hands
  the main area back to the open session on both layouts, and where there is
  nothing to return to, such as the desktop rail, the key stays a widen-only
  key and says so.

- c54ca6e: The two session-bar keys trade sides.

  Navigation now opens from the left of the bar and the panel from the right,
  as the owner asked.

## 2.202609.5

### Patch Changes

- 86e01b5: The attach clip finally stays inside the field.

  Two earlier fixes missed it: the clip was measured against the whole composer
  wrap (hints included) rather than the input, and the coarse-pointer rule set a
  fixed size after the clamp, so with the keyboard up - a 40px one-line field -
  it stood 36px tall plus its gaps and crossed the border. The clip now lives in
  a box that is only the field, and every rule that sizes it clamps against that
  box; a guard fails if a later rule sets a fixed size again.

- 450f1b1: Back leaves the navigation page.

  The page pushed a history frame when it opened but nothing answered the
  gesture, so the browser and phone back button looked dead on it. Back now
  closes it and returns to the session it was opened from; a dialog opened over
  the page still answers first.

- cd9e039: The navigation board follows the quick-access card.

  Cards that fit the width (240px columns, 140px under 430px), a title clamped
  to two lines, the place under it, and the row menu as a square in the card's
  own top-right corner - the shape the owner already approved in quick access,
  instead of a second design beside it.

- 35ceeeb: The navigation tiles are taller and easier to hit.

  Two entries to a line were drawn at list density, so each tile was a thin strip
  with its two lines crowded. The tile takes a full row height plus a step, the
  text breathes, and the row menu column meets the touch floor.

- ceb7335: The path names the machine whose sessions are listed.

  Browsing another machine kept the path on the machine the app was attached to,
  so one machine's name stood over another machine's sessions - and the rows
  carried the wrong machine with them. The path, the rows and the list all speak
  for the machine being browsed; picking a machine leaves the global session
  list for that machine, which is where navigation opens.

- 450f1b1: A pinned row wears the pin.

  The navigation board marked a pin with a bullet while quick access drew the
  pin itself; both now draw the one shared icon.

- 12542d0: Pinned answers for the machine, not the current project.

  Pinning from the global list worked but the Pinned group did not appear: the
  pinned set was read from the project-scoped session list, so a pin on anything
  outside that project had nothing to render. It reads the machine-wide list too.

- 70c8211: Projects pin too, and a row menu is a menu.

  A pinned project leads the board and carries the same mark a pinned session
  does, remembered per machine on this device. The menu that opens beside a
  narrow tile keeps its own width and slides along the edge instead of
  stretching across the screen like a sheet.

- a6134c1: A key for every session on this machine.

  Reaching the global list meant understanding that the path level above a
  project was it. The navigation bar carries a quick-access key on the left:
  one tap lists every session the machine runs, and it shows itself as the
  current view while that list is what you are reading.

- 335febf: A row menu says whose menu it is.

  On a two-column board a panel could open across the width with nothing tying
  it to the tile that opened it. The panel names its subject at the top, the
  tile it belongs to is outlined while the menu is open, and the panel keeps a
  margin from the edges instead of running the full width.

- 9ec1b6f: A row menu opened beside a narrow tile stays on screen.

  Right-aligning the panel to its trigger assumed the trigger had 240px of room
  to its left. On the two-column board at 393px it does not, so the panel hung
  off the left edge with half its items unreadable. When there is not enough
  room beside the trigger the panel sits inside the bounds instead.

- 589ad64: Tapping elsewhere takes a row menu back.

  The menu only closed through one of its own items or its toggle; a tap on the
  rest of the board did nothing and left it hanging. A tap outside now
  dismisses it, without also acting on whatever was under the tap.

- 6c590ac: Two entries to a line, each saying where it lives.

  The list spent a whole screen line on one name. It is a two-column board now,
  and every tile carries the place under the name: a session shows its project,
  a project shows its path. The row menu stays inside the tile.

## 2.202609.4

### Patch Changes

- f623b19: The attach clip stays inside a one-line composer.

  On a short viewport the box is 40px while the control plus its gaps needs 44,
  so the clip spilled over the border - the overflow reported twice. It shrinks
  with the box instead of overflowing it.

- a8dfe3f: A dialog no longer wears a gold frame.

  The modal shell takes focus when the host names no first control, and the
  browser painted a focus ring around the whole surface - a full-screen accent
  border that marks nothing anyone can act on. The ring belongs on the controls
  inside, which still carry it.

- f623b19: Navigation opens on everything, and the path is the only scope control.

  The page landed on whatever folder you were standing in and grew a widen
  button beside the list. Opening now lists every session on the machine -
  the view people actually want - and stepping into a project narrows it;
  tapping a level of the path steps back up. No second control, no scope
  sentence: machine, project, session, in that order.

- 4018791: A list row is one box with two things in it.

  The row menu floated outside the bordered row, which read as a stray glyph
  beside the list. The box now holds the name and the menu side by side, divided
  by a hairline, on the row height scale. The quick-access list is reachable
  again from the phone bar: it was hidden whenever a session was open, so the
  page that pins any session on any machine could not be opened at all.

- 228f9a2: The session list says how far it reaches.

  Nothing on the page distinguished "this project's sessions" from "every
  session on this machine", so the reader had to guess which list they were
  looking at. A line above the list names the reach and, while it is narrowed to
  a project, offers the one tap that widens it - and widening now actually
  lists the machine's sessions instead of leaving an empty list under the wider
  claim.

- f623b19: Settings is reachable from navigation again.

  Its only entry lived on the navigation panel that the Navigate page replaced,
  leaving the quick-access list as the single way in - and that list was hidden
  on a phone with a session open. Navigation carries a Settings row.

- a00a383: Settings is a square key in the navigation bar.

  It arrived as a full-width row pinned to the bottom of the page, which reads
  as a list item rather than a control. It is a bordered square on the control
  height scale, in the top-right of the navigation bar beside the close key.

- b30b793: Settings can be searched.

  The section list grows with every plugin that adds one, so it now has a search
  field above it. The match forgives dropped letters ("sesdaemon" finds Session
  daemon) and falls back to the section description, ranking name matches first.
  A query that matches nothing says so rather than showing an empty list.

- f623b19: Pinch to size the terminal.

  Two fingers change the terminal font size between 8 and 28px and the pty is
  refitted, so a phone can read output without zooming the page (which scrolled
  the app instead of the terminal).

## 2.202609.3

### Patch Changes

- e615e4d: The attach clip stops touching the message box.

  It sat 2px from the inner corner, reading as stuck to the border. It now keeps
  the same breathing room the text inside does, and the text reserves the clip's
  width plus that room on both sides rather than a hard-coded 36px.

- 11f92cb: Custom messages get owners instead of a defect notice.

  Goal lifecycle events, subagent notices, web searches, browser sessions and
  account selections all drew "Unrecognized message". Each now belongs to a
  plugin: goals draws its own events, a new subagents plugin draws the run
  notices and answers a supervisor request - the reply is sent to this session,
  which owns the supervisor tool, and the card says exactly that - and a new
  agent-events plugin summarises the agent's own tool bookkeeping. Message
  renderers may now insert into the composer or send as the reader.

- 9bb4ae5: Navigation says it is reading instead of claiming nothing is there.

  Tapping a project answered "No sessions here yet." until the read landed, so a
  tap that worked read as a tap that did nothing - and the empty claim was not
  true. The page now opens on the loading state, names a failed read, and keeps
  the empty answer for an actually empty scope. The extension dialog card gained
  the identity guard its sibling ask card already had, so neither rebuilds under
  the reader while a turn streams.

- 9bb4ae5: The transcript loads itself at both ends.

  Reading history stopped at a button the reader had to find and press. Scrolling
  is the only gesture now: the earlier and newer spans are fetched a screen and a
  half before the reader reaches them, and the boundary says what it is doing
  instead of offering a control.

- becd06f: The navigation page stops being inset twice.

  Its rows sat 16px from the edge while its own bar sat at 8, because the page
  adopted the whole list stylesheet to get a row menu and inherited that sheet's
  section padding with it. The row menu control and its panel are their own
  stylesheet now, so a surface that wants a menu does not inherit a list.

- 6210d6c: Every edge on the phone starts on the same column.

  The transcript used a tighter gutter than the bars and the composer, so message
  cards and the activity pill sat two pixels outside the box the reader types in.
  The compact tier now derives the chat gutter from the bar inset, so the menu
  key, the message cards, the composer and its action row share one column.

- 11f92cb: A plugin whose helper imports a package still loads.

  The plugin build decided whether to bundle by reading the entry file alone, so
  a plugin whose entry imported only its own modules shipped unbundled even when
  one of those modules imported lit - the browser then refused the whole plugin.
  The decision now walks the entry's import graph.

- df5d1c4: List rows say one thing, and the menu beside them does the rest.

  Every navigation row is now a name on the left and a ⋯ menu on the right: the
  second line of path is gone from project rows (it stays in the tooltip), and
  the menu carries what you can do to that row - open, pin, rename, copy path,
  close project - acting on the row it belongs to rather than the current
  selection. Session rows carry their state again as a mark beside the name:
  waiting, working, or idle. Asking for Machines while standing in a project
  answered "Nothing to choose at this level" with machines sitting right there;
  every level offers its own choices now.

- 11f92cb: A message on its way can only be taken back.

  The pending row said "Unsent · Retry · Discard" while the screen also said
  "Sending your message…", offering to send again something that had not
  finished leaving. While a send is in flight the row says Sending and offers
  only Discard.

- e615e4d: A photo closes by tapping it again.

  The zoom view no longer paints a corner cross; a tap anywhere - the image
  included - closes it, which is the gesture people already have for a photo.
  Escape and the backdrop still close it, and focus still returns to the
  thumbnail that opened it.

- 11f92cb: Thinking reads as the quietest part of a turn, and the header controls breathe.

  A thinking block sat in the same ink as the answer right before a tool card,
  which read as an abrupt second voice; it now uses the dim scale. The last
  control in a message header no longer ends on the card's inner edge.

## 2.202609.2

### Patch Changes

- 6915ec6: A capability the machine does not have stops showing as a dead button.

  Composer contributions declare `available` now: dictation without a configured
  speech endpoint is absent from the composer rather than greyed out. A disabled
  control is a promise the product cannot keep, and a reader cannot tell it from
  one that is merely busy; `enabled` still means "not right now".

- 2983619: The activity dock stops owning other people's work.

  The shell hard-coded what "idle · N background runs" means, which is a domain
  it does not own. Plugins contribute activity notes now: the shell keeps the
  dock, the idle rule and the session status frame, and whoever owns the work
  supplies the count and the words. The bundled background-runs plugin does that
  for this chat's own background tasks.

- e6a1170: The shell stops knowing which plugin wants what.

  A plugin declares the host facts it needs by name in its package manifest, and
  the web process fills them; it no longer asks "is this the updates plugin?" to
  attach a docker mode. The navigation accordion the Navigate page replaced is
  gone with its hard-coded section order, and the four navigation shortcuts open
  the Navigate page on a kind instead of focusing panel sections that no longer
  rendered.

- 6915ec6: A multi-line tool command starts on its own line.

  Beside the tool name, every line after the first began at the inline column,
  so the card looked indented around an empty gutter. Multi-line targets now sit
  on the row below at the card edge; one-liners still read beside the name.

- 2983619: A question card stops shaking while the agent writes.

  The pending ask arrives on every status frame as a fresh object, so a
  streaming turn rebuilt the form many times a second and controls moved under
  the reader. The card re-renders only when the question itself changes.

- 3499993: The tools panel can be found again on the desktop.

  With no project chosen the shell gives the tool column up, but the edge control
  still described the panel as open, and it painted as a 14px translucent sliver
  at the window edge - so Files, Git and Terminal read as missing from both sides
  of a desktop window, with no way back. The control now reports the state the
  reader sees, opening it wins over the automatic surrender (the panel shows its
  own "Select a project"), and a collapsed handle paints as a real bordered
  control.

- 024a3ed: Messages meant for the model stop showing as broken ones.

  A custom entry whose author marked it undisplayed - goal continuations are the
  standing case - was rendered as "Unrecognized message", telling the reader
  something was wrong with a message they were never meant to see. Those are
  dropped now. Background task notifications, which are meant to be read, get a
  renderer from the background-runs plugin: the task name, its outcome and its
  exit code.

## 2.202609.1

### Patch Changes

- 3d2d4f1: Navigation drops the folder level.

  A project and a folder read as the same thing - a project with no worktrees
  prints its name on both levels - so the level cost a tap and taught nothing.
  Navigation is machine, project, session; a project lists the sessions from all
  of its folders, and which folder a session runs in stays a property of that
  session rather than a place to stand.

- 2e993c3: The attach key stays inside the message field.

  At one line the phone's field is 40px tall and the 36px key sat 8px from the
  bottom, so it stood over the field's top rule. It sits in the corner now.

- d6782b0: Removing an attachment stops covering the attachment.

  The remove control was a round 44px button drawn over the thumbnail it belongs
  to. It is a small square badge in the corner now, with the touch reach kept as
  an invisible area around it.

- d6782b0: The chat bar stops repeating the session's state.

  The activity dock says what the session is doing and the status footer says it
  again; a third copy in the top bar was noise. The bar is the menu key and the
  session name, centred.

- d6782b0: The composer stays put while you answer a question.

  It used to shrink to a strip whenever a question form or dialog field took
  focus, which moved a control under the thumb and cost a tap to get the editor
  back. The collapse is removed rather than disabled: the state, its listeners
  and its module are gone.

- 8c41459: The folder level appears only when there is a folder to choose.

  A project whose only folder is its own checkout printed the same name on two
  levels, which read as a duplicate rather than as a hierarchy. The folder level
  now appears when a project has more than one folder, which is when git
  worktrees exist; the path still names the folder a session runs in.

- 2e993c3: The navigation page lists one kind of thing at a time.

  Sessions, folders and projects were stacked on one page, so a folder read as a
  session; the path also scrolled sideways, which is unusable with a thumb. The
  page now has a scope line that shares the width and ellipsises, a row of kinds

  - Sessions, Machines, Projects, Folders - and a list showing exactly one of
    them, with a colour and an icon per kind. Session rows say state, size and
    folder instead of a row of hashes; tags stay searchable.

- d6782b0: One navigation surface replaces the sheets you could not get back from.

  Where you are - machine, project, folder - is now a path at the top of a single
  page, and the page holds everything reachable from there: pinned sessions,
  what waits for you, what is working, the rest, and the level below. Tapping a
  level on the path widens; tapping a choice narrows; neither leaves the page.
  Opening a session is the only thing that does. Sessions carry derived tags -
  machine, project, folder, state - so `#waiting` or `#pi-web` filters the list.
  On a phone the page opens over the session from the menu key and closes back
  to it; without a session it is the page itself, with New session and Add
  project on it. On desktop it is the left panel.

- 2e993c3: The phone's two chrome keys swap meaning.

  A hamburger reads as a menu, so it opens the views menu now; the grid on the
  right opens navigation. Their positions swap with them, which is where the
  owner reaches for each.

- fcb8e98: The navigation list marks the session you are reading.

  Every row looked the same, so the list said nothing about where the reader
  already was. The open session is highlighted and announced as the current
  item; a session with the same id on another machine is not.

- 9bc2a90: A session in the navigation list is just its name.

  The row carried a line of tags, then a line of state and size; the owner read
  both as noise on a list whose only job is to be scanned. The name stands
  alone, and the tags stay searchable behind `#`.

- 2e993c3: Navigation rows stop moving under your thumb.

  The page refreshes from live events, and recency order let an arriving event
  lift a row past the one being aimed at. While the page is open the order it
  opened with is held: rows keep their places, new sessions append, gone ones
  drop, and the state inside each row still updates. Closing releases the hold.

- d6782b0: Next no longer answers Custom for you.

  The step's controls are replaced under the finger, so the tail of the gesture
  that tapped Next - the click a touch screen sends after pointerup - landed on
  whatever now stood there, which is Custom. A change arriving within a short
  window of a step change is judged part of that gesture and refused.

- 0435a70: The plugin API subpath resolves at runtime, not only for types.

  `@gang-of-beads/pi-web/plugin-api` exported types but no runtime entry, so a
  plugin importing its one runtime value - the core status flags - failed to
  resolve the specifier. The subpath now maps to the built module as well.

- 5fa4e01: A tool the agent is running says running.

  A call the agent has issued reads as pending in the data until its result
  arrives, and the card printed that word - which the owner read as waiting for
  something that had not started, while the command was executing. While the
  turn streams such a call is shown as running; with no turn behind it, it is
  interrupted, as before. Nothing displays as pending any more.

- d6782b0: The scroll thumb belongs to the gesture.

  A rail was drawn down the right edge of every transcript at rest, and the
  reading-progress meter drew a second amber one beside it. The rail is gone:
  a small thumb appears while the reader scrolls and retires shortly after, and
  the meter is retired with it.

- 2e993c3: The status tally is finally as short as it looks.

  Its height was pinned by a 36px line-height, so shrinking the box changed
  nothing. The line-height follows the text now and the tally is under half a
  bar tall.

- d6782b0: The status tally gives most of its height back.

  The token and context readout is not a bar of controls, yet it stood as tall
  as one. It is now under half the bar height, and the transcript keeps the
  difference.

## 2.202609.0

### Major Changes

- PI WEB is now a small core with everything else as plugins, and that is the
  baseline this project builds on from here.

  Files, workspaces, machines, goals, git, terminal, relays, updates, voice,
  tasks, themes and Mermaid are plugins contributing panels, dialogs, routes and
  settings through a published plugin API; the web process hosts server plugins
  alongside the session daemon. The shell keeps only what every plugin needs:
  sessions, transcripts, navigation, delivery and the surfaces they render into.

  Because this changes contracts rather than adding to them, it is a major
  release: plugin and theme authors target the published API, extension dialogs
  and slash commands follow pi's own semantics, and panels that used to be built
  into the shell are gone from it.

### Patch Changes

- ff100d6: Five-lane review round: the bars, rows and overlays line up.

  The stuck message header keeps a visible sliver again; list rows and
  chips stop painting outside their bars; the fold controls ride 36px with
  a disabled state; failed images in the workspace trust menu stop painting
  stray strokes; the workspace list no longer claims "no workspaces" while
  loading or failed and offers a retry; the quick switcher, the settings
  rows, the answered-dialog chip and the status bar join the same shape;
  the light palette carries the full colour token set with a parity guard.
  Triage: docs/design/review-triage-phone-template-5lanes.md.

- 6f6e827: An accepted message reads as queued, not as a second Sent state.

  The transport receipt (HTTP answer landed) used to show its own "Sent"
  mark, so one message could sit between Sent and Queued and read as two
  different things. The daemon owns a message the moment it answers, so
  the receipt now wears the queue state it becomes: one Queued mark, then
  Read when the agent takes it.

- 4458fb4: The add-project dialog is now the workspaces plugin's too, opened through the host's dialog seam: the shell keeps the modal surface - focus, escape, backdrop, layer order - and the plugin hands in the form. The dialog's folder suggestions, the path's server-resolved trust read, and the create call ride new host context actions (`createProject`, `projectDirectories`, `projectTrust`), so the form never calls a PI WEB API or spells a URL. The core dialog and its app-state flag retire; the shell's add-project affordances (empty state, context switcher, action palette) run the plugin's reserved `add-project` action and hide when no plugin provides it.
- f1aa46c: The assistant header wears its own colour.

  In the graphite palette the assistant strip was identical to the card, so
  user and assistant read as one (owner, phone round). The assistant and
  tool-output headers take a purple wash with a purple rail, against the
  user header's amber - warm is you, cool is pi, readable at a glance in
  both light and dark.

- cf7da32: Keep project, workspace, session, navigation catalogs, and workspace-scoped panels on one scope when the global session switcher crosses projects, including workspaces rooted at the filesystem root.
- a899719: Drawer tab badges say what they count.

  The goals tab's badge was a bare number - the owner asked "what is
  this 1?". The badge now carries a title and aria-label naming the
  section and the count ("Goals: 1 open"), so the number has its meaning
  attached on hover and to screen readers.

- b0bce2a: A banner's lifetime now follows the retirement model instead of the wording.

  An HTTP status error used to be treated as a transport complaint, so the next
  successful poll - any poll - erased it about 1.5s after it appeared: a red
  flash with no explanation. An HTTP status is an answer (the link worked, the
  operation failed), so it now stays until the reader dismisses it or another
  message replaces it. Genuine link failures keep self-healing, and recovery is
  now vouched for per machine: a success from machine A no longer erases
  machine B's complaint. The six-second expiry checks the retirement mark
  instead of guessing from the wording, and a failed interrupted-runs read says
  "status unknown" instead of quietly adopting "none".

  The state rail now wears the exact colour the row's own dot wears - running
  blue, asking amber, unread purple - so a row reads as one state at any
  distance. The machines plugin's compact switcher, mounted permanently hidden
  and never displayed since the context row took over, is removed along with
  the phantom it put under the UI audit's context trigger.

  <!-- ERRATA (round 29): the six-second expiry gates on BOTH the retirement mark and the wording verdict (round 22); and "the rail wears the row's own colour" holds only for non-healthy rows - an online machine row wears success while its dot reads online, by design. -->

- 5221afa: One bar template for every header, footer and toolbar.

  The phone drawer header, the chat bar, the sessions toolbar, the tool page
  header and its fold, the plugin toolbars, the composer action row, the
  status footer, the context sheet and the settings header now share one
  shape: 44px tall, 36px controls centred inside, and an 8px inset from the
  screen edge so no control touches the boundary. Page content sits 8px from
  the phone edge. A source-level contract enumerates every producer.

- 8b1d3dc: Follow-up fixes from the three-lane bllm review of every element surface

  The review converged on two settings-history bugs, both now fixed: closing
  the sheet left its stacked URL frames below, and the back gesture died on
  them because the route comparison could not see the settings parameter - a
  settings frame is now a meaningful back target in both directions; and the
  drill-down's "‹ Settings" control guessed at history depth, so a deep link
  or a plugin's section entry exited the sheet - the list frame is now
  tracked, settings writes always push their own frame, and the back control
  pops only when it owns a frame. The landscape follow-ups land too: the
  shell's paired CSS rules and the settings sheet's phone detection follow
  the same coarse-or-mobile rule the layout predicate uses, so a landscape
  phone no longer gets a hybrid shell or a desktop-sized settings modal.
  Also in this wave: the composer's pending attachments clear on a session
  or machine switch instead of delivering session A's image into session B;
  the prompt editor regains the lost media-query opener around its compact
  footer rules; the sessions heading stops claiming "0" while the listing is
  in flight; settings controls get accessible names; small touch targets
  meet the coarse-pointer floor; tool-card badges ellipsize instead of
  crushing the label; and the context-bar panel toggle reports the state the
  shell actually renders.

- 262f978: A failed interrupted-runs read at cold boot stays quiet.

  The unknown-state banner was raised on every failed read, including the
  first one at boot - over a slow link the reader got a red "status is
  unknown" banner over an otherwise empty screen, before anything was on
  display to lose. The record is unread at that point, not lost: the next
  successful read delivers it without a banner. The banner now appears only
  when a machine that already read successfully fails again - that is when
  markers the reader may be watching are genuinely in question.

- 7ac7daf: The bordered-control guard reaches plugin components, and the upload dialog's
  close key gets its box.

  The guard only read `src/client/src/components`, so plugin chrome could keep
  drawing bare glyphs; extending it immediately found the files plugin's upload
  dialog closing with an unboxed character. The guard now also accepts a border
  inherited from a file's shared `button` rule, so it names real offenders rather
  than every component that styles its controls once.

- b9e0a82: A guard for the box model. Three separate defects shipped in one shape — a
  state ring drawn 12px from an 8px token, seven dialog close controls drawn 34px
  from a 32px token, a rename action 2px larger than its neighbours — and every
  scale guard passed each time, because the token in the declaration was correct
  and only the box model was missing. A rule that states a width, a height and a
  visible border now has to state its box model too; forty rules that did not
  have been given one. The conversation meter's marker keeps its full dot size by
  drawing its separating halo outside the dot rather than inside it.
- 3ce059f: Selecting a session that lives in a subdirectory of the chosen workspace no longer hands the Project chip to a deeper project while the session list keeps answering for the chosen one - an explicit broad selection that already contains the session stays selected.
- 75a57ed: The transcript's top edge fades instead of slicing text mid-glyph.

  Assistant surfaces are border-less, so a scrolled-out message's text cut
  at the scroller's top edge read as stray lines with no boundary. A short
  gradient mask makes the same clip read as intentional depth on every
  surface at once.

- a5ddc8f: Control chrome no longer selects its own labels on press-and-hold.

  Tapping and holding the navigation, context bar, status bar or composer
  toolbar used to pop the text-selection callout over buttons and labels -
  chrome nobody copies. Those four surfaces now disable text selection
  within themselves (the composer's own text controls explicitly re-enable
  it), while message content, notices and code stay selectable per the
  text-selection guideline.

- 54e0983: Clay becomes the default theme: a fresh browser follows the system light/dark preference through the clay pair (Clay in the dark, Clay Paper in the daylight) instead of the PI WEB pair, and a stored preference still wins. The settings dialog drops its desktop accent on phones: section tabs become single-line pills that meet the 44px touch floor, field labels lose their all-caps styling, and the close control meets the touch floor too.
- 09a750e: Cleanup can archive every session whose folder is gone.

  The cleanup dialog gains "Archive sessions whose folder no longer
  exists": a checkbox beside the idle-day threshold, independent of it.
  The daemon's planner probes each non-archived session's folder and
  archives the missing ones (busy sessions still skipped), so the
  dead-folder rows that can never open leave the live list in one
  deliberate sweep instead of one row-menu archive at a time.

- 7f94b08: Cleanup previews itself, badges lead the meta line, and the phone type
  drops a step.

  The cleanup dialog opened with a dead Run button and no explanation
  that Preview had to run first - the reader checked boxes, Run stayed
  disabled, and cleanup looked broken. The dialog now previews itself on
  open and re-previews when the valid request changes; Run enables as
  soon as the preview lands. Dead-folder rows carry the badge at the
  start of the meta line so every row aligns. The phone type scale drops
  one step (base 13px, 12px meta floor holds) - the owner read the old
  sizes as elderly-phone large.

- 6209dc1: Every close control wears a border.

  The prompt-history sheet, the quick-access menu, the cleanup dialog and the
  session tree each drew their close key as a bare glyph, which on a phone reads
  as a stray mark rather than a control. They now draw the bordered box the rest
  of the chrome uses, and a guard fails when any component in the directory
  declares a borderless close control.

- 39ea0b5: Plugins can claim a fenced code language in the transcript.

  A new `codeFenceRenderers` contribution names a language (for example
  `mermaid`) and returns a DOM node for a settled code block's source; the
  transcript draws it above the block and keeps the source underneath for
  copy. One claimant per language per machine; a renderer that throws or
  rejects leaves the plain code block standing. Markdown parsing and
  sanitizing are unchanged - the drawing is added after the safe parse, never
  through it.

- 319aee0: When answering a question needs the space, the composer steps aside - and what
  it stepped aside to was a dashed, transparent pill labelled "Message pi…",
  which is exactly what a text input looks like and nothing like what a button
  looks like. The owner read it as a broken input box, and the reading was fair:
  an affordance that mimics typing and refuses typing is a lie about itself.

  The collapsed state is now visibly a control - solid surface, a squared corner
  where the pill was, and a chevron that says there is more behind this line.
  The collapse behaviour itself is unchanged; it exists so a question form gets
  the keyboard space, and that reason still holds.

- 6161ba5: Colour marks the rare message, not the constant one.

  The assistant answers on nearly every turn, so tinting its header purple
  coloured most of the transcript and made the roles compete. The assistant card
  is the ordinary surface now with no hue; the reader's own messages keep the
  accent tint that makes them the landmarks to scroll between; system lines get
  their own quiet colour, because those are the exception worth spotting.

- 45526bd: A compact density tier for phones: content first.

  The phone breakpoint drops the row minimum to the 44px touch floor
  (from 56px), tightens the message rhythm one token (16px gaps to 10,
  card padding to 10), and management tiles lose the two-line path clamp -
  paths ellipsize on one line and the tile grid tightens - so a screen
  that showed twelve projects now shows fourteen with cleaner edges.
  Everything moves through the spacing tokens, so the surfaces tighten
  together instead of per-rule guesswork.

- b0a277e: Composer buttons are bordered 36px controls again.

  The ghosted, 44px-square composer controls read as too big and
  indistinguishable from decoration on the phone. They return to the bordered
  36px box the rest of the phone chrome shares; on touch screens the tap
  reach still extends to the 44px floor invisibly, so nothing got harder to
  hit.

- 3c80d1e: The composer action row is one bar tall on phones again.

  The ≤760px button padding stacked 6px vertical on the 36px line-height
  and grew the row to 50px with a 50px model chip; the bar blocks now pad
  horizontally only, so the row and every control sit at the template
  heights.

- 6a09654: Journey fixes from the UX audit: an unset context chip renders its own step word instead of a mid-word "Choo..." cut (the verb stays in the aria label), and the shell probe pins the remaining journey contracts - the collapsed drawer strip's geometry, the chip picker opening in the panel, and the phone's panel path to a session.
- 67d64a6: Context chips are one size per pointer, not one size per container.

  The chips' value text stepped down by container width: the projects nav
  renders them ~103px wide, the sessions drawer ~150px, so the same control
  changed size when the reader moved between the two surfaces - the growing
  and shrinking the owner reported. Coarse pointers now get the compact size
  everywhere (the fallback words still fit the narrowest step), and fine
  pointers keep the container step for genuinely narrow windows.

- ab8b6ce: The quick-access menu shows a context path instead of mixed chips.

  Machines were a tab strip and projects were chips, and choosing a project made
  a folder chip appear beside the project chips with nothing saying which kind
  each one was — tapping "repo" produced a "main" that could have been anything.
  The menu now shows one path, Machine › Project › Folder, where each level says
  what is chosen there and opens only its own options. The third level is named
  for what it is, a folder on disk; whether that folder is a git worktree is the
  git plugin's business, not the shell's.

- 21edc42: The context path says only what it can act on.

  Review lanes found the new path able to lie: a stored project or folder that no
  level offered still narrowed the session list while the path read "All
  projects", leaving an empty room with no control to widen it, and browsing
  another machine — where the host passes no projects — lost every level at once.
  The path now reconciles its filter against what it offers, falls back to
  listing folders when there are no projects to group by, reaches the 44px touch
  floor, and owns the option list it announces.

- 34c6f7b: The context sheet asks "Where am I working?" instead of "Change context".

  "Change context" was implementation vocabulary - the sheet switches the
  machine, project and workspace triple. The new title states the user's
  task: seeing and changing where they are working.

- e47ce34: The context sheet covers the true viewport on phones.

  The app shell is `position: fixed` with its top pinned to the visual
  viewport's offset, which is non-zero on real phones once the page scrolls
  under a collapsed URL bar. The sheet's `inset: 0` resolved against that
  shifted shell, so its top edge sat tens of pixels below the real viewport
  top and the page behind peeked out above the sheet. The sheet now renders
  at the app template root and anchors itself to the dynamic viewport with
  the shell offset compensated out, so it covers the whole screen wherever
  the browser reports its viewports.

- d7c79a2: The context sheet is a Projects page, and the phone sessions toolbar
  rides the banner token.

  The sheet was titled Projects while opening with a Machines section and
  a second Projects heading; the machines plugin keeps its own drawer
  section, so the sheet reads as what it is - projects, then workspaces.
  The sessions toolbar's Clean up and New session actions size on the
  panel-header control token like every other banner row instead of 44px
  form buttons.

- 3fc05b8: The context sheet reads like a page: name first, controls quiet.

  Project rows put the folder name on its own line with the path as a muted
  second line; the provider chip drops under the workspace name and centres;
  Add project loses the touch-floor square for the 36px control the rest of
  the chrome uses, its glyph off the text flow. The title of the context
  sheet names the context it edits instead of repeating the first section's
  heading, and the action palette row is a bar with two-line entries.
  Sessions and Chat get icons in the Go to sheet, where every tool row
  already had one. Failed deferred images retry on their own when scrolled
  back into view; the tap remains.

- 675986f: Control heights follow one scale. The step between the mouse height (32px) and
  the touch floor (44px) had no name, so 30, 34, 36, 38 and 40 all shipped as the
  same intention — a search field 6px shorter than the one in the next dialog, a
  model chip taller than the icon buttons beside it. `--pi-control-height-comfort`
  names it, every control-sized declaration reads the scale, and a contract test
  fails the suite on the next control-sized pixel literal (text metrics carry a
  recorded exemption).
- 695e5c1: The conversation meter no longer lets scrolled text bleed through.

  The meter floated over the transcript's first visible line at 58%
  opacity with no background, so the message text scrolling beneath it
  showed through as clipped stray lines - read as broken rendering
  mid-scroll. The meter now carries an opaque chat-background band and
  only the indicator itself is translucent, giving the transcript's top
  edge a clean boundary.

- 4531acc: The cwdMissing stamp actually reaches the wire, and the heading wrap ships.

  Erratum to the earlier changeset: the daemon stamped list entries, but the
  mapper that rebuilds each row for the client dropped the field, so the
  "folder gone" gate never fired and dead sessions still opened into the
  daemon's load error. The stamp now crosses to the client (regression test
  pins the wire), and the sessions heading wrap - recorded as fixed in the
  pro-phone triage but never written - is actually in.

- 2d70813: A dead session's menu no longer offers History and branches.

  Browsing the tree runs /tree against the selected session, and a dead
  session can never be selected - offering the entry traded the inert row
  for the red banner again through the row's own menu. The menu on a dead
  row keeps only actions that never select: mark read, archive, rename,
  detach, stop. Delivering this also confirmed the phone cache story:
  index.html is no-store, so a pull-to-refresh always picks up the current
  build.

- 875ccc9: A session whose folder is gone is no longer offered as if it could open.

  The preferred-session choice (restore, deep link, latest-memory) could
  still land on a dead session, which selected a row that can never load
  and raised the same "folder no longer exists" notice on every boot - the
  fourth occurrence. The preference now skips dead sessions on every
  branch and falls through to the next live one, and a dead row renders as
  a resting fact - a plain row with its "folder gone" badge - instead of a
  button whose click does nothing.

- 5722eec: A dead workspace disables its start button and tells the truth.

  The workspace listing's cwdMissing stamp now reaches the sessions
  panel: the "+ New session" button renders disabled with the reason on
  hover, and the empty state says the workspace's folder no longer
  exists instead of inviting the reader to start a session that can
  never work.

- 9e5fc31: A dead workspace says so before offering a new session, and says it once.

  The workspace listing now stamps cwdMissing the way the session listing
  does: a workspace whose folder is gone renders its row inert with a
  "folder gone" badge, and "+ New session" inside it fails fast with one
  sentence instead of creating a phantom "New session" that sits selected
  on an empty chat while the daemon's folder error repeats in two
  different places.

- 25a5989: Opening a terminal in a workspace whose folder is gone fails fast with one
  sentence.

  The daemon validated the session start path but not the terminal spawn: a
  pty spawned in a missing directory started a shell that chdir-failed and
  exited code 1 instantly, leaving a dead "Shell · exited" tab and no
  explanation. The terminal create now stats the workspace folder first and
  answers "Workspace folder does not exist: <path>" before any process is
  spawned.

- 6b88d7a: A machine deep link survives a failed machines roster: on boot the shell no longer rewrites the URL to the local machine when the roster listing fails - it retries the listing on the same ladder the remote-restore loop uses and re-enters the boot restore once it recovers, leaving the machine, project and session in the address bar the whole time. Exhaustion leaves the failed-roster panel speaking and the link intact.
- 6274cc4: Drawer tabs now honor the availability contract they document: a section
  answering `false` loses its tab instead of keeping a dead one, and the drawer
  disappears entirely when every contributed section is unavailable - so the
  goals section on a workspace without goal records no longer shows a "Goals"
  tab wrapping an empty body. The goals section's unread window says "Reading
  goal records…" in the section's muted micro style instead of rendering a bare
  "No goal records found." paragraph once the empty read lands.
- e14f605: The daemon remembers what it accepted across a restart. Its ledger of accepted
  prompts was in memory and said so — "a daemon restart forgets the ledger" — so a
  browser retrying after a lost answer, which is the correct thing for it to do,
  made the daemon run the same prompt a second time. Operations are durable rows
  now, with four outcomes, the payload's fingerprint, and capacity that refuses
  rather than evicting, because dropping a row to make space turns a later replay
  back into a second execution. A restart downgrades anything that was in flight
  to `unknown` instead of guessing, a repeat with a different payload is refused
  as a conflict rather than answered with the first result, and a reconnecting
  client can ask which of its operations are still open.
- 0febd3a: An empty quick-access menu says which kind of empty it is.

  "No sessions yet." was printed for four different situations: sessions still
  loading, a failed read, a search that matched nothing, and a context path
  narrowed to a scope that holds nothing. Only the last is about the chosen
  scope, and it now says so and offers to widen back to every project; loading
  and failure are named as themselves, so the menu never claims a machine is
  empty when it merely has not been read.

- f1f5e76: Review round on the workspaces extraction: the add-project dialog closes when a create succeeds and stays open on a failure reason; unknown project or workspace identities answer the 400 not-found contract instead of leaking a 500; the desktop context-switcher slots dropped a collapse toggle the core pickers never had; the plugin adopts the shell's list and surface styles through the host seam instead of stale copies; and a workspace search left running is retired when its section is hidden, matching the projects picker.
- 39ddf71: A phone that regains signal reconnects in seconds instead of a minute. A
  connection the network kills without a FIN stays OPEN and silent in the
  browser, and the only thing that retired it was a 50s silence budget sampled
  every 15s — up to 65s of stale screen after the network was already back. The
  budget is now two daemon keepalives plus a margin (42s), sampled every 5s, the
  handshake budget drops from 15s to 10s, and a tap probes the sockets
  immediately: somebody touching the screen is somebody waiting.
- 98d18e5: The files viewer turns a selection into a line-range mention.

  Selecting text in a file's raw view offers a chip carrying @path:start-end

  - the format the @-completion already understands; one tap inserts it at
    the composer cursor. The chip anchors where the selection ends.

- 156b47b: Final review wave for the phone shell: one tap always reaches the settings
  list even after a machine dialog was cancelled above the sheet, the machine
  dialog paints above the settings sheet it was opened from, edge controls
  disappear on the same coarse-or-mobile query the shell uses (no stray strip
  in landscape), the context bar hides its panel toggle when the panel is the
  whole view, composer attachments and failed-send restores stay in the session
  they belong to, "Select visible" selects only the rows on screen, selection
  mode shows collapsed subtrees flat, and the coarse subtree toggle no longer
  overlaps the first characters of a session name.
- 3f67410: Require the Pi 0.85 runtime suite together, and publish releases only after the native ARM Linux and Darwin Nix builds succeed.
- a9af31f: The git panel can add a worktree.

  A "New worktree" button beside the branch name opens a dialog for the
  branch (new or existing) and the directory, suggested beside the repository
  as <repo>-<branch>. The plugin runs git worktree add through its own
  provider seam, keeps git's refusal in the dialog for correction, and the
  new checkout appears in the workspace list and the git panel without the
  app switching to it. Workspace panels gain host.refreshAppData for exactly
  this: report a catalog change, never edit the catalog.

- 622d8ac: The phone reaches every view through a Go to sheet.

  The tool tiles stacked under the session list are gone from the phone. A
  Go to control in the bar - on the sessions page and on every chat and tool
  page - opens the extension page: Sessions, Chat and every workspace tool by
  name, the one on screen marked, a tap to switch. The system back gesture
  closes it like every other layer.

- 3b131bc: The palette option rules stand as siblings again, and the action menu
  answers presses.

  The Round E small-family insert consumed the `.options button` rule's
  closing brace, collapsing the palette's selected highlight, hover,
  disabled dimming and empty-state padding into dead nesting - keyboard
  users could not see which option was selected. The brace is restored
  (CSSOM-proven siblings), and the action-menu-panel items join the coarse
  pressed-state family that every prior sweep missed because the panel
  renders on demand.

- cad9135: Layout coordination wave: boundaries you can see, one edge per column,
  breathing room where it was missing.

  Three measured audits converged on the owner's four complaints. The
  flat theme's hairline sat below perceptibility - borders lift a visible
  step, and the borderless touch controls answer presses now. The phone
  header's fold button hardcoded a circle tangent to the screen top; it
  joins the header radius token and the header gained insets. The sessions
  heading ran two competing distribution mechanisms - one remains, evenly.
  The nav column's three left edges collapse onto one reading edge, the
  quick switcher's title aligns with its lists, empty states center
  everywhere, the Files toolbar takes the touch floor, and the tasks title
  matches its tab.

- 1dde944: The re-review wave: empty states that actually center, theme cards that
  keep their height, boundaries for the buttons on raised cards.

  Two Round A claims failed pixel verification and are fixed properly: the
  new-session empty state's `margin: auto` resolved to zero in the block
  scroller (the state never centered), and the settings-controls height pin
  crushed the Appearance theme cards to 32px across three breakpoints - the
  cards are buttons, so buttons keep min-height while inputs and selects
  stay pinned. The tasks and relays viewers fill their panels so their
  dashed empty states center for real. The re-review's own finds: five more
  borderless touch controls get pressed states (the family is complete per
  the stylesheet scan), the extension card's buttons gain a boundary on the
  raised surface they sat darker than, the panel's fold-expanded actions row
  joins the header's reading edge, and the message-header dividers lose
  their sub-perceptible alpha mix.

- 9fd3f92: Deliver the Round C fixes to readers, and complete the pressed-state
  family on shared list rows.

  The plugin bundle served to readers predated the Round C commit by five
  minutes, so the tasks viewer's centering fix and the goals refresh rule
  never shipped - dist is rebuilt with both. The project, workspace and
  machine rows in the navigation panel and context sheet take the coarse
  pressed state through the shared list styles (session rows already had
  it in their own shadow). The desktop rail header takes the same vertical
  breathing as the context bar, so the two header rows across the divider
  are symmetric again, and the queued-message header joins the solid
  divider rule.

- 654fdc1: Restore the action palette's selection highlight, hover and disabled
  dimming, and give the action-menu-panel items their coarse pressed state.

  The Round E small-family insert consumed the `.options button` rule's
  closing brace, so every following rule collapsed into dead nesting: the
  palette's selected highlight, hover feedback, disabled dimming, coarse
  single-column override and empty-state padding all measured dead at the
  reader - keyboard users could not see which option was selected. The
  brace is restored, and the action-menu-panel items join the coarse
  pressed-state family.

- 1878036: Goals returns as a native plugin on the plugin architecture: a new
  `pi-web-plugins/goals` contributes one quiet drawer section - status dot,
  objective clamped to two lines, muted task progress, and a ghost refresh
  button sized by the host touch token - fed by a `goals.list` daemon operation
  that reads the workspace's `.pi/goals` records (session-cwd overlays included)
  and hides itself entirely when no goal exists. The section consumes host
  surface styles and tokens instead of shipping its own chrome, and badges the
  remaining task count on the drawer tab.
- d474a69: Goals ships as a plugin: the panel, its progress rules and its reads now belong to it, and the drawer and navigation panel render it as a contributed section.
- e532db0: The goals plugin no longer ships inside PI WEB: it lives in its own repository and installs as the `@gang-of-beads/pi-web-goals` package (npm or git), the same move the theme pack made. The drawer and navigation panel keep rendering any goals section a plugin contributes; a checkout that wants goals installs the package into the agent directory.
- 2646735: The default theme is graphite and amber, with a native light side.

  The stock blue-on-black reads like a default; the owner picked graphite
  with a single amber accent. The core theme now ships both sides of that
  hue - the dark palette and a warm-paper light one under the system
  prefers-color-scheme media query, so it follows the device without a
  plugin, and Appearance keeps overriding with any theme pack as before.

- c36c496: The scale guards now see through the places literals were hiding: spacing
  inside `calc()`/`max()` and negative offsets, sizes inside a `font:` shorthand,
  and the focus ring's width. Seventy-five hidden spacing values, forty-six font
  shorthands and eighteen ring widths read their tokens instead. The panel-header
  token equals the control height it contains, so the navigation rail and the
  chat drawer draw one horizontal rule instead of 44px beside 40px; the cleanup
  entry keeps the mouse control height; and the multi-select checkbox is
  concentric with the subtree toggle it shares a slot with.
- 304537e: A reload or reconnect replays committed history from the watermark instead
  of re-fetching the page.

  The transcript refresh always re-fetched its full page over the wire, even
  when this browser had just read one moments before. The refresh now cites
  the stream seq its cached page is current through, and the daemon's replay
  window answers with just the frames after it - applied to the cached view,
  no history payload. A watermark older than the replay window, a trimmed
  tail, or any replay failure falls back to the full fetch, which restamps a
  fresh watermark; the fallback path reads status only after the replay
  verdict so a resync costs nothing extra.

  Together with the span cap this keeps long sessions cheap on flaky links:
  the live tail rides the seq ring, and the pages behind it stay cached.

- 3a15923: The host actually hands plugins the sheet-adoption mechanism.

  The PluginHostUi gained adoptSheets as a type but the runtime object never
  implemented it, so every plugin wrapper that routed adoption through the
  host (workspaces, goals, terminal) silently stopped adopting: the context
  sheet rendered unstyled headings, edge-to-edge rows, and stray buttons.
  The member is now on the object the shell hands to plugins.

- 6088415: Review-lane findings from the dead-session and chrome-selection wave.

  The dead-session skip lived in one producer; the archive, delete,
  cleanup, refresh and cached-new flows could still auto-pick a dead
  session and re-raise the notice the wave removed - all five now share
  one isOpenableSession predicate, and a workspace reduced to only dead
  rows deselects honestly instead of raising a banner. A dead row keeps
  its bulk-select gutter and unread indicator like every other row. The
  attachment error line is copyable again, the session search input
  re-enables selection against the panel's chrome no-select rule, and the
  composer's selection test now asserts the contenteditable clause the
  component actually renders.

- 0c5beb1: Review-lane fixes for the cleanup criterion, the recreate path and the
  fade rule.

  The missing-folder cleanup criterion combined with the idle-day cutoff
  in the wrong order: with only the missing-folder checkbox enabled, the
  planner archived every non-busy session in scope instead of just the
  dead-folder ones - the guards are now independent. The cached-new
  session recreate path was the last producer of starts that bypassed the
  dead-workspace fail-fast; it now answers with the same one sentence.
  The workspace stamp probes statSync().isDirectory() like the session
  listing does, and the fade rule loses a stray declaration fragment.

- cd5d3ed: The dialogs you have not opened no longer ship with first paint. Settings, the
  quick switcher and the session tree were part of the entry bundle every visit
  paid for; they are now separate modules, fetched once the app is past boot and
  awaited at the moment something opens them. The entry bundle went from
  1,021,012 to 781,205 bytes. Opening waits for its own module rather than
  rendering an empty frame, because a dialog that appears blank claims to have
  nothing in it, while one that appears a moment later is merely slow.
- 5abd21b: A dialog that cannot load says so. Now that settings, the quick switcher and
  the session tree arrive as separate modules, a tab that has outlived a deploy
  can ask for a module the server no longer has - and the control would simply do
  nothing, forever. The failure is reported with the reason and the remedy, and
  it is not remembered as an answer, so the next attempt is a real attempt rather
  than a replayed rejection.
- 4c36c86: Machines management routes move into the machines plugin.

  The bundled machines plugin now serves the whole `/api/machines` management surface (list, add, get, patch, delete, health, runtime) over its own service, while the core keeps only the proxy and fleet consumers, fed by the plugin-registered machine registry. A host that already owns a machine registry can hand it to the plugin through the new `machineRegistry` port so both sides share one source; without it the plugin builds its own from the store-path and local-runtime ports, and a host with none of those sees the plugin report unhealthy instead of half-answering. Route contributions gain `PATCH`, mounted alongside the existing verbs, and the server plugin contract ships `localRuntime`, the runtime parser, and the remote request error class so plugins parse remote runtimes themselves. A host without the machines plugin keeps the fleet honest with a local-machine fallback registry.

- e9f4552: The machine palette actions belong to the machines plugin: add, refresh, open and remove now come from the plugin's contribution set, and the four selected-machine callbacks leave the runtime context in favour of optional, id-addressed `removeMachine`/`refreshMachine`/`openMachine` capabilities the host offers over its core selection engine. The published plugin contract stops transitively depending on the host runtime - the thinking-level union is mirrored locally with two-direction drift guards instead of re-exporting pi's type - and `@types/ws` ships as a real dependency because the server face's declarations reference it. The installed-package smoke knows the full declaration graph the contract now carries.
- 08d5c77: The plugin contract gains a `machineSections` contribution point: a plugin can bring the machines section of the context navigation the way workspaces brings the project and workspace pickers. The shell reserves the `machines` slot and keeps the order, keyboard machine, collapse state and tile display; the section renders from a host-fed snapshot (roster, selection, per-machine activity flags) and acts only through host callbacks. Nothing consumes the point yet - the machines plugin arrives in its own wave.
- 5b9d21d: The machines roster carries the same four-state load discipline as projects: `machinesLoad` moves through loading to loaded, and a failed listing keeps the previous roster on screen, sticks until a load succeeds, and feeds the retry and deep-link retention work that follows. No surface reads it yet, so nothing user-visible changes.
- ebfb2de: The machine fleet moves into the machines plugin's browser module: the navigation section, the compact switcher and the add-machine dialog are now contributed bodies rendering from the host-fed snapshot, with the list, switcher and dialog elements living in the plugin and acting only through host callbacks. The machines slot no longer falls back to a core-rendered list - with the plugin absent the slot is honestly empty while the proxy and fleet routes degrade to the local machine - and the add dialog opens through the same dialog seam the add-project dialog uses. The shell keeps the selection engine, the section order, the keyboard machine, the collapse state and the URL machine dimension.
- 3d5175d: The context navigation's machines section becomes a slot: the machines plugin contributes the section body, rendered from a host-fed snapshot (roster, selection, per-machine activity flags) and acting only through host callbacks. With no contribution the machine step hides from the context switcher and the navigation panel instead of rendering a core list - the proxy and fleet routes keep degrading to the local machine, and the context bar still names the selected machine.
- 9272a2e: Three review lanes and a live 393x850 probe over the machines wave. The phone context sheet actually receives the plugin's machines section now (its host binding still passed the pre-slot props, so machine switching from the sheet was silently dead), the machine step hides from the context switcher and the navigation panel when the machines plugin is absent instead of blanking the panel body, and removing a remote machine no longer erases the local machine's alias. Machine management routes classify client errors (400) from store failures (500) and reject wrong-typed request fields instead of silently dropping them; a second plugin claiming the machine registry logs a collision warning. The machines plugin opts out of machine-specific loading - its machine dimension UI belongs to the gateway and survives switching to a remote machine - which required the plugin catalog to accept an explicit host-level declaration for dual-module plugins. Boot's machine deep-link restore yields to navigation made while the retry ladder runs, says it refused when the ladder exhausts, and the host injects the machines store path and local runtime ports the plugin's registry resolves through.
- f7cfd8a: A guard for the mark language. Typed glyphs were reported in six separate
  rounds and each sweep fixed the producers it happened to read, because a
  character carries no evidence of being a mark. A glyph that is the whole
  visible content of an element now has to come from the icon modules; a glyph
  inside a sentence is prose and is left alone, since that is a product question.
  The guard immediately found the producer the last sweep missed — the dictation
  control's state glyph, dead since its icon landed — which is now gone.
- a568139: The drawn marks actually draw. Since round twelve the icons composed their
  shapes through a nested template, which puts them in the XHTML namespace where
  an `<svg>` paints nothing: the send and read receipts under user messages, the
  copy, resend and recall controls, the tool status marks and the status-bar
  arrows have been blank boxes, while every geometric check agreed they were 14px
  and centred. Each icon is inlined in one template now, a unit test fails if a
  shape leaves the SVG namespace, and a probe fails if any rendered shape does.
  The close mark is one language too: thirty-two typed × characters across ten
  dialogs, the pickers, the sheets and six plugin surfaces now draw the same mark,
  with contributed surfaces borrowing it through the plugin host.
- 5ba2a8c: The chat surface stops blinking while a turn runs. Row activity marks and the
  working chip were created and destroyed whenever their state changed — a
  different template shape per state, and nothing at all when idle — so every
  list row's dot and the header chip were rebuilt repeatedly while an answer
  streamed. Measured on a real turn at 393x850: seventeen node removals in twenty
  seconds before, six after, with the row marks and the working chip down to
  zero. Each mark is one element that stays mounted and changes state, which is
  also why a hidden mark is now the honest way to say "nothing to show".
- f2f91c2: The phone's ≡ key opens the quick-access menu instead of jumping to projects.

  A hamburger promises a menu that can be dismissed back to where you were.
  Tapping it covered the screen with a Projects/Workspaces page whose only exit
  was its close button, and picking anything there left the open session behind,
  so getting back was the reader's problem. The key now opens the quick-access
  menu — search, session switching, pin, new session, machines and projects,
  and now Settings — and closing it returns to the session untouched. The bar
  title beside it is a label again, with hold-to-rename, since the key owns the
  menu. Sessions pinned there are grouped at the top of the sessions list, which
  can pin and unpin from its own row menu.

- c10ad7e: The quick-access menu says when its list is wider than the chosen path.

  Folders load per project, so a project chosen before its folders arrive cannot
  be filtered against anything, and the list deliberately stays unfiltered rather
  than hiding every session including the open one. Until then the path claimed a
  scope the list was not keeping; the menu now says the listing is provisional
  instead of leaving the reader to spot the mismatch.

- 2465097: Mermaid fences render as diagrams.

  A bundled Mermaid plugin claims ```mermaid fences through the code-fence
  renderer seam: the diagram engine is vendored with the plugin and loaded on
  the first diagram, never at boot; each fence is parsed before it is drawn
  in strict mode, matches the page theme, and a fence that does not parse
  stays a plain code block. The source stays available to the copy button
  under a drawn diagram.

- 15f1a43: The message info control wears the same box as its neighbours.

  On touch it was a borderless glyph beside two bordered buttons, so it read as
  a stray mark rather than a control, and the inherited line-height plus the
  right-aligned text pushed the ink off centre. It now draws the same 22px
  bordered square with the icon centred, measured identical to the retry and
  copy buttons in the same header.

- 38df617: The conversation meter stays below the session drawer's border.

  The meter's opaque band poked 8px above the transcript into the open
  drawer, covering the drawer's bottom border across its span - the lane
  finding recorded for scheduling. The band now starts at the
  transcript's own top edge, so the drawer's border line stays visible
  and the two boundaries do not stack.

- 3c951ab: The shell's resident row shrinks to three controls: the panel toggle, the session name, and the working indicator. Quick access, machine/project/workspace switching, workspace tool views, actions, settings, and the app refresh move into the single collapsible panel (side panel on desktop, full-page panel on mobile), and the mobile tool sheet is retired. Every row control meets the 44px touch floor, the bar no longer scrolls sideways, and the bottom status bar is unchanged.
- 620d6f2: The projects and workspaces pickers are now the bundled workspaces plugin's browser half, contributed into both switcher surfaces through a new `navSections` seam: the desktop navigation panel and the phone context sheet reserve the slots and keep the section order, keyboard machine, and collapse state, while the plugin brings the picker bodies and focuses them on the shell's behalf. The host feeds one context - the app snapshot, the label items, and the select/add/close/delete/trust actions - so the pickers never call a PI WEB API or spell a URL, and when the plugin is absent the slots render nothing. The plugin contract gains the nav section face, and the workspace trust checkbox now rides host-provided reads and writes instead of the plugin reaching for the API.
- b8072ba: Accent-filled primary buttons take their label colour from a theme's
  `--pi-on-accent` instead of its background colour: a background is chosen to
  sit behind content and promised nothing about carrying a label, and the shipped
  dark theme measured 3.74:1 on its own primary buttons. Themes that do not name
  it keep the previous fallback, so the token is additive. Picker option rows
  inherit the app font instead of falling back to the browser's 13.3px Arial,
  `small` reads the type scale instead of the UA's `smaller`, row menus meet the
  touch floor in every list (not only tiles), and the message-meta control draws
  the app's focus ring rather than a 1px border at 1.09:1.
- f4e5b33: The phone's lists spent 90px of chrome - a fifth of what the keyboard leaves -
  on two stacked bars before any content: the session bar and the panel header.
  They are one bar now. The scope, the session, and a fold control share the
  single 45px row; refresh, settings and the action palette live behind the fold
  and come back with a tap. Measured on the 8505 stack: 90px to 45px folded, the
  transient actions row 53px, the chat view's own single bar unchanged.

  Nothing lost its one-tap path: the "Sessions" segment keeps the quick switcher
  where the old bar's empty state had it, the scope chip still opens the context
  sheet, and a working session still shows its dots - the indicator moved with
  the bar it belongs to.

- fa734b7: One toolbar rhythm for the workspace panels.

  The Files, Tasks and Relays panels each tuned their own toolbar
  padding: Files on the shared 8px, Tasks and Relays on a wider 10/12px
  override, so switching panels shifted the header rhythm. All three now
  share the same token padding and the panel-header height, matching the
  diagnosis item "six tool panels, three rhythms".

- f671e25: One word for the state between answered and refused. A request that goes
  unanswered is `unverifiable` everywhere now — it was `unanswered` in the message
  lifecycle, "did not answer within 30s" in a page-level banner, and `failed` on
  the delivery row, three names for the state a flaky link produces most often. A
  message whose answer was lost says "No answer yet" on its own row and stays open
  for a later answer to close, instead of claiming it was never sent; the page
  banner speaks only for the link and stays quiet while the socket is proven live;
  and an ambiguous settlement now carries whether the bytes ever left this
  process, which is the fact that decides whether resending is safe.
- 4055bea: The panel fold survives reload.

  Folding the navigation or workspace panel was memory-only, so every refresh
  handed the screen back exactly the way it was before the reader folded it -
  the reshuffle that made reloads feel wrong. The fold is now a stored layout
  preference (a global key: it is about the reader's screen, not about any
  machine's or workspace's data) and is restored before the first render.
  Storage being unavailable costs nothing but the persistence.

- e6767f8: The two side panels default to the same width.

  The navigation panel was a fixed 340px while the workspace panel
  defaulted to minmax(340px, 32vw) - on a common desktop the right panel
  opened a hundred pixels wider than the left for no reason. Both now
  default to 340px; resizing still works within the existing limits.

- a2bd6d2: The context path announces a group of choices, not a listbox it does not implement.

  Its options were buttons labelled `role="option"` inside a `role="listbox"`,
  which promises roving focus and `aria-activedescendant` that were never there,
  so the announced widget behaved unlike the one screen readers described. The
  level is a labelled group of toggle buttons now, each saying whether it is the
  current choice, which is what the markup actually does.

- 76ac7bd: Opening a context-path level moves focus into it, and closing brings it back.

  The options were reachable only by walking the DOM, and closing a level left
  focus on the sheet rather than on the level that was just operated. Focus now
  follows the level the reader opened and returns to it when the level closes.

- 31eb8a9: The context path names an unknown machine and offers each folder once.

  A machine id no machine answered for was labelled "Machine", which reads as a
  chosen scope rather than an unknown one; it now says so, and the level still
  lists every machine to move to. Folders are keyed by path because the path is
  the filter, so two folders sharing one path appeared twice with both marked
  current; the level offers each path once.

- dbe4e10: The phone's fixed bars ride low.

  The panel header height, its control height, the scope button and the
  session chip ride a 36px strip on phones (down from 44/49) - fixed
  single-line bars that never wrap were spending the transcript's space.
  The bars' controls stay 36px, still above the 24px button minimum; the
  context bar's session title keeps its 44px touch minimum and list rows
  keep theirs.

- 82d1409: Phone details: centred labels, Go to from the top, hold to rename.

  The + on New session no longer takes space, so the label is centred where
  the button reads. The Go to sheet drops from the top, under the control
  that opened it. Holding the session name in either bar opens rename; a
  tap still opens the switcher.

- 2d47538: The phone keeps its own shell in landscape, and an empty chat never blocks it

  Two phone reports landed in the same place. A camera return can leave the
  page in landscape, where the width-only breakpoint handed the phone the
  desktop shell squeezed into its height; the navigation layout now follows
  the coarse-or-mobile rule the rest of the app already uses, so a
  coarse-pointer device keeps the phone shell at any size. And the system
  back gesture out of a tool panel could land on the empty "Select or start
  a session." page - a dead end under touch; a phone with no session
  selected now shows the navigation panel instead, matching what boot
  already does. Desktop keeps the empty state, where the panel is always
  on screen.

- e491ab2: Phone navigation closes its loops: the scope chip opens a Change context sheet listing machines, projects and workspaces with the current one marked, so switching project is one gesture from anywhere; the tools grid renders only on the sessions section whose workspace its cards act on; a tool view without a session regains the labeled panel toggle as its exit; an empty workspaces list says so; the session tree navigator and the auth dialog own their back gesture; and the unreplayable-thinking warning names the fork that recovers the branch.
- 98fd0aa: The phone's session panel names its scope and its tools look designed

  The workspace tool list at the bottom of the phone panel rendered as bare
  text rows, and the header row floated gear and Actions over dead space with
  nothing naming which project or workspace the reader was in - so picking a
  workspace from the cross-project switcher could look like every session
  vanished. The panel header now names the scope (project · workspace) and
  opens the matching picker when tapped, tools render as icon cards with a
  clear selected state, section headings drop their uppercase styling, and a
  workspace change that leaves the phone without a session returns to the
  picker instead of an empty chat invite. Route writes no longer attach a
  tool parameter when no workspace is selected.

- 28abf79: The phone readability and loop-closure round.

  Bar labels sit on an even line box, so a title no longer reads 1px high
  and tilted. Session rows are one line with an ellipsis at a uniform
  height; the row menu is a bordered single-line list with short labels.
  Message headers are one aligned row of bordered 22px controls, slightly
  shorter. The scroll meter is a thin rail on the right edge instead of a
  bar across the top. A transport failure earns its banner: one blip shows
  nothing, a claim still standing after four seconds reads "retrying in
  the background" and withdraws when the connection answers; a 5xx is
  classified as that transport claim. The phone settings open on a single
  title bar and its rows match the list style, with the duplicate General
  heading gone. The hamburger opens the menu as an overlay instead of
  navigating away from the chat, so returning needs no re-selection.

- 740891e: Phone margins breathe again.

  The compact tier took the reading edge down to 10px, which pressed every
  list, toolbar and transcript against the screen glass. The edge returns
  to 16px, matching the production build's breathing room while keeping
  the compact row heights.

- e6656e1: A picker opened from the settings dialog is visible again. The layer tokens
  rank kinds of surface — a popover sits below a dialog — so opening the theme or
  model picker from settings dimmed the backdrop, painted the picker underneath
  the panel, took Escape with it and left the dialog unclickable. A picker opened
  over a dialog now says so and paints above it, while a picker opened on its own
  keeps the popover layer.

  Also: the rail header and the resident context bar share one height (45px, not
  45 against 53), the message row's touch expansion clears the info control it
  sits beside instead of claiming 2px of it, the context switcher's chip and add
  control share one font, and the theme preview's nested corners are derived from
  the corner and padding around them so the arcs stay parallel.

- 00ef738: The Pinned rows are a named group, and the menu footer stops stacking flush.

  Pinned sessions are lifted out of their position in the list, so the heading
  now labels a real group rather than floating above unrelated rows. The
  quick-access menu's footer lays its entries out with the shared gap instead
  of pressing two full-width buttons against each other.

- e532401: Pinned sessions belong to the machine they were pinned on.

  Pins were stored as one flat list of session ids with no machine key, so a
  recycled id from another machine could arrive already pinned, and the list
  grew without bound. The store is keyed by machine now, the visible set is
  re-read whenever the selected machine changes, and an existing flat list is
  read as the local machine's pins and preserved on the next write.

- 1f923ca: Plugin dialogs can request the `fullscreen` presentation: the host renders
  them edge-to-edge with no card chrome, so content authored against a large
  canvas survives direct load and refresh instead of being squeezed into the
  centered overlay card. Default stays `overlay`.
- 852989b: The plugin contract wave: a browser plugin can ask the host to present a dialog — the shell owns the shared modal surface, the focus trap, Escape and the back gesture, the plugin owns only its content — via `ui.showDialog`; the preview response policy, preview headers, workspace route errors, and the workspace context resolver move to the server-shared layer where the machines proxy and core routes already meet, so the workspace extraction cannot fork the protocol; and the published plugin API declarations ship the same shape.
- f718dad: The bundled themes and terminal plugins load again, and dictation asks the right endpoint: a reserved id kept the theme pack from ever registering, browser plugin entries now bundle what they import, and voice calls its own daemon operation.
- 4a7be0d: A custom message the app does not itself understand now renders as a card a plugin can draw, and as an honest "unrecognized message" card when no plugin claims it, instead of falling through to its raw model-facing text.
- aa006ed: Third polish wave. A drawer tab's count is drawn as a badge instead of a bare
  "(3)" wearing the label's own size and colour, the appearance panel marks the
  theme actually on screen with a dot rather than an 11px "· in use" suffix on a
  card drawn like every unrelated one, and the composer toolbar keeps one control
  height instead of a 40px model chip beside 36px icon buttons.
- 4f79d90: Second polish wave across the overlay family. Quick switcher tiles reserve the
  menu button's width once instead of twice, so a session name keeps the room a
  140px tile has and the title and subtitle end at the same edge; the menu button
  is one rule rather than a dead 40x52 base under a 32px override, and the
  session state mark moved out from under it, where tapping the state opened the
  menu. Project and workspace tiles put the activity dot on the menu button's
  centre line (it sat 10px above it). The machine dialog and the machine row menu
  get the coarse-pointer floor their siblings already had, the add-project footer
  keys its floor to pointer type rather than viewport width, and the model and
  command pickers draw a focus ring on the search field and the option list
  again. The refresh control matches the header controls it sits beside instead
  of standing 8px shorter.
- b22858f: A session opens from what was already read. Hovering or focusing a session row
  is the earliest honest signal that it is about to be opened, so its first page
  is read then and stored where opening looks for it. Measured on the 8505 stack:
  after a hover, the click paints its first messages in 11ms. The prefetch costs
  one read the click would have made anyway, failures are dropped rather than
  raising an error for something nobody asked for yet, and on a touch screen
  nothing changes because there is no hover to read.
- 67955c3: The "Pro (native)" theme card actually selects the native look.

  The appearance panel's click handler routed every card through the plugin
  theme registry - but the native pro look is a sentinel, not a plugin
  theme, so the lookup silently returned and the card did nothing. The
  sentinel is now handled before the registry lookup: picking the card
  switches to the core's own look (and persists), like every other card.

- fc96aac: The app's own look is the flat mono TUI - themes become departures from it.

  Without a theme extension the app now renders the pro shape: the
  monospace stack as the UI face, square corners on the published radius
  scale, and no elevation - the shadow colours go transparent so every
  box-shadow collapses without touching the rules that consume them. The
  44px coarse touch floor stands. The theme contract gains optional
  shape/typography stops (fonts and the radius scale) so a soft theme can
  pin the rounded sans look it was designed with; a theme that omits them
  inherits the pro shape. The default preference is the native look - the
  appearance panel lists "Pro (native)" first even when theme extensions
  are installed, and selecting it clears every theme token back to the
  core's own defaults.

- fa0cde3: Overlays separate again, the sessions heading wraps instead of crushing,
  and same-category controls stopped changing size between surfaces.

  The pro redesign flattened the shadow colours and left the overlay at a
  50% black that is invisible over the dark base - palettes, dialogs and row
  menus read as text printed over text, which is the phone "pages piled up"
  report. The overlay deepened; the sessions heading wraps on coarse
  pointers instead of letting the unread badge crush the title under the
  checkbox; the context chips are one size per pointer instead of one size
  per container; the settings form controls are height-pinned (the select
  out-grew the input beside it); the quick switcher search reads at the
  control size; the compact header buttons and panel edge handle join the
  pro radius scale; the conversation meter slides under the first card's
  header instead of over it; the scope chip dedupes a workspace named after
  its project; Escape closes the project row menu; and the Tasks panel title
  matches its tab.

- 2216843: Server-plugin lifecycle reconciliation is now process-role aware. The web
  process reports its own runtime snapshot alongside the daemon's, so a plugin
  addressed to the web (`runs: "web"` or `"both"`) is judged by the snapshot
  of the process that actually runs it: a web-activated plugin no longer
  shows as missing while the session daemon is unreachable, and a `both`
  plugin's browser module only publishes when both processes hold the current
  revision, with a restart required when either process has drifted. The
  daemon-to-web handshake now forwards the `runs` field, browser-asset cache
  freshness follows the web view, a web-only record of a since-removed plugin
  renders as undiscovered instead of vanishing, and the route mount uses the
  shared request-cancellation helper so a client that disconnects between
  request acceptance and handler start aborts the plugin handler too.
- 0d584c2: Quiet the phone surfaces: composer buttons, message action icons, tile menu
  buttons, quick switcher chips, and extension dialog options lose their
  outlines and carry state in tints instead - visible borders on the chat
  surface drop from 136 to 12 and boot from 17 to 4 - while hover, focus, and
  press states keep every affordance and the touch floors stay enforced.
- e47485a: Every corner in the client now comes from the published radius scale. Literal
  radii had beaten the tokens — 8px appeared 44 times and the off-scale values 5,
  7, 10 and 14 together appeared more often than `var(--pi-radius-lg)` was
  referenced at all, so four curvatures could stack inside one dialog and moving
  a token moved only half the app's corners. A contract test keeps the line:
  a client surface that declares a pixel radius fails the suite.
- da1479a: One reading edge. Lists, sheets and panels answered "how far from the screen
  does text start" five different ways - 6, 10, 12, 15 and 16px coexisted on one
  phone screen - because the spacing scale names arithmetic steps and nothing
  named the role. A role token now does: --pi-reading-edge, 16px on desktop and
  10px on the phone, derived from the scale at each breakpoint, and the shared
  list row and the tools grid use it. The phone measures unchanged; the desktop
  lists sit at the same edge the settings panels already had. A contract test
  keeps the token published at both breakpoints and catches the next list that
  answers the question privately again.
- f6b41d3: Reads for the same path share one round trip while it is unsettled. Several
  surfaces ask for the same thing at the same moment — a session switch, the
  panel behind it, a reconnect — and each ask was its own request, which costs
  latency on exactly the interaction being watched. Writes are never shared: two
  sends that look identical are two messages, and what makes a repeat safe lives
  in the daemon's operation ledger, not in a client-side map. A caller that
  brought its own abort signal keeps its own request, so one caller's cancellation
  cannot settle another's read, and a shared entry is dropped the moment it
  settles — it is a shared flight, not a cache.
- 5fddd0e: A reconnect asks rather than resends. Messages whose answer the link lost stay
  open on their own row; when the socket comes back the browser hands the daemon
  the identities it is still holding and takes the answer, so a message that was
  accepted settles and one the daemon has no row for stays honestly unknown
  instead of being resent blind or being reported as gone. Identities the daemon
  did not answer for are absent from the reply, and the client keeps them open —
  "we have no row" and "it did not happen" are different facts, and only the
  second would justify telling the reader the message failed.
- 6f45aac: A remembered session whose folder is gone is deselected at the first
  listing, not opened into a red banner.

  Boot restore replays the last selection from stored state, and that stored
  shape carries no folder stamp - so a session whose working directory was
  deleted after the last visit sailed past the row gate and opened into the
  full daemon error as a banner. The first workspace listing is where the
  app learns the folder is gone; the selection now steps down to that fact
  with a notice, and the transcript-failed state stays only for the race
  where the folder disappears between listing and click.

- 925ae00: Round eight, lane C. A dialog that names no first control takes focus on its
  own shell, which wore the platform's blue ring beside the app's accent one;
  measured blue 1px before, accent 2px now. The model picker's catalogue rows
  state their own type and touch floor, so switching scope no longer resizes
  every row, and the add-project suggestions take their touch floor from the
  pointer rather than the viewport — the same accident its own footer comment
  records. Row-list activity dots share a centre line with the row menu, as the
  tile variant already did, and the quick switcher's state mark sits on its
  subtitle's line. Offsets join the spacing guard: a badge placed with `top: 6px`
  is spacing spelled as a position, and thirty-three such literals are now steps.
- 273f82b: Round eight, lanes A and B. Stacked chrome rows share one reading edge on a
  phone: the session name, the compact header and the conversation below them all
  started at a different distance from the screen edge (10, 8 and 6px), and now
  read from one `--pi-chrome-inset`. The context sheet keeps its title and close
  in place while its three lists scroll, and drops a heading rule that could not
  reach the headings it named. The quick switcher's close joins the two-step
  sizing its sibling dialogs use, the panel edge control reads the touch height
  instead of an unnamed 48px, and the compact row's corner language applies to the
  control that renders itself into it. Search hints and child markers step off
  `--pi-dim`, and the last two checkbox rows that positioned a 24px box with a
  stale top margin centre it like the rest.
- ed0cd40: The convergence lanes audited the previous round's fixes and caught two that
  were never landed. The self-update banner's coarse 44px floor is now really
  above the media block that raises it, and the pointer-query guard really
  checks the first rule of every media block - proven by turning the broken
  order red before turning it green.

  The phone header no longer mounts a second, visible machine list next to the
  panel's own; the state rail's unread row class no longer paints working rows
  purple over a blue dot, and the background state plus the machine unread dot
  joined the same purple vocabulary. Error reporting now always travels with
  its retirement mark and machine scope - a stale scope could let one machine's
  success erase another's complaint, and self-update failures could inherit a
  stranger's expiry. The interrupted-runs "status unknown" banner only
  announces onto a quiet screen and retracts itself when the read recovers.
  The quick switcher's row menu is fixed and viewport-constrained like every
  other row menu, and the session tree's disclosure and close buttons got
  their coarse touch floors.

- b3ae9c8: Round eleven, lane C. The context bar's title had a dead declaration, so the two
  stacked chrome rows on a phone started their text 4px apart; the transcript's
  "showing messages" line and two settings hints inherited sizes that are not on
  the type scale; three picker close controls and a plugin refresh button had no
  font at all and fell back to the browser's; the row menu's ellipsis drew a third
  larger in one list than the other; and workspace-panel buttons and file-tree
  rows sat below the control floor. The message info mark is drawn rather than
  typed, so it matches the icons beside it instead of taking whatever font
  resolved the character. The box-model guard also reads a floor and a padding
  declared for the same selector in two separate rules, which is how the
  add-project footer rendered 50px for a 32px token.
- 964ada3: Round eleven, lanes A and B. The activity dock's working colours were written
  for a class the renderer never emits, so a session that is working looked like
  one that had just started; the rule now names the state it styles. The message
  header shares the left edge of the body it titles, the empty screens keep the
  rhythm they declare instead of the browser's paragraph margins, and the two
  stacked chrome bars on a phone draw the same rule weight.

  In the dialogs: the add-project footer floors on a content box and rendered 50px
  for a 32px token, three picker search fields take one height instead of the
  browser's, and the quick switcher reserves its menu column only on rows that
  have a menu. Picking the theme you are already running keeps its selection
  border, the `main` chip is out of the two-line clamp that was discarding it, and
  the theme card's sentence has room to be read. Jump-to-bottom, the settings back
  verb and the pinned mark are drawn rather than typed.

- 5b63f49: Round 15 of the convergence review ran over the architecture wave and found
  nine true findings; all are fixed.

  The two that mattered most were lies the screen told. An idle session wore
  three bouncing working dots forever, because the persistent mark's own display
  rule beat the hidden attribute it was toggled with - the test asserted the
  attribute, the screen showed the mark. And every idle row in the machine,
  project and workspace lists carried an unread-class marker inside a hidden
  wrapper, which the state rail's :has() selector could still see, lighting the
  whole list's rail as if everything were unread. Idle now means idle in the
  computed style, and the unread class belongs to rows that are actually unread.

  The session tree dialog could freeze the page: the load call sat in the render
  path, and once the module had settled every render scheduled another render
  through a microtask, starving the macro task that paints. The load now fires
  when the dialog first appears, outside render.

  The rest: the fold button's dead padding override replaced with a real box,
  the tile path line's assumed line height pinned, the collapsed composer
  aligned to the conversation column instead of a private inset, the prefetch
  write keyed to the machine it asked rather than the one selected at merge
  time, a failed prefetch forgotten so the next intent retries, and a
  load-failure banner that retires itself when a retry succeeds.

- 0e40b77: Follow-ups from the round-15 verification lane. The load-failure banner now
  really retires itself when a retry succeeds: the first version of that fix put
  the retirement behind a branch that could never run, because a settled load
  and an absent entry were indistinguishable at the call site - the verification
  lane caught the dead branch behind a published claim. Also: the fold button's
  padding override now wins instead of sitting dead in front of the rule it was
  meant to beat, the module docstring says what the open path actually does,
  and the companion [hidden] rules are pinned by tests so the attribute-only
  blind spot cannot come back quietly.
- d6f5972: Round five, lane C. The context sheet let each contributed list shrink inside a
  surface that already scrolls, so a second machine rendered as an 8.9px sliver
  that reads as a rendering artefact rather than a row; the lists keep their
  height and the sheet does the scrolling. That sheet also printed "Machines"
  twice, in two sizes, because it drew a heading above a section that renders its
  own. The message meta control was dimmed to 1.37:1 at rest — the round-four
  readability fix had only reached the touch branch — and the chat drawer's body
  had no gutter, so a plugin's status dot sat against x=0 and its refresh button
  against the screen edge. The model picker's catalog rows, the quick switcher's
  row menu and the navigation panel's controls state their own type instead of
  the browser's, and the settings close control and the follow-the-system
  checkbox align with the rows they belong to.
- c7fa10d: Round five was almost entirely "the previous sweep did not reach here", so the
  sweeps are now guarded: font weights and the disabled-state opacity fail the
  suite as literals, the way radii, sizes, spacing, dots and token references
  already do. The action palette and auth dialog state their own type instead of
  the browser's, the auth dialog gets the coarse floor every sibling dialog has,
  settings checkboxes read `--pi-checkbox-size` rather than shipping 14, 16 and
  18px targets, and close controls in the quick switcher, auth dialog and context
  sheet follow the same two-step sizing as the rest of the family. The chat
  drawer's collapse control reads the panel-header control height its left-rail
  peer uses, message-card headers dock at the same offset as their siblings, the
  workspace view rows derive their height, the tile menu derives its inset, and
  the drawer no longer draws a second 1px rule under the first.
- 8e131a1: Round four. The activity dock's asking and error states named three tokens that
  do not exist, so a waiting dock lost its amber wash and an errored one its red;
  they use the palette's real ones. A desktop panel header refused to shrink, so
  an unnamed session — whose title falls back to its whole first message — pushed
  the settings and Actions buttons out of the panel; the title truncates now.
  Update and error banners meet the touch floor their column neighbours already
  had, the multi-select checkbox no longer overlaps the name it sits beside, and
  one count badge, one close glyph, one header icon size and one banner edge are
  used where three each had appeared. Focus-ring offsets, mono font stacks and
  checkbox sizes read tokens instead of literals.
- d1c2e9b: The phone settings detail header aligns its close control with the row a
  reader arrives on instead of floating between a two-line heading, and the quick
  switcher marks a main workspace with a tag rather than the prose "· main",
  which a two-line clamp cut off exactly when the name was long enough to need
  it.
- 6a5221a: Round fourteen, lanes A and B. The last typed marks in the app are drawn: the
  rename confirm and cancel actions, the code-block copy control, the workspace
  path copy, the goals refresh, the machine switcher's chevron and the git file
  twisties all take a real icon instead of whichever glyph a font supplied. The
  boot empty state gets a hairline dashed frame with breathing room rather than
  the browser's 3px default drawn tight against its button, the "starting
  session" row's frame is visible at all, the shared modal shell reads the named
  elevation instead of inventing a fourth, the status bar shares the chat gutter,
  and the compact header states one size for one verb. The 8505 stack script also
  stops reporting failure when it is serving a healthy stack.
- e67c05e: Round fourteen tail. The quick switcher's machine tabs draw the strip rule they
  were shaped to merge into — the `border-bottom: 0` tab idiom needs a baseline,
  and without one the tabs were three-sided boxes over nothing — and the pinned
  mark joins the icon scale. The extension dialog card drops an empty media block
  and a comment describing a rule that no longer exists. The audit and touch
  probes now separate "the stack is not up yet" from "the UI is broken": six
  bounded retries, then a named failure, verified by running them against a
  stopped stack.
- 3e45b97: Round nine, lane A. Control floors get a box model: `min-height` plus padding
  on a content box added the padding on top of the token, so the boot screen's
  only primary button declared 44px and drew 62. Eighteen rules are corrected and
  the box-model guard now reads this second shape as well as the first. The
  resident bar keeps its height while a session works, the context sheet's sticky
  header spans the sheet instead of letting lists slide through 8px gaps beside
  it and no longer names a token that was deleted, and the phone drawer's sticky
  header keeps the drawer's own tint. Lists spell "this section opens" with the
  same chevron the chrome uses rather than text arrows.
- 0acbe36: Round nine, lane B. Hover and the keyboard cursor stop painting the same fill
  in the model picker, the command picker and the auth dialog, so a click target
  and the row Enter would take are told apart the way the quick switcher already
  tells them apart. The Appearance and Machines settings panels use the frame's
  heading instead of their own, which puts their titles at the same height and in
  the same treatment as the other five. A rename row keeps the inset of the row it
  replaces, so text does not shift under the caret; the ask-user divider is
  centred in its gap and the custom answer lines up with the option copy above it;
  the extension dialog's controls are touch targets wherever the card is shown,
  and its input stretches with the card instead of guessing its own width. Two
  state lines that were sized by the browser now read from the type scale.
- d167533: Round nine, lane C. A `(pointer: coarse)` floor written before a base rule with
  the same selector loses to it — a media query carries no extra specificity — so
  row menu items and the rename controls shipped mouse sizes on a phone (36px
  measured against a declared 44). Those three rules are reordered and a guard now
  fails when a raised selector is redeclared afterwards. The conversation meter's
  cursor keeps the halo a second shadow declaration had been erasing, settings
  fields land on the control scale instead of on whatever their padding produced,
  the theme preview draws the height it declares with its dots centred, and the
  machine list states its status as the mark-and-word the switcher uses, with
  offline no longer painted like online. Focus goes back to the app's ring in the
  two settings panels that had replaced it with a 1px shadow.
- 1c2013f: The banner retirement model's seams closed.

  The session tree dialog's stylesheet was structurally broken - an unclosed
  media block silenced every rule after it on desktop. The quick switcher's
  row menu now actually receives its computed fixed placement (the previous
  round shipped it as a literal attribute), including on long-press. The last
  bare error producers go through the reporting seam, and every clear resets
  the retirement mark and machine scope together, so no banner can inherit a
  stranger's lifetime. A gateway 502 whose body is a transport claim heals
  again instead of sitting as raw ECONNREFUSED; a timeout names the machine it
  failed against; any server response - not only a 200 - counts as proof the
  link is up. The reader's dismissal can no longer be outvoted by the banner's
  minimum-visibility window, and the interrupted-runs banner retracts on
  recovery by flag rather than by matching its own wording.

- bb9f865: Round seven. Dialog and picker close controls are border-box, so the glyph is
  centred in the box the token sizes rather than in an inner box the border pushed
  off-centre. The chat drawer header keeps its padding inside the control it holds
  (52px before, matching the 45px the rail and resident bar share), the resident
  bar draws the same rule weight as the header beside it, and its toggle icon is
  16px like every other header icon. The orphan marker carries information at a
  readable strength instead of `--pi-dim` at 0.65 opacity (~2.3:1), the
  bulk-selection toolbar meets the mouse control height its neighbours have, and
  the settings list, the add-project suggestions and the quick switcher's rename
  actions state their own type and height rather than the browser's.
- 646a0d5: Round 17 of the convergence review: the mechanical findings fixed.

  The self-update banner's coarse 44px floor was dead - its base rule sat after
  the media block meant to raise it - and the pointer-query guard that should
  have caught it never checked the first rule of any media block. Both fixed;
  the guard's blind spot was the reason the dead floor reached CI.

  The reconnect banner no longer pastes itself into itself once per retry: its
  detail is what the health read reported, never the banner's own previous
  text. The error producers in the machine and session controllers now travel
  with their retired-by mark, so a banner's lifetime is decided by the error
  that set it rather than by whatever was cleared before it. Stale docstrings
  and a dangling triage pointer repaired.

  The banner retirement model, the rail's colour vocabulary, and three smaller
  product questions are the owner's; they are recorded with evidence in the
  round-17 triage page.

- a0c27fc: Round six, lane A. The phone panel header measured 53px where the desktop rail
  and the resident bar measure 45; it reads the same panel-header height they do.
  Informational text moves off `--pi-dim` (4.12:1 on the page) onto `--pi-muted`
  (6.15:1): the status readout, the "showing messages X–Y of Z" boundary, the
  delivery mark and the session search placeholder are things a reader needs, not
  decoration. The load-earlier control and the empty-transcript button meet the
  control heights their neighbours already have, the chat drawer's header shares
  its body's gutter so the tab strip lines up with the cards below it, and the
  message meta control is 24px square like the actions beside it.
- cf36579: Round six, lane B. The quick switcher's interrupted ring drew at 12px because
  it added a 2px border to an 8px content box, which also pulled its centre 2px
  away from the corner every other state mark shares; it is border-box like the
  house rings. The ask-user card's header starts on the same column as the
  question, options and buttons beneath it instead of 6px to their left, and its
  custom-answer block hangs from a derived indent rather than a 32px literal that
  assumed a browser-sized radio. Native tick boxes in the ask-user card and the
  model picker's catalog take the checkbox token instead of rendering at the user
  agent's 13px, and the machine row menu is a published control size on a mouse
  rather than 26px.
- 14b42f7: Round six, lane C. The tile activity dot was derived with a hard-coded 5px
  radius from when the dot was 10px, so it sat 1px above the menu button it is
  supposed to share a centre line with; it derives from the dot token now
  (measured 1px, now 0). The message info control gets the same touch reach its
  siblings have instead of standing as a 24px target beside 44px ones, and the
  error banner's dismiss is a square control rather than a ~19px strip. The
  follow-the-system checkbox loses the 2px margin left behind by an alignment
  change, the add-project dialog's footer buttons use the app font like every
  sibling dialog, the child-row indent reads the gutter formula, and a block of
  list rules that had been copied into the composer — where nothing matches them
  — is gone.
- 0e40b77: Round 16 of the convergence review: twelve true findings, ten fixed.

  The state rail - the one place the design spends colour on identity - never
  painted: its colour rules were written against a borderless element, its
  :has() specificity silently outranked every row-state rule, and the session
  list's state vocabulary was never named to it. The rail now colours the row,
  holds class specificity so selected and archived win over work states, and
  speaks both vocabularies.

  Also: bulk-selected rows finally look selected (their one style was written
  against the same borderless element); a failure banner can no longer be erased
  by an unrelated successful request, because the retired-by half travels with
  the text again; a settings route restored from the URL actually loads its
  panel; the workspace menu's copy button meets the coarse floor; the machines
  list retires its search query when hidden like its sibling lists; and the
  box-model guard's second shape - which had been silently passing because it
  pushed nothing - now reports, and caught two real offenders on its first
  talkative run.

- 24fe403: Round ten, lane A. One disclosure verb, one glyph: the machine, project,
  workspace, file, git and session-tree lists all borrow the shell's chevron
  through the plugin host instead of spelling "this section opens" with a text
  arrow, and the chevron sits on the text baseline. The self-update banner can
  draw its working mark again — the three dots had no size rule in that shadow
  root at all. The rail header reads the shared chrome inset like every other
  chrome row, the phone drawer's sticky header paints the drawer's own tint
  rather than a near-match, and a bulk-selected row uses the one selection
  channel instead of stacking a second 3px edge on it.
- 2e5beb4: Round ten, lane B. List rows read one `--pi-row-min-height` instead of drifting
  to 52, 56, 58 and 60px for the same shape, and dialog close controls are one
  size rather than two families of five. A machine that is offline reads the same
  way in all three surfaces that show it — mark and word, with offline distinct
  from online — instead of grey in one place, red in another and colour-only text
  in a third. The quick switcher's state mark actually sits on the centre line its
  comment claims, the row-list comment now describes the geometry it really has,
  the extension dialog's answer input takes the touch floor its buttons have, and
  a settings textarea derives its height from the control scale.
- 843e103: Round ten, lane C. Secondary copy on a selected row steps up to the secondary
  text colour: the selection tint is lighter than the surface the muted colour was
  toned against, and it measured 4.42:1 there — 7.27:1 now, without touching a
  theme's palette, which is the owner's to change. Marks are drawn rather than
  typed in the last places that typed them: the dictation control gets the icon
  its plugin already exported, prompt history and bulk selection get real icons
  instead of 8px text glyphs, and the settings drill-in reads the shared chevron.
  The compact header's Actions pill no longer lets its label overflow the border
  when a scope name is long, row overflow menus share one ground and one corner,
  the context sheet's title outranks an inner list's sticky search, and the
  extension dialog is one card colour instead of two.
- 84038d6: Round thirteen, lane C. The dialog hint fix from the previous commit was a
  no-op — the rule already ended in `white-space: nowrap`, which wins — so the
  sentence that states a consequence is only now allowed to wrap. Add-machine
  fields rendered at 12px in the UI face rather than the 16px monospace they
  declare, because a bare `input` selector loses to the host stylesheet appended
  after it. Tool cards and delivery receipts draw their marks instead of typing
  them, so the double tick is a drawn glyph rather than two characters squeezed
  with negative letter-spacing. The composer's trigger hint and collapsed draft
  step off `--pi-dim`, the two row overflow menus paint alike, dead status-bar
  rules are gone, and the chat gutter's base value reads from the spacing scale.
- 62c3345: Round thirteen, lanes A and B. The activity dock's state mark is drawn at full
  strength: an opacity layer left idle, asking and error between 2.18:1 and
  2.42:1 — under the 3:1 floor for a graphic — while working and background were
  exempt, so the two states that most need attention were the faintest. List rows
  read the row-height token that was written for them, instead of only machines
  and tiles reading it and neighbouring lists sitting 9px shorter in the same
  sheet. The extension dialog's buttons are the height they declare rather than
  16px taller, and its two no-op copies of that floor are gone. A dialog hint
  keeps its sentence instead of losing the consequence to an ellipsis inherited
  from list chrome, the cleanup dialog's day field rises with the buttons beside
  it, the rail's two header icon buttons are the same width, and the phone
  gutters read from the spacing scale.
- 4569152: The restore ladders read their own signal, and machine-specific failures
  retire with their machine.

  Round 29 removed the load-start banner clear, which silently broke the
  deep-link restore ladders: they read a leftover banner from any machine as
  "the listing still fails", burned their retries, and announced "X is still
  unavailable." over a machine that answered every probe. The ladders now
  probe the load's own status, the local ladder's wording guard covers every
  attempt, and a reader-retired failure keeps the machine it belongs to - so
  deleting that machine retires the claim, as the model always said. The
  interrupted-run marker set is stored per machine (adopting one machine's
  read no longer evicts another's), the terminal soft keys and the machine
  dialog keep their declared type and height against the adopted host sheet,
  and the tree navigator's coarse disclosure track reserves what it draws.

- c16a09d: The self-update strip can be dismissed by the world again, and machine
  failures keep their name through composition.

  Tapping "Update now" set an applying strip that nothing ever cleared - if
  the restart landed on the same version, a blinking strip occupied the top
  of the screen forever, the one banner in the app without an exit. The
  socket reconnecting to the same page is now its end, and that reconnect
  also re-runs the client-freshness probe - the highest-probability path to
  a stale bundle was the one path that never checked, because the reader
  never left the tab. Hand-composed failure notices (bulk archive, bulk
  delete, failed session start, workspace removal) keep the machine stamp
  round 30 gave transport failures, so deleting the machine retires them,
  and a late session-start answer can no longer drag machine A's state into
  machine B's view.

- 86173ac: The last round-three drift: the resident bar's session name truncates with an
  ellipsis instead of being cut mid-glyph, the idle activity dock is quiet
  through colour rather than a 0.75 opacity layer that put its label at 3.96:1,
  the clear-queue pill meets the mouse control height, the settings and cleanup
  dialogs close with the same control, and weights and elevations read the
  `--pi-weight-*` and `--pi-elevation-*` scales — including the emphatic 650 step
  those surfaces had been spelling by hand.
- 64045ac: Round-three lane C fixes. A failed command receipt referenced three tokens that
  do not exist, so it lost the danger colour _and_ the fill its pending sibling
  has; the add-project dialog's hints were clamped to one nowrap line by the host
  sheet, which pushed the project-trust link past the dialog edge where it was
  clipped away entirely; and the settings back control kept the button surface as
  a white block above the heading. Picker close controls are sized on both
  pointer types instead of inheriting the user agent's 24x25, option descriptions
  read the type scale, the theme preview dot joins the dot scale, the tile
  activity dot sits in the slot reserved for it, the multi-select checkbox is
  concentric with the toggle on touch as well, and the global error banner's
  dismiss meets the control height. Control sizes hidden inside custom properties
  are now caught by the same guard as the controls themselves.
- 2fc98ec: Round twelve. The transcript and the status bar draw their marks from one
  module instead of typing ⧉ ↻ ↩ ✓ ✖ ▶ ↑ ↓, so a message header no longer carries
  two graphic languages at once and each mark is the size it was given rather
  than the size a font chose. The bulk-selection tick, which round eleven drew but
  never sized, is 16px again instead of filling its whole control. Status words in
  the two transcript cards carry their hue on a mark and their text in the body
  colour — success, warning and accent all measure under 4.5:1 at 11px on the
  raised card, and a palette is the owner's to change. The context sheet's sticky
  header sits on the sheet's own ground, the cleanup dialog's coarse floor is no
  longer shadowed by a more specific rule, the add-machine dialog's buttons use
  the app font, single-line dialog fields converge on one height, and the rename
  field is 16px so iOS stops zooming when it takes focus.
- 6c32b43: The error scope model's two ends are wired together.

  A web-owned success no longer vouches for any machine's link: the
  "daemon unavailable" banner survives harmless requests like theme switches,
  and a remote machine's timeout claim is retired only by that machine's own
  answers. The controller seam carries the machine scope it computes instead of
  stamping over it, retirement follows the evidence in an error's message
  rather than its exception class, and the last bare error writes - including
  a queued-send warning that could self-destruct before the reader obeyed it -
  go through the seam. The quick switcher's row menu really receives its fixed
  placement this time, re-proven against the quick switcher itself; the unread
  ring's rail entry and a sending entry align the rail table with the dots it
  follows; the status flag wire contract is exported from the plugin API so
  renaming a flag breaks the build instead of blanking every work mark; and the
  interrupted-runs unknown banner announces per machine and retracts by flag.

- 2851f3f: Late failures stay where they belong, and two waves of touch floors
  actually fire.

  Five session-action catches (prompt, shell, command, both archive paths)
  painted a late failure's banner onto whatever machine or workspace the
  reader had since switched to - a 30-second timeout or a gateway 4xx
  arriving after a switch replayed machine A's complaint over machine B, the
  exact replay the banner design sentence forbids. They now carry the same
  selection guard their transcript writes always had. Two stylesheet
  repairs: the relays panel's coarse 44px floors from round 25 never fired -
  their insertion swallowed a closing brace and nested the media block
  inside the active-tab rule, matching no element - and the updates panel's
  floors from round 27 lost the specificity tie against the adopted host
  sheet, so both now stand alone and out-rank. Also: the interrupted-runs
  retraction consumes the read plan's own decision, a successful upload
  vouches for the machine it touched, and the box-model guard's border
  exemption actually exempts.

- 0ae86be: Scope switches keep reader-retired failures visible, and machine banners
  carry the machine's name.

  Leaving a workspace or machine no longer silently eats the banner recording
  a failure the reader acted on - the claim survives the switch and is still
  there on return, which is the notification. Gateway health and runtime
  failures now compose the machine's name - "lab-mac is unavailable;
  reconnecting… connect ECONNREFUSED…" - the same wording the deep-link path
  already writes, instead of an anonymous "Reconnecting to the machine…" that
  erased the one fact the reader could not see anywhere else.

- 3ec25d8: The recovery the banner promised can now deliver, and the plugin panels get
  the floors the shell always gave.

  The "interrupted-run status is unknown" banner told the reader to reconnect
  to resolve it, but the empty-record guard ran before the retraction - and
  after the boot read, emptiness is the only answer a recovery can bring, so
  the promise was undeliverable by construction. Any successful read now
  clears the unknown state. The unread ring stops wearing the running colour
  (a machine row that is unread and working used to be indistinguishable from
  one that is just working), the terminals refresh checks the machine the
  reader is on before painting a late failure, the plugin-backend failures
  keep their machine scope, and the workspace-tasks and relays panels take
  the 44px touch floor, the disabled-opacity token and the box-sizing their
  siblings always had.

  <!-- ERRATUM (round 28): the relays floors shipped nested inside .document-tab.active and matched no element; restored in 0ae86be1's successor. -->

- a8cc045: The expiry schedule is a claim, and the boot read happens once.

  Two machines down in a row produce identical banner text; the expiry timer
  that was armed for the first machine's claim deleted the second machine's
  banner that never answered once, because both the re-arm gate and the
  timer's own guard compared wording only. The schedule now carries the
  machine it was armed for. A machine switch re-enters the boot read path,
  which re-read the already-spent interrupted-runs record with boot semantics
  and erased markers the reader was on their way to act on; the boot read is
  now once per page. The expiry timer resets the schedule marker it fires on,
  the settings nav button and two touch floors draw at their declared
  geometry, the dead deadline branch and the dead ReportedError helper are
  gone, and the unknown banner promises only what a reconnect can deliver.

- c4b2332: A load start is not a retirement event, and the failed-listing ladder
  stops promising reconnects it never performs.

  Machine switches and browser resume both pass through the projects load,
  whose first act silently cleared any reader-retired failure banner -
  exactly the eating the round-28 owner decision forbade - so the clear is
  gone and a load beginning no longer counts as a retirement event. The
  boot ladder for a local deep link no longer borrows the machine wording
  ("reconnecting…" from a machine that was never probed) and no longer dies
  at its first retry: it retries the projects listing itself, which is the
  whole recovery, and its still-current guard accepts the local machine.
  Also: the coarse session row reserves the gutter its toggle actually
  draws, the hidden-attribute guard now sees the machine list and property
  bindings, and the interrupted-runs retraction is scoped to the machine
  whose read raised it.

- 535fb94: The gateway's own failure labels join the retirement model.

  A 502 from the machine proxy used to land as a permanent red alert reading
  the raw internal label, with the evidence and the machine id dropped on the
  floor: the banner stayed until dismissed even after the machine came back.
  It now carries the detail and the machine it failed for, heals on that
  machine's own answers, and reads "Reconnecting to the machine…". Background
  health failures are sequenced so a late failure cannot paint machine B's
  complaint onto machine A. The 1.5s minimum-visibility window works again for
  poll-clears (the reader's own dismissal remains decisive), page-level claims
  are retired by any response as every comment already promised, and composed
  messages keep the machine's name where the wording table used to erase it.
  The plugin API's status flags come from their one defining module through a
  runtime export, the tile's activity dot no longer sits inside the text
  column, and the last bare error clears go through the seam.

- a5d3f39: A link failure keeps the browser's own words, and onopen stops retiring
  claims it cannot prove.

  The plugin-backend wrapper prefixed "Plugin backend request unavailable:"
  onto the browser's "Failed to fetch", which the anchored transport rules
  match whole-message - so a dropped connection became a permanent red banner
  that survived every poll on every machine. The wrapper now throws the raw
  text, keeping the failure's transport lifetime and machine scope, and the
  two direct fetch legs stamp the machine they were talking to so the
  commonest link failure is no longer page-scoped. The realtime socket's
  onopen no longer retires claims: the proxies accept the upgrade before
  bridging upstream, so onopen proved the web process alive while the daemon
  was down, retracting the banner half a second after raising it. Also: the
  dead live-link parameter is gone, a third-party manifest no longer vouches
  for PI WEB's link, the hold window and expiry timer reset the whole
  schedule marker pair, and the updates panel, the workspace trust row and
  ProjectList's retry button take the 44px coarse floor.

- 0022010: The interrupted-runs retraction is now actually reachable, and the plugin
  layer joins the guards and the rail.

  Round-25's fix moved a flag write above the emptiness check and left the
  banner retraction behind the same early return - the promise shipped, the
  behaviour did not. The read's outcome is now one tested plan module: a
  failed read announces unknown on a quiet screen, a successful read always
  resolves the unknown banner (after the boot read, emptiness is the only
  answer a recovery can bring), and on-screen markers are erased only when
  the record truly says so. The plugin-backend leg vouches for the machine it
  holds instead of asking a URL that cannot answer, the reachability report
  accepts an explicit scope, offline and error machine rows wear the danger
  rail their dot always had, hoverGuard walks the plugin tree (two live bare
  :hover offences in the git panel are wrapped), a machine or workspace switch
  no longer replays the previous context's banner for 1.5s, and the coarse
  checkbox centring formula names the slot it actually centres in.

- a35c5b7: The fourth copy of the late-failure guard, and the spent record that read as
  a retraction.

  A background runtime refresh whose failure arrived after the reader switched
  machines painted the new machine's screen - round-22 delivered the selection
  guard for the health refresh but left its runtime twin unguarded; the guard
  is now shared, with an opt-out for the settings path whose failure is the
  answer to an explicit ask. Deleting a machine retires the claim about it: a
  scope with no future replies can never be disproved. The interrupted-runs
  record is read-and-clear, so a later empty read is no longer adopted as "the
  runs have since continued" - only the boot read adopts emptiness, and the
  live session state arbitrates continuance. The reader's dismissal cancels
  the expiry timer, the last three width:100%-with-padding overflows draw
  border-box, the rail table stops writing two colours for the running state,
  the unread halo is one purple motif, and the fork/terminal/manifest/backend
  fetch legs both report reachability and keep their machine scope on failure.

- fb975a0: The machine scope a producer chose survives classification, and expiry stops
  contradicting what messages render as.

  A gateway 502 that names the machine it failed for was stamped page-scoped by
  branch order: any other machine's success erased the banner, and the rewrites
  deleted the machine's name from the text. The scope now follows the evidence
  the error carries - the body's machineId, else the machine the URL speaks
  about - and a message the wording layer declines to shorten (a composed
  "X is unavailable; reconnecting… <detail>", the retry ladder's terminal
  sentence) stays until its machine's answers or the reader retire it, instead
  of being deleted six seconds in while styled as permanent. A late background
  health failure can no longer paint machine A's complaint onto machine B, the
  hold window re-arms an identical returning failure, and a sessiond restart's
  banner survives other machines' polls. Also: three width:100%-with-padding
  overflows are border-box, the spacing guard sees logical properties, the
  session list clears its filter when hidden like the plugin lists, and the
  dead machineStatuses property and 26 orphaned CSS rules are gone.

- 9b08fa0: Round-two polish fixes. In multi-select the inert subtree toggle covered the
  row's checkbox — on a coarse pointer it covered it entirely — so a tap aimed at
  the checkbox hit a control that does nothing; inert now means inert. The
  cleanup entry meets the mouse control height its neighbours already had, the
  cleanup dialog and the ask-user card raise their controls by pointer type
  rather than container width, and the add-project and add-machine confirms use
  the app's accent fill (7.5:1) instead of a border token pressed into service as
  a fill (4.1:1). The unread count in a section heading is a badge like every
  other count, both image lightboxes close at the same size, and the "+" glyph is
  the same size in every add control.
- 14e9d13: More round-two polish. A session row's state mark had no position of its own,
  so an 8px dot took a whole line under the subtitle and added 18px to every row
  carrying one. Appearance cards clamp their description to two lines, so the
  grid keeps one card height instead of three, and the "follow the system"
  checkbox stays square on a phone instead of being squeezed to 15.8x24 by the
  text beside it. Picker rows state their own type, which also retires the 1px
  taller row the ✓ marker used to create, the quick switcher's group headings
  align with the cards they label, and the thinking picker's last level carries a
  description like every other level instead of collapsing a row.
- c9ab1c6: The token-layer audit's five fixes: visible boundaries, one distribution,
  one radius language.

  The lane measured the flat theme's hairline at 1.35:1 against the surface -
  below perceptibility, which is why buttons read as borderless - so the
  border lifts one visible step. The phone heading's two distribution
  mechanisms (space-between plus an auto margin) produced one uneven void
  after the title; the auto margin is gone and the shared space-between
  distributes evenly. The fold button joins the header's own radius
  mechanism instead of hardcoding a full circle tangent to the screen top.
  The control-shaped pills (activity dock, history load, queued strip,
  quick-switcher chips, create tile) join the square language - badges keep
  the pill as the written convention - and the quick switcher's create tile
  centers its content like the empty states it sits among.

- b26a4a7: The session row's leading gutter is one formula instead of five literals: the
  slot starts where `--pi-row-gutter-start` says, is `--pi-row-gutter-size` wide,
  and the row text clears it by one breathing step. Spelled out by hand, that
  step was 8px under a mouse and 2px under a finger, and the depth indent used a
  raw 16px beside neighbours reading the spacing scale.
- a9c8689: A freshly started subagent run says Running instead of "No report yet" - the pill read as a problem when the run simply had not written anything yet. The tooltip still tells the two live states apart.
- 3361ef8: Introduce the semantic surface ladder (canvas, panel, card, raised) with a state vocabulary and a composed elevation scale, re-base message cards, the ask card, and popover menus onto it, and ship the matching ladder stops in the themes pack so every theme renders coherent hierarchy. New tokens are optional for theme authors: packs written before the ladder keep working through derived fallbacks.
- 2345fe3: Server plugins can now declare routes and receive host ports. The activation
  contract gains `routes` (core-shaped paths the host mounts under both `/api`
  and `/api/machines/local`, with streaming answers expressible as async
  iterables) and an optional `ports` object (workspace-catalog and per-project
  config lookups today). A route handler's signal is request cancellation and
  is never bounded by the lifecycle timeout; a route whose path is named by
  the federated route table inherits that entry's transport bounds. An
  activation carrying unknown fields is warned about instead of silently
  dropped, so an older host running a newer plugin says so out loud.
- e12be01: The session drawer's built-in Activity and Notifications pages are removed
  rather than converted. The drawer now renders exactly what plugins contribute:
  with no contributed section it disappears entirely, and a background activity
  dock is a silent pill instead of a drawer control. The notifications data layer
  (socket inbox frames, inbox controller and state) went with the page; session
  notifications are still filed server-side - warnings, dialog outcomes, command
  receipts and runtime notices - and stay invisible until a plugin page returns
  for them. Subagent run and background-task conversation viewers retired with the
  activity panel; the dock pill still names live background work.
- df8c1aa: Session listing refreshes that changed nothing cost a verdict, not a payload.

  The workspace session list re-fetched its whole payload on every focus,
  resume and socket event even when nothing had changed. The listing now
  carries a stateless revision (a hash recomputed from the fresh payload):
  the refresh echoes the revision it stored, and an unchanged backend
  answers `{ unchanged: true }` so the rows already on screen are kept
  without a byte of listing payload or a state churn.

- 4f5a393: Daemon plugins can read session transcripts through a host port.

  `ServerPluginHostPorts.sessionTranscripts` lets a plugin running in the
  session daemon list a workspace's sessions and page one session's
  transcript, in the same bounded browser projection the transcript UI gets.
  There is no write path, so the daemon stays the only producer of session
  files; the port refuses reads with a named error while the session service
  is still starting rather than answering an empty list. Web-process plugins
  see no port. This is the seam full-text search and export plugins build on.

- d25f7b4: Sessions whose folder is gone no longer open into a red banner.

  Opening a session whose stored working directory had been deleted navigated
  first and failed after: a red banner over a dead transcript, the one shape
  the owner rejected. The daemon now stats each listed session's folder - the
  machine that owns the directory answers for it - and stamps the row, so the
  list renders "folder gone" where the unread badge would sit, the row cannot
  open, and the quick switcher stops offering it. Deep links and keyboard
  paths that route through selectSession get the fact as a notice instead of
  a navigation into failure; the transcript-failed state remains for the race
  where the folder disappears between listing and click.

- babad47: The settings gear in both navigation panel headers is drawn as a stroke SVG
  icon instead of a raw ⚙ text glyph. The glyph rode font baselines and sat
  8.8px off the button's center in the phone header; the icon centers exactly
  in both the desktop header control and the 44px phone touch target.
- cf5f0ce: Settings panels join the control scale. Sixteen panel files had grown their own
  form styles with no control height and no coarse-pointer floor between them, so
  one General screen shipped a 40px input above a 42px select above a 35px save
  button — the control a finger has to hit, 9px shorter than the close beside it.
  A shared `settingsControlStyles` sheet gives every panel the scale and the
  touch floor, and a panel writes only what makes it different. The add-project
  dialog sizes its checkbox, path field and footer buttons on a mouse as well as
  on touch, row overflow menus and the model picker's scope control take the
  comfort height their siblings use, and the context sheet keeps the "Machines"
  and "Workspaces" headings the phone panel drops — that panel has a row above
  naming the step, and the sheet does not.
- 73845da: Settings on the phone now drill down instead of swiping through a tab strip

  Research into mobile settings patterns (Chrome's stack drill-down guidance,
  NN/G on tabs) pointed at the iOS Settings model: the phone opens on a section
  list - rows with titles and descriptions, no horizontal strip to swipe - and
  picking a row pushes a full-screen page with a "‹ Settings" back control. The
  phone's own back gesture walks the same chain because every step lives in the
  browser history: `?settings` is the list, `?settings=<section>` a page, and
  back from the list closes settings. Desktop keeps the sidebar layout and can
  still deep-link straight into a section.

- fe4c113: The phone's context sheet renders the machines group from the plugin's contributed section through the same host-fed snapshot the desktop slot uses; picking a row closes the sheet and selects through the host. The group still hides itself below two machines <!-- ERRATUM (round 31): relaxed to one machine in dd95229c - a single-machine user could not find devices at all; the panel doc comment carries the reason. -->, and with no contribution it renders nothing rather than a core fallback. The `createMachine` contract action lands as optional, so hosts without machine creation keep working unchanged.
- e19a84b: Restore the PWA refresh control to the mobile panel header (it was lost with the old context bar), pin the workspace tool views to a single entrance by hiding the panel's own tab strip on phones, raise the desktop panel header controls to the 44px touch floor, and retire the dead quick-switch wiring and breadcrumb helper.
- baa7545: Publish the short-viewport breakpoint to plugins: `ui.breakpoints` now carries
  `shortViewport` (max-height 620px) alongside the width and pointer axes, so a
  contributed surface can respond to the keyboard-up, landscape-phone case the
  width classes cannot see.
- d5f527c: Slash commands read like messages.

  A typed or button-issued command now shows as a user bubble carrying the
  command text, its result beneath it, and the same delivery mark a sent
  message wears: Queued while the daemon holds it for after the current
  reply, Running while it executes, Read once it ran, Not sent when it
  refused or the reader closed its question unanswered. The daemon now says
  when a result is deferred, so a forwarded command or a parked reload is
  never marked Read before it runs, and the mark settles once the session
  goes idle. The warning-coloured receipt strip and its dismiss button are
  gone, and the result is no longer injected into the transcript a second
  time. This mirrors pi: a built-in command is not a message and writes no
  transcript entry, so the model never sees it; a runtime command is
  forwarded to the agent and streams back as its own message.

- fda40e9: The pro palette moves to a space-gray ladder, and the chat header stops
  scattering its buttons.

  The research is the Linear/GitHub-dim school: depth by lightness steps on a
  near-black canvas, hairline borders, no shadow theatre. The base drops to
  #0b0d10 with a quieter four-step surface ladder, borders come down to
  hairline contrast, and the text ramp cools to match. On touch, the message
  header's copy/info actions are now always visible - a hidden-until-focus
  cluster on a surface that re-renders every streamed chunk is the flicker
  the owner reported - and the 24px coarse gap that scattered the buttons
  into a cheap-looking row tightens to the control rhythm.

- 19bcd23: Spacing follows the published scale: 582 declarations named their gaps in
  pixels, including steps the scale does not have (3, 5, 7, 9, 14px), which is
  how sibling rows ended up breathing differently for no stated reason. The
  transcript's sticky headers now derive their offset from the same step as the
  padding they hang off instead of repeating -26px in three places. A contract
  test fails the suite on the next rhythm-sized literal; values that mix spacing
  with layout maths or device insets, and reserves wider than the scale's top
  step, carry recorded exemptions.
- f2e4e0e: State dots follow one scale. The same "this is working" motif shipped at 4, 5,
  6, 7 and 8px with 2px and 3px gaps, so one screen could bounce a 6px triplet in
  the context bar above a 4px triplet in the activity dock beside a 7px mark in
  the status bar. `--pi-dot-xs|sm|md` names the three sizes, every mark reads
  them, and a contract test fails the suite on a sixth.
- 1c0d663: Review fixes for the surface-ladder wave: regenerate the committed plugin-API declaration baseline for the LegacyThemeToken/SemanticSurfaceToken split, put the message card's sticky header, the extension dialog, and the jump-to-bottom control on the same ladder steps as their siblings, move pressed states onto the shared surface-active token, bring the machine switcher's popover geometry onto the radius and spacing scales, drop the remaining all-caps labels from the ask card and tool-execution cards, word the failed-projects empty state honestly, pin the ladder in the design-token contract test, and guard the theme-token list against silent drift.
- ed5c4db: The task panels join the fold, and adoption replacement is real.

  workspace-tasks moves Refresh and Open Terminal into the tool header'
  fold like every other bundled tool. The files stale summary clears when
  the refetch lands (and on workspace switches) instead of claiming stale
  over a fresh tree; the relays summary follows the scan and the open
  relay, and the picker row disappears when a workspace has none. Adopting
  the shared sheets now replaces a previous adoption instead of stacking
  copies, the machines wrapper drops its private copy of the mechanism,
  and the adoption seam has a regression test at the host.

- cfdc4df: The transcript reads like the log it is: role and group headers render as lowercase mono instead of all-caps, drawer tabs lose their caps treatment, the status bar labels its readouts in the log voice (sent and received tokens, context share of the window), an over-long extension dialog title is partitioned between heading and body instead of shown twice, and an empty chat surface offers the action that unblocks it - add a project or start a session - instead of a lone sentence.
- 15062f0: The terminal panel is now a bundled plugin. Its behaviour is unchanged; the pty capability stays in the core daemon and the panel reaches it through the published plugin API.
- e1c9d56: The theme pack no longer ships inside PI WEB: it lives in its own repository and installs as the `@gang-of-beads/pi-web-themes` package (npm or git), which also ends the id conflict between a bundled copy and an installed one. The appearance panel's contract is unchanged - any plugin may contribute themes - and a checkout that wants the packs installs the package.
- e52dd05: The theme pack ships as a bundled plugin rather than app code. The themes and their light/dark pairs are unchanged.
- 7f08d5c: Project and workspace tiles are one shape. A long name or a long path made its
  tile taller than the one beside it — measured 82px against 95px in the same row
  — and a path that did not fit was cut mid-word with up to 131px of text simply
  gone. Titles clamp to two lines and paths to two, so every tile in a grid is the
  same height (measured 85px) and an overlong path ends in an ellipsis instead of
  a severed word.
- 2a1a4bc: A request deadline is now an honest, self-withdrawing notice. When a request
  crosses its 30s deadline, the banner said "The server did not answer within
  30s." and then stayed forever - a plain Error landed on the reader lifetime,
  and the self-healing word list had no rule for it. Measured live: a remote
  machine answered /status at 30.007s against the browser's 30.000s deadline,
  and the banner outlived a session that went on replying. A timeout notice
  now retires on the next successful exchange and expires like the other
  self-healing complaints.
- 509bfcf: A reference to a token nothing defines now fails the suite. Three of them had
  shipped — a failed command receipt, the activity dock's waiting and error
  states, and a rename dialog field — each silently dropping the property it was
  written for while every other guard passed. References that carry a fallback
  stay legal, because a fallback is the contract an optional token needs.

  Round-four fixes: the quick switcher routes its row mark through the same
  arbiter the session list uses, so an unread finished session shows one mark
  instead of a blue dot painted over a purple one; its rows and footer state
  their own type instead of dropping to the browser's Arial; dialog close
  controls are one size on a mouse; the message meta control and the disabled
  row's remedy line are readable instead of dimmed to 2.55:1 and 2.14:1; the user
  role label reads at full contrast on its own fill; theme cards clamp both
  variable lines; and "disabled" is one opacity token rather than .5/.52/.55.

- e381f1c: The remaining bundled tools fold under the host header.

  Files, Relays, Updates and Info each stacked a titled bar of their own
  under the tool header - the exact stacking the git fold retired. Files'
  Upload and Refresh move into the fold (stale rides the summary); Relays'
  toolbar becomes a plain picker row with Refresh in the fold and the open
  relay named beside the title; Updates shows its message count as the
  summary with no bar; Info simply loses its bar. The files stale flag is
  shared module state so the host header can read it, and the panel asks
  the host to re-render when it flips.

- c20983f: Tool pages fold their controls under one host header.

  Every workspace tool page now opens with a single header - the tool name,
  its summary (the git branch), and a fold that holds the tool's controls,
  remembered per tool and collapsed by default - instead of stacking a bar
  of its own under the app's. The git panel moves its mode, view, refresh
  and worktree controls behind that fold, and the phone title names the tool
  page on screen instead of "Sessions".

- b5cdbf4: Tool-result screenshots travel as references, not inline bytes.

  A transcript page whose tool results carried screenshots still shipped every
  image as inline base64 - a 200 KiB screenshot was 200 KiB of page, six of
  them 1.2 MB - and the browser's per-session history cache skipped exactly
  those sessions, so screenshot-heavy transcripts were the slowest to reopen.
  Image blocks above 8 KiB now travel as a `{toolCallId, index}` reference and
  the browser fetches the bytes through a per-image route when the image
  scrolls into view; small images stay inline. The session file is untouched.

- 5857014: Review fixes for the touch-density wave: the attachment chip grows with its
  44px remove badge so the zoom target keeps an AA-sized corner, the quick
  switcher pays the wider corner menu button from the title's reserved gutter,
  session-list and extension-dialog comfort floors move from width gates to
  pointer gates (tablets keep the floor), shared row action menus and the quick
  switcher's search input get the coarse floor, the plain-text composer path
  pays for the wider attach overlay, all new coarse blocks consume
  `--pi-control-height-touch`, the session checkbox reaches the AA floor, the
  probe enforces AA before exemptions and fails loudly when its emulation does
  not report a coarse pointer, and the fullscreen dialog contract states that
  content must provide its own close control.
- fe71b6b: Touch density lands the two-token policy: 24px stays the AA floor everywhere and
  coarse pointers now get the 44px comfort floor across the surfaces that were
  still shipping mouse-sized targets on touch - the session list toolbar and
  search row, the quick switcher (close, tabs, chips, row menus), the composer's
  icon buttons, model picker and thinking gauge, the context switcher add button
  and phone header actions, the shared list search row, section add buttons, and
  extension dialog actions. Message timestamps collapse to 24px (AA met, inline
  exception recorded) and the tile menu keeps its documented 36px exemption. A
  new fail-loud probe (`scripts/probe-touch-targets.mjs`) walks every shadow root
  at 393x850 coarse and asserts the floors with the recorded exemptions.
- 4d0a0c1: The transcript offers Ask here on a text selection.

  Selecting transcript text raises an Ask here chip anchored under the
  selection; one tap drops a quoted prompt (> every line, then a blank
  line) into the composer at the cursor and focuses it, so the reader
  continues from exactly the line they selected. Selection containment
  walks shadow boundaries, because the transcript's text parts render in
  their own roots.

- b2c5cbd: Big transcripts are cached again. The history cache wrote to sessionStorage and
  swallowed the quota failure with no eviction, so any page too large for what was
  left of the origin's shared budget was never cached at all — and those are
  exactly the sessions where reopening is slow enough to feel. A page that does
  not fit keeps its tail, which is the part a reader lands on, and a full store
  gives up its oldest other session rather than giving up on caching. The cache
  takes its storage as a parameter now, so this behaviour is tested against a
  store with a real capacity instead of against whatever a test environment's
  Storage stub happens to implement.
- 0e08986: Long reading walks stop pinning every loaded row to the DOM.

  The in-memory transcript span is capped at four pages: when a merge
  pushes it past the cap, the far side from the reader's current focus is
  dropped from memory while the full span persists in the history cache.
  Scrolling back to an evicted side reloads it from the cache, not the
  wire, and the existing "Load earlier messages" boundary stays honest.
  When the reader is at the live tail, the newest side is kept - the
  oldest side is the one to let go, and vice versa while walking history.

  When the span is trimmed at the bottom, the transcript now says so: a
  "Load N newer messages" boundary appears, transcript events that arrive
  while the tail is trimmed park on it instead of silently appending
  after an invisible gap, and tapping it reloads the live tail.

- 75a57ed: The transcript's top edge fades instead of slicing text mid-glyph.

  Assistant surfaces are border-less, so a message clipped by the chat's
  top edge read as stray floating text with no boundary (the owner's
  "this is a bug?" screenshot). A short mask fade at the scroller's top
  makes the same clip read as intentional depth on every surface.

- fb83cf2: Transient refresh failures retry themselves instead of sitting as a
  dead banner.

  A 5xx on the workspace sessions refresh painted "The request failed
  (502)" and left it there until the next unrelated trigger - the reader
  stuck with an error that explained nothing and fixed nothing. The
  refresh now retries itself with backoff (up to four attempts), the
  banner reads "… — retrying…" while it does, a success clears it, and
  permanent 4xx errors keep their message without a loop.

- 40ca364: Every font size in the client comes from the type scale. Ninety-seven
  declarations named their size in pixels, including steps the scale does not
  have — a 10px eyebrow no token move could follow, an 18px glyph beside a 17px
  one, a 22px close control next to a 20px one. A contract test fails the suite
  on the next pixel font size.
- cfb9a21: The Updates fold says how many messages it holds.

  The fold migration claimed Updates showed its message count as the collapsed
  summary, but the panel only ever registered a badge, so the summary read empty
  on a collapsed tool. It contributes the count as a summary now, and the menu
  probe additionally asserts the context path it was blind to.

- 4dc5e8d: Visual-polish wave: three undefined design tokens stopped silently disabling
  their declarations. The phone settings list drew descriptions and chevrons in
  `--pi-text-muted`, which is defined nowhere, so every row rendered at title
  brightness; accent-filled confirm buttons fell back to `white` at 2.5:1 on the
  accent fill, and the add-project confirm inherited body text at 3.3:1 on its
  green fill. Keyboard focus no longer squares off rounded buttons (the focus
  rule inherited the parent's radius), message-row actions no longer overlap
  their neighbours' hit boxes, and the rename dialog draws real fields and
  buttons instead of platform defaults.
- 20c3b02: Dictation is now a plugin. Existing installs must move their `speechToText` and `azureSpeech` config blocks under `plugins.voice.settings`; the core config no longer names them, and an unconfigured install simply does not offer a microphone.
- e0d422e: The web process now hosts the plugins addressed to it. A plugin package can
  declare `runs` in its metadata (`daemon`, `web`, or `both`; absent means
  `daemon`, so existing packages activate exactly where they always did), and
  the web app assembles its own plugin runtime at startup: routes contributed
  by web-addressed plugins are mounted under both `/api` and
  `/api/machines/local`, the runtime shuts down with the app, and a runtime
  that fails to activate (for example, while the daemon profile is briefly
  unavailable) starts the web process with those routes honestly absent
  instead of taking it down.
- 34c6f7b: The context sheet and the strip speak the reader's language.

  "Change context" was implementation vocabulary - the sheet switches
  where you are working, and now says so: "Where am I working?". When a
  tool surface is the main view (Files, Terminal, Tasks...), the context
  bar names it beside the session instead of leaving the reader to guess
  which page they are on.

- 409ef71: Workspace panels refresh when files change on disk.

  The files and git panels refreshed only on demand: an agent editing a file
  next to the reader left the panel stale until a tap. The session daemon now
  watches the working directory of every session it holds open and publishes
  one `workspace.changed` per burst; the browser refreshes the panels of the
  workspace it shows when the directory and machine match, and ignores every
  other machine's or directory's news. Manual refresh stays; a directory that
  cannot be watched is simply as fresh as before.

- b00a070: The workspace file family is now served by the bundled workspaces plugin's server half instead of core routes: tree, read, write, delete, move, preview, and suggestions ride the route-contribution seam with the same core-shaped paths, status codes, and preview policies, resolving workspace identity through the injected catalog port and path access through the injected config port. Route contributions can read text and binary request bodies, and the suggestions and file-content types the plugin serves are part of the published server contract.
- 299a8da: Workspace files become a bundled plugin. The tree, viewer, uploads, and file deep links move out of core into `pi-web-plugins/files`, driven by new plugin seams: `files.previewUrl`, `files.uploadFiles` with progress and cancel, `files.limits`, `files.uploadFolder`, `ui.renderMarkdownHtml`, `ui.textStyles`, `ui.registerModal`, `ui.query`, and the `session-activity-settled` lifecycle event. Every existing file URL, saved machine-navigation snapshot, and shared file link keeps working: the panel answers to the `files` and `core:workspace.files` route values and keeps the `core.workspace.files--file` and `--mode` deep-link namespaces.
- abcea65: The bundled workspaces plugin declares `runs: web`, which its server half always was: without the declaration the catalog treated it as daemon-owned, so the web process neither activated its file routes nor published its browser module, and the pickers, dialog, and file endpoints went missing on any real deployment. Caught by the live 393x850 stack probe, which now covers the whole wave: pickers in the context sheet, the add-project dialog through the shell's dialog seam, project create, and file write/read through the plugin routes.

## 1.202609.18

### Patch Changes

- 7db63ce: pi SDK 0.85.0. The coding agent, ai, agent-core, and the newly split pi-server package move together; the whole suite passes against the new runtime.
- 367447f: Releases now feed a public binary cache. The publish workflow pushes the Nix builds - including an aarch64-linux build made under emulation - to gang-of-beads.cachix.org, so machines substitute binaries instead of compiling each release themselves; the Raspberry Pi stops spending an hour rebuilding what CI already built.

## 1.202609.17

### Patch Changes

- 6cae7d9: Choosing a theme means getting that theme. Picking Clay Paper under system dark used to render the dark pair member with a "chosen, but following your system" label - a choice something else could override. An explicit pick now turns system-following off; the Auto toggle re-arms it deliberately. A re-pick of the active theme also stops repainting the whole document for nothing.
- b46f120: Card corners stop breaking and taps stop flashing blue. The ask and dialog cards join the one-corner-owner contract the message cards already obey - the card clips, children paint square - which removes the interrupted upper corners on the phone. And a single inherited rule at the document root turns off the Android tap highlight for every button in every shadow root, including the two components the per-component sweep had missed.
- 6157264: One message, one copy, everywhere. The durable queue refuses a second entry with the same id, the queued-message list dedupes across every queue lane and filters consumed entries, recall-to-composer never joins the same text twice - the duplicated draft line the owner photographed - and the daemon republishes status after its queue file loads, so the restart window can no longer report an idle empty session while parked messages exist.
- fe02e73: Update Fastify and Vite dependency trees to remediate published security advisories, including Fastify request-validation and proxy-header issues plus fast-uri, PostCSS, and Nano ID vulnerabilities.

## 1.202609.16

### Patch Changes

- 10c9e02: The daemon owns its prompt queue, durably. A follow-up accepted while the agent is busy parks in the daemon's own on-disk queue with its sender's id, drains one at a time when the runtime settles, and survives a daemon restart - the restart that used to erase queued messages without a word now reloads and delivers them. Recall acts on identity, steers still join the running turn immediately.
- 0fd003d: The session daemon survives plugin failures instead of dying with every active run. A pi-updater timer touching a disposed extension runner crashed the whole daemon mid-turn - two in-flight agent runs died with it, seen by the owner as agents stopping for no reason. Unhandled rejections and uncaught exceptions are now logged loudly and survived; the daemon is the long-lived owner of active runs and a plugin bug must never take it down.
- d825311: The activity list shows running work first on every path: the retained rows drawn under a failed refresh now obey the same active scope as a healthy list, instead of flooding finished rows to the top exactly when loading hiccups.
- 746b6bc: The tab icon follows the theme. A pixel pi glyph is drawn in the active theme's accent on its background tile and swapped in whenever a theme applies - choose Clay Paper and the tab shows a clay glyph on warm paper. Desktop and home-screen icons stay fixed at install time by platform rules; the tab is the surface that can honestly follow.
- e2b7f2f: The last traces of the upstream domain are gone from living files. The sitemap that advertised the upstream site as this project's canonical identity is deleted, robots.txt no longer points at it, the dev-docs deploy config stops routing to a zone this repository does not own, canonical links point at the repository docs, and the screenshot tooling defaults to a local stack.
- b90f5dd: The durable queue arc survived its own adversarial review. Parked prompts now drain on the runtime's true settle signal with a heartbeat backstop, a refused submission restores the entry instead of destroying it, restart retries settle as duplicates instead of running twice, queue persistence is serialized with corrupt files quarantined and logged, and the unsent-message flush deletes exactly what was accepted - a message discarded mid-flush stays discarded, and another session's unsent rows can never render here.
- e817b08: A pinned reader's ground is the bottom edge, and it stays held even while a finger is down. The old press-freeze let streamed growth slide the bottom-anchored ask card 347px under the finger - the two-tap theft, back through the door built to stop it. Dragging away still flips to reading protection.
- d2d3b1d: One queued representation, structurally: a row whose receipt says Queued always wears the queued card, because the card and the words now read the same fact. The ordinary-card-with-a-stale-Queued costume cannot be rendered any more.
- e733e41: The round-2 review wave. The bottom hold now actually reaches touch: a stationary finger press no longer reads as a scroll gesture, so the phone path holds the ask card still where the first fix only covered mouse and pen. The daemon registers its plugin-failure survival only after startup succeeds, so a failed startup crashes loudly instead of holding the state claim as a zombie. The unsent flush cannot act across a session switch or with an unwired handler. Settled dialogs seed the stale-snapshot guard at the moment they settle, so no old status frame can re-open an answered question, and the dead dismiss plumbing is gone end to end.
- 730222b: A settled dialog never asks for anything again. A cancelled or timed-out extension dialog - the update prompt the owner dismissed more than ten times - rendered as a card with a live Dismiss button under a label that already said "Dismissed without an answer". Every closed reason now renders as the same quiet receipt row the answered branch earned earlier: settled is settled.
- ddca1c5: The quick switcher can no longer show one machine's sessions dressed as another's. After switching machines from the header, the reopened switcher rendered the previous machine's cached rows under the new tab with the new machine's badges, and a tap acted on the wrong machine; the loader now clears rows whose machine is not the one being loaded, and actions key on the machine the displayed rows actually came from. The failed-plugin sentences stop blaming a specific plugin for a shared diagnostic and point at Notifications, which exists.
- 0d519db: A message caught mid-send when the page closes is no longer invisible. The outbox already kept it; now it renders above the composer as Unsent with Retry and Discard, retries automatically on load and on reconnect, and nothing is ever dropped without an explicit acceptance - an unconfirmed handler answer keeps the message instead of silently clearing it.

## 1.202609.15

### Minor Changes

- 3d05e34: Play audio and video workspace files in the file viewer. MP4, WebM, MOV, MKV, OGV, M4V, MP3, WAV, OGG, OGA, M4A, AAC, and FLAC files now open in a native player instead of a download prompt. Media is streamed rather than buffered and answers byte-range requests, so seeking inside a long clip does not refetch it, and clips up to 512 MB preview. Existing image, HTML, and PDF previews keep their previous limits and containment.

### Patch Changes

- 6f186c2: Starting a subagent or background task now tells the browser. The daemon publishes an activity change the moment such a tool starts or ends, and the activity panel refreshes on the event instead of waiting for a poll that was gated by luck.
- 9181eae: Every activation from a browsed machine tab moves the app there first - workspace rows included - and the create row, project filters, badges and selection all empty while browsing elsewhere. The goals panel now also says "not installed" only on the runtime's definite word, and one unrecognized surface value no longer discards the others.
- 10cc6f3: The drawer keeps its room and every tab speaks its own truth: goals-absent no longer hides activity and notifications, failed plugins say so instead of posing as tidy empties, rename and pin from a browsed machine tab move there first, workspace rows land with their project so the session list stops waiting forever, filters reset when the tab changes, and a failed load can actually be retried.
- 49c3fcd: One row per identity, enforced where state is written: duplicate copies of a message collapse at the single transcript write point whatever produced them, a receipt stuck at Queued settles the moment the runtime goes idle without it, and the queued state has exactly one wording on exactly one card.
- 021273b: The activity drawer now tells apart "subagent tools are not installed" from "installed with nothing running". The runtime reports the subagents surface like it already reported goals, and only a definite absence changes the sentence - unknown keeps the ordinary empty line, because absence needs evidence.
- b53fe9f: The quick switcher keeps machines apart under pressure: switching tabs clears the previous machine's rows instead of letting them sit under the new tab's name, a late answer for a tab you already left is dropped, and a failed load reports inside the sheet instead of behind it.
- 3b10225: The pre-ask void judges messages by identity, not words. A captionless photo or a template the runtime expanded still voids the form it predates, and a remark whose words collide with something queued earlier no longer closes the form - the id is the key, text only a fallback for senders without one. The reload banner also stops treating the server's placeholder version as an update.

## 1.202609.14

### Patch Changes

- c09e84b: The background-task poll stops re-proving what cannot change: registry files are re-parsed only when their stat changes, and only a running task's process is probed - finished tasks no longer cost a process spawn per poll.

## 1.202609.13

### Patch Changes

- 9c7cbcd: Speaking beside an open question form no longer closes it when the message is delivered. Only messages that were already queued before the questions appeared void the form - a remark sent in its presence is an addition to the request, and the questions stay answerable.
- d0e4cff: The status bar no longer counts the queue. The queued message's gold card is the one representation of queue state - position included - and the footer counter was a leftover second count of the same fact.
- bf7e68b: A stale tab now knows it. When the server is upgraded, an open page keeps running the bundle it loaded and every fix shipped in between looks still broken; the page now compares versions when it becomes visible and offers a Reload banner - an offer, never an automatic reload.

## 1.202609.12

### Patch Changes

- f38d16f: The app icon is a pi mark now. The old icon was a single horizontal bar; the new one draws a geometric coral pi on a warm dark tile, full-bleed for launcher masks with the glyph inside the safe zone, at every size the manifest and iOS ask for.
- 677e687: The background-task poll no longer reads whole transcripts. It used to read the entire session file - hundreds of megabytes for a long-lived session - on every poll, which starved the event loop and made everything feel stuck. A transcript only grows, so the scan now keeps a watermark and reads just the growth.
- 001cdc3: The quick switcher grows machine tabs: browse and search any machine's sessions without leaving the sheet, and opening one moves the app to that machine first so the session actually opens. While browsing another machine the rows carry no status badges, because those describe the machine the app is on.

## 1.202609.11

### Patch Changes

- 44df0e0: A message that speaks in images renders once. Supersession now compares words and images both, so a photo without a caption replaces its own echo instead of appearing twice, and two different photos sharing a caption are no longer merged into one message.
- 44df0e0: One breakpoint authority for the whole client. Every viewport line is named once and tested against copies, the quick switcher and cleanup dialog join the named lines, context-bar buttons keep the 36px touch floor at every width, and the shell's dead responsive CSS is gone.

## 1.202609.10

### Patch Changes

- bc3ceea: Message card corners cannot break any more: the card clips its children
  instead of trusting them to replicate its curve. Every earlier fix needed two
  drawings of the same arc to agree - a sticky header guessing the card's inner
  curve, latterly through a token in one file consumed by CSS in another. One
  arc, one owner, one file now, with a graceful fallback for browsers that do
  not parse overflow: clip. Verified pixel by pixel at three device pixel
  ratios with a probe-owned palette, against both failure shapes, on every
  card type.

## 1.202609.9

### Patch Changes

- 8e09f58: Two delivery guarantees for bad networks, reviewed and hardened.

  A retried message runs once. The browser resends from its outbox with the same
  identity whenever a response was lost; the daemon now keeps a bounded ledger of
  accepted identities and answers a repeat by repeating the acceptance instead of
  running the prompt again. A deliberate resend carries a fresh identity and is
  never swallowed, and a submission the runtime refused gives its acceptance
  back, so a retry can genuinely re-attempt.

  A recall is announced, not just performed. Taking a queued message back - a
  recall, a queue clear, or pressing stop - now publishes the withdrawn identity
  to every device, so another browser's bubble no longer waits forever on a
  delivery that can never come. The frame is terminal: the line and its outbox
  entry go, and nothing offers to re-send what the reader explicitly took back.
  A withdrawal never names a delivered identity, and a device never deletes a
  row the transcript already claimed.

## 1.202609.8

### Patch Changes

- fd0e17a: Messages survive, live surfaces refresh, and panels say what they know.

  A message is durable from the moment you send it: it enters the outbox before
  the request rather than inside the catch of a settled failure, so closing the
  page mid-send no longer loses it without a trace, and it carries one identity
  from the composer through delivery so a retry revives the bubble you already see
  instead of adding a second one.

  The activity list refreshes when the daemon says it changed. The signal was
  computed, compared and invoked, and nothing ever supplied an implementation for
  it, so the tab counted running work above a list that claimed nothing was
  running.

  A connection that stalls recovers by itself. A socket stuck mid-handshake was
  examined by nothing - no open event, no close event, no scheduled reconnect - so
  the only way back was the manual refresh; and dropping a dead socket detached
  the very handler that would have reconnected it.

  Panels stop overstating what they know. Compaction qualifies the activity chip
  instead of replacing it, so a streaming reply no longer reads as stopped. The
  activity panel
  names the two things it can see rather than declaring the session quiet. A
  subagent run that has not reported says so, instead of "Unknown" beside "Lost".

  Sending a message while questions are open no longer closes them: every question
  carries a Custom answer, so a remark is an addition, not a withdrawal.

  A queued message whose turn ended before it was handed over is sent outright
  instead of parked where nothing would drain it - the "Sent, and then nothing"
  report, and the same fault seen from the other side as a message consumed out
  of order long after it was sent. Recalled-message replay takes the same
  decision at the moment of submission.

  A goals panel that has read nothing can start a read: "not read yet" no longer
  renders as "Loading goals…" with the refresh control disabled, and the drawer's
  panel - the one a phone uses - has a working refresh at all.

  A session whose branch carries a thinking block the provider refuses says why
  every retry fails the same way, instead of a bare 400 that reads as random.

  Renaming a session uses the project's own dialog; the native prompt() it
  replaces is suppressed in iOS standalone mode, so on a phone the control could
  do nothing at all.

  Ask-form option rows meet the coarse-pointer floor, and the Custom row carries
  a drawn divider, so a thumb's few pixels of drift stop answering Custom.

  The transcript stops shaking under a streaming reply, message card corners
  close, and between 761px and 1180px there is once again a control that switches
  workspace tools.

## 1.202609.7

### Patch Changes

- 4dd2c96: Add a shareable full-canvas desktop view for every workspace tool.

## 1.202609.6

### Patch Changes

- 3db462f: Documentation links point at this repository instead of the upstream site

  The README, the docs pages, the example plugin and the Nix package all linked to
  `pi-web.dev`, which is the upstream project's live site and carries its install
  instructions and its package name. Anyone following the README was sent there.
  The rename fixed repository URLs and the package name and missed the domain
  entirely; this finishes it - 78 references across 14 files, plus the banner image
  now served from this repository.

  The two documentation deploy jobs are unchanged and still skipped here, but no
  longer describe themselves as publishing to a domain this project does not own.

- c4f7a0e: Reach another machine's sessions without leaving where you are

  Quick access only ever listed the machine you were pointed at, so finding a
  session elsewhere meant switching machines first and finding your way back
  after. A row of machine tabs now scopes the list. Browsing another machine does
  not move you to it, and the list you see always belongs to the tab you are on:
  switching faster than the read lands shows that it is still loading rather than
  the previous machine's sessions under the new machine's name.

  Project tiles in a row are also the same height again, and a long project name
  no longer runs underneath the actions button beside it.

- c4f7a0e: A message you sent appears once, not twice

  The browser marks its own message so the transcript does not draw it a second
  time, and it does that by an id it mints when you send. Four separate places
  lost that id and fell back to comparing the text instead, which fails whenever
  the text is not what you typed: a slash command the runtime expands before
  queueing, a message whose payload is a screenshot and carries no words at all,
  and a prompt parked while the session was compacting. Pictures were dropped
  from messages that had them for the same reason.

  Sending a screenshot no longer produces two copies with the reply between them.

- c4f7a0e: Panels and sessions say what they actually know

  A transcript could sit on "Loading this session…" for good. Clearing that
  notice was restricted to the read that set it, which is right, but two ways of
  leaving a session advance past a read without starting another one, so nobody
  was left to clear it.

  The Goals drawer asked for room whether or not the plugin behind it was
  installed: an uninstalled plugin and an installed one with nothing in it drew
  the same empty panel. The runtime is now asked directly. A plugin that failed
  to load still shows its panel, so a broken install is visible rather than
  tidied away, and a runtime that cannot answer keeps the panel too - not knowing
  is not the same as knowing there is nothing there.

  A session too young to be written to disk no longer reports "Session not
  found", which is accurate about the machine and misleading to you: the same
  words describe a deleted session. Nor does it invite a first message into a
  session that is not there yet. It says it is still syncing.

- c4f7a0e: Scrolling back through a long session stays where you put it

  Holding your reading position was measured on every frame, which on a long
  transcript meant walking every message and forcing a layout several times a
  second while a reply streamed. The transcript crawled, never quite reached the
  bottom, and snapped back under your thumb. It is now measured only when
  something above you can actually have moved, and never while your finger is
  still on the screen.

  Screenshots load lazily, so scrolling back decodes them as they appear. One
  finishing above you used to carry the page down with it, because the scroller
  turns off the browser's own anchoring and nothing else put your place back.

- 5c3961d: Add read-only Git commit history, shareable review routes, and a lazy multi-file diff view to Git workspaces.

## 1.202609.5

### Patch Changes

- 9ff05b7: Large tool output no longer weighs down a transcript, and stop reaches compaction

  A single transcript page answered a request for a hundred messages with 15.6 MB,
  five tool results accounting for two thirds of it. Tool output is now bounded on
  its way to the browser - on the page as well as on live events, and on the field
  that is actually displayed - cut on whole characters, with the row saying how
  much the whole output weighed so a stump is not mistaken for the end of it.

  Stopping a session also now ends compaction. The runtime counts itself busy
  while compaction runs and offers a way to abort it, which was never called, so a
  session stuck compacting ignored the stop button entirely and new prompts could
  only queue behind it.

- 9ff05b7: A clay theme pair, in warm ink on paper

  Two new themes drawn from Anthropic's published brand palette: Clay for dark
  and Clay Paper for light, registered as a pair so the system light/dark
  preference can switch between them. Their neutrals and accents are the
  published values; two were darkened to stay readable as text rather than only
  as fills, and a contrast test now holds both themes to 4.5:1 for body text
  against the page and against a raised surface.

- 9ff05b7: Dictation writes what you said, once, and hears the end of the sentence

  Microphone audio was sent as a text frame. The speech service carries audio in
  binary frames and discards anything else without an error, so speaking produced
  nothing at all: no text, no failure, no clue. Audio now travels in the frame the
  service reads, which was confirmed against the live endpoint - the same token
  and the same samples answered only `turn.start` as text and the full
  recognition sequence as binary.

  That exposed two more faults on the path behind it. Live dictation reports
  everything it has heard so far on every update, and the composer appended each
  report to the last, so "hello world" arrived as "hello hello world" and grew
  with every interim result; a report now replaces the span dictation owns and
  leaves anything typed by hand alone. And stopping closed the connection without
  the empty chunk that declares the utterance over, so stopping mid-sentence
  dropped the final words.

- 9ff05b7: A message is marked delivered on evidence, and a command reports what it did

  A sent message was promoted to delivered whenever the current queue snapshot
  omitted it. A snapshot omits a message for several ordinary reasons - while the
  agent expands a prompt, between taking it and writing it, and whenever its id
  could not be stamped on at all - so one message could appear twice, as two cards
  in different states, or vanish. Delivery is now proved by the agent's committed
  copy, and pending rows are keyed so they cannot collide with history and make
  the transcript jump.

  Command receipts were settled by whether the request threw, so a refusal the
  server returned successfully still showed a green "done" beside the server's own
  "not implemented" line. A receipt now reports the outcome, and a command whose
  answer is a dialog leaves no receipt behind rather than one stuck pending
  forever.

- 0941a39: Prefix web browser tab titles with the Pi mark for faster recognition.
- 9ff05b7: A transcript no longer claims to be empty while it is still loading

  "Empty" was standing in for two different states. A session whose history had
  not arrived yet said "This session is empty" and offered to write the first
  message, then dropped the history on top of it. Loading and empty are now
  distinct, and the loading state belongs to the selection that started it, so
  switching sessions while one is still arriving cannot make the other look empty.

- 9ff05b7: A waiting card can be read to the end, and reading holds its place

  A card asking a question was held outside the transcript with a height budget,
  so on a phone its own confirm buttons fell past the fold and the page would not
  scroll to reach them. It is now the last row of the transcript, in normal flow,
  with nothing pinned inside it, so it can be read at any length.

  Separately, growth above the viewport used to move a reader who had scrolled up,
  because this scroller turns off the browser's own scroll anchoring. A reader who
  is not pinned to the bottom now keeps their place while new content arrives.

## 1.202609.4

### Patch Changes

- 8a02442: Tapping a control no longer flashes the platform's dark blue block or waits out the double-tap-zoom delay. A shadow root inherits nothing, so each component had to declare `-webkit-tap-highlight-color` and `touch-action` itself and most never did — the session list, the project list, the quick switcher, the settings dialog and the app shell among them. The declarations now live once and every component includes them, with a contract test that fails when a component drawing a control omits it. A message card's top corners also no longer show a notch: the header is pulled flush with the card's edge, so it rounds by the card's radius rather than a smaller one.

## 1.202609.3

### Patch Changes

- Install instructions and asset links point at this project instead of the repository it grew out of. The docs told readers to `npm install -g @jmfederico/pi-web` — a real but separate package last published in August — and the Docker one-line installer fetched its script from that repository, so anyone following the published guide installed something other than what these docs describe. Repository links, raw asset URLs, and package names across the site, the Docker guide, and the skills README now name this repository and the package it actually publishes. The LICENSE keeps its original copyright and adds the project's contributors.

- PI WEB is now published as `@gang-of-beads/pi-web`, under the organization that owns the project, instead of a personal scope. Install with `npm install -g @gang-of-beads/pi-web --allow-scripts=node-pty`; plugin authors import `@gang-of-beads/pi-web/plugin-api` and `@gang-of-beads/pi-web/server-plugin-api`. The previous package name is deprecated with a pointer to this one and stops receiving releases, so an existing global install must be reinstalled under the new name rather than updated in place.

## 1.202609.2

### Patch Changes

- c57f2bb: Typing `/` offers commands again in a session whose workspace has not resolved yet. The composer looked up slash commands against the selected workspace's directory alone, and that lookup is guarded on a non-empty directory — so a session opened before its workspace listing landed (or a route restored session-first) silently offered no completions while the rest of the composer kept working. The composer now falls back to the directory of the session it is composing into.
- 6c0c91c: An assistant reply no longer renders twice when its own tool runs land between the streamed text and the final message: the finalizer now walks back over the reply's tool rows to replace the half-done line in place.
- 9417e66: Keep the app shell aligned with iOS Safari's visual viewport when focusing the composer, so the keyboard does not leave the input offscreen.
- 0638282: Fix Nix package dependency resolution and validate the installable Nix package in CI.
- cdf1eda: The turn clock counts from the turn's own start rather than from when a tab first looked at it. The session status now carries `turnStartedAt` — the transcript's last input boundary, published while the session is working — and the transcript clocks from it. A tab that joins mid-turn, reloads, or reconnects shows the elapsed time the turn has actually been running instead of restarting the count, which is what made a long turn indistinguishable from a stuck one. A daemon that does not publish the field degrades to the previous first-sighting anchor.
- 8b27699: A waiting card's actions stay on screen. The question and dialog cards each carried their own height cap, so a tall one — an ask-user question with many options, a task-confirmation dialog above a queue strip — pushed its confirm buttons below the fold of an inner scroller the thumb could not drive. The height budget now lives once in the waiting slot: the slot owns it, every card fills it as a flex column whose body is the single scroller and whose action row never scrolls away, and a new waiting card inherits the contract instead of needing a cap of its own.

## 1.202609.1

### Patch Changes

- Correct package repository metadata so npm provenance identifies the active PI WEB source repository.

## 1.202609.0

### Patch Changes

- 598e19b: Avoid periodic detached-work scans while filesystem watches are healthy and no background work is running, while preserving immediate watcher refreshes and fallback reconciliation.
- e142cd6: Bound the browser's in-memory transcript cache to recently used sessions so long-lived tabs release history from older conversations.
- f85c356: Bound session replay memory and disconnect slow realtime clients so long-running daemons recover through reconnect/resync instead of accumulating buffered data.
- 7a6fb43: Reduce session daemon heartbeat overhead by sharing background-work scans, suppressing unchanged activity projections, and aggregating workspace activity in one pass.
- 33e915f: Refresh detached task and subagent status promptly when their runtime files change, while retaining periodic reconciliation when filesystem watching is unavailable.
- 21d1d24: Apply immutable caching to hashed client assets on Windows hosts as well as POSIX hosts.

## 1.202608.78

### Patch Changes

- 0e1f150: Improve iPhone and iPad Safari home-screen installation with standalone app metadata, icon sizing, and installation guidance.
- f05f006: Add reproducible Nix flake packages and Home Manager service configuration for NixOS and Apple Silicon nix-darwin.
- f816309: Update the pi SDK to 0.84.4 (both packages together, which is what makes the earlier attempt's type conflicts disappear).
- 92cb024: Reorganize `src/server` by process ownership: modules loaded only by the web/API process now live under `src/server/web/`, session-daemon-only modules under `src/server/daemon/`, and modules shared by both processes under `src/server/shared/`. The former `src/sessiond/` daemon client moved to `src/server/shared/sessiondClient/`, and the mixed `src/server/sessiond/` directory was dissolved into its web and daemon sides. Entry points (`src/server/index.ts`, `src/server/sessiond.ts`) and published bin paths are unchanged; no runtime behavior changes.

## 1.202608.77

### Patch Changes

- dcb48a2: The waiting dialog's action row stays on screen: long details (task lists, contracts) cap and scroll inside the dialog card, and the waiting slot no longer scrolls the whole card — the confirm buttons no longer land below the fold of an inner scroller when a queue strip shares the screen.
- d30de52: A tool call whose turn died (e.g. a daemon restart mid-tool) now displays as "interrupted" instead of "pending" forever: pending means work in flight, and with no live turn the result is never coming.

## 1.202608.76

### Patch Changes

- de0486d: A reload whose projects listing fails now retries the restore instead of landing on "Select or start a session." — the route survives and re-restores once the listing recovers.
- 2f6ea60: The activity chip says "compacting" during /compact instead of the generic "updating session": the entry mutation the compaction runs inside no longer masks the specific state.
- 20b2aa4: Command receipts stay until read (no-auto-leave) but can now be closed by hand: settled rows get a dismiss button. Pending rows are live work and refuse dismissal.
- de0486d: Goals from another project no longer appear in the goals panel: the goals read only unions a session directory that lives inside the selected workspace.
- de0486d: A reconnect no longer erases the selected session's status when the status catalog transiently omits it — the indicator row (streaming dot, token stats) stays until a live frame corrects it. The queued-message area also reconciles against the daemon's queue state.
- 5ecd5ae: Remove the interface size setting from Appearance. It did not apply on real devices, and a control that does nothing is a lie; the panel keeps themes and the system switch.
- f9ca15e: Hours-old subagent runs that never wrote anything now report as Lost instead of Unknown when the parent is not streaming: the launch-grace silence rule applies to both branches. Unknown stays for the young window where nobody genuinely knows yet.

## 1.202608.75

### Patch Changes

- Fixed the two-tap dialog bug at its measured root: a tap's pointerdown focused the dialog host, the composer collapsed mid-tap, and the dialog moved ~90px before the pointer came up, so the tap landed nowhere. The composer collapse now waits for the pointer to come up. Command receipts also persist in the transcript instead of disappearing after 8 seconds, the GOALS drawer tab shows its goal count like the other tabs, and receipt rows are colored by state (gold while waiting, green when done, red on failure).

## 1.202608.74

### Patch Changes

- 6f56c29: Fixed live dictation failing with "The dictation connection failed." on every attempt: the Azure Speech handshake was rejected with HTTP 400 for two stacked reasons — the Bearer scheme's space was serialized as `+` instead of `%20`, and the configured language never travelled on the streaming socket URL (Azure answers "Invalid CID or language" without it). The handshake now percent-encodes the token, carries the configured language, and joins query parameters correctly when the base URL already has one.

## 1.202608.73

### Patch Changes

- 15e8fd7: Fixes from the live verification pass: a failing activity read no longer renders as "Nothing running right now." — the panel says the read failed and retries automatically; an unreadable goals directory now fails the goals read (HTTP 400) instead of answering a successful empty list that claimed "No goals recorded" over goals it could not see; the composer no longer stays collapsed after the dialog it stepped aside for is answered and removed (the loan is called back when its host is gone); the zoom-dialog sync survives a null handle before the editor first renders; and a command accepted while a reply streams now says "accepted — waits for the running reply to finish" in the ledger instead of claiming completion.
- 12e6020: Lost push frames now repair themselves instead of surfacing as stale state. Every session frame is stamped with a monotonic sequence; the daemon keeps a bounded replay ring, and when the browser sees a gap it holds the live tail, replays exactly the missed range in front of it, and only falls back to a full refresh when the ring cannot serve. A frame that fails validation counts as a gap rather than vanishing. Ask and dialog cards carry the surface revision end to end (previously stamped but stripped by the client's own validators, which disarmed the stuck-card repair), a restarted daemon's fresh counters are detected through the instance identity instead of deafening the surface, and the notification count is pinned to the list it counts. Each remaining client timer names the surface it backs up.
- Sessions recorded in subdirectories of a workspace now appear in that workspace's session list: the list covers the workspace's directory tree, so a session whose working directory sits below the workspace root is visible and selectable where it was previously invisible. The goals panel's source-root qualifier disambiguates when goals come from more than one root. Operators also get a documented restart story: the installation guide now covers the session daemon's startup ownership claim, the safe restart order (web/API first, then the session daemon), and the environment a second instance needs.
- 156f2a2: Warnings now file in the session's notification drawer instead of stacking as cards above the transcript. Each warning occurrence becomes exactly one drawer record; dismissing the record of a warning with a server-side off-switch (the Anthropic billing notice) also silences the warning itself. The transcript-top cards, their collapse control and the status-bar warning counter are removed, so warnings can no longer fill the screen or move the layout. Slash and goal-panel commands now leave an immediate receipt row in the transcript (queued → running → ok/failed), and goal panel buttons disable the moment one is pressed.

## 1.202608.72

### Patch Changes

- 532773e: A tap on a phone now activates the thing it lands on. `:hover` was styling
  elements on every device, and on a coarse pointer the first touch dispatches
  hover, changes the appearance, and the browser withholds the click - so an
  option or a Dismiss button needed two taps, the first only tinting it. Hover is
  now a device capability everywhere in the client, guarded by `@media (hover:
hover)`, with an invariant test so the rule cannot grow back one file at a time.

  The drawer's tab strip keeps its membership when a count reaches zero, so the
  row no longer reflows and moves content out from under a finger mid-tap.

  Answering an extension dialog no longer costs a second tap to put the card
  away: the answer settles into one quiet row, and the outcome is filed in the
  session's notification drawer where it can be read back.

## 1.202608.71

### Patch Changes

- c420449: Dialog cards carry their own tap rules. The transcript sets `touch-action: manipulation` and suppresses the platform's tap highlight for its buttons, but extension-dialog and ask-user option buttons live in their own shadow roots that those rules never reach - so they stayed eligible for the browser's double-tap-zoom click delay and painted the rectangular tap highlight. Both card components now declare the same two properties for their own controls.
- 430a3cf: The goals panel no longer shows another project's goal. Keeping the previous list across a loading or failed read fixed the vanishing Goals chip, but the retention answered to nothing: after the switcher moved the selection to another project, the panel kept rendering the previous project's goal with live Resume and Abandon buttons, so acting on it would archive another project's goal from the wrong session. The retained list is now keyed to the machine+project+workspace it was fetched for - rendered only while that key matches the selection, with the action controls withheld otherwise - which keeps the chip through loading and failures for the same workspace while making the cross-workspace bleed impossible. A session switch that moves workspaces now also refreshes the goals and re-seeds the session list from the keyed cache instead of carrying the previous workspace's rows.
- 8cb3a7d: The composer's prompt history became a searchable, closable sheet. It shipped as a bare floating list: no search - and quick search was the original request - no close affordance a thumb could reach, and it covered the composer it fills. The sheet now anchors above the composer instead of over it, filters with the ranking the Ctrl/Cmd+R shortcut always used, fills the composer on tap, and closes by its close button, a backdrop tap, or Escape.
- fefbecb: A catch-up scroll scheduled by one touch press no longer fires into the next one. The timer could land up to 250ms into a new press, scrolling the transcript between the press and its click, so the tap registered on whatever moved into its place - the "first tap does nothing, second works" pattern on dialog cards. Starting a new press now cancels the previous press's pending catch-up, symmetric with how it already dropped a deferred card alignment.

## 1.202608.70

### Patch Changes

- 824aa64: Let a dialog the daemon genuinely opens again survive the dismissal it was shown under.

  A dialog this browser settled is remembered so a status snapshot taken before the close cannot re-open it and cost a second tap. But the memory had no expiry in the other direction: a live `dialog.opened` for the same id did put the card back on screen, and the very next status frame - stale or fresh - filtered the id out again and wiped it. A genuine re-ask therefore flashed for one frame and never came back.

  A live open is newer news than any snapshot, so it now also forgives the dismissal: the card shows, the memory drops, and the next status frame that carries the dialog agrees with what is on screen. A stale snapshot without the dialog still cannot resurrect a dismissed one - that contract is pinned alongside.

- 15ca72f: Goal commands are observable end to end. Clicking Resume with no session selected did nothing and said nothing - the dead button; the fix surfaces a message naming what is missing. A failed goals listing no longer reads as "no goals": the previous rows stay and the Goals tab keeps its entrance while the list loads. Running a goal command refreshes the panel, so the card shows the goal as it now is.
- a23fe93: A background task whose process was killed from outside the tracker no longer reports running forever. Measured live: a web-server task that died on August 24 still counted itself running on August 29 - five days - because the operating system had handed its pid to /usr/libexec/microstackshot. The pid's start time is its identity: a process born long after the task began is a stranger wearing the number, and the record reads lost.
- 57e2cb5: A slash command forwarded to the agent whose turn then shows nothing no longer vanishes. Measured live: /goal-resume with no goal appended only empty assistant messages, so the command looked like it never ran. The turn's end now says "/goal-resume finished without any output." in the transcript, and the record persists in the notification drawer across reloads.
- 2406e05: A tile wraps a long branch name to a second line instead of cutting it to one line. Nineteen of twenty-four visible tiles were cut short, and four worktree-agent tiles truncated to the same prefix were completely indistinguishable on a touch screen, where no hover title can rescue them. Measured after: zero tiles cut horizontally, every worktree tile tells itself apart.
- 13fb329: Answering a question or dialog now retracts the amber "asking" marker everywhere it is read, not just on the card in front of you: the session's row and the quick switcher stop asking once the daemon says it was answered, the answer still lands when you navigate away while it is being submitted, and indicators a reconnect's status catalog no longer stands behind are dropped instead of held until a reload. Opening the quick switcher also reconciles the indicators against the daemon's catalog, so a dropped frame can no longer leave a finished session marked as waiting.
- 2570aad: An extension asking for a screen the browser cannot draw is told no out loud. The pi updater asked through ui.custom every session; the silent cancel made every answer evaporate and the prompt return each time with nothing anywhere saying why. The cancel stays - the browser truly cannot draw it - and a warning now lands in the notification drawer naming the surface.
- c636d1d: The Add-project folder list now belongs to the text currently in the input. Rows for a query the reader already left disappear the moment the path changes; every keystroke aborts the previous server-side directory walk (the walk also gained a 2-second wall-clock budget beside its 4,000-directory count budget, each directory read is itself bounded so one unresponsive directory - measured live: a Photos library whose readdir never returns - cannot hold the request or wedge the server's filesystem threads, and a once-hung directory is never read again this process); the server stops scanning when the requesting connection closes; and a failed search reads as "Search failed - try again" instead of the misleading "No matching folders found". The trust read is debounced like the search instead of firing on every keystroke.
- c2b8adb: The composer's prompt history now includes the session's own user messages, most recent first, alongside what this browser typed. On a device that never typed here the entrance appeared for nothing while the session held fifteen thousand prompts; measured on a fresh browser, the button is present and the picker lists the session's prompts.
- 80ef7b8: The composer's prompt history gets a visible entrance. It answered only to Ctrl/Cmd+R, which a phone cannot type, so the sentences already typed in a session were unreachable exactly where typing them again costs the most. The button appears once the session has history, and opens the same picker the shortcut opens.
- 5fdbac9: The composer's history picker reaches the session's own prompts. The entrance read only this browser's localStorage, so a fresh device showed no door in front of a session holding fifteen thousand messages; the session's user messages are the same history arrived by another door. Measured on a clean profile: the button appears with zero local entries, and the picker lists what the server has.
- 7c6a29b: On a question card the advancing button keeps to the right, even on the first question where Back is absent - the left edge is Back's spot whether Back is there or not.

  A send whose confirmation frame was dropped no longer waits forever: while a card is still waiting, the disk is re-read on a slow cadence, and the refresh carries waiting cards across the rebuild instead of dropping them.

- 2a9b486: Hold the transcript and the notification drawer still under a finger when an ask or dialog opens, and never let live content move the control being aimed at.

  Opening an ask-user form or an extension dialog aligns the card to the top of the transcript, which pulls every line above it upward. Measured at 393x850 with a pointer held on the transcript: a dialog opening mid-press moved the block under the finger 330px, an ask 236px (at 1440x900: 282px and 241px). Both alignments now go through the same ScrollFollowGate the live-tail follow uses: refused while a pointer is down, replayed once the press ends and the settle grace has let the tap land, and dropped when the reader scrolled away or the card was answered before the release. A press that opens nothing still catches up to the bottom.

  The notifications drawer turned out to have no gate at all: it is its own scroller, and a notification arriving mid-press prepends a row above every settled card. Measured at 393x850: the settled card under a resting finger moved 60px (the same at 1440x900) and stayed moved - the owner's two-tap Dismiss. The drawer now holds live tray updates while a pointer rests on it and applies them once the press ends, through a second instance of the same gate, so there is one owner for "may this surface follow live content" and no third hand-rolled variant. A tray that was not on screen when the press started (a first tray, or another chat's after a switch) shows live, because there is nothing under the finger to keep still.

- 20a4bd1: Plugins in a manifest are fetched together instead of one round trip after another: five plugins used to cost five sequential fetches on the boot path; now they cost the slowest one. The manifest's order is preserved in the registrations.
- a51944f: A dropped push frame no longer leaves the conversation lying. A send still waiting for its confirmation now rides across a transcript rebuild instead of vanishing without a failure, and while any card waits, the disk is re-read on a slow cadence — with a healthy socket and a visible page, nothing else would ever have re-read it, so a card could wait forever for a confirmation that had already happened.
- cecf5b7: The first paint stops carrying the composer's editor. CodeMirror core and languages - 649KB of vendor chunks - were modulepreloaded from index.html, so every page waited on an editor nobody had focused yet. The editor module now loads when the composer mounts: measured after, the preload list carries 0KB of editor, and typing in a live session still lands.
- 43b177c: The Goals tab stays while its list loads, a failed listing keeps the goals it had instead of reading as "no goals", and the goal buttons say something when they cannot run: clicking Resume with no session selected now shows "Open a session in this workspace to run goal commands." instead of doing nothing. A command that does run refills the panel, so the card reflects the goal as it now is.
- 3828878: Reopening the quick switcher within half a minute serves the list the last open just fetched. Every open used to re-fetch projects, every workspace and every workspace's sessions — measured at 302 requests on this machine, where one project alone carries 291 worktrees — before the list appeared. Past the window the refresh still runs, so a rename or a new session shows up within half a minute.
- 5bf0f8f: Give the end of the transcript back the room the floating dock was reserving.

  The activity dock used to float over the scroller's bottom edge, and the transcript kept 64px of bottom padding so the last message would stay clear of it - both arrived together. The dock is an in-flow row below the scroller now, with its own margin, so the reservation was dead weight added on top: measured at 393x850, a reader scrolled to the end sat 80px above the dock - the message rhythm's own 16px margin plus 64px of reserved nothing, an empty band that read as a rendering fault.

  The transcript again ends with the room it had before the dock existed: one space-7 of padding on top of the message margin, 32px from the last message to the dock. The two pill variants of the dock measure equal height for the same content at 1440x900 (23px both, line-height normal on both the div and the button - the button's `font: inherit` is what makes that true); on a phone the background-run pill is 44px because the coarse-pointer rule gives the only interactive dock state the app's 44px touch floor, by design, not because of line-height.

- c3faa0e: Tile grids keep their rows as tall as the tiles. The first botim-eclipse visit showed why this matters: its 291 workspaces collapsed into stacked two-pixel tracks, each tile painted over by the next, and the page read as a deck of empty card tops with no label anywhere. Any list longer than one grid row was affected; shorter lists hid the bug.

## 1.202608.69

### Patch Changes

- 92c0aa0: Show a subagent run only in the session that started it. A run with no directory of its own was attributed to whichever session happened to be listing while its transcript was being written, so any session's live child appeared in every session at once - two sessions showing a running ring, and a session with no children of its own reporting a background run. Membership now comes from what is written on disk: the run's directory under its parent, or the spawn the parent recorded in its own transcript. Measured on a real project, three runs were previously claimed by all eight sessions and none is now claimed by more than one.
- a79ec1b: Stop an extension dialog's answer controls covering the choices above them on a phone. The footer stuck to the bottom of the screen while the card's end was below the fold, so it sat on top of the card's own option rows: a tap aimed at an option reached Cancel and answered the dialog. The footer and the matching sticky header now scroll with the card where pointers are coarse.

## 1.202608.68

### Patch Changes

- 3624fa7: Return a pinned reader to the bottom after a press that held the transcript still.

  Opening a phone keyboard grows the transcript's scrollable range. Following that
  growth while a finger is already down would move the control the reader is aiming
  at, so it is suppressed - but the suppressed scroll was dropped rather than
  deferred. Measured at 393x850, a reader pinned at 27612 of 27612 was left at
  27612 of 27948 once the press ended: still short of the bottom they were pinned
  to, with no later event to correct it.

  The follow refused during a press is now applied when the press ends, after the
  grace that lets the tap land. A reader who scrolled away during the press keeps
  their position instead of being pulled back down.

  The scroller also had no `pointercancel` binding, which is what a phone fires
  instead of `pointerup` once a press becomes a scroll gesture. Every way a press
  can end now releases the gate.

- 2a6a505: Stop losing the first tap on a notification after the daemon restarts.

  Dismissing a notification took two taps whenever the browser tab had been open
  across a daemon restart. The tab sends the daemon instance id it read when it
  loaded the inbox; the daemon mints a new one every time it starts; the store
  compared the two, refused, and answered 200 with the current inbox and nothing
  to say it had refused. The row was removed optimistically, the next poll put it
  back, and the reader tapped again. The second tap worked because the refusal had
  carried the current id, which the client installs — so the cost was exactly one
  silent wasted tap per restart, on a phone that keeps a tab open for hours while
  this daemon restarts on every update.

  For a single dismissal the guard was protecting nothing. A notification id is
  minted as `${daemonInstanceId}:${order}`, so it already names one notification
  of one instance and cannot reach a newer one; naming a notification the daemon
  never minted simply finds nothing. That dismissal is now accepted whatever
  instance the caller last saw.

  Dismiss-all is not the same and keeps its guard: it names an order range rather
  than an id, and order restarts at zero with the process, so a range read before
  a restart covers notifications the reader has never seen. Measured on the real
  store, an accepted stale range would have cleared an unseen notification. The
  refusal now names itself instead of being silent, and the client reissues once
  against the range the refusal reports, so the inbox still clears in one gesture.

  This is the same fault, and the same fix, as the unread acknowledgement one
  release earlier; both stores now report the outcome of a dismissal rather than
  declining in silence. These are the only two places in the server that refused a
  request on a stale identifier with an empty result.

- 2f6c683: Stop a finished dictation from reporting a failure afterwards.

  Stopping a live dictation closed its socket but left the handlers attached.
  Closing is not immediate, so a socket that failed on the way down still ran
  `onerror` and put "The dictation connection failed." above the composer — for a
  dictation the user had already finished, next to a composer they were no longer
  dictating into. A socket still connecting when the user stopped was left open
  entirely, because `close()` does nothing in that state.

  Stopping now drops the handlers before closing, and closes a still-connecting
  socket once it opens.

- 8e594a3: Keep a dismissed extension-dialog card from coming back.

  Dismissing a settled dialog card removed it from the list that was also the only
  record that the dialog had already been settled here. The daemon's status
  projection is unordered against socket frames, so a snapshot built before the
  close could arrive after the dismissal, put the dialog back on the open list, and
  let the following close record its outcome card a second time — a card the reader
  had to dismiss again.

  A dismissal is now remembered for as long as the settled cards themselves live,
  so a status that predates the close can no longer re-open the dialog. A live
  `dialog.opened` frame still shows a card, because an extension asking again is
  news the projection cannot be stale about.

## 1.202608.67

### Patch Changes

- f67344b: Let a running subagent vouch for itself.

  A child that runs in a fork of the parent context never creates its own run
  directory, so it is listed only through the transcript it writes in the shared
  artifacts directory. That path admitted such a run only while the parent session
  was streaming — and the reader watches precisely when the parent is idle, having
  asked for something and waiting. So every running fork child disappeared at the
  moment someone looked for it, and the drawer answered "Nothing running right
  now" while children were working.

  The precedence was backwards. A transcript appended to seconds ago proves the
  child is alive whatever the parent is doing; the parent's activity is a fallback
  for a child that has produced no evidence of its own, which is what the code
  already said about a run that has written nothing at all. Measured on the live
  session directory: with the parent idle the list reported no running work, and
  now reports the child whose transcript had been touched moments earlier, while
  ten husks left by children that died before writing stay `unknown` and
  transcripts silent for twelve hours are still left alone.

- d1bd7f1: Open a subagent run as the conversation it is, and say where its limits are.

  A subsession row opened the session it named while an agent-run row only ever
  offered a block of text — the same work told two different ways. The row now
  opens the child's own conversation: its turns, its tool calls, and its thinking,
  drawn by the same renderers the transcript uses. Both kinds of child arrive the
  same way, whether the run kept a session file or the subagent tool's event log.

  The view names the run it belongs to and offers a way back, because it sits over
  a different conversation and must not be mistaken for the one underneath.

  It reads and does not steer. Steering, resuming and interrupting a live child
  travel over the subagent extension's RPC on the in-process Pi event bus
  (`pi.events`), which the web server does not hold, so the view says so rather
  than offering a control that would do nothing. The bridge is not impossible —
  the session daemon hosts the agent process that loaded the extension — but it
  belongs on the daemon's socket rather than in the browser.

  The log viewer stays where a log is genuinely a file: background task output,
  and runs that ended without writing a transcript at all.

- d76c6e0: Open a subagent run as the conversation it is.

  The two kinds of activity row told the same work two different ways: a
  subsession row opened the session it named, while an agent-run row opened a
  block of text. A run does have a conversation, so clicking one now shows it,
  labelled as a child run of the session it belongs to. A run that never opened a
  transcript still falls back to whatever it returned.

  Two kinds of child write two different files under names that look alike. A
  fresh-context child gets a run directory holding an ordinary session `jsonl`. A
  fork-context child — which is what the builtin `worker` and `oracle` agents are,
  so the common case — never creates that directory; the subagent tool keeps its
  own event log in the shared artifacts directory instead. The two were assumed to
  be the same file because of the name: projected as a session branch, a real fork
  transcript of 254 entries yielded zero messages. The event log is adapted rather
  than the session walk being widened, because the difference is in the data.

  Reading only, and the view says so. Steering, resuming or interrupting a live
  child travels over the subagent extension's RPC — `SUBAGENT_RPC_METHODS` at
  `src/extension/rpc.ts:34` — which rides the in-process Pi event bus:
  `SUBAGENT_RPC_REQUEST_EVENT` at `rpc.ts:30`, subscribed at `rpc.ts:776`, wired
  through `pi.events` at `src/extension/index.ts:668-778`. A caller must hold that
  bus inside the agent process that loaded the extension, and the web/API process
  never does. The session daemon is a different matter: it hosts the Pi agent
  process that loaded the extension in the first place, so the way to offer
  intervention is to expose that RPC over the socket the daemon already serves —
  not to give the web server `pi.events`. An unexplained missing control reads as
  an unfinished feature, so the conversation states the boundary instead.

- 62fca71: Say when a dismissal was refused, and keep a row under the finger that is
  reaching for it.

  Dismissing took several taps, for two independent reasons.

  The daemon is right to refuse an acknowledgement that would clear work the
  reader never saw, and a session that completes background work constantly
  advances the completion order between the moment the browser reads the catalog
  and the moment the reader taps. It refused silently, though: the answer to a
  refusal and the answer to an acceptance were both the current catalog, so the
  browser removed the row optimistically, the next poll put it back, and nothing
  said why. The acknowledgement now reports what became of it, and a browser told
  its request was superseded acknowledges the newer order instead of leaving the
  row on screen. The chase is bounded, so a session that never stops completing
  cannot turn one tap into an unbounded loop.

  The activity list also re-sorts on live status every few seconds while rendering
  rows by position, so a run finishing moved every row below it and Lit rewrote
  the text of whatever element already sat at each index. The control a finger was
  travelling towards became a different control mid-tap. Activity rows and
  notification rows are now keyed by what they are - the child session, the run,
  the task, the notification - so a row that moves takes its element with it.

## 1.202608.66

### Patch Changes

- 2ea813e: Stop offering long-dead runs as working agents.

  A run directory holds no evidence about whether its child lives until the child
  writes something, so the parent conversation was asked instead. But the parent
  streaming is a fact about the parent: it says a conversation is busy now, not
  that a particular child spawned hours ago is what is keeping it busy. Six
  directories left by children that died before writing anything - empty for 158
  to 274 minutes - were reported as running agents under the generic name, with no
  output and nothing to open, and the drawer went on offering them for hours.

  The parent may now vouch only for a child young enough that "it has not written
  yet" is still the explanation. Measured across 198 real runs, a child's first
  transcript line lands a median of 7s and at most 55s after its directory
  appears, so a run still silent five minutes in did not start slowly. Past that
  the run is reported as `lost`, which is what this module already calls a child
  that stopped without reporting. It keeps its row: hiding these again would
  restore the older defect where a working fork child was absent from the list for
  as long as it was working.

## 1.202608.64

### Patch Changes

- 757130b: Say what an empty session is, and call it something a person can read.

  A session nobody had spoken to yet showed a blank screen — roughly 1160px of
  nothing between the header and the composer, which reads the same as a session
  that failed to load. It now says it is empty and offers a control that puts the
  cursor in the composer.

  That same session was named after the tail of its id, so the header announced
  "Session: 7c4dc82f" and offered to rename it by that number. Sessions waiting
  for their first message are called "New session", and the id moves to the row's
  detail line, where it still tells two of them apart. The header and the session
  list now take that name from one place, so they cannot disagree again.

  On a touch screen the action palette drew a keyboard shortcut badge on every
  row — a label for a key that cannot be pressed, holding open 101px the titles
  were being truncated to give up. The badges are for pointers that come with a
  keyboard, and the title takes the width back.

  The palette also listed itself, offering to open the surface already on screen;
  that entry is gone while the shortcut that opens it from elsewhere stays. Action
  names are sentence case throughout, and the search box uses a real ellipsis.

- 07ea02d: Say what failed, and let a reply withdraw the saying of it.

  A red banner reading the single word "HttpError" could sit above a session that
  went on replying normally, with the dismiss button as the only way out. Nobody
  wrote that text. Over HTTP/2 `response.statusText` is always the empty string,
  so a response whose body carried no error field built an error with an empty
  message, and an Error with a name and no message stringifies to just its name.
  The banner was showing a class name.

  It stayed because the field that marks a complaint as one a successful reply
  disproves was never set. It was introduced with the notice module, defaulted to
  "only the reader can clear this", and no call site ever set it, so the code that
  withdraws such a complaint returned early every time.

  Both halves were decided independently at every call site: 60 of them, built by
  hand out of `String(error)`. They now go through one function that returns the
  words and the lifetime together, so neither half can be set without the other
  and a call site added later cannot reintroduce either fault. A failure that
  describes itself is quoted as it is; one that does not is described by its
  status instead of by its class.

  Reported failures lose their `Error: ` prefix, which was the same class name
  leaking through in a smaller way.

- f44a4d6: Show a subagent run that has started but not written anything yet.

  A child agent that runs in a fork of the parent context writes its transcript to
  a shared `forks/` directory and leaves its own run directory empty until it
  finishes. The activity list treated an empty directory as "not a run" and
  dropped it, so those children were missing from the list for exactly as long as
  they were working, and appeared only once they were over. Measured on a live
  session: two children were working while the drawer said "Nothing running right
  now", and the endpoint reported 12 runs where there were 16.

  An empty run directory is now reported, and the existing rule decides what it
  means — running while the parent is streaming, unknown when it is not. The
  neighbouring `forks` directory is still excluded: a run directory is named after
  the child session, and that name is what tells the two apart.

- 52a7115: Show a subagent that is working but has no run directory.

  A child running in a fork of the parent context may never get a run directory:
  its transcript goes to the shared `forks/` folder, and the only trace under its
  own id is what it writes into the project's artifacts directory. Enumeration
  walked directories only, so such a run was missing from the activity list for
  its whole life and after it - measured on a live child, the directory was absent
  for the 90 seconds it ran and stayed absent once it had finished.

  Runs are now found from a live transcript artifact as well as from a directory.
  A run writes its prompt and opens its transcript when it starts and only writes
  `meta.json` when it ends, so those two facts are kept apart: a run with a
  transcript and no report is shown as running rather than done, and its agent
  name is read from the artifact instead of falling back to the generic label.

  Nothing in an artifact names the session that started the run, and the artifacts
  directory is shared by the whole project - measured on one project, two sessions
  with overlapping lifetimes shared 35 artifacts of which 19 belonged to the other
  session. A run without a directory is therefore only claimed while its transcript
  is still being written and the parent is streaming, so a neighbouring session's
  history is never adopted.

## 1.202608.63

### Patch Changes

- d644631: Keep the activity list current, and give the quiet states their shape back.

  The subagent activity list read every transcript and every result in full to
  take a few kilobytes from each — 170MB per four-second poll on a session with
  129 finished runs — and the poll did not wait for the read before starting
  another. The list fell far enough behind that only reloading the page appeared
  to update it. Both readers now read the window they always claimed to read, and
  a request arriving during a read is served once that read finishes.

  The jump-to-bottom button was offset by the same gutter that draws the message's
  right border, so the two edges landed on one line; it is inset from the reading
  column now. The quiet activity markers hugged their words while the dock was
  positioned by coordinates, and stretched into empty bars once it became a row in
  the column; they hug again.

  A run held up by an extension dialog was marked as waiting for an answer and
  captioned "idle" in the same breath, so the one marker that could have said the
  session was stuck said nothing was happening. It says what it is waiting for.

  Adding a project is read-modify-write, and the web server and the session daemon
  each hold their own store over one file, so two overlapping changes could drop
  one of the two projects and a reader could meet a half-written list. Changes are
  serialized and the file is replaced in a single step.

## 1.202608.62

### Patch Changes

- b5795a4: A session is described by one number. The sidebar counted every line in the session file and the transcript counted what it could show, both calling the result "messages": the same session read as 14451 in the list and "of 14397" above the conversation.

  The bar that says where you are appears on a desktop once the panel carrying that identity is collapsed, and keeps its words clear of the buttons beside them by measuring how wide they actually are rather than assuming 58px.

  The activity marker sits below the conversation instead of floating over it, so it no longer covers the line you are reading.

  Copy and resend can be hit with a finger.

## 1.202608.61

### Patch Changes

- The activity marker takes a row of its own instead of floating over the conversation, where it covered lines of tool output and message headers at every scroll position but the very bottom.

  Collapsing the navigation panel on a desktop no longer hides where you are: the shell keeps a line naming the machine, project, workspace and session.

  The context bar keeps its words clear of the buttons beside them by measuring the buttons instead of guessing 58px for three that occupy 120px.

  Copy and resend keep their small drawing but can be hit with a finger.

## 1.202608.60

### Patch Changes

- 2592ffa: Dictation transcribes while you speak. Every part of the streaming path already existed — token, socket, sample capture, partial results — and nothing reached it, so the microphone button recorded a whole clip and uploaded it after you stopped. Pauses, restarts and switching language now appear in the composer as they happen, on deployments configured with a streaming socket.

## 1.202608.59

### Patch Changes

- 4234945: Dictation reaches the transcription service again. The browser refuses `fetch` called with anything but the window as its receiver, and it was being handed to the transcriber inside a dependency object, which made every call a method call on that object: "Could not reach the transcription service: Failed to execute 'fetch' on 'Window': Illegal invocation".

  The activity tab counts what is running rather than everything that ever ran, so a session with nothing in flight no longer shows a number that reads as work waiting for you.

  The conversation stops following the newest message while your finger is down, so a button does not move out from under a tap.

## 1.202608.58

### Patch Changes

- 192c8a9: Messages carry an identity, so a message delivered twice is drawn once. A message reaches the browser through several independent paths — an optimistic bubble, the server's echo, the agent's committed copy, streaming deltas, a history load, the server's queue — and without an identity each path had its own test for "have I seen this?", each with a different blind spot.
- ebfe4af: The button that returns you to the newest message appears when the transcript grows, not only when you scroll. A reply that grew the page produced no scroll event, so a reader who stopped following ended up four screens from the newest message with no way back.

  The drawer's section buttons round to the radius scale instead of being pills, matching the controls around them.

  Messages carry an identity, so a message delivered twice is drawn once.

## 1.202608.57

### Patch Changes

- fd5c2e5: A phone shows one place at a time. The navigation panel had a rule that laid it out inside the navigation view and no rule that removed it anywhere else, so the session list sat above the conversation and left it a strip at the bottom.

  A reply delivered twice is drawn once. Duplicate detection only ever looked at user messages.

  A notice says what retires it. Withdrawing it was decided afterwards by matching the words against a list of known phrasings, so anything the list had not met — "HttpError" among them — stayed on screen while the session replied normally.

## 1.202608.56

### Patch Changes

- 71d076b: Thinking text no longer drops a message that is waiting to be sent. One of the three branches that place streaming text kept the queued messages and the other did not.
- aba5e7b: The unread dot on a project tile no longer sits on the actions button. Both are pinned to the same corner and the dot was offset by a guess at the button's width; measured on the running app, a 7px dot overlapped the button by 5x7px.

## 1.202608.55

### Patch Changes

- 16af0c0: Pinch zoom is off. Pinching moves the visual viewport under the layout viewport, which is the same signal a soft keyboard gives, so the shell shortened itself for a keyboard that was not there. Scale belongs to the app's own control in settings.

## 1.202608.54

### Patch Changes

- 40287ab: The dictation button is the size of the row it sits in. It kept a larger size and an offset from when it floated over the corner of the text.

  The return-to-newest button is no longer painted over by the transcript it floats above.

  The rename control sits beside the name it renames rather than across a status indicator from it.

  Seven rules for elements that no longer exist are gone.

- 5c1bf6e: Component styles live with the component that renders them. A control and its rules were 1109 lines apart in a sheet shared by fifteen components, which is how moving one button left three rules behind it.

## 1.202608.53

### Patch Changes

- d2c23bd: Delivery stages are named rather than compared as string literals at each call site. Restating what "settled" means in twenty-two places is how one of them came to disagree with the rest and draw a queued message twice.

## 1.202608.52

### Patch Changes

- ab2b265: A queued message is drawn once. A bubble the browser had already marked delivered could not be claimed by the server's queue, so the same words appeared twice — once plain, once marked queued.

  Dictation and attachment stay usable while the agent is answering. Both put things into the composer and neither sends anything, so a turn in flight has nothing to do with them.

  The drawer drops its counts of failed, done, stopped and lost work, and the sentence explaining what the activity list is. The section buttons are smaller.

  Background work statuses are a named type rather than loose strings.

## 1.202608.51

### Patch Changes

- 38a675e: A reply is no longer split in two by a message sent while it is being written. Streaming text was appended to whatever line was last, so a message sent mid-reply became last and the rest of the reply started a second assistant message — the transcript showed half an answer, then the message, then the other half.

  Dictation says what it is doing. Every voice state, including a microphone that could not be opened and a permission that was refused, was written only into the button's tooltip, which a phone never shows: pressing the button and getting nothing back was indistinguishable from the feature not working.

  The shell uses the height the browser reports as visible rather than assuming what `100dvh` excludes.

## 1.202608.50

### Patch Changes

- 4305588: A message the agent has not started is drawn below whatever it is working on. It used to be appended to the transcript, which is drawn before the reply in progress, so a message the model had not been given yet appeared above the answer to an earlier one.

  Attach is back inside the composer, in the corner it has always been in. Dictation stays in the row below.

## 1.202608.49

### Patch Changes

- 0192eea: Dictation has no button of its own. Holding the composer starts it, and a control appears only while recording, so there is a way to stop.

  Nothing floats over the composer text any more, so the strip of padding reserved for the buttons that used to sit there is gone.

  The header's actions take less room on a phone. At 393px the bar was exactly full, and every pixel the fixed-size buttons took came out of the words saying which machine, project and session you are in.

  A reply that finishes after you have typed again lands above your new message rather than below it: the bubble the browser draws now carries the moment it was written, which is what placement needs.

  Drawer section names keep their counts. Letting them shrink cut them to "ACTIVITY (...", losing the number.

- 420fee2: The bottom of the page stops sliding off screen. A phone hides its address bar as you scroll, which changes the layout viewport without touching the visual one, and only the visual viewport was being watched — so the shell kept a height the screen no longer had until a keyboard was opened and closed by hand.

  Dictation is a button again. Starting it by holding the composer was tried and taken back: holding a text field is how a phone selects text, and the two gestures fought over the same press.

## 1.202608.48

### Patch Changes

- 2333cd9: Hold the composer to dictate. The dictate and attach buttons floated over the corner of the text area, where they covered what you were typing; attach moves down to the row of controls that already exists.

  On a phone the conversation and the composer are wider. Thirty-two pixels of a 393px screen went to margins; both now use the same, narrower gutter and stay exactly aligned.

  A question card's footer no longer floats over its own options. It used to hide whichever option sat behind it, with no scroll position that showed that option whole.

  The activity summary stops calling deliberate acts failures. A task you stopped reads as stopped, a run nobody can account for reads as lost, and only what actually failed is counted as failed.

- 2333cd9: A queued message is drawn once. Only bubbles already marked queued were matched against the server's queue, so a message still marked sending — the state it holds between leaving the browser and the next status frame — was drawn a second time beside itself.

  The drawer's sections stay reachable on a narrow screen. They refused to shrink, so the selected one scrolled into view and took the others out of sight, which read as the strip disappearing.

- 7e293d0: The button that returns you to the newest message moves to the top right and is square. It used to sit in the bottom right, the corner the composer controls and the activity dock already occupy, shaped like the round buttons beside it.

## 1.202608.47

### Patch Changes

- aebfeb2: The back gesture undoes one trip per press. Opening a tool left two history entries behind, so the first press of every pair appeared to do nothing.

  An error banner stays long enough to read. Retries set and cleared it in quick succession, which resized the column and shoved the conversation twenty-one times in six seconds.

  A custom answer clears the footer that sticks over it, and Back and Next are one size.

  Choosing a session from another workspace takes the project and workspace with it, so the lists beside the conversation describe the same place.

  The session breadcrumb returns to its conversation. Opening Goals, Files or a terminal used to leave no way back.

  Delivery marks report only what is unsettled, so a message the agent has taken looks the same before and after a reload.

  Layers come from one scale. The dialog asking you to sign in again used to open behind the panel you were reading.

## 1.202608.46

### Patch Changes

- fc01946: A session whose turn has finished but whose background work is still running
  now says so in the session list. The server had been sending the count all
  along; the client dropped it while parsing.

  A draft survives a page refresh. It was saved on every keystroke but only read
  back when the session changed, which a refresh is not.

  The activity drawer gets three fifths of a phone screen and keeps its close
  control in view, rather than covering the screen and taking the way out with it.

  Machines and workspaces can be searched, like projects and sessions already
  could. A project with dozens of worktrees no longer has to be scrolled.

  Dialog text longer than the room it was given now scrolls instead of painting
  over the answer buttons.

## 1.202608.45

### Patch Changes

- 659d855: Arriving in a conversation on a touch device no longer raises the keyboard over
  it. Switching session, closing a dialog and restoring a queued message each
  reached for the composer directly, past the rule that was supposed to withhold
  focus.

  The session name now gets the room in a phone header, instead of a few
  characters beside a machine-and-project trail that rarely changes.

  The expanded activity drawer keeps a way back out. It covered the screen, and
  the app header painted over the drawer's own header, taking the only control
  that closes it.

  A message queued while a reply was running stays below that reply. It carries
  the moment it was typed, not the moment it was sent, so ordering by timestamp
  lifted it above the answer it had been waiting for.

## 1.202608.44

### Patch Changes

- 4be2b0f: The terminal no longer shows two scrollbars on a phone. xterm draws its own,
  and the panel was reserving a second, native one that scrolled nothing.

  The session switcher's filter chips now list every project. They previously
  listed only those whose workspaces had finished loading, so the row changed
  under you as the responses arrived.

## 1.202608.43

### Patch Changes

- 0a2947a: Settings ▸ Appearance can now set how large the interface is drawn, from 80% to
  150%, remembered per device. A PI WEB installed as a PWA has no browser zoom
  control to reach for, and browser zoom is remembered per context, so the same
  install could look different depending on how it was opened.

  A session whose turn has finished but which still has background work running
  now says so in the session list, instead of showing the grey dot that means
  nothing is happening.

## 1.202608.42

### Patch Changes

- 280b7e5: On a phone the activity drawer opens as a page rather than a strip above the
  transcript, so a goal's title and tasks are readable instead of clipped.

  The drawer also folds itself again once the work it was opened for finishes,
  instead of staying open for the rest of the chat.

  Opening the session switcher on a touch screen no longer raises the keyboard
  over the list. On a desktop it still focuses the search box, so the shortcut
  and typing still work together.

  Session tiles are as wide as a name needs: the desktop panel showed three
  truncated columns because it used the width chosen for a phone.

## 1.202608.41

### Patch Changes

- d6453e0: A button returns you to the newest message, shown only while it is a screenful
  or more away.

  The "Session daemon unavailable" banner now withdraws itself once the daemon is
  back. It previously stayed until it was clicked, because the self-healing rule
  recognised only one of the wordings the server sends.

## 1.202608.40

### Patch Changes

- d5d7c1a: A self-update started from the pi-web UI no longer leaves pi-web down.

  Restarting a service tore it down and built it up again as separate steps,
  which needs the command doing the restart to survive the teardown. An update
  started from the UI runs inside the session daemon, so restarting the daemon
  killed the updater before it could start anything: both services were left
  unloaded, and KeepAlive does not restart a service that is not loaded.

  launchd now performs that restart itself, so the caller's death partway
  through no longer matters.

## 1.202608.39

### Patch Changes

- ea17c88: The file and git browsers give the list the whole panel until you choose a
  file, instead of splitting the height with an empty viewer. A phone showed a
  short list above two thirds of a screen reading "Select a changed file".

  Session tiles now fit two across on a small phone, and the name may take two
  lines so a half-width tile still shows as much of it as a full-width row did.

## 1.202608.38

### Patch Changes

- 878cb16: Give the session name the room to be read, and lay sessions out as tiles

  Three things a phone made worse. The context row gave every chip the same 42vw,
  so the session name - the one chip that answers "which of these am I looking
  at" - was truncated to "pi-...", while the machine and project names beside it
  were recognisable from a few characters anyway. The session chip now takes the
  width it needs; the row already scrolls, so this costs the others nothing.

  The session switcher listed one session per row, a column of wide, mostly empty
  cards, so choosing between a dozen sessions meant scrolling a list that wasted
  half its width on every row. Sessions are now tiles that take as many columns
  as fit, which is two on a phone and one when there is only room for one.

  Opening the switcher no longer leaves the on-screen keyboard covering the list
  it exists to show. Only text entry is blurred: taking focus off a button would
  cost someone on a physical keyboard their place for no benefit.

- 58ea615: The activity drawer now starts folded and opens when you tap it, instead of
  opening itself whenever work was running or a notification had arrived. The
  folded strip still reports what is happening.

  Session names get room to show in full on a phone, the session list lays out
  as tiles (two columns on a phone), and opening a session no longer leaves the
  keyboard up.

  The "ended without a reply" badge has been withdrawn. It inferred a stalled
  run from the newest record being tool output, but a turn that ends on purpose
  looks exactly the same, so it reported ordinary turns as failures. Runs that a
  restart or crash actually interrupted are still marked, from a record kept for
  that purpose rather than guessed from the transcript.

## 1.202608.37

### Patch Changes

- 75c321b: Hand the browser a short-lived token for live transcription

  Live transcription connects from the page straight to Azure, because putting
  this server in the audio path would add a hop to every syllable for nothing.
  That means the page needs a credential - but not the subscription key, which
  could be used for anything and would be readable by anyone who opened the
  developer tools.

  The key now stays on the server and is exchanged for a ten-minute token. The
  token endpoint is derived from the same config the socket url is, so the two
  cannot drift apart, and an upstream refusal is reported by status without
  forwarding the body of an authentication error to a browser.

- 4008570: Wire live dictation from the microphone to the service

  The last piece: token, socket, microphone and text, sequenced. Audio goes from
  the page straight to the service, because a relay would add a hop to every
  syllable for nothing; the page never holds the account key, only a ten-minute
  token.

  Azure's socket does not carry bare JSON - each message is a text frame of
  headers, a blank line, and a body - so a decoder that assumed JSON would report
  a broken socket for a service that was working. The order is asserted too:
  asking for the microphone before there is anywhere to send audio makes a
  browser request permission it may never use, and stopping keeps only settled
  text, because the half-formed guess on screen is not something the speaker
  said.

## 1.202608.36

### Patch Changes

- 9dd667c: Keep the transcript in the order the messages were made

  Messages were appended as they arrived, and a streaming reply arrives only once
  it has finished. Send something while one is in flight and your own message was
  appended first, so the reply that started before you typed sat underneath it:
  the transcript claimed you spoke first when the record said otherwise.

  Arriving messages are now placed by the timestamp they carry. Messages sharing
  a timestamp keep arrival order, and a message carrying none is appended rather
  than guessed at, so nothing is reordered on no evidence.

- 9dd667c: Support Azure Speech for live transcription

  Azure's socket speaks a third vocabulary: a hypothesis while a phrase is still
  forming, and a recognised phrase once it settles. Its hypotheses re-send the
  whole phrase, so they replace the current guess rather than extending it. A
  turn that recognised nothing is ignored rather than treated as an empty final,
  which would have wiped what had already been dictated.

- 2ddc8e7: Add live transcription using the browser's own recogniser

  The one streaming path that needs nothing configured, so an install can try
  dictation before choosing a service. The browser reports a growing list of
  results where settled entries stay put and the last keeps changing, which is
  neither socket protocol's shape; it is translated into the same delta and final
  events the rest of the code already understands. Interim results are requested
  explicitly, without which nothing arrives until the speaker stops - the batch
  behaviour this exists to replace.

- e3f23ec: Show the workspace's goals on a phone

  Goals lived in the navigation panel, which a phone never shows, so a running
  goal was invisible on the device most likely to be asking what the session is
  working towards. They now appear as a tab in the drawer above the transcript,
  beside activity and notifications, with the same Resume, Pause and Abandon
  controls.

  The tab is offered only when the workspace has a goal, and never takes the
  drawer from work in flight. The drawer itself used to render only when there
  was activity or a notification, which hid goals in exactly the case where
  nothing else was running.

- 60ea5f1: Add the protocol layer for live transcription

  Dictation transcribed only after the recording stopped, so a long thought
  arrived as a wall of text minutes after it was spoken. Live transcription needs
  a different protocol per service, so this adds the part worth getting right
  first: decoding each service's messages, accumulating the text they produce,
  and deciding what an install has actually configured.

  The two services disagree about what a delta means - one appends fragments, the
  other re-sends the whole phrase - so that difference is held in one place
  rather than in the composer. A socket protocol with no token endpoint is
  refused rather than downgraded, because the only other way to authenticate from
  a page is to ship an account key to it.

- 787bbc4: Convert microphone audio into what a transcription socket expects

  The browser hands out float samples at whatever rate the device runs at; the
  services want signed 16-bit integers at a rate they name. Getting this subtly
  wrong does not fail loudly - it produces audio that transcribes as plausible
  nonsense - so each hazard is pinned by a test: the ends of the float range are
  scaled separately, because the usual symmetric multiply overflows a full-scale
  positive sample to the most negative one and is heard as a click on the loudest
  part of a phrase; overshoot is clamped rather than wrapped; and upsampling is
  refused rather than approximated.

- 186f7c9: Say whether dictation will write as you speak

  Batch dictation says nothing until it is stopped; live dictation writes as it
  hears. The control looked identical either way, so there was no way to know
  which one you were speaking into until you had already spoken. It now reads
  "Dictate live" when streaming is configured, and keeps the plain label
  otherwise. Once capture is under way both read "Listening…", because by then
  the mode no longer matters.

- cb7bffe: Stop discarding speech-to-text config on the way in

  The config parser builds its result field by field, so a key it does not name
  is dropped in silence. `speechToText` was never named: an install could write
  the setting, restart, and find no microphone in the composer, with nothing
  anywhere to say the setting had been thrown away when it was read. Dictation
  could not be switched on at all.

  The setting is now parsed and written back, with the streaming protocol
  validated by name. An empty endpoint is rejected rather than stored: a config
  that half-enables dictation produces a control that cannot work, which is worse
  than no control at all.

## 1.202608.35

### Patch Changes

- b3f16c8: Keep attachments on a message that has to be retried

  The offline outbox stored a pending message as text alone, and the replay sent
  text alone, so a message that carried a screenshot came back as prose about a
  screenshot nobody could see. Nothing said so: the bubble replayed and the send
  succeeded. Pending messages now carry their attachments through storage and
  back out on retry, and entries written before this still load.

- 578e548: Stop one send with an attachment from becoming two messages

  Attaching a file is asynchronous: it is read to base64 before it joins the
  composer. Pressing send inside that window sent the text on its own, because
  the composer still held no attachments - and the image, landing a moment later
  in a composer whose text had just been cleared, went out as a second message
  with no body at all. In the transcript that reads as one text message followed
  by a bodiless image, which is why "I only sent it once" looked wrong.

  A send now waits for a file that is still being read, so one submission is one
  message.

- b3f16c8: Show which model and thinking level a subagent run is using

  A fleet of running agents gave no way to tell which was on which model, or at
  what thinking level - the two things that decide what a run costs and how long
  it takes. The run already recorded it as `provider/model:thinking`; the row
  just never showed it. Rows now read "claude-opus-5 · medium", keep the full
  identifier in the tooltip, and say it to assistive technology too.

## 1.202608.34

### Patch Changes

- 83ceb5d: Draw a list row as one surface instead of two boxes glued together

  A row was two separately outlined boxes butted against each other: the body
  carried `border: 1px 1px 1px 3px` and the overflow menu carried `1px 1px 1px 0`,
  so their shared edge stacked into a hard vertical rule and the row read as a
  table cell rather than as one thing to click. Selection painted both boxes,
  which is what made the seam visible in the first place.

  The border, the radius, the background, the hover state and the status rail now
  belong to the row; the parts inside it are transparent. An unselected row has no
  outlined children at all.

- 56d035e: Give the panel collapse handle a hit area you can actually hit

  The control that collapses a side panel is a sliver pinned to the panel edge.
  It declares 18px of width and renders at 14px - the flex host shrinks it to the
  divider column - against a 24px minimum target size, with no hit area beyond
  its own box. The handle stays as narrow as it looks, but now takes a 24px-wide
  target so a pointer does not have to be precise about it.

- a39dd21: Give every button the app's type instead of the user agent's

  None of the shared button rules set a font, so buttons fell back to Chrome's
  13.333px in the platform UI face - a size on no scale, in a face that is not
  the app's. It reads as almost-right, which is why it survived: 13.333px only
  looks wrong beside real 13px text.

  This is the same omission that made the navigation header 56px out of buttons
  nobody had sized, so it is fixed in the shared sheets and held there by a test
  rather than patched per component. No button in the rendered app now falls back
  to the user agent's type.

- 4547f38: Ask one question at a time so the answer field stays above the keyboard

  The question card laid every question out at once. On a phone that made it
  taller than the screen, and the field being typed into sat below the virtual
  keyboard: the only way to read your own answer was to dismiss the keyboard,
  scroll to find the field, and open the keyboard again to keep editing.

  Each question now gets its own step, with Back and Next between them and the
  submit control on the last one. A single question still shows no navigation.
  Measured on a 375x360 viewport - a phone whose height has been taken by the
  keyboard - the card went from 509px to 354px and now fits, with no scroll
  region of its own.

- 7cb8403: Rank the actions in the sessions heading

  Starting a session, deleting old ones and switching into multi-select were
  drawn identically: same border, same background, same text colour, same weight,
  differing only in width. Nothing said which one you normally came here to do,
  or which one destroys something. Starting a session now carries the accent;
  the other two are quiet until hovered, and cleanup warms to the danger colour
  when it is.

- 7cb8403: Clear a lost-connection banner as soon as anything reaches the server again

  The banner a dropped connection leaves behind was withdrawn only when the
  realtime socket reconnected. A failure raised by a request left the socket
  untouched - a phone that slept, a tunnel that blinked, a web process
  restarting - so nothing ever disproved the message and the only way to clear
  it was to reload the page by hand.

  Any successful request now reports that the server is reachable, and the banner
  is withdrawn on that. A real failure is left alone: it is not a transport
  problem and still waits to be read.

## 1.202608.33

### Patch Changes

- d0cc1ec: Make a subagent row read as subordinate to the session that started it

  A child row and its parent were drawn identically - same height, same type
  size, same weight, same colour - with 16px of indent as the only difference.
  Even that inverted: a parent reserves a gutter for its disclosure control, so
  the child's name began 12px further left than its parent's and read as the more
  important row.

  Depth is now marked on the row itself, and the child is drawn lighter rather
  than smaller: the type size stays on the scale while colour and indent carry
  the relationship.

- 6748654: Make the subagent disclosure control findable

  The control that expands a session's subagents painted the same background as
  the row it sat on and outlined itself in a border one shade off the row's own,
  so the only thing separating a control from its surroundings was a line that
  was almost the same colour. It was found by hunting rather than by looking.

  It now carries a tint of its own instead of borrowing the row's, and says
  "Show subagents" or "Hide subagents" on hover as well as to a screen reader.

- 4121924: Say what the goals count counts

  The goals heading carried a bare numeral adrift between the title and the
  refresh control, which stated nothing: a reader could not tell a count from an
  index. It also counted finished goals, so a workspace whose work was over still
  advertised a number. The heading now reads "1 open", sits beside the title, and
  counts only goals that are still open.

- 86c6d70: Shrink the message header to the size of a label

  Every message reserved 47px above its first word for one line of small text.
  The height came from a 32px icon button rather than from the text, so the row
  read as a title bar rather than as a label. The action button is now 24px, the
  WCAG 2.2 AA minimum target size, and the header is 29px. The sticky offset
  moved with it so the role label still shows while a long message scrolls.

- 1275471: Tell a finished run apart from one that stopped owing a reply

  A tool ran, returned successfully, and the run ended there: no assistant
  message, no error record, every request a 200. The dock showed "idle", which is
  exactly what it shows when a run finishes normally, so a turn that vanished and
  a turn that completed looked identical and the only clue was that no answer had
  arrived.

  A recorded tool result with no assistant message after it means the model still
  owes a response. That case now reads "ended without a reply" with its own
  badge, so it can be seen and acted on instead of being mistaken for a finished
  session.

- 5a7d5f4: Stop telling the user an archived child has lost its parent

  Archiving a subagent on its own moved its row into the archived section, which
  is built as a separate tree. The parent was not in that tree, so the row was
  marked an orphan and read "Parent session is not available in this workspace" -
  while the parent sat unarchived one row above.

  Whether a parent exists is now answered against every session in the workspace
  rather than against whichever section the row landed in. A child whose parent
  really is absent is still marked.

- c185945: Operate a goal from the goals panel

  The panel listed goals and their progress but offered no way to act on them, so
  resuming or pausing meant typing a slash command into the composer. Each open
  goal now carries Resume or Pause and Abandon controls that run the extension's
  own commands in the focused session, keeping its audit trail, token accounting
  and goal-focus rules intact. Controls are disabled, with the reason, when no
  session is open to run them in.

- 5f60aa1: Align the navigation and chat headers on one height

  The two headers sit either side of the main divider, so their bottom borders
  read as one horizontal rule - except they were 56px and 36px. The rail was
  taller because its buttons were never given a size and inherited the user
  agent's 31px. Both headers and the rail's controls now size from shared
  panel-header tokens, so the rule lines up and stays lined up.

- f3c7d53: Let the conversation use the width of the screen, and keep the status dock in it

  The transcript was capped at a 78ch reading measure and centred, so a wide
  monitor showed a narrow column between two large empty margins. The column now
  takes the width it is given and keeps a gutter at each edge. The status dock
  was positioned against the viewport rather than the column, so "idle" sat far
  to the left of every message it described; it now measures from the same
  gutter. Transcript, composer and dock share one token, so they line up at every
  window size instead of by coincidence.

- 8ea5d9c: Name the browser tab and the navigation header after the focused context

  Every tab and every panel header read "PI WEB", which is the one thing a reader
  already knows. With several sessions open in several tabs, nothing in the tab
  strip said which was which. Both surfaces now name the focused context - the
  session being read, else the workspace, project, or remote machine - and fall
  back to the product name only when nothing is selected.

## 1.202608.32

### Patch Changes

- e8309cf: Stop question and dialog cards from scrolling inside the transcript. Long asks and confirmations bounded their own body, so a card sitting in a scroller got a second scroller inside it: reading a plan crossed a scroll boundary mid-sentence and the content appeared to jump in and out of its own box. The cards now grow with their content and pin the answer controls to the bottom of the viewport instead, which is what kept the buttons reachable in the first place.
- e8309cf: Let the composer's trigger characters read as a hint. The empty field said "Message pi… / @ #", running the three affordance characters into the sentence where they looked like stray punctuation. The prompt now sits at the reading edge with the triggers grouped quietly at the trailing edge.

## 1.202608.31

### Patch Changes

- 27e7d71: Let a queued message sent by another client be recalled. A message queued over the API or by a different browser carries no clientMessageId, so its synthesized transcript row fell back to a `queued:kind:text` key that never matched the server's queue: the row was drawn as an ordinary user message - no gold waiting mark, no recall action - even though the server's recall accepts such entries by kind and text. The row is now matched against the queue the same way the server recalls it.

## 1.202608.30

### Patch Changes

- 0d8b330: Accept the home-directory shorthand everywhere a working directory is compared. A session created or recorded with `~/code` used to be invisible to a client asking for `/Users/<name>/code`: the request boundary rejected the tilde outright, stored headers kept it verbatim, and the equality check resolved the two forms differently. The request and stored-path boundaries now expand a leading `~` to the daemon user's home directory, so the shorthand and the absolute form address the same sessions.
- dcb2057: Stop the mode hint from covering the composer. While a session compacts (or a shell command is queued) a green pill floated over the editor's bottom-right corner, exactly where typed text sits, and hid whatever the user was typing. The hint is now an in-flow row above the text box that pushes the editor down instead of overlapping it.

## 1.202608.29

### Patch Changes

- 72beed6: Give the composer the transcript's reading column. On a wide screen the messages were supposed to sit in a centred 78ch column while the input box stretched edge to edge, but the centring `margin-inline: auto` was written with the same specificity as the message margin shorthand that followed it, so the shortcut always won: the transcript pinned to the left edge (it never centred at any width) and the composer spanned the whole window - two unrelated columns. The message margin now centres explicitly, the composer's footer joins the same 78ch measure, and a live check mounts a real chat-view and prompt-editor to hold the shared edge.

## 1.202608.28

### Patch Changes

- de2877a: Keep a failed send where it happened. When a message could not reach the server the bubble was withdrawn and only a bare error banner remained: the text vanished from the transcript, so the natural reaction was to retype it, and when the automatic outbox retry then landed, the message ended up sent twice. The bubble now stays in place marked "Not sent", and the outbox retry reuses the message's own correlation id, so the retry revives that same bubble - it reads "Not sent" while the network is down, then advances to sent once the retry lands. One message, one bubble, one place to look. A genuine server rejection still withdraws the bubble, because the composer restoring the text is the actionable home for it.
- dd08971: Follow a queue that grows into the transcript. A message sent from another device or an injected command reaches this browser through the session status, not through the message list, so its queued row appeared in the transcript below the fold while the view stayed where it was - the row was there but out of sight. The view now follows the queue down when it grows, and stays put when a status refresh just re-reports the same queue.
- de2877a: Keep long dialogs on the phone screen. A goal plan with its tasks and verification contracts could stretch a confirm dialog to thousands of pixels, pushing the Yes/No buttons and the whole choice list far below the fold - the card did not bend, so there was nothing left to reach. Long messages, choice lists, and long question sets now scroll inside the card, and the answer controls stay on screen.
- 139c232: Enlarge a pending image attachment. The thumbnails next to the composer were inert pictures: tapping one did nothing, and a keyboard user had no way to see the image at full size. Each thumbnail is now a real button that opens the image in its own dialog, with the close action reachable by keyboard and by Esc, and the backdrop clickable to dismiss.
- 520a60c: Show queued messages in one place only. The queued-message panel listed messages the transcript already draws, so a message waiting behind a busy turn read twice on the same screen — once in gold in the conversation, once again in the panel. The panel is gone; every queued message is drawn in the transcript, marked, in the order the queue will send it, and the only thing kept beside them is a slim strip with the count and the clear-queue action.

## 1.202608.27

### Patch Changes

- 09e974c: Stop reporting a normal message as a fault. A message just typed into this browser has no server metadata yet, and the header said so out loud — "No Pi message metadata available", in the place a timestamp normally sits, on every queued message and every message whose send had failed. Having no metadata yet is that message's ordinary state, not something worth announcing, so the header now says nothing at all until there is something to say.
- 81db086: Stop resurrecting subagent runs that already stopped. An active parent turn was treated as proof that every unfinished child was still working, so typing a message turned a graveyard of long-dead runs back into "12 running". Measured on a real session, children that were still alive had been quiet for under a minute and the dead ones for at least 139 minutes, so the quiet separates them and the parent's own state never did. A busy parent now widens that window instead of overriding it. A run that started, wrote, and then went silent without recording an outcome reads as "Stopped" rather than "Unknown", which said only that the outcome could not be read — as true of a run still in flight as of one that died.

## 1.202608.26

### Patch Changes

- 88c92ec: Read a background task's log without it becoming something the agent said. Opening a task or a subagent run from the activity list wrote its output into the transcript as a tool message: a turn that never happened, attributed to the agent, appended again on every click and gone on the next reload. A log is a file, so it now opens in a view of its own and the conversation is left alone. A task whose log file exists but is still empty used to look readable and then appear to do nothing at all when opened; the viewer now says the log has not been written to yet.
- 644ba9d: Keep the model's name readable on a phone. The button naming the current model declared an ellipsis it could never draw: as a flex box its text wrapped instead, and the fixed height cut the second line off mid-name. The provider prefix now gives way first, so "anthropic-merchant/claude-opus-5" narrows to "anthr… claude-opus-5" and the model id — the part that names the choice — survives down to the narrowest screen, with the whole name on hover. The drawer's tabs also scroll sideways with their scrollbar hidden: two tabs need more room than a phone gives them, so the second one was simply absent. They now fade at the edge like the workspace tool tabs and the context bar already did, from one shared implementation.
- 644ba9d: Stop listing runs that never happened. A subagent that died before writing anything left behind the empty directory the tool had made for it, and a neighbouring `forks` directory holds conversations rather than runs; both were reported as agent runs. They claimed to be "running" for as long as the parent session was, counted themselves into the drawer header — five phantom runs made it read "Activity · 5 running" while nothing was running — and answered "No output for this subagent run" in a red banner every time one was opened. A directory is now only a run when it has left an attempt to read or a result to show. A real run that still has nothing to show opens empty and says so instead of raising an error, and a run that genuinely could not be reached still reports that.
- 3827ecd: Keep a resting subagent in sight. A subagent has no "done" of its own: it rests at "idle" between turns and can still be resumed. The activity list treated everything that was not actively working as finished, so an idle child was folded away under "Show N finished" and, in the full history, sank below every completed run because it carries no start time to sort on. A live session you could still open read as work that had ended. "Finished" now means only the states that really are terminal — done, failed, error — while the strip's "N running" count still reports just the work happening at this moment.
- 3827ecd: Find a model by naming the model and its provider. Searching "opus-5 merchant" returned "No matching options" even though `anthropic-merchant/claude-opus-5` was right there under "opus-5", because the search asked for the words as one unbroken run of characters and "claude-opus-5 anthropic-merchant" never contains "opus-5 merchant". The same model is served by several providers, so naming both is exactly how you tell them apart. Each word is now looked for on its own, so word order and whatever sits between them stop mattering. The action palette and the auth provider list shared the same matcher and the same blind spot: "sessions clean" now finds "Clean Up Sessions". A one-word search behaves as before, and each further word can only narrow the list.

## 1.202608.25

### Patch Changes

- 6cd3181: Say what an aborted turn was doing when it stopped. "Model response failed: This operation was aborted" is equally true of a cancelled turn, a tool that hung, and a stop the reader pressed — so on its own it left the reader to reconstruct which. The failed message still carries the tool it was calling, so the line now names it: "(stopped while running bash)", or "(the turn was stopped before it finished)" when no tool was in flight.
- 6cd3181: Adapt the transcript to the screen it is on. On a wide display a message stretched the full width — about 150 characters a line at 2560px, where the eye loses its place returning to the next line — so the reading column is now bounded near 78 characters and centred. On a short one (a phone with the keyboard up, ~400px) the composer's input area is allowed to shrink so the transcript keeps more than a couple of visible lines.

## 1.202608.24

### Patch Changes

- 420c376: Say why terminals will not start when node-pty's helper cannot be repaired. The runtime repair for node-pty's missing execute bit can only work where the install is writable; on a read-only one — a nix store path, an image layer — it failed silently and left node-pty to report `posix_spawnp failed.`, which names neither the file nor the cause. The failure is now remembered and attached to the error the terminal reports, naming the helper and where the bit has to be set instead.

## 1.202608.23

### Patch Changes

- a43a26d: Keep the pictures with a prompt that is waiting to be sent. A session's queue carries the text of a pending message and nothing else, so a prompt that was mostly a screenshot waited as an empty-looking line. The images now travel with the message's own bubble, where they render as thumbnails and open full size like every other image in the transcript.
- 6544640: Let the activity surfaces change state visibly rather than instantly. A row going from running to done, the status dock moving between idle, working and asking, and the drawer's tabs and filters changing selection all switched colour between one frame and the next, which reads as a flicker rather than as something happening. They now ease over the project's own motion tokens — colour only, so nothing moves position — and collapse to no transition at all under `prefers-reduced-motion: reduce`.

## 1.202608.22

### Patch Changes

- 0ded077: Say why adding a project did not work, where it was attempted. A failure was reported through the global banner while the dialog stayed open in front of it, so submitting a path that does not exist looked like the button did nothing — and the message, when it could be seen at all, was a raw `ENOENT ... realpath` string. The dialog now shows the reason itself, in words that name the next move ("Tick 'Create the folder if it does not exist'"), and the button reports that it is working.
- 3aa8eac: Show pending messages in the order they will be sent. A message this browser sent appeared as a bubble in the transcript while one queued anywhere else appeared in a panel drawn below the whole transcript — so a message sent seconds ago sat above one queued minutes earlier. Every pending message is now drawn in the transcript, ordered by the queue itself; the panel keeps the count and the clear action instead of repeating their text.
- 3d1d3f2: Keep the Add project buttons on screen. The dialog never bounded itself to the viewport, so a long list of folder suggestions pushed its footer — the only way to finish adding a project — below the fold on a phone, and further still once the keyboard opened. It now uses the same viewport bound the other dialogs already set, and scrolls its body instead of growing past the screen.
- 63ad445: Stop declaring a thinking subagent dead. Liveness was inferred from how recently the child wrote its transcript, with a ten-minute window — but a child writes only when it calls a tool, so four reviewers reading a long document (silent for 15 minutes) were all reported as `unknown` and the drawer said "Nothing running right now" while they worked. Whether the parent turn is still running is a fact rather than an inference, and it now settles the question: a run with no result, spawned by a turn that has not returned, is running. The mtime window remains only as the fallback for a run whose parent has already gone idle.
- c609d53: Stop colouring every system line as a fault. A background task that finished with exit code 0 was reported in danger red, which reads as a failure at a glance; system lines now use the muted tone and red stays for actual errors.

## 1.202608.21

### Patch Changes

- 2bd7b9b: Accept long extension-dialog prose in the browser. The daemon already bounds a dialog's title and message by the prose limit, but the client parser still held them to the tighter label limit, so a dialog with a long title failed session-status parsing and replaced the chat with "String field exceeds limit: title".

## 1.202608.20

### Patch Changes

- 403eb3a: Give the drawer's "Show N finished" control its full touch height. The coarse-pointer rule that raises it to 44px was written earlier in the stylesheet than the 30px base height it overrides, and a media query adds no specificity, so the base height won — the control stayed 30px on every touch device. Measured in a real browser; a unit test cannot see a cascade order.
- 9be94f8: Let an extension dialog carry the decision it is asking about. Titles and messages were bounded like the labels a user clicks (1,000 characters), so a dialog whose body is genuinely long — a goal proposal, a migration plan — was rejected outright, even though the card is built to render exactly that shape by splitting the first line into the heading and scrolling the rest. Prose now has its own, larger bound; option labels and placeholders keep the tight one.
- 491d216: Stop expiring extension dialogs by default. `extensionDialogsTimeoutMs` now defaults to `0` (wait for an answer) rather than five minutes. An expired dialog is settled with its kind's cancel value, which the extension cannot tell apart from a deliberate dismissal — so reading a long proposal on a phone for five minutes silently discarded it and reported it as the reader's own choice. A positive value still restores the safety valve, and dialogs are still settled when the run they belong to ends or is stopped and when the session ends.
- da4ec10: Stop reporting a session that is waiting for you as idle. A run parked on an extension dialog — `ctx.ui.confirm`/`select`/`input`, including the update prompt that cancels itself after a few minutes — was shown as idle in the status dock, and was left out of the waiting set the session list and quick switcher read, because both surfaces looked only for an `ask_user` question set. Both now ask one question ("is this session waiting on the user?") that counts either kind.
- 4f9e0a7: Open the conversation a shared link names, on a phone too. A narrow layout opens on the session list because it cannot show the list and the chat at once — but a link that already names a session has made that choice, and ignoring it left the reader in the list with the named session one tap away, while the same link opened the conversation directly on a desktop.
- 19c9db4: Say which step is which on a first screen. With no project chosen, the context bar read "Local | Choose | Choose": three steps sharing the bar are 103px wide at 1440px, under the container query that hides their labels, so nothing distinguished the project from the workspace. An unset step now names what it would choose.
- 6b43206: Leave a failed send in exactly one place. A send that failed put the message in two: the optimistic bubble stayed in the transcript reading "Not sent" while the same text was handed back to the composer — and the outbox, the one mechanism that retries by itself when the connection returns, was never reached, because the controller reported the connectivity failure instead of throwing it. A dropped connection now goes to the outbox and the bubble is withdrawn (so a successful automatic retry cannot end up sitting under a stale "Not sent" copy of itself); any other failure hands the text back to the composer, and the transcript keeps nothing.
- 500cb3d: Let session rows see a pending dialog too. The shared classifier every row and the quick switcher read counted only an `ask_user` question set, so a session blocked on an extension dialog was listed as idle. The rule now lives in one place, next to the rest of the session-state classification.
- b56139c: Tell the reader a workspace has no sessions yet. The list rendered its heading and then blank space, so the only way forward was a control in the heading the eye had already passed.
- 09867f0: Let a running subagent say what it is doing, and open. The reader that summarises a child's transcript looked for `content` on the transcript line, but pi writes the model message wrapped: `{"type":"message","message":{"content":[…]}}`. Nothing matched in any real transcript, so a run that had not written its result yet reported no steps: its row showed only "working", and opening it answered "No output for this subagent run" — which is every run while it is still running. The existing fixtures used the flat shape the reader assumed, so they agreed with the bug.

## 1.202608.19

### Patch Changes

- Sharpen the session activity drawer: the elapsed-time counter no longer re-announces itself to screen readers every second, "Show N finished" counts within the active filter instead of promising rows the filter hides, opening the drawer from the status dock keeps the filter you chose, the turn clock resets when you switch sessions, running rows are distinguishable from finished ones, and a short viewport (a phone with the keyboard up) always keeps at least two rows visible instead of collapsing to a header. Every control the drawer added now meets the 44px touch height the design tokens declare, and its small print meets AA contrast.
- Make the session activity drawer answer "what is running now". The list is ordered by what is live rather than by which of the three lists a row came from, shows only running work until the history is asked for ("Show N finished"), labels each row with its kind, and offers kind filters (subagents, agent runs, tasks) once more than one kind is present. The tab reports live work — "Activity · 2 running" — instead of the size of the history, and the status dock's background-work pill is now a control that opens the drawer on exactly that work.
- Give the screen to the input being used. While a question form or an extension dialog field has focus, the message composer collapses to a single line that restores it (and shows the start of an unsent draft), the answer box grows with the answer instead of keeping a long reply behind a three-line slot, and the floating status pill no longer sits on top of the field being typed into.
- Stop leaving a question form open that nobody is waiting for. A message queued before `ask_user` ran was delivered by the agent the moment the ask ended the run — milliseconds after the form appeared — and nothing voided the ask, so the form stayed on screen while the model read the queued message and reported the questions unanswered. Any user message entering the transcript now closes an open ask the same way a message sent while the form is on screen already did, and the model is told without being woken.
- Show background task durations that actually advance. The row comparison ignored the duration, so a running task froze at the elapsed time it had when its row first rendered - a number that answered "is this stuck?" incorrectly rather than not at all.
- Fix the composer that yields space to a question form. Focus moving inside a shadow tree is not redispatched to the host, so the listener never fired for pointer or touch users; collapsing then removed the editor's host from the DOM and the editor was not rebuilt on expand, leaving an empty input strip with the draft out of sight. The listener now sits on the shadow root, the editor is torn down and reseeded from the draft across collapse, and focus leaving the form - or the form closing - restores the composer.
- Let the end-to-end suite run against a locally started dev stack: the web container it writes workspace fixtures into is now `PI_WEB_E2E_WEB_CONTAINER`, matching the existing override for the session-daemon container, instead of a name only the upstream CI stack uses.
- Repair node-pty's `spawn-helper` before the first terminal starts. node-pty publishes the macOS helper without its execute bit (microsoft/node-pty#850, still unfixed on the `latest` tag), so package managers that preserve tarball permissions install a helper that cannot run and every terminal fails with `posix_spawnp failed` while nothing explains why. The execute bit is now checked once per process at the moment a PTY is spawned, which works however the package was installed - an install hook would not, because npm 12 does not run a package's own lifecycle scripts unless the installing user allows them.
- Stop leaving a dropped-connection error on screen after the connection is back. `TypeError: Failed to fetch` (and Safari's and Firefox's wording for the same thing) is now recognised as a self-healing transport failure, shown as "Lost connection to PI WEB. Reconnecting…", and withdrawn as soon as the realtime socket reconnects rather than waiting to be dismissed by hand.
- Record deployment environment variables in the services `pi-web install` writes. A service manager does not inherit the installing shell's environment, so `PI_WEB_UPDATE_COMMAND` and `PI_WEB_UPDATE_REPO` were lost on launchd and the update surface reported "no checkout to update" on a machine that was configured correctly. Only those two deployment-scoped variables are captured, so a one-off port or scratch data directory in the installing shell is not baked into long-lived service files.
- Notice a dead connection while the tab is still open. A socket dropped by a proxy, a NAT table or a tunnel stays OPEN in the browser and fires no close event, so the page silently stopped updating until it was reloaded; the staleness check that catches this only ran when a hidden tab came back. It now runs every 15 seconds while the tab is visible, the browser's `online` event retries at once instead of sitting out a backoff window measured against a network that no longer exists, and reconnect delays carry jitter so a daemon restart does not aim every tab at it in the same millisecond.
- Say how long the current turn has been running. A turn that has been going for hours looked exactly like one that started a second ago, which is how a session held open by a background process reads as "still thinking" all night while every message typed into it queues behind it. The status dock now carries the elapsed time and marks a turn that has passed ten minutes.

## 1.202608.18

### Patch Changes

- Repair node-pty's `spawn-helper` before the first terminal starts, not only on install. Install hooks are not dependable — npm 12 refuses to run a package's own lifecycle scripts unless the installing user allows them — so a globally installed PI WEB still failed every terminal with `posix_spawnp failed`. The execute bit is now checked once per process at the moment a PTY is spawned, which works however the package was installed.
- 62f704a: Add a search box to the provider selection list in the authentication dialog, so long subscription/credential provider lists can be narrowed by name or id. The search also applies to the stored-credential removal step.
- 2d60542: Make `pi-web doctor` exit nonzero when an installed Web/UI or session daemon component is unavailable or stale (restart needed), instead of only reporting it in the version section. Machines with no PI WEB services installed keep the previous informational behavior.
- Keep the test suite green on Node versions that ship experimental Web Storage. Node's flag-gated `localStorage` outranks the one the DOM test environment installs and throws on use, and its `sessionStorage` is shared by the whole process, so DOM cleanup crashed and module-level caches leaked between tests. Each test now gets its own storage. Several tests also assumed a temp directory that is not a symlink and a Linux-only detach path, which made them fail on macOS.
- 53006c1: Trim surrounding whitespace from the path when adding a project, so the stored project matches the path the trust preview showed and no whitespace-padded folder is created.
- e31d283: Fix the Add Project dialog showing "Loading folders…" forever without folder suggestions once a path was typed.
- 7344b31: Fix the prompt editor caret height before any text is entered, and keep the caret and selection highlight colors readable in every theme.
- 321de5d: Honor pi's global and project `enabledModels` settings in session model selection and cycling.
- 3369cc9: PI WEB now always honors pi's project-trust model; the `respectProjectTrust` opt-in (env var and config key) is removed. At session start a workspace's project-local `.pi/` resources load only when the workspace is trusted, resolved the way `pi` resolves it with no browser prompt: a saved decision in the agent directory's `trust.json` wins, a user/global extension may decide through the `project_trust` event (and request that the choice be remembered), and otherwise `defaultProjectTrust` applies — with `ask` or no decision a workspace is untrusted, matching headless `pi`.

  You can trust a workspace from the new workspace-menu toggle or when adding a project; both link to the project-trust documentation instead of spelling out the details in the UI. The trust routes are federated, so the toggle reads and stores the decision on the machine where the workspace runs.

  This is a breaking change for existing projects without a saved trust decision: after this release they become untrusted by default, so their project-local `.pi/` resources — settings, extensions, skills, prompts, themes, SYSTEM.md, APPEND_SYSTEM.md — do not load until you trust the workspace (workspace-menu toggle) or set `defaultProjectTrust` to `always`.

- 6db7a72: Report the Pi coding agent version in use: the Info panel and its diagnostics action now show the Pi version loaded by each PI WEB component (flagging when the session daemon runs a different one), the status/version API exposes it per component, and the `pi-web` CLI version report prints it.
- Make the create controls findable on a phone. The project and session controls were a bare "+" glyph and now carry their label again ("Add project", "New session"), and the machines list gained the "Add machine" control it never had. On narrow screens a section heading with no controls is hidden, so the machines section previously had no heading and no way to add a machine at all outside Settings. The machines section, the machine step of the context switcher and the mobile machine crumb now appear whenever a machine exists rather than only when there are two, so a single-machine install can still rename this device or add another.
- 679a956: Add an Enabled / All models toggle to the session model picker. All-models mode lists the machine's full model catalog — enabled models first — with a per-model checkbox that adds or removes the model from Pi's enabled-models list (the same setting the Pi TUI edits), and search keeps filtering in both modes. Picking a model keeps its current behavior.
- Repair node-pty's `spawn-helper` on install. node-pty publishes the macOS helper without its execute bit (microsoft/node-pty#850, still unfixed on the `latest` tag), and package managers that preserve tarball permissions install a helper that cannot run — every terminal then fails with `posix_spawnp failed` and nothing explains why. PI WEB now restores the execute bit after install. The step is idempotent, silent when there is nothing to fix, and never fails an install.
- 1e52e0b: Recognize Relay handoff session names whose leg identifiers contain letters or dashes.
- b4f68fb: Fix `pi-web restart` on macOS reporting success while LaunchAgents could disappear: the CLI now waits for each `launchctl bootout` to finish unloading before re-bootstrapping the service instead of racing launchd's asynchronous teardown, and the install path settles the same way. `pi-web start` and `pi-web restart` now also verify on macOS and Linux that each service is actually running and responsive (web/API endpoint, session daemon health), exiting nonzero and naming the unready service instead of succeeding silently. These readiness checks and `pi-web doctor` automatically use the custom config path persisted by `pi-web install --config` unless the command is invoked with a nonempty `PI_WEB_CONFIG` override, and fail safely when the service manager has a conflicting loaded definition; malformed systemd environment entries are rejected without stalling lifecycle commands.
- Show subagents and background tasks as they start. The activity list was read only when a session was selected, so a subagent requested in the conversation already on screen stayed invisible until the reader switched sessions and came back. The open session now refreshes its activity while its tab is in front, and stops when the tab is hidden. The status dock no longer reports "idle" while this chat's own background work is still running.
- Replace the stacked activity strip and notification tray above the transcript with one foldable, tabbed session drawer. Activity and Notifications are now separate tabs sharing the space instead of competing for it, the drawer explains what "Activity" means, and it stays folded to a single summary line ("Activity (2) · 2 done") unless something is running, something failed, or a notification arrived. Rows no longer look like assistant messages, a long subagent task no longer inflates a row to half the screen, and the list scrolls within a bounded height on short phone viewports.

  Fix machine renaming: the Settings → Machines rename form never appeared because its state was not reactive, and the local machine had no row menu at all. Every machine now offers Rename from its row menu in the machine list, including the local one, where the new name is stored as a display alias.

- Show subagent tool runs as what they are. A run's directory is named after the child session while its results are filed under the subagent tool's own run id, and PI WEB assumed the two matched: every finished run showed as "Unknown" with the generic name "subagent", lost its task and model, and could not be opened because its result looked absent. The two are now joined through the name the child session records for itself, so a finished run shows its agent, its verdict, its task and its output. Runs with no result file yet — including ones still going — open their own transcript instead of nothing.

## 1.202608.1

### Upgrade warnings

- **Browser plugin API v1 → v2:** browser plugin entries must now declare `apiVersion: 2`; v1 entries are rejected without a compatibility shim. The deprecated browser-v1 aliases were removed: use `refreshWorkspacePanels()` with `onInvalidate()`, the provider-authored `workspace.label`, and `workspace.provider.metadata` instead of `isGitRepo`, `isGitWorktree`, or top-level `workspace.branch`. The `plugin-api/unstable` package export is gone, and browser packages must declare a safe `browserRoot` with canonical relative module paths. The server plugin API stays on v1. Update any installed browser plugins when you update PI WEB.
- **Federated deployments must upgrade together:** machine federation breaks across versions in both upgrade orders. The workspace listing route now answers with a provider resolution object, so an older gateway cannot open any project on an updated machine and an updated gateway cannot open any project on an older machine (the machine still reports online and its settings, files, terminals, and sessions still load). Older gateways also lose Git status/diff on updated machines, and workspace deletion requires a host-issued confirmation from the same release. Upgrade gateways and remote machines together, then manually restart `pi-web-sessiond.service` on each target and reload the browser — a web/API restart alone is insufficient.
- **Requires Pi Coding Agent `>=0.84.0`:** update Pi before updating PI WEB.
- **Breaking configuration change:** the `agent.command` config key and `PI_WEB_AGENT_COMMAND` no longer do anything, and `PI_WEB_AGENT_DIR`, `PI_WEB_AGENT_SESSION_DIR`, and `agent.dir` are deprecated aliases of `PI_CODING_AGENT_DIR` / `PI_CODING_AGENT_SESSION_DIR`. Deprecated inputs still work in this release but show a non-dismissable UI warning and will be removed in a future release — rename the environment variables and delete `agent.*` from your PI WEB config now.
- **Restart the session daemon after upgrading** on every machine: the machine status indicators, the new subsessions default, and the Pi runtime changes only take effect with a session-daemon restart.
- **Tracked subsessions are now enabled by default:** agents receive the `spawn_subsession` / `list_subsessions` / `check_subsession` / `read_subsession` / `yield_to_subsessions` tools out of the box. Set `subsessions: false` or `PI_WEB_SUBSESSIONS=0` to opt out.

### Patch Changes

- 676815f: Keep `PI_CODING_AGENT_SESSION_DIR` visible to agent processes: when a deployment overrides the session storage directory, `pi` CLIs started from sessions, terminals, and subsessions now use the same session store as the session daemon instead of silently falling back to the default store.
- 180d71a: Send a provider login prompt or selection only once: pressing Enter again, or choosing another option, while the previous response is still being sent no longer submits a duplicate response that could lose the race and report an expired login request. Cancelling the login stays available while a response is in flight.
- 4471e80: Add semantic colors to session-tree kind badges so conversation entry types are easier to distinguish.
- d388375: Keep the session selection toolbar compact by showing the selected count in the clear action and right-aligning bulk session actions.
- 71f0eab: Allow subscription (OAuth) login and logout for federated remote machines from the gateway web UI. Provider discovery, login flows, and credential removal stay bound to the machine where the operation began, even if the selected machine changes while a request is pending. Older pending provider lookups cannot replace or close a newer login/logout dialog or flow. The dialog explains that the provider's redirect page will not load in your browser so you can paste the full redirect URL back to complete the login.
- 42ee6ed: Fix workspace (worktree) removal failing immediately with "Failed to start workspace removal: HTTP request cancelled". A request carrying a body is no longer mistaken for a disconnected client after its body has been read.
- 2dc27b7: Keep error messages readable. The error banner now stays until you dismiss it with its new dismiss button, another message replaces it, or the action that raised it clears it, instead of being wiped by an unrelated background refresh.
- 109ea72: Make the working, terminal, and unread indicators in the machine, project, and workspace lists reliable. Each machine's session daemon now decides which projects and workspaces a running session or terminal belongs to and publishes one status snapshot for the whole machine, so the browser shows the same state everywhere instead of matching directories on its own. Indicators for a machine appear once that machine runs a PI WEB version with this change and its session daemon has been restarted.
- 327df80: Give the web UI's custom overlay dialogs (authentication, settings, session cleanup, command picker, action palette, project/machine dialogs, and the session tree navigator) a shared modal surface: dialogs now take focus when opened, Escape and backdrop presses close them consistently, Tab focus stays trapped inside the dialog, and focus returns to the element that was focused before the dialog opened—even when stacked dialogs close out of order. Global application shortcuts pause while a dialog is open. The authentication dialog also supports ArrowUp/ArrowDown/Enter navigation through its option lists, matching the action palette. In the session tree navigator's second step (continuing or forking from a selected entry), a backdrop press now steps back to the tree — matching Escape — instead of closing the dialog outright.
- d8253a0: Upgrade the bundled Pi coding agent to 0.84.1 and require Pi Coding Agent `>=0.84.0`, so update Pi before updating PI WEB. Pi 0.84 makes provider logins, logouts, and catalog refreshes local-only and cancellable by default, so PI WEB no longer forces offline mode while creating its shared model runtime; bounded network catalog refreshes remain confined to the background refresher.
- 0085967: Always run sessions on the bundled Pi runtime and resolve Pi's agent state directory from Pi's own environment variables. **Breaking configuration change:** the `agent.command` config key and the `PI_WEB_AGENT_COMMAND` environment variable no longer do anything (they never replaced the embedded runtime), and `PI_WEB_AGENT_DIR`, `PI_WEB_AGENT_SESSION_DIR`, and the `agent.dir` config key are now deprecated aliases for `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR`. Deprecated inputs are still honored for this release and surface a non-dismissable warning in the UI that names each input and its replacement and clears once you remove them; support will be removed in a future release. Migrate by renaming the environment variables to their `PI_CODING_AGENT_*` equivalents and deleting `agent.*` from your PI WEB config. `pi-web doctor` and the status/update flow now probe the `pi` command on `PATH` directly, and the session daemon exports the resolved state directory to everything it starts, so terminals, the bash tool, and agent-started `pi` processes all use the same directory as your sessions.

  Starting a second PI WEB instance against state owned by a live instance now fails loudly at startup with an actionable error naming the owner and the distinct `PI_WEB_DATA_DIR` / `PI_WEB_SESSIOND_SOCKET` / ports to set, instead of silently sharing state. Sessions carry `PI_WEB_SESSION=1` and receive environment facts explaining they run nested inside PI WEB, including the precautions for running another instance and for restarting services (web before sessiond); agent-spawned processes now inherit the daemon's `PI_WEB_*` environment, and the startup environment scrub removes only `NODE_ENV` and `PORT`.

  Restart the session daemon after upgrading.

- a625a43: Add safe inline workspace file previews for images, HTML, PDF, and rendered Markdown, plus attachment downloads for other files. Text-based formats (HTML, Markdown, and SVG) open as raw source and offer a Raw/Preview control; the chosen mode is remembered on this device, carries across files, and travels in the URL so shared links and browser Back/Forward restore the recorded view.
- fbe6cf9: Add a two-step session tree flow that first selects a history entry, then either continues from it in the same session or forks it into a separate session while leaving the original unchanged. Forking works for local and connected machines; user messages fork from before the entry and restore their text, when present, as the new session draft.
- 568c205: Keep cached session-list rows consistent with the transcript files they describe. When a session file has changed, its row is now rebuilt from a complete pass over that file instead of folding only the newly appended lines onto state kept from an earlier pass, so a row can no longer keep showing details that were overwritten earlier in the file. Unchanged files are still not re-read at all, and message bodies that cannot affect a row are still skipped without being decoded or parsed. This has a cost worth stating plainly: since 1.202608.0 a changed file was re-read only from its previous end, so refreshing a workspace while one of its sessions is actively being written now re-reads that whole transcript rather than just its new tail.
- c9aee67: Tracked subsessions now always run in the working directory of the session that spawned them, so a tracked child always appears in its parent's session tree instead of possibly landing in a workspace where you would not see it. `spawn_subsession` no longer takes a `cwd` parameter, and a request to start a tracked child in a different directory is refused with an explanatory error rather than quietly started somewhere else. To get work done in another workspace, either tell the child to work there, or use `spawn_session`, which can still start an independent session in any project workspace.
- bc4cad9: Enable tracked subsessions by default. Agents now receive the `spawn_subsession`, `list_subsessions`, `check_subsession`, `read_subsession`, and `yield_to_subsessions` tools out of the box; set the `subsessions` config key or the `PI_WEB_SUBSESSIONS` environment variable to `false` to opt out. Tracked subsessions still require `spawnSessions` (also on by default). Restart the session daemon after upgrading for the new default to apply.
- 989439a: Add trusted server-backed workspace provider plugins. Bundled Git now uses the same public lifecycle, claim, JSON backend, removal, federation, and diagnostics contracts available to installed third-party providers; PI WEB ships no replacement integration. Manage desired state per selected machine, and recover offline with `pi-web plugins disable` or `pi-web plugins safe-start ...` (`serverPlugins.safeStart`, including `bundled-only` and `none`).

  Machine federation breaks across versions in both upgrade orders, so upgrade gateways and remote machines together. The workspace listing route now answers with a provider resolution object instead of a workspace array, so workspaces do not load at all across a version mismatch: an older gateway cannot open any project on an updated machine, and an updated gateway cannot open any project on an older machine. The machine still reports online and its settings, files, terminals, and sessions still load, so the failure appears only once a project is selected. Workspace deletion also requires a host-issued confirmation from the same release, older gateways can no longer read Git status/diff from updated machines because the legacy core Git routes are gone, and newer gateways withhold all remote plugin contributions from older targets that lack the versioned lifecycle contract. After upgrading each target, manually restart `pi-web-sessiond.service`, then reload the browser; a web/API restart alone is insufficient. Restarting sessiond may interrupt active sessions/runtime ownership.

  Adopt browser plugin API v2 while keeping the server plugin API on v1. Browser entries must set `apiVersion: 2`; v1 entries are rejected without a compatibility shim. Activation now exposes stable source `pluginId` separately from host-unique `runtimePluginId`. Remove the deprecated browser-v1 aliases: use `refreshWorkspacePanels()` with `onInvalidate()`, use the provider-authored `workspace.label` for generic presentation, and read provider details from `workspace.provider.metadata` instead of `isGitRepo`, `isGitWorktree`, or top-level `workspace.branch`.

  Make the two supported type-only package exports self-contained for strict external TypeScript consumers and remove the former `plugin-api/unstable` path. Browser packages must declare a safe `browserRoot` and canonical relative module paths; only files inside the root are served, with both `.js` and `.mjs` receiving executable JavaScript MIME types. Ship a standalone dual-entry workspace-provider example and updated migration, identity, metadata, signal, removal, asset-boundary, and packaging guidance.

- f24b9a8: Session trees now cover only the workspace you are viewing. Opening a workspace's session list no longer reads session files from your other worktrees, so listing stays fast no matter how many sibling worktrees exist or how busy they are. Three things go away with it: a session's row no longer counts child sessions started in other workspaces, a session whose parent lives in another workspace no longer names that workspace, and it no longer offers "Go to parent session". Such a session now appears as an ordinary top-level row with a dimmed `↳` marker (hover text: "Parent session is not available in this workspace"). Parents and children in the same workspace are untouched — they still nest, indent, and detach exactly as before.

## 1.202608.0

> [!WARNING] > **Breaking change:** Compatibility with older PI WEB runtimes has been removed. Upgrade every remote machine first, then the gateway, so every machine and the gateway run `1.202608.0` together. This release also requires Pi Coding Agent 0.83.0 or newer.

### Patch Changes

- f716f65: Keep the session daemon's own runtime environment out of agent processes: agent shells, terminals, and spawned sessions no longer inherit keys such as `NODE_ENV=production` or `PI_WEB_DATA_DIR`, so commands like `npm install` behave normally inside sessions and a second PI WEB instance started from a session no longer picks up the live daemon's data directory or socket.
- c09b67d: Show the thinking level in assistant chat bubble metadata next to the model and timestamp, for both history and live messages. Bubbles from turns with thinking off stay unchanged.
- 8163d08: Drop all backwards-compatibility gates for older PI WEB runtimes. This release is incompatible with older components: upgrade every remote machine first, then the gateway, so all machines and the gateway run the new version together.

  Also fixes the session daemon staleness check: a session daemon running an older version than the installed package is now correctly reported as stale, so the restart reminder fires as intended.

- b9d3634: Speed up session listings and opening persisted sessions in projects with large session histories. The session daemon no longer parses every session transcript on each request: listings use a lightweight summary scan with an incremental cache that only re-reads newly appended transcript data, and opening a session no longer triggers redundant full-workspace scans.
- 233fd90: Navigation panel sections now share the panel height equally: collapsing a section (such as Projects) distributes its space to all remaining expanded sections instead of only the session list growing.
- ff7a06e: Show nested relay documents in the Relays workspace panel. Folders in a relay packet now appear as chips in the document strip and expand inline (expanding one collapses its siblings); collapsing the folder that holds the open document keeps the selection and highlights the folder. Very deep or large relay trees are listed partially, with a notice.
- Update HTTP server dependencies to patched releases that prevent static-route authorization and path-traversal guard bypasses, request-validation host confusion, and denial-of-service vectors.
- 4bf2be9: Respect the Pi agent profile's `httpIdleTimeoutMs` in the session daemon so long model responses (e.g. slow local vLLM backends) no longer fail with "Model response failed: terminated" at the built-in 5-minute HTTP idle timeout; `0` disables the timeout. Restart pi-web-sessiond after changing the setting.
- c2b7cce: Sessions started via `spawn_session` and `spawn_subsession` now inherit the spawning session's thinking level instead of falling back to the pi default, clamped to the child model's capabilities.
- 5f4d813: Let agents pick a model when delegating work: `spawn_session` and `spawn_subsession` accept an optional `model` parameter as an exact `provider/model-id` (an unknown value is rejected; omitting it keeps the inherited model). In the chat composer, typing `#` opens a model completion menu that inserts a `#provider/model-id` reference into the draft, which agents forward as that parameter.
- 7103bfc: Streamline the session list bulk-selection toolbar: the Select visible / Clear visible / Clear buttons are now a single toggle that offers "Select visible" when nothing is selected and "Clear selected" otherwise, and the redundant Done button is gone — selection mode closes from the same ☑ heading button that opened it. "Archive selected" and "Delete selected" are shortened to "Archive" and "Delete". The slimmer toolbar no longer wraps to two lines on narrow sidebars.
- 9ef2649: Upgrade the bundled Pi coding agent to 0.83.0, bringing credential export commands, headless OpenRouter sign-in, Claude Opus 5 on GitHub Copilot, and upstream session and provider fixes. The supported Pi version range is now open-ended (`>=0.83.0`, no upper bound), so you can run newer Pi releases as they come out without waiting for a PI WEB update.
- f927f5d: Run a repo-provided `.pi-web/hooks/worktree-pre-remove` hook before deleting a workspace worktree. When the hook exists and is executable, it runs with the target worktree path before `git worktree remove`; a non-zero exit blocks the removal. See the config reference for the hook contract.

## 1.202607.3

### Patch Changes

- 9191f59: Add an `ask_user` session tool that lets agents post structured question sets as one chat-native browser form. The form uses the transcript's single scroll area, keeps its header visible, and always gives every question a Custom free-text answer with mobile-safe text sizing. Agents end their run while the form waits; users can submit full or partial answers, unanswered questions are reported explicitly, sending an ordinary chat message voids the open form, pending forms survive browser and web/API reconnects, and closed forms remain readable in the transcript. Disable the tool from **Settings → Session daemon**, with `askUser: false`, or with `PI_WEB_ASK_USER=false`.
- 111db63: Let chat markdown tables keep their natural width and scroll horizontally instead of being squeezed into the chat column, making them readable on mobile.
- 5759201: Support Pi extension dialogs in the browser: `ctx.ui.confirm()`, `ctx.ui.select()`, and `ctx.ui.input()` now render as cards inline in the session transcript and resolve with the user's actual answer — including dialogs opened from `session_start` hooks while the session is still starting and from in-flight `tool_call` hooks, which previously resolved `false` immediately despite `hasUI === true`. Answers travel over a dedicated session-daemon channel rather than the prompt queue, so a dialog parked inside a `tool_call` hook cannot deadlock the run. Open dialogs survive browser reloads, the first answer wins across browser tabs, and unanswered dialogs settle safely on run abort, runtime replacement, or timeout. Adds the `extensionDialogsTimeoutMs` config key (default 5 minutes, `0` waits forever) as the unattended-dialog safety valve; dialog support is always on. Other `ExtensionUIContext` surfaces (widgets, status, editor, `custom`) remain unimplemented.
- 8517800: Turn the bundled Info plugin panel into an always-available PI WEB status view: it now shows the running and installed versions, installation kind and path, release state, per-service health, and machine and workspace details from host-provided status, plus a "Copy PI WEB Diagnostics" action that copies a plain-text summary for bug reports.
- 531ccf7: Let an already-known provider extension refresh its own model list after daemon startup. Previously every provider registration made after the global bootstrap was ignored, so a provider that fetched an updated model catalog on session start never had those models appear. A registration is now applied when it matches the provider's recorded startup configuration in every respect except the model list; anything else — a new provider, a changed provider base URL, API key, API type, headers, or auth surface, a native provider registration, or an unregistration — is still ignored to keep project-level provider configuration from leaking between workspaces. Documented the refreshed policy under Pi extension provider baseline in the configuration reference.
- ce4b469: Add action-palette commands for selecting a session's model and thinking level, with support for assigning custom shortcuts in Settings.
- 69b125b: Show cross-workspace session relationships in the session list. A session whose parent lives in another worktree now names that parent's workspace or branch instead of only reporting an unavailable parent, and offers a "Go to parent session" action that switches to the owning workspace and selects the parent. A session with children in other workspaces of the same project now shows how many, so a parent no longer looks childless when its children are not nested beneath it.
- d19fca4: Add `files.listFiles(path)` to the stable plugin API so workspace panel and label plugins can list workspace directory entries on local and federated machines.
- 8517800: Add `state.selectedMachine` to the stable plugin runtime state so plugin actions and other runtime callbacks can read the selected machine's identity, not just workspace panel contexts.
- 87c0998: Add a built-in Relays plugin: a read-only workspace tab (and **Open Workspace Relays** action) that browses `.pi-web/relays/` packets, with a most-recent relay picker, ordered document tabs, sanitized markdown rendering, and truncation notices.
- c3aeef2: Keep the relays panel document tab strip's horizontal scroll position when switching documents, instead of jumping back to the left edge on every tab click.
- 5c3461d: Remove the legacy session archive migration from session daemon startup. Each `PI_WEB_DATA_DIR` data directory is independent: pointing PI WEB at a new data directory starts there with empty registries and no session archives.

  You are only affected if you have session archives created before July 2026 in the default `~/.pi-web` data directory and you newly set a custom `PI_WEB_DATA_DIR`. To carry those archives over, stop PI WEB, then copy `archived-sessions.json` and the `archived-sessions/` directory from the old data directory into the new one.

- 76f292c: Stop the session and workspace lists from re-scrolling to the selected row on live data refreshes, such as message-count updates while a session streams or workspace topology refreshes. The lists now scroll the selection into view only when the selection moves to a different row, an archived session is revealed, a restored session moves back to the current section, or a collapsed section expands.
- 49e7c39: Say what a slow session start is waiting on. While a session is being created or opened, the activity line now names the current startup step — starting the Pi session, or loading session extensions — and adds a note when provider model lists happen to be refreshing at the same time. When nothing can be attributed, the previous generic wording is kept rather than guessing a cause.
- 8af637b: Give every navigation row a single activity indicator that also carries unread state. When sessions beneath a workspace, project, or machine row have unread completions, the row's indicator becomes a static accent ring around the activity dot — or a filled accent dot while idle — instead of a separate dot next to the name. Session rows now surface unread state even while busy or sending, and the "N unread" header and mobile Sessions badge count busy unread sessions too.
- 8af637b: Add "Mark as read" actions for unread sessions: a per-session item in the session row ⋯ menu (shown only for unread sessions) and a bulk "Mark read" button in the multi-select bar that marks every unread selected session as read.
- 4a51503: Add copy buttons to the workspace menu details so the workspace path and branch can be copied to the clipboard with one click, matching the copy affordances already available in chats.
- 8a24a7c: Pick up git worktrees created or removed outside PI WEB without any user action. The selected project's workspace list is re-read whenever the browser tab regains focus or becomes visible, on local and remote machines, keeping the current workspace, session, and scroll position untouched. Worktrees whose checkout directory no longer exists are hidden instead of being offered as selectable workspaces.

## 1.202607.2

### Patch Changes

- b48b147: Allow npm 12 global installs and updates to run node-pty's required native-module installation scripts, and diagnose blocked native modules before installing services.
- ed9c2f6: Fix multi-minute stalls when opening the model selector, starting sessions, or using the auth dialogs. Provider model catalogs are no longer fetched on request paths: the session daemon now refreshes them in the background on a bounded schedule — shortly after startup and hourly, plus immediately after a provider login or logout — with a per-run timeout and a single retry, keeping the stored catalogs when a provider fails. Setting `PI_WEB_OFFLINE` or `PI_OFFLINE` disables these background refreshes entirely. See the configuration reference for details.
- 4ca4a1d: Add a hierarchical `/tree` navigator for switching conversation branches in place while retaining abandoned branches, with optional branch summaries. Compact branch indentation keeps the tree usable across mobile and desktop, and the preselected no-summary choice navigates immediately.
- b85e1b9: Show project activity indicators for active sessions and terminals in external Git worktrees before the project is opened.
- a77c83b: Clarify agent instructions so independent sessions are created only when explicitly requested and tracked subsessions remain part of the current task.
- 115d74e: Keep session unread indicators and counts synchronized across browser clients and daemon restarts, and clear them when the completed chat is viewed. Tracked sub-sessions remain excluded from unread counts.
- 8a5aaf9: Add a List/Tree toggle to the Git panel's changed-file list. Tree view groups changes by directory and opens fully collapsed, with a one-click expand-all/collapse-all control, and the chosen view is remembered across sessions.
- dd435cb: Expand a changed submodule in the Git panel to see the work inside it. Tree view nests the submodule's own modified and untracked files (keeping their folder structure) and list view flattens them into one group, with a moved commit pointer shown as `<old> → <new>` when it changed. Selecting any inner file shows its real diff instead of the bare `Subproject commit` line.
- 2429113: Build an immutable provider baseline at session-daemon startup. Globally installed Pi extensions can register both config-form and native providers during startup bootstrap; every later Pi extension registration or unregistration—including global replay, project same-ID replacement, lifecycle callbacks, and `/reload`—is ignored. PI WEB browser plugins are a separate browser-only system and are unaffected. Non-provider Pi extension features still work, and ignored calls are de-duplicated in session-daemon logs by operation/provider ID without logging provider configuration or credentials or creating session warnings/notifications.

  After updating PI WEB, or after installing, removing, or updating a globally installed Pi extension that registers providers, manually restart `pi-web-sessiond.service` (`systemctl --user restart pi-web-sessiond`). Restarting only the web/API service and running `/reload` do not rebuild the provider baseline.

- a884773: Keep PI WEB-managed sessions running when extensions use `ctx.ui.theme`, preserving formatted output as readable plain text.
- 503c2c7: Show extension notifications in a compact, dismissible tray for the selected chat, with reconnect recovery and per-chat collapse state.
- 2c777b4: Let users minimise session warnings with an accessible status-bar count that remains available as an expand/collapse toggle, an in-pane minimise chevron on the expanded warnings pane, per-session remembered state, and SVG warning icons.
- 9285448: Require Pi Coding Agent `>=0.82.1 <0.83`. PI WEB no longer supports Pi 0.81 and earlier, so update Pi before updating PI WEB. On Pi 0.82 provider model catalogs revalidate with the server instead of downloading in full when nothing changed, and newly published catalog updates are no longer suppressed for a while after a fresh install.

## 1.202607.1

### Patch Changes

- 73ac24c: Set `PI_WEB_TERMINAL=1` in PI WEB terminal shells.
- 67f673b: Keep auth interactions bound to their originating machine and cancel flows created after their browser start operation becomes stale, preventing secrets from reaching the wrong remote or abandoned provider resources from surviving a closed dialog.
- a1f749c: Add a capability-aware Clear queue action that removes queued session messages, including prompts held during compaction, without stopping active work.
- dde48b3: Validate install and doctor service requirements in the real systemd or launchd manager context before changing native services, with plan-specific PATH guidance and safe probe cleanup. Thanks to @blain3white for the original report, reproduction, and root-cause analysis.
- f539193: Restore session-daemon startup and authentication on supported Pi `>=0.80.8 <0.81` releases by migrating model and credential handling to `ModelRuntime`. Provider discovery now reloads model configuration and reports only complete usable credentials. Login options follow each provider's executable API-key and OAuth capabilities: multi-step API-key setup is supported, legacy one-secret clients fail safely before storing malformed credentials, and OAuth prompts retain their input, selection, and device-code semantics. A committed login remains successful through late cancellation or notification failures. Failed realtime delivery now closes only the affected socket so its browser can reconnect while healthy peers keep receiving events. PI WEB now requires Node.js `>=22.19.0`.
- d72b14f: Add a **Check for PI WEB Updates** action that bypasses cached release data and refreshes update status for the selected local or federated machine.
- 75e2377: Add selectable Pi-compatible agent profiles and companion CLIs for isolated auth, models, settings, sessions, Pi packages, plugins, diagnostics, and safe update commands. Settings shows when a session-daemon restart is required, and mixed-version remote saves fail instead of reporting false success. The embedded runtime remains the bundled Pi SDK.
- ec0ca13: Store session archive metadata and archived session files under `PI_WEB_DATA_DIR` when configured, and automatically migrate a legacy archive on the first eligible session-daemon startup after upgrading.

  Migration runs only when `PI_WEB_DATA_DIR` explicitly selects a different root, the legacy index and every referenced file form a complete valid archive, and the destination archive is pristine. PI WEB copies and verifies files across filesystem boundaries, rewrites their `archivePath` values, atomically commits the destination index, and only then removes legacy archive state. Ambiguous, invalid, partial, or coexisting layouts are left untouched instead of being merged or overwritten; active Pi session files are never moved.

- 2b1507b: Load login shell profiles in new and continued interactive terminals so PATH-managed commands are available.
- 15d25d8: Omit oversized tracked-subsession output from parent completion notices, directing the parent to retrieve the full result with `check_subsession` instead of duplicating a truncated preview in context.
- a493949: Support root and nested reverse-proxy deployments with one published client, including scoped PWA assets, WebSockets, and local or federated plugins.
- 21c58fe: Serve PI WEB plugin SVG assets with a browser-compatible content type and clarify module-relative asset packaging.
- d72a001: Show notifications emitted by Pi extension slash commands in the web chat.
- f181c47: Keep tool-result images visible in clearly labeled standard chat cards outside collapsed event groups while retaining technical execution details and final message metadata.
- 2b17145: Stream in-flight assistant replies immediately when opening or reconnecting to a session mid-turn. The chat now seeds the partial message (text, thinking, and in-progress tool calls) and continues streaming live updates on top of it, replacing the blocking "Catching up…" placeholder and the end-of-turn transcript reload. Sessions still open normally against remote machines or session daemons that predate this feature: the snapshot is fetched as a progressive enhancement and its absence no longer blocks the transcript.
- aedcbf8: Surface live session startup warnings in the web UI. A pinned banner at the top of the session view now shows resource and runtime diagnostics (skills, prompts, themes, and extension load errors) plus the Anthropic subscription-auth billing notice, recomputed from the current runtime so they stay accurate across browser reloads. The Anthropic billing notice can be dismissed, which durably suppresses it through the underlying agent's own warning setting.
- d5154df: Add explicit tracked-subsession yielding with no-poll wake-up guidance, remaining-child status, and clear boundaries around child output.
- 6cd666f: Let chat images open in a full-size modal viewer on click or keyboard activation, with backdrop and Escape to dismiss, a touch-friendly close button, and safe-area handling so the viewer clears device notches.

## 1.202607.0

### Patch Changes

- d165d69: Make archive and delete actions reliable for large multi-session selections.
- d6cfffd: Allow chat copy buttons to work from HTTP private-network addresses by falling back when the browser Clipboard API is unavailable.
- a660ba8: Keep delegation tools available in human-created and independently spawned sessions, remove them from tracked child sessions, and guide parents to wait for required children at join points without polling.
- 256db33: Keep npm release builds working across platforms and exclude internal test-support modules from published packages.
- 338faf4: Speed up chat loading, session resume, and long-conversation rendering while reducing browser response sizes.
- ad62853: Show complete file paths and commands in tool headers and expanded details, with horizontal scrolling for long tool targets and results.
- a874798: Make spawned and tracked subsessions inherit the dispatching session's current model instead of falling back to the last globally selected model.
- eb17276: Preserve archive and archived-session delete actions for older federated PI WEB machines that do not yet advertise session persistence or delete capabilities.
- 8ade238: Manage Pi packages from Settings on the selected local or federated PI WEB machine, with install, update, and removal flows that respect each machine's advertised capabilities.
- 2009e6a: Keep the chat prompt stable during streaming so mobile touch gestures, including iOS paste and edit callouts, are not interrupted.
- 7063c2c: Prevent iOS Safari from zooming into small text inputs across the web UI.
- 386c67e: Require Pi 0.80 or newer and use its stable streaming API for session-name generation.
- 32907bb: Support Pi's `max` thinking level and refresh shipped runtime dependencies.
- 10efb7f: Name Relay handoff sessions consistently from their relay name and leg number.
- 256db33: Improve file suggestions by waiting for all Git probes before deciding whether to scan the wider workspace.
- 0b17b9d: Promote the Updates tab to stable by removing its beta label while keeping update message counts visible.
- 64b2b32: Edit machine-scoped PI WEB settings on the selected machine—including session daemon tools, plugin enablement, path access, and upload defaults—while keeping gateway/browser-only settings local and disabling unsupported remote forms.
- d2e10cd: Show generated suffixes for unnamed sessions so multiple new empty chats are easier to distinguish.
- 889672f: Add `/reload` for PI WEB sessions so newly installed Pi package resources can be loaded without restarting the session daemon, with separate guidance for browser plugin reloads.
- 2665d1e: Open new chats immediately—including on mobile—queue sends until their backend sessions are ready, and keep concurrent starts and archive/delete/reload actions aligned with server persistence.
- b61a9c0: Standardize Settings panels so descriptions, notices, and controls render in a consistent order.
- abcf44b: Show complete message dates and model identifiers in a consistent label, wrapping expanded metadata without changing message-header height.
- 02f34c4: Add a terminal copy mode with a touch-selectable, color-preserving output snapshot and a Copy all action for mobile browsers.

## 1.202606.7

### Patch Changes

- b17faeb: Improve chat, prompt, and session text rendering for RTL and mixed-direction content.
- 7e812aa: Allow chat composer attachments to save and mention general files while preserving native inline image delivery for supported image-only batches.
- 47c9b66: Fix `pi-web doctor` "can find npm/pi" checks on fish. The `--version` check
  wrapped the version command in a POSIX subshell `(cmd --version 2>&1 || true)`,
  which fish parses as a command substitution in command position and rejects
  (`command substitutions not allowed in command position`), producing a false
  negative. Emit fish's `begin; ...; end` grouping when the service shell is fish.
- b14205e: Highlight within-line changes in the Git diff viewer.
- cb13af4: Add a manual sessions cleanup flow that previews and confirms archiving idle sessions and deleting old archived sessions, with per-project selection and capability guidance for unsupported machines. Actions can now expose disabled reasons so unavailable remote-machine actions stay visible with an explanation.
- e46d9ec: Add manual Files panel uploads with direct drag/drop, an options flow from the Upload button, safe non-overwrite defaults, visible per-file progress/error reporting with clear failed/cancelled terminal states, and project-local default destinations.
- 32ea809: Add a Keyboard shortcuts setting for choosing whether Enter sends chat messages or inserts new lines in this browser, with Shift+Enter performing the opposite action when supported, while preserving the desktop-vs-mobile default (desktop Enter sends; mobile/coarse/narrow Enter inserts a new line).
- a99696b: Persist tracked subsession links in session history so parents can list, check, and read child sessions after the session daemon restarts, and reopened children can resume parent notifications.
- 27a3b2b: Add workspace file mutation (`files.writeFile`, `files.deleteFile`, `files.moveFile`) and prompt editor (`prompt.insertText`, `prompt.getText`, `prompt.getSelection`) APIs to the plugin system. File mutations work for local and federated machines, enforce workspace path safety, and auto-refresh the File Explorer.
- 9980027: Expose the plugin prompt editor helper in workspace panel contexts so panel interactions can insert text into the current prompt.

## 1.202606.6

### Patch Changes

- c479a0d: Fix the session daemon startup when PI WEB runs with compatible Pi packages that moved legacy provider registry exports to the Pi AI compatibility entrypoint.

## 1.202606.5

### Patch Changes

- c2e2a29: Add a dedicated PI WEB configuration reference covering config-file precedence, project-local config, external path access allowlists, session daemon tools, plugins, shortcuts, upload limits, and environment variables. Custom `pi-web install --config` paths are now passed to the session daemon service as well as the web service, and the session daemon now honors config-file `maxUploadBytes` values.
- 4f4c6fa: Fix remote session reloads so they proxy through the web/API instead of returning the app shell as JSON.
- 62c2234: Prevent live skill-loading cards from duplicating when the finalized transcript groups multiple skill reads.
- 27bc924: Persist the Settings → Session daemon tracked subsessions toggle so it remains enabled after restart.
- d931101: Fix dead-key/IME input in the terminal (e.g. typing `~` on a Swedish keyboard). The character previously stuck in the top-left corner and was never sent to the shell. The terminal panel now includes the xterm composition-view styles and no longer forces the helper textarea's position with `!important`, so dead-key composition is placed at the cursor and committed correctly.
- 6933d3a: Keep mobile navigation on the selected session when remote workspace loading finishes out of order.
- 2bb6e48: Normalize allowed external path suggestions on Windows so configured absolute paths use platform separators consistently.
- 9cc20d6: Allow configured external filesystem roots to be listed, read, configured from the global settings UI, and completed from absolute `@` path suggestions while keeping absolute paths denied by default, advertise workspace-scoped file suggestion support as a remote-machine capability, and use `fzf` when available to improve file/path completion filtering.
- 355ebe8: Add tracked subsessions (beta, off by default): agents can spawn child sessions they stay attached to. The new `spawn_subsession` tool starts a child session linked to its parent (recorded in the session tree), notifies the parent when the child stops working, and lets the parent inspect children via `list_subsessions`, `check_subsession` (a quick glance at a child's status and latest output), and `read_subsession` (read through a child's transcript with role/content filters, full-content substring search, optional per-value `maxChars` truncation that flags clipped parts, and pagination). The completion notice is delivered as a system-authored message (not attributed to the human), and still wakes an idle parent while queueing behind any in-flight work. Unlike the fire-and-forget `spawn_session`, subsessions are observable by their spawner.

  The capability is gated behind a beta flag so it can ship without being exposed in releases: enable it with the `PI_WEB_SUBSESSIONS` env var, the `subsessions` config key, or the "Allow agents to start tracked subsessions" toggle in Settings → Session daemon. It also requires `spawnSessions` to be enabled. Requires a manual session daemon restart to take effect.

## 1.202606.4

### Patch Changes

- 53b00c4: Show a per-session sending indicator while messages with image attachments are uploading. Previously the composer cleared instantly while the upload, server-side image resizing, and first-session open happened in the background, so it looked like nothing was happening. The chat activity dock now shows "Sending your message…" for the originating session (including the folder-mode upload step), and that session shows the activity dot in the session list so progress is visible even after switching away. The indicator is scoped per session, so it no longer leaks onto other sessions or machines, and the upload itself continues in the background regardless of navigation.
- cfb7493: Improve user/assistant message distinction in the dark theme. Previously the user and assistant message backgrounds were nearly identical (contrast ratio ~1.06), making it hard to tell speakers apart. The dark theme's user-message background was lightened and decoupled from the generic hover color, and the user border brightened, so user turns stand out clearly.
- dd23b3e: Fix a duplicate session appearing in the list when starting a new session. The `session.created` broadcast (added with the spawn_session tool) could race ahead of the start request's HTTP response in the same tab, leaving two badges with the same id — one with archive/reload actions and one with delete. The optimistic insert now replaces any entry the broadcast added, so the locally cached session (with its delete action and draft support) always wins.
- 3930505: Fix the "Catching up…" badge sometimes staying visible after a session goes idle. The stream catch-up mode was tracked by two fields that could drift — a private guard and the public badge flag — and the socket reconnect path updated one without the other, so the terminating idle status no longer cleared the badge. Both facets now route through a single source of truth, and any idle status for the selected session reliably dismisses the badge.
- 411e61a: Declutter the chat composer bar with icon-based actions. The Send, Queue, Steer, and Stop buttons are now compact icons, the Attach button moved into the message box, and the thinking level is shown as a small gauge whose bars reflect the levels available for the current model. This leaves more room on narrow/mobile layouts while keeping the model selector readable. All controls retain accessible labels and tooltips. Thinking levels are now sourced from pi directly, so an unfamiliar level from a newer pi version is still selectable and displayed gracefully instead of causing an error.
- d17050e: Add image attachments to the chat composer. You can now paste (Ctrl/Cmd+V), drag-and-drop, or use the new Attach button to add PNG, JPEG, GIF, and WebP images to a message, with thumbnail previews and multi-image support. Attachments are delivered to the session using pi's native image format (images are auto-resized to pi's inline limits for full compatibility), and image content now renders inline in the transcript. A per-message delivery toggle also lets you instead save attachments into the workspace `.pi-web/attachments` folder and reference them so the agent reads them with its own tools. The accepted HTTP upload size is now configurable via `PI_WEB_MAX_UPLOAD_BYTES` or the `maxUploadBytes` config value.
- 3c6b4a4: Run the suggested Linux restart commands inside a detached transient systemd user service (`systemd-run --user`) instead of directly. The restart now completes even when the launching PI WEB terminal is killed by restarting the session daemon, and its output can be inspected with `journalctl --user -u pi-web-restart`.
- 61f0b79: Move reload to the end of the session action menu.
- 82db15f: Add a **Reload** action to the session three-dot menu that re-reads the session from disk. The session daemon keeps an in-memory `SessionManager` per session and never re-reads the session file, so when the same session is also driven by another process (for example the `pi` CLI), new on-disk entries were invisible to the web UI and the tail of the conversation appeared truncated. Reloading closes the active session, re-opens it from disk, discards the cached transcript, and re-fetches the history.

  Reload is also available from the command palette as **Reload Session**, so it can be triggered from the keyboard and assigned a custom shortcut. Reload refuses to run while the session has work in progress and on archived (read-only) sessions, and is gated behind a new `sessions.reload` runtime capability so it only appears for machines whose Pi-Web runtime supports it (both the menu item and the palette action are disabled otherwise).

  Note: this changes a session daemon code path, so `pi-web-sessiond.service` must be restarted manually for the server side of this change to take effect.

- 95c1512: Let agents start new sessions with a `spawn_session` tool. An agent can dispatch a fresh, independent session with an initial prompt — useful for ralph-style loops (an agent kicks off the next iteration when done) and for chaining long plans across sessions. Spawned sessions are normal sessions a human can open and interact with, and they now appear in the session list the moment they are created (in the matching workspace) without a manual reload.

  To keep every spawned session visible and controllable, an agent may only spawn into a workspace — any worktree, including one it just created — of the same registered project as the spawning session. The capability is on by default and can be toggled under Settings → Session daemon (or via the `spawnSessions` config key / `PI_WEB_SPAWN_SESSIONS` environment variable); changes take effect after the session daemon restarts.

  Note: this adds a session daemon code path, so `pi-web-sessiond.service` must be restarted manually for the server side of this change to take effect.

- 3c6b4a4: Make the Updates panel actionable: every suggested command now has both a Copy and a Run button (Run executes it in a workspace terminal), a single recommended all-in-one command is shown at the top so users do not have to choose, and the remaining commands are grouped as clearly optional additional commands.

## 1.202606.3

### Patch Changes

- c0d1222: Fix sessions outside the server's launch directory being invisible: listing returned no sessions and opening them failed with 404 "Session not found", leaving the model picker empty. Working directories are now normalized at the API boundary and when reading stored session data, so path differences (trailing slashes, redundant segments, and Windows backslash vs forward-slash forms) no longer hide live or archived sessions. Requests with a relative `cwd` are now rejected with a 400 error instead of being resolved against the server's own working directory. Requires Pi coding agent SDK 0.78.0 or newer.
- 38cf334: Restart the web/UI services before the session daemon in the suggested "Restart all" command and `pi-web restart`, so running the command from a PI WEB terminal still restarts the UI even though restarting the session daemon kills the terminal.

## 1.202606.2

### Patch Changes

- 824b7a0: Initialize Pi extensions for web-managed sessions so `session_start` handlers, extension resources, and startup-dependent tools run correctly.
- a73bceb: Reduce desktop navigation crowding by moving machine switching into a compact header control and removing automatic desktop section collapse.
- 9a3f2ce: Make navigation sections collapsible on desktop and auto-collapse completed context sections after selections.
- 271c990: Document machine federation across the website and add a Fleet guide for setup, trust model, remote plugins, and troubleshooting.
- 351ed03: Add a keyboard shortcuts settings editor with manual entry, recording, disabling, reset-to-default controls, and conflict/shadowing indicators.
- 65b4c76: Let Firefox copy only the selected chat text instead of replacing selections with the full message.
- d66eccc: Keep all-file prompt suggestions active while typing file names with spaces, and include git-tracked/untracked matches when broad all-file scans miss them.
- f7eff88: Make the app refresh control perform a full page reload directly instead of opening refresh-data options.
- ad963a2: Simplify the mobile location breadcrumb by hiding the machine crumb when there is only one configured machine and removing activity indicators from breadcrumb items.
- f3e19d1: Add keyboard-first navigation for focusing Machines, Projects, Workspaces, Sessions, and the chat composer.
- b35ce1d: Reduce repeated machine and workspace details in the chat status bar and workspace tool header, keeping compact session metrics right-aligned.
- c57f24d: Allow PI WEB plugins to mark themselves as machine-specific so the gateway copy stays local-only and remote machines can provide their own status/plugin UI.
- 25d8188: Keep the documentation site's GitHub and theme controls visible in mobile portrait layouts.
- ef22247: Keep the selected remote machine during transient reconnects instead of switching the web UI back to Local.
- 0118e6e: Keep archived parent sessions visible in the current session tree while they still have unarchived children.
- 058fdee: Clarify plugin docs and website copy around private PI WEB APIs and the supported helper surface.
- b616684: Add draggable, persistent side panel resizing for the web UI navigation and workspace panels, including reset actions.
- 06052ea: Respect Pi session directory settings in pi-web sessions, including project-local Pi settings, while allowing cwd-scoped session operations without breaking legacy id-only routes.
- b2a7975: Align the desktop machine badge status to the right edge of the badge.
- a3b5b72: Add safe bulk session actions for archiving current sessions and permanently deleting archived sessions, with runtime capability checks for remote compatibility.
- 9dd59c0: Show model response errors in the chat transcript instead of leaving the conversation blank.
- 4bc390a: Keep machine/session navigation snappy by deferring expensive Pi-Web status refreshes and caching status checks.
- 577594a: Allow sidebar action/detail menus to expand beyond their list section when only a few rows are shown.
- f501f9d: Pin navigation activity indicators to the top-right of list chips so active projects, workspaces, and sessions no longer shift their labels.

## 1.202606.1

### Patch Changes

- 93b50e6: Replace add-machine browser prompts with a PI WEB form that asks for the remote URL first, suggests a machine name, and supports an optional bearer token.
- 08f69d0: Document built-in PI WEB plugins, including configuration guidance for Workspace Tasks.
- 9c3dafc: Delete workspaces through a server-side operation that closes target workspace terminals before running the worktree removal command, preventing stale machine activity indicators.
- 159f533: Fix workspace selection in the web UI so local machine project and session loading no longer fails with `api is not defined`.
- 82ba2e0: Prevent malformed session prompt API calls from crashing the session daemon.
- f2d211d: Harden remote machine plugin asset proxying so plugin asset URLs cannot escape the remote plugin directory.
- ccd4a76: Hide the Machines navigation section when only one machine is configured, align Machines list spacing with the other navigation sections, and add a remove action to remote machine rows.
- 193c9d0: Show machine activity indicators when sessions or terminals are active on any workspace for that machine.
- b5f8810: Add machine-scoped local project, workspace, file, and git API aliases as the next step toward machine federation.
- 4495a26: Make the mobile Actions entry available from the top context controls and remove the redundant PI WEB navigation header on mobile.
- 4548e5c: Use compact icons, initials, and inline badges for the mobile main tab bar so tabs are easier to fit without losing horizontal scrolling; let workspace panel plugins provide custom SVG tab icons; and add icons for bundled Info, Updates, and Tasks plugin panels.
- e352dce: Fall back to the local machine when a bookmarked or restored remote machine is offline, and clear stale remote workspace route state.
- bd8d1f1: Keep workspace tool tab icons visible in the desktop workspace panel and collapse tab names only in compact panel widths.
- 30fb960: Preserve machine, workspace, session, and terminal navigation memory across reloads within each browser tab.
- 08f69d0: Add plugin enablement settings so discovered PI WEB plugins can be disabled before the browser imports them.
- e3533eb: Add documented plugin context helpers for machine-scoped workspace files and terminal commands, generate plugin API declarations from source, and move bundled plugins away from direct PI WEB API calls.
- 8cd2bba: Keep the PWA refresh control menu visible above mobile tab navigation and workspace tab content.
- b3bb732: Remember each machine's last selected project, workspace, session, and workspace tool when switching machines in the web UI.
- a142f5e: Add remote machine federation so PI WEB can register trusted remote runtimes and proxy their projects, workspaces, sessions, files, git state, activity, and terminals through the current web server.
- b9be7de: Load trusted PI WEB plugins from selected federated machines with machine-scoped actions, workspace panels, labels, proxied plugin assets, and gateway-preferred duplicate handling.
- f1c8f1f: Clean up the workspace panel plugin context by moving render invalidation to `context.host.requestRender()` and deprecating the legacy runtime-only `openTerminal` alias in favor of `context.terminal.open()`.
- 4495a26: Add a deep-linked Settings UI for editing the active PI WEB config file and viewing registered keyboard shortcuts.
- a58c211: Add shortcut preferences to the PI WEB config schema so keyboard shortcuts can be overridden or disabled by action id.
- 0405b38: Add the first machine registry API and show the synthesized Local machine in the web UI as the foundation for machine federation.
- 4bc0010: Add workspace file and render helpers to plugin workspace label callbacks so labels can load workspace-scoped metadata without hidden panels.
- 08f69d0: Prevent redundant Workspace Tasks panel re-renders from resetting mobile scroll position or replacing task buttons mid-click, and show feedback for stale, cancelled, or already-starting tasks.
- 08f69d0: Bundle Workspace Tasks with PI WEB as a built-in plugin for running `.pi-web/tasks.json` commands in workspace terminals.

## 1.202606.0

### Patch Changes

- 6c094af: Keep slash command autocomplete visible above the chat status indicator.
- bad3a18: Add an action-palette command for deleting browser-cached new sessions, while keeping archive and delete session actions context-specific.
- fdd2cf2: Keep chat file mention suggestions working on installations that do not have ripgrep available, add an all-file `@` mention mode, stop hiding directories in the file explorer, and report optional ripgrep availability in `pi-web doctor`.
- a038da6: Fix mobile browser layout so the app no longer leaves an extra bottom gap above browser controls while preserving standalone PWA safe-area spacing.
- 9c80eb0: Avoid suggesting unavailable `pi-web` restart commands for local checkout installs, and show native service commands only when PI WEB can detect matching service files.
- 5090661: Add `pi-web version` and include installed and running PI WEB version details in doctor output.
- 9c80eb0: Rename the PI WEB status workspace tab to Updates so version and restart guidance is easier to find.

## 1.202605.14

### Patch Changes

- 3bd4773: Correct the chat history range label when normalized display messages are fewer than the raw session transcript entries.
- 1c1740a: Keep left navigation section titles visible while project, workspace, and session lists scroll.
- 5737b22: Add a collapse control for the left navigation panel in wide and two-panel layouts.
- 50f1ddc: Refresh session list message counts from live session status updates.
- c73ac5b: Keep PWA navigation bars visible after returning to the app from the background.
- 2abd1d9: Queue prompts submitted during session compaction in pi-web and deliver them only after compaction finishes.
- 958596a: Make `pi-web status` print a concise service health report without invoking paged system service output.
- f569467: Add an optional terminal soft-key bar for common control, navigation, and Meta-style key sequences, with mobile-friendly defaults and a persistent toggle.
- 61a763a: Keep the chat status indicator bubble above sticky message titles.
- 559c6f6: Add a desktop edge control for collapsing and expanding the workspace tools panel.

## 1.202605.13

### Patch Changes

- 57a6a4a: Improve `pi-web doctor` to report missing commands safely, skip Linux systemd checks on non-Linux platforms, and avoid misleading restart advice after the macOS node-pty permission workaround.
- 34e657d: Add a `pi-web doctor` diagnostic for the upstream macOS node-pty `spawn-helper` permission issue, including the workaround and tracking links.
- 8247281: Add macOS LaunchAgent service installs and a shared development install mode with `pi-web install --dev`.
- 4bfd4ac: Add homepage and remote-first website copy that explains PI WEB's persistent-by-default agent workflow.
- 679008d: Fix workspace and project activity indicators so stale session activity clears instead of reappearing after idle sessions.
- 56fa641: Restore spellcheck and autocorrect for prose in the web chat prompt while keeping command-like input protected from autocorrection.
- 711c4f3: Run workspace deletion and configurable workspace actions in visible PI WEB terminals with reload-safe command-run tracking, mobile-friendly cancellation, and shell continuation after command completion.

## 1.202605.12

### Patch Changes

- 13bb8e4: Add a theme-aware dash favicon and uppercase PI WEB page titles.
- 428f7bb: Add a session list action to archive a session together with its descendant sessions in the same workspace.
- f4aeb06: Make the mobile location breadcrumbs clickable so they open project, workspace, or session selection directly.
- 5bc2542: Extend chat diff row backgrounds across the full horizontal scroll area.
- 9e3d272: Prefill the prompt editor with the selected user message after forking a session.
- 23e82e1: Improve empty states for workspace tools and session selection when no project, workspace, or session is selected.
- a1e903f: Add cached image previews up to 10 MB to the workspace file browser for common image file types.
- df20563: Add refresh controls when PI WEB is launched as a PWA, with action palette commands for refreshing app data or reloading the page.
- 2f5293a: Fix mobile workspace panels, including the PI WEB status panel, so overflowing content remains scrollable on iPhone.
- 3409b0a: Name newly forked and cloned web sessions with readable Fork and Copy counters based on the source session title.
- 6a8f2f2: Prevent the message composer from inserting a stray blank line when starting a new session with the keyboard shortcut.
- 1546143: Add PWA manifest icons so installed PI WEB apps use the project icon.
- 1546143: Standardize user-facing PI WEB branding in uppercase across the app, docs, and install metadata.

## 1.202605.11

### Patch Changes

- 1f06b25: Make the Pi Web light/dark themes the default automatic theme pair and keep Classic as the fallback for missing theme selections.
- 619840a: Clear stale workspace activity indicators when sessions become idle or all remaining sessions are archived.
- 9d4a017: Deep-link terminal selection so action-created terminals open directly and reload back to the same terminal.
- 698a899: Load and watch first-party workspace plugin packages from the single Pi Web development command without requiring local symlinks.
- fb7903f: Document and harden separate Pi Web plugin package development, including the Actions plugin refresh flow and public terminal navigation helper.
- 32182a5: Allow Pi package installs to create systemd services from bundled Pi Web entrypoints when `pi-web-server` and `pi-web-sessiond` are not on the service shell PATH.
- 8fbdd6e: Prevent resize observers from attaching to missing UI elements during panel rerenders.
- 1f06b25: Keep loading other external plugins when one plugin fails during registration.
- 2631a63: Add persistent project, workspace, and session context in the web UI so mobile users keep their location visible while navigating between panels and chat.
- 3da2fcf: Add in-place overflow lenses for workspace rows so truncated workspace labels and plugin links can be read or clicked, and cap long project and session names to two lines.
- 894c4d0: Avoid automatically reselecting archived-only sessions unless an archived session was explicitly selected, and let closing the archived section clear archived session selection.
- cf1b0ed: Replace the workspace hover lens with a workspace actions/details menu so metadata remains accessible without blocking list scrolling or shifting rows.
- ea5d863: Preserve chat scroll positions more reliably across session and workspace changes, and keep live event groups collapsed when users close them during streaming.
- 0a086c9: Keep action-palette plugin actions responsive when they change workspace tools or routes.
- 3cce6d2: Rework chat scroll restoration around explicit bottom and anchor positions so session navigation and streaming updates keep the user's reading position stable.
- e5bc87b: Add a Go to Terminal action with a keyboard shortcut and clarify that plugin shortcuts are default keybindings attached to actions.

## 1.202605.10

### Patch Changes

- fb9e524: Build bundled Pi Web plugins from TypeScript during development and release packaging while shipping browser-loadable JavaScript modules.
- b637add: Update static file serving and WebSocket dependencies to patched releases, removing controlled dependency warnings and npm audit findings.
- ebe5639: Show active session and terminal activity on project and workspace rows so background work is visible from navigation.

## 1.202605.9

### Patch Changes

- 9c028a7: Move archived session files out of active Pi session directories so normal session lists no longer scan archived histories.
- 1d8dba9: Fix the homepage Keep control card icon so it renders clearly across browsers.
- c5dc655: Replace the chat history banner with a count-based conversation position meter that shows approximate message position without extra requests.
- 6f7713f: Contain long edit diff lines inside the diff viewer so they scroll horizontally within the tool card instead of widening the chat transcript.
- ee6f60f: Improve Pi Web tool cards for edit operations with live preview updates, paired call/result display, and rendered diffs that match the TUI more closely.
- 545499a: Add friendlier rotating in-progress response notices when opening a chat mid-reply.
- 71ce2fb: Make workspace navigation bars horizontally scrollable on desktop and mobile, with side shadows showing when more items are available.
- 547b6e6: Expand the live trailing events group while a session is active, then collapse it again once readable conversation output appears.
- e89441f: Make the mobile navigation panel sections collapsible so projects, workspaces, and sessions can each use more screen space.
- babb802: Add a beta-labeled Pi Web status panel with update instructions tailored to global npm, Pi package, or local installs. The panel appears for update/restart messages and stays visible for local or unknown installs, while keeping the bundled Info plugin as the minimal documented plugin example.
- 6f7713f: Keep chat bubble and event group headers sticky while scrolling so long messages remain easier to orient within the transcript.
- b51d56c: Add theme tokens, a theme picker, and built-in current/docs-inspired themes for the Pi Web UI.

## 1.202605.8

### Patch Changes

- c77c47c: Document the Pi Web CalVer release rule so releases use the release month, increment the patch component for additional releases in the same month, and require explicit user confirmation before any breaking major release.
- 3099579: Document and tighten the Pi Web plugin API around explicit `piWeb.plugins` metadata, versioned browser modules, AI-oriented local plugin development, website plugin docs on pi-web.dev, feedback guidance, and resilient discovery that skips invalid plugins without hiding valid ones.

## 1.202605.7

### Patch Changes

- aab9ffb: Preserve newly started empty sessions and their prompt drafts across browser reloads until the user deletes them.
- c5bc855: Improve `pi-web doctor` and `pi-web install` to use the detected bash, zsh, or fish login shell, verify the systemd user service context can find required commands before installation, and print shell-specific PATH setup advice without persisting transient PATH values.
- 9b1b1bb: Fix the docs mobile navigation so FAQ pages no longer overflow and compact the GitHub/theme controls on small screens.
- 0aa0a13: Fix chat history reloads so previously displayed messages are not duplicated from the browser cache.
- 42cad58: Add remote-first development positioning to the website and docs, including a philosophy page and laptop-versus-server FAQ guidance.
- c66d834: Add a static Pi Web website with installation docs, troubleshooting FAQ, and GitHub Pages deployment.
- 6a8f8b6: Add global web UI `/login` and `/logout` flows for configuring API key and subscription provider authentication.

## 1.202605.6

### Patch Changes

- 559436c: Install Pi Web services from the Pi extension using the normal login-shell command shims instead of hardcoded Node paths, so sessions use the same PATH for node and npm.
- c547478: Keep mobile workspace selection in the Sessions view so users can confirm the remembered session before opening chat, and restore mobile URLs without an explicit view back to Sessions.
- 42b9c53: Remove unsupported direct GitHub install instructions from the README.

## 1.202605.5

### Patch Changes

- a807569: Fix browser terminal sizing so progress/status lines update in place instead of wrapping when the PTY size has not caught up with the visible terminal.
- d064c4e: Improve package gallery discoverability for remote web UI and browser control plane searches.

## 1.202605.4

### Patch Changes

- 7a9e7db: Copying selected rendered chat markdown now places the raw markdown source on the clipboard.
- cf43c95: Formalize release notes with Changesets and project-local skills for changelog and npm publishing workflows.
- e12382c: Keep a new prompt separate from the stopped prompt after aborting a session turn.
