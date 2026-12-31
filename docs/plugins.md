# PI WEB plugins

PI WEB plugins are trusted packages that add to the PI WEB page (actions, pages, labels, themes, transcript renderers, buttons on messages, composer controls) and, optionally, run a server half inside PI WEB on the same machine. This page is for people who install, enable and operate plugins.

Writing a plugin? Read these instead:

- [Plugin authoring guide](plugin-authoring.md): build, test and publish a plugin, step by step.
- [Plugin API reference](plugin-api.md): every contribution, context member, limit and error.
- [Plugin conventions](plugin-conventions.md): the rules a published plugin follows.
- [Pi extensions under PI WEB](pi-extensions.md): how `ctx.ui`, custom renderers and interactive cards behave when a Pi extension runs under PI WEB.

## Pi packages, Pi extensions and PI WEB plugins

- **Pi packages** are distribution bundles managed by Pi (`pi install`, `pi remove`, `pi update`). A Pi package can carry Pi extensions, skills, prompt templates, themes, context files and PI WEB plugins. Many Pi packages carry no PI WEB plugin.
- **Pi extensions** are modules Pi loads into each session. They register tools, hooks, commands and model providers. They are not PI WEB plugins; see [Pi extensions under PI WEB](pi-extensions.md).
- **PI WEB plugins** are declared in a package's `package.json` under `piWeb.plugins`. Each entry has a browser module, a server module, or both. PI WEB discovers them from its own bundled plugins, from a local plugin directory, from trusted projects, and from installed Pi packages.

Installing a package and turning a plugin on are separate steps: Pi installs packages, and PI WEB decides which discovered plugins run.

## Install a plugin

Install the Pi package that carries it, on the machine that should run it:

- in **Settings → Pi Packages**, enter the package source, such as `npm:@scope/package`, a `git:` source or a local path; or
- in a terminal, run `pi install <source>`.

**Settings → Pi Packages** acts on the selected machine. The user section is the equivalent of `pi install <source>` in the active agent profile. In a trusted workspace, **Install in workspace** instead uses Pi's project installation (`pi install -l <source>`), recorded in that workspace's `.pi/settings.json`. A local path is relative to the workspace when you enter it. A project can also filter a user package without owning another installation. Update that package in the user section.

### Choose which sessions reload

After a package change in PI WEB, **Reload affected sessions when idle** is on by default. Clear it before the change to leave loaded sessions alone. This is a choice for the operation, not a persistent pin. Newly opened sessions use the installed files. A later reload, including one for another package, refreshes the whole session.

Expand **Loaded sessions** in Settings or Updates to compare loaded package versions with what is installed. Reload the current session, check specific rows and choose **Reload selected**, or use **Reload workspace**. The user list covers the machine; the workspace list covers only that workspace. No sleeping or archived session is opened to apply a change.

- A busy session waits. **Cancel reload** withdraws a waiting request, not the installation. Check failures here, especially if the installed files changed again while a session was waiting.
- `/reload` refreshes that session's Pi resources (extensions, skills, prompts, themes and context) and rechecks project trust. It does not reopen the conversation from disk or restart a process. Use it after a change made outside PI WEB.
- Machine-wide PI WEB plugins reconcile separately. A browser module or ordinary server operation can change without interrupting conversations. **Settings → PI WEB Plugins** reports incompatible code or a restart requirement. A model provider follows the [Pi extension provider baseline](config.md#pi-extension-provider-baseline).

To try a plugin from a folder without packaging it, link it into PI WEB's local plugin directory (`$PI_WEB_DATA_DIR/plugins`, `~/.pi-web/plugins` by default). The link name is the plugin package's directory name and must match `^[a-z][a-z0-9.-]*$`:

```bash
mkdir -p ~/.pi-web/plugins
ln -s /path/to/plugin-folder ~/.pi-web/plugins/my-plugin
```

## Turn plugins on and off

**Settings → PI WEB Plugins** lists every plugin the selected machine discovered: bundled, local, project and Pi-package plugins, including those turned off and those only the running session daemon still knows. Each card shows the plugin's state (browser-only, active, failed, incompatible, disabled, not active, conflict, stale revision, restart required and others) and its diagnostics. Plugin settings values are never shown, only a fingerprint. A plugin whose pages run commands in the session on screen lists them on its card ("Runs session commands: /deploy-stop"): only those extension commands, and only in the session the page shows (see [Plugin API reference: running a session command](plugin-api.md#running-a-session-command)). A plugin you granted models ([`plugins.<id>.models`](config.md#models-a-plugin-may-call)) shows one line per model: its calls and tokens since the session daemon started, and the cost the provider reported.

Plugins are on by default. The machine toggle writes the selected machine's `plugins` key in the global PI WEB config ([config reference](config.md#pi-web-plugin-config-and-recovery)):

```json
{
  "plugins": {
    "git": { "enabled": true, "settings": {} },
    "info": { "enabled": false }
  }
}
```

A toggle saved in Settings applies at once, without a restart or reload, with these exceptions:

- a plugin that supplies a workspace provider (such as Git) or the machine registry (Machines) takes effect at the next session-daemon start; its card says **Restart required** until then;
- a change to private settings, model grants or another startup-bound capability can require a restart of the process that owns it;
- a web route a plugin adds is mounted only when the web server starts, so a plugin that was off then answers its routes with `404` until the web server restarts;
- a machine running an older PI WEB applies a browser-half toggle when Settings closes, by reloading the page;
- a hand edit of the config file applies to a browser half at the next page load and to a server half at the next session-daemon start.

### What happens when a plugin is turned on or off

Each process that runs the plugin's server half applies the toggle before the save answers:

| Event | What the host does, in order |
|---|---|
| Turned on | Imports the server module, calls its `activate`, then its `start`. Its operations answer once `start` resolved, and so do the routes it contributed when the web server started. |
| Turned off | Its operations and routes stop accepting calls and answer `409` with `code: "plugin-not-active"`, and it hears no more [server facts](plugin-api.md#server-facts). Every call and fact listener still running is aborted, and the host waits for them to settle, up to the 10-second lifecycle timeout. Then `stop` runs once, bounded by the same timeout. |

The machine then announces the change to every page browsing it, and each page applies it without reloading:

| Event | What each page does, in order |
|---|---|
| Turned on | Reads the machine's plugin manifest again, imports each browser module it now lists and has not loaded, and activates it. Its contributions appear at once. |
| Turned off | Reads the manifest again, drops each browser module the manifest no longer lists, calls its `dispose`, and removes its contributions. |

A page that missed the announcement (offline, or its connection dropped) reads the manifest again when it reconnects. A browser module that fails to load leaves nothing of the plugin on the page, and its card says "Did not load in this browser" with the reason. The guarantees a plugin can build on are in [Plugin API reference: lifecycle](plugin-api.md#lifecycle-guarantees).

### Desired and active state

PI WEB compares what is installed (**desired**) with what each process runs (**active**). For a compatible server update it stages the new module and its dependencies before stopping the old one. If replacement fails, check the card: a plugin can still be running the previous revision or it can have failed. PI WEB withholds a paired page while its server revision does not match. Reloading the page does not change what the daemon runs.

To apply such a change:

1. Install or update the package on the target machine.
2. Set the plugin's enablement and settings.
3. Restart that machine's session daemon and wait for it to come back. For the systemd user service: `systemctl --user restart pi-web-sessiond`. Other service managers are covered in the [installation guide](install.md).
4. Reload the PI WEB tab.

Restarting the session daemon may interrupt running sessions. Look at active work first.

### When two plugins draw the same thing

If several plugins answer the same page link, PI WEB asks which page to open in the panel itself. Each button shows the plugin name and the full page ID. Choose one to open it without leaving the current session. PI WEB remembers the choice for this machine in this browser. A page's own ID always opens that page.

To change the choice later, go to **Settings → PI WEB Plugins → Display choices**. **Automatic** clears it. The same settings cover plugins that offer to draw the same message type, tool or code language. PI WEB uses its own display for those until you choose. If a chosen plugin goes away, PI WEB keeps the preference rather than silently switching to a different plugin.

### Building a separate application

A browser plugin extends the PI WEB application. For your own page, routes and controls, use [PI WEB Core](core.md) directly. Your application does not register as a plugin and does not load the default application's browser plugins.

## Built-in plugins

PI WEB ships these plugins in its npm package; no `pi install` is needed. Each can be turned off in **Settings → PI WEB Plugins** or with `plugins.<id>.enabled: false`. After updating PI WEB, restart the session daemon so bundled server halves run the installed revision, then reload the tab.

| Id | What it adds | Halves |
|---|---|---|
| `files` | The **Files** page of a project: browse and view workspace files, and upload files. | browser |
| `goal` | The **Goals** page of a project and the global **All goals** page for [pi-goal](https://github.com/Gang-of-Beads/pi-goal), cards for its tools in the transcript, and the open goal on each session tile. Needs pi-goal 1.0.0 or later installed as a pi package. | browser and server |
| `git` | Supplies Git folder/provider metadata for existing sessions and adds the **Git** status and diff page. The dedicated worktree-management sheet and the Git page's **New worktree** are retired; the plugin's server half is unchanged and still handles its own `worktree-add` request. | browser and server |
| `info` | An **Info** page with PI WEB and machine status, and **Copy PI WEB Diagnostics**. Its legacy workspace-label contribution has no default display surface. | browser |
| `machines` | The machine registry, the dialogs that add a machine and change its connection, and the machine actions (refresh, open, remove). | browser and server (web process) |
| `mermaid` | Draws `mermaid` code blocks in the transcript as diagrams; the source stays underneath. | browser |
| `terminal` | The **Terminal** page of a project, and the global **Terminal** page for the machine's own shells. | browser |
| `updates` | The global **Updates** page, **Check for PI WEB Updates**, and a pop-up offering each new PI WEB release and pi package version. The answers to the pop-up are kept by the web server, so a session daemon on an older build never hides the page. | browser |
| `workspaces` | **Add project** and the workspace file routes the Files page reads through; legacy navigation-section registrations remain for compatibility without a default management sheet. | browser and server (web process) |

Turning off `workspaces` or `machines` removes core parts of the app (**Add project**, the file routes, the machine registry); keep them on unless you replace them with a plugin that provides the same.

### Add project

**Add project** opens on the selected machine's home folder, and the dialog names that machine; every folder it lists and the project it adds stay on that machine. The path of the current folder is shown at the top: choose any part of it to go there, choose a subfolder to open it, or use **Up**. **Add project** adds the current folder; when the folder already is a project on that machine, the button reads **Open project** and opens it. The pencil beside the path lets you type a path instead, with folder suggestions; Enter opens the typed folder.

The search field below **Up** and **New folder** searches under the current folder. It shows two sections: the current folder's subfolders that match, at once, and **Deeper**, the folders up to three levels further down whose names match, once the machine answers; in a folder with more than 500 subfolders, Deeper also finds the ones the list leaves out. Choose a result, or press Enter for the first one, to open that folder; Escape clears the search. On a computer you can start typing anywhere in the dialog to search; on a phone the keyboard opens only when you tap the field.

A folder that is already a project on that machine is marked **Already a project**: choose the mark to open that project, or the row to go inside the folder.

The browser lists only folders, one level at a time, and reaches every folder PI WEB's account on that machine may read. A folder it cannot read, or one that does not answer in time, says so rather than looking empty, and a folder with more than 500 subfolders shows the first 500 and says how many there are. On Windows the path starts at the drive or the network share (`\\server\share`); type a path to change drive.

**New folder** names a folder to create inside the current one. Nothing is created until you choose **Add project** (or **Open project** for a project whose folder was removed): cancelling the dialog leaves the disk unchanged. A typed path that does not exist is created the same way. The **Trust this project** choice applies to the folder you add; browsing folders trusts nothing. The box shows the folder's trust once it is read, and **Add project** waits for that read. For a folder with no saved trust decision the box starts checked, and adding the project saves the choice, so a project you open is trusted unless you uncheck the box; uncheck it for code you do not trust. On a machine whose `defaultProjectTrust` is `never` the box starts unchecked, and adding the project saves nothing unless you check it; a machine running an older PI WEB does not report that setting, so its box starts checked. A folder that already has a decision shows it, and adding the project changes it only if you change the box. The choice is saved for the project's main workspace folder, the repository root for a project inside a Git repository. Later, each project's **⋯** menu has a **Trusted** switch for that same folder. The retired workspace-management sheet no longer supplies a separate per-worktree trust menu; existing saved decisions remain unchanged.

### Rename a project

**Rename** in a project's **⋯** menu, in the project list and on the Navigate page, renames the project by renaming its folder: a project's name is its folder's name. The folder stays where it is; only the last part of its path changes. A name that a folder or a project there already has is refused before you can submit it.

Nothing may be working in the project, in its folder or in its linked worktrees elsewhere. The dialog lists what has to stop first, and updates the list by itself: a session that is working, opening or running background work, and every terminal open in those folders, running or exited. Sessions open there but idle are closed; the one you were in opens again under the new path, and the others open from the list as usual.

Everything that names the folder moves with it: Pi's session directories and the folder recorded in each session file, archived sessions, unread marks, messages waiting to be sent, saved trust decisions, any project whose folder is inside this one, and Git's links between repositories and their linked worktrees: the Git plugin looks through the whole folder and repairs the links the move broke, for every repository and worktree in it, a project or not, so their partners elsewhere follow too. Git repairs all of a repository's links at once, so a repository one of whose worktrees points somewhere else or has lost its link is left whole, its broken links included, and so is a worktree of such a repository; this keeps a copy of a repository, whose records name the original's worktrees, from taking them over. Also left: copies of worktrees, a worktree whose repository is gone or no longer records it, a worktree whose repository moved with the folder but is not a plain repository there (a submodule's), a repository Git cannot work in (another user's), and folders the session daemon cannot read. The session daemon's log names them, the first twenty with how many there are, a left repository's worktrees through their repository. Git writes the links it repairs in its usual form, so a relative link in a repository that needed a repair becomes absolute unless `worktree.useRelativePaths` is set. A session open outside the folder whose parent session ran inside it keeps the parent's old path, because its file is being written. Every session file's first line is written again, keeping the file's times, and the whole folder is read for Git repositories, so a large project takes a while. If any step fails, every step is put back, the folder's name included, and the dialog says what failed; a session daemon stopped halfway puts the steps back when it next starts. If putting back fails too, the dialog says what was not put back, the session daemon tries again every minute, and no project on that machine is renamed until it has; once the cause is gone (a full disk, a folder made at the old name) it finishes by itself, waiting while a session is open in the folder under its new name or on a session file it has to move or write back. What a later try cannot put back (a folder moved away meanwhile, a session file changed, a file that is in both places, a Git link) is written to the session daemon's log. If it never finishes, stop the session daemon, put the folder and its session directory back by hand, and remove `project-rename.json` from the data folder.

PI WEB does not rename a folder that holds Pi's agent directory, PI WEB's data or config folder, your home folder, or the running PI WEB itself, nor one whose sessions share a Pi session directory with another folder's (Pi names the directory after the path, so `a-b` and `a/b` share one). On a disk that ignores letter case (Windows, and macOS by default), a rename that only changes the case of a project with Git worktrees inside its folder (or whose workspaces could not be listed) is refused: Git keeps their records in the old case, so rename it to another name first, then to the one you want. A folder renamed outside PI WEB shows as **Folder missing**, and its sessions stay under the old path; add the renamed folder as a new project to use it. A Pi CLI session, or another PI WEB using the same Pi agent directory, working in the folder at the time is not seen, so stop it first. A remote machine renames projects once it runs a PI WEB with this feature and its session daemon was restarted; until then **Rename** is disabled for its projects and says why.

### Files

The Files page shows a photo at once as a blurred outline, then as a small image, then whole. A video shows its cover with its length and size and starts on ▶, and you can seek while it plays; audio shows its length and size and starts on ▶. A photo too large to show whole still shows its small image, and a file on a remote machine previews the same way.

The outline, the small image and the cover are made on the machine that holds the file, with that machine's [ImageMagick](https://imagemagick.org) for photos and [ffmpeg](https://ffmpeg.org) for videos (ffmpeg also makes photo previews when ImageMagick is missing), found on the web service's `PATH` when the first preview is made. They are kept in `stage-cache/` in the data folder, up to 256 MB, the least recently used going first, and a changed file gets new ones. A machine without these tools says it cannot make previews, and the file still opens whole; so does a file the tools cannot read, such as a photo whose contents are another type than its name. Downloads are not compressed, so the browser shows their size and progress.

### Goal

Goal is PI WEB's front end for [pi-goal](https://github.com/Gang-of-Beads/pi-goal), the Pi extension that turns a goal into confirmed TODOs the agent carries out. pi-goal is installed on its own (`pi install npm:@gang-of-beads/pi-goal`, 1.0.0 or later); Goal draws what pi-goal stores and asks pi-goal for every change. Go to leaves the pages out while the session on screen reports pi-goal not loaded (with no session, or before that is known, they stay listed), and pi-goal's own widget key is left out of Go to while Goal stands for it.

- **Goals**, a page of the project, lists the goals pi-goal stored for the folder of the session on screen (the project's folder when no session is open): open goals first, finished goals under **Finished**, each with its state, TODO progress, execution time and the next TODO. Opening a goal shows its TODOs, with the evidence or the blocker each one records. The page reads again every few seconds while it is shown, and after each turn.
- With a session of that folder on screen, the page acts through pi-goal's `/goal` command in that session, as typing it would: **Add goal** sends `/goal <text>` (pi-goal then asks its questions in the chat), **Run**, **Continue** or **Clarify** sends `/goal run #<id>`, **Pause** sends `/goal pause #<id>`, and **Status in chat** sends `/goal status #<id>`. pi-goal applies its own checks; the line under the field says what it answered. Without such a session the page is read-only, and so is a goal whose number another goal in the folder shares until pi-goal renumbers it. The plugin's card in **Settings → PI WEB Plugins** lists `/goal` as the command its page runs.
- **All goals**, a global page, lists every folder's goals on the machine on screen, read-only.
- A session tile in Navigate wears a ring for the most pressing open goal the session created: amber when it waits for you, grey when it is paused or ready to run. The ring's tooltip names the goal, its state and its progress.
- In the transcript, pi-goal's `goal_plan` calls show the question and its answer, or the proposed TODOs and approvals, and `goal_todo` calls show which TODO became what, with its evidence. The answers themselves are given in pi-goal's dialog cards (see [Pi extension dialogs](pi-extensions.md#pi-extension-dialogs-in-pi-web)).

Goal reads pi-goal's files under the agent directory (`PI_CODING_AGENT_DIR`, else `~/.pi/agent`) and never writes them. A goal file pi-goal would skip is skipped here too and counted under the list; when nothing could be read the page says so rather than showing an empty folder.

### Git

Git is the only workspace provider bundled with PI WEB. An enabled third-party provider that is not a fallback can claim a project before Git does. With `git` off (after a session-daemon restart), each project is shown as a single folder workspace, and Files, Terminal and sessions keep working in it.

Which provider owns a project's workspaces:

1. Primary providers (those not marked fallback) are asked first. If exactly one claims the project, it owns it.
2. If none claims it, fallback providers such as Git are asked.
3. Two claimants in the same tier are a visible conflict; PI WEB does not pick one by id or load order.
4. If no provider claims the project, its folder is the one workspace. A provider that claimed the project and then fails to list it is reported as degraded; PI WEB does not silently hand the project to another provider.

### Updates

**Updates** is a global page about the machine on screen, listed in Go to. While a tab is connected, PI WEB refreshes the selected machine's status every 15 minutes, and that machine caches npm release lookups for six hours. **Check now**, on the page, and **Check for PI WEB Updates** in the action palette bypass both caches. Settings that skip remote version checks, such as `PI_WEB_OFFLINE`, are respected. Updates is machine-specific: while a remote machine is selected, that machine's own Updates plugin is used.

The page has up to four groups. Each opens with the row that says where things stand. A button appears only when there is something to do, apart from the restarts under **This machine**, which are always there.

- **Restart to finish**, only while a restart is due: an installed PI WEB the web server or the session daemon does not run yet, or plugins that wait for the session daemon. Its one **Restart** restarts only what has to restart. A restart of the session daemon stops the sessions running on the machine, so it asks first and names them. Where PI WEB's own services do not run it (a container, `pi-web run`, a process started by hand), the group says to restart it the way it was started instead.
- **PI WEB**: the version, or the new release and its state (available, installing in the background, updating, did not install), then **New versions**. **Update** asks first and runs on the machine; the key says **Starting…** until the machine reports the run, and the row then follows it to its end. While it runs and after it failed, the row opens on the update command's last lines. A failure is over once its version runs in a web server started after it (installed another way, for one). A machine that cannot update itself, such as a Docker container, shows the command to run there, with **Copy**; one with no update command offers **Set an update command**.
- **Extensions**, with when they were last checked: the extensions with a new version or something to say first, each with its own **Update** (**Update…** for a git checkout with local changes, which asks first because the update resets the checkout), then one row for the rest ("12 more · up to date"), which opens to list them. **Update all** updates every extension with a new version, one at a time. Then **New versions**.
- **This machine**: anything the machine reports that has no other row (a session daemon that does not answer, for one); three restarts to start by hand, **Restart the web server** (sessions keep running), **Restart the session daemon** and **Restart both** (each of these two asks first and names the sessions it stops), shown where PI WEB runs under its own services, and on Windows the one restart it has, **Restart both**; and **About this machine**, which opens to where PI WEB was installed from, the update command with **Change**, and the web server and the session daemon with the version each runs.

**New versions** sets, for PI WEB and for the extensions separately, how a new version reaches this machine:

- **Quiet**: the page lists it; no pop-up and no number on Updates.
- **Ask**, the default: a pop-up offers each new version once.
- **Auto**: the machine installs it in the background, on a phone only on Wi-Fi. It installs at its next hourly check (or five minutes after an extension update that was under way ends); **Update now** on the PI WEB row, or **Update** on an extension's row, installs at once. An npm install restarts the web server when it finishes (an update command decides what it restarts) and leaves the session daemon and its sessions running on the old version; the session daemon then restarts by itself once no session is running and no PI WEB terminal is open (a restart closes the terminals), as it does for a plugin an extension update left waiting only for it. Until then the Updates page asks for the restart as before. A restart ends what an open but idle session keeps going on a timer (a scheduled job, a goal that continues by itself) until that session is opened again. Extensions are installed through pi, npm packages and git checkouts alike (for a checkout the version is the commit), and a version that does not load is put back; a checkout with local changes is asked about, since the update would reset it. What Auto cannot install is asked about, as with Ask. On Windows PI WEB stops while it installs itself, so Auto waits until no session runs and no terminal is open. Where PI WEB cannot install itself (Docker, no service of its own, Windows without an npm install run by its scheduled tasks), Auto is not offered for PI WEB and the row says why.

The choice is the machine's (`updates` in its config, see [Configuration](config.md#updates)), so it holds on every device.

The Extensions group lists the pi packages installed for the machine's user (the active agent profile's user scope) by their short names and where each comes from (`npm`, or the git host and owner). A package can have a newer version, be up to date, be being checked (added since the last check), be pinned by its source (an exact npm version or a git ref; not checked), be a local path (cannot be checked), not be installed yet, or have a failed check with the tool's own error. The separate **Current workspace** section checks the selected trusted workspace’s `.pi/settings.json`. **Check workspace** requests a fresh check for that list. User **Update all** does not install project updates. Each machine checks its own packages with its own network and credentials (`npm view` through the profile's `npmCommand`, `git ls-remote` against the checkout's upstream), at most every six hours, and a package added since the last check at once. When the machine cannot list its packages, the group says so with the reason. A package whose state this page cannot read, such as one from a newer PI WEB on the machine, keeps its row and says so.

For the effect of an extension update, see [Choose which sessions reload](#choose-which-sessions-reload). The machine's background updater handles user packages only.

On a phone that is on mobile data, an update asks first, since the download uses the phone's data allowance. What counts is the machine's own network, not the browser's.

The number on **Updates** in Go to counts what should remind you: a failed update, a due restart, a session daemon that does not answer, and new versions in a group set to **Ask** (with what **Auto** could not install).

When a group is set to **Ask** and a new version is known, Updates opens one pop-up for that machine, titled **Updates on** and the machine's name, with a PI WEB group and an Extensions group. Each line has its own **Update**, and the pop-up has **Update all**, which updates the extensions first and hands over the PI WEB update only when every extension updated. Extensions you started keep updating, one after another, however you leave the pop-up, and that machine's Updates page shows how each one went. How you leave the pop-up is remembered by that machine's web server, so an answer on one device settles it on the others (a remote machine's pop-up needs the PI WEB you open on this version or later, which forwards it):

- **Not now** asks again tomorrow. Closing the pop-up does the same.
- **Skip these versions** settles the offered versions; a newer version is offered again.
- **Install new versions automatically** sets the listed groups to **Auto**. It is left out when nothing listed can be installed automatically.

The strip above the session view says when an update you started is under way (an update **Auto** installs by itself says nothing), did not install, or waits for a restart, and when this browser tab runs an older build than its server (**Reload**). A restart strip has **Restart**, which restarts only what has to restart and asks first when that stops sessions, or **Open Updates** where PI WEB's own services cannot restart it. The restart and update strips are left out while this server's Updates page is on screen, whose first group says the same.

## Project-local plugins

A trusted workspace can carry packages in `.pi-web/plugins/<plugin-package>/` or declare Pi packages in `.pi/settings.json`. No new plugin field is needed. Go to, Settings and Updates follow the selected workspace; two sessions can run different versions of the same plugin. **Workspace plugins** saves its toggles under `plugins.<id>.enabled` in that workspace's `.pi-web/config.json`. A toggle applies to the workspace, not just the current session.

Only trust code you would run yourself. [Pi project trust](config.md#project-trust-for-project-local-resources) also allows the project's browser code to run in this page, with the same origin as PI WEB. Separate registration, storage and operation addresses are not a sandbox. Revoking trust blocks new workspace plugin calls. It cannot undo code already executed: close affected tabs and stop or reload running Pi sessions to remove old extensions.

Project plugins can offer browser pages and daemon operations. A plugin that needs a workspace provider, machine registry, web process or HTTP route must be installed globally. A project does not inherit a same-named global plugin's private settings or model grants.

## Where PI WEB finds plugins

For machine-wide plugins PI WEB looks in these places, in this order. The first package that declares a plugin id wins; a later package with the same id is skipped and reported as `duplicate-id`.

1. Bundled plugins, in the installed PI WEB package (`dist/pi-web-plugins/`).
2. In a source checkout of PI WEB only, the checkout's `plugins/` directory.
3. The local plugin directory, `$PI_WEB_DATA_DIR/plugins` (`~/.pi-web/plugins` by default). Entries may be directories or symlinks.
4. The active profile's user Pi packages.

Each trusted workspace has a separate lookup: its own `.pi-web/plugins/` first, then its project Pi packages. Other workspaces' plugins do not participate in that choice.

The bundled-first order is why a release of PI WEB that still bundles a plugin keeps using its own copy when you also install that plugin from npm.

## Plugins on remote machines

When [machines](machines.md) are registered, the page loads the selected remote machine's browser plugins through this server, and their server halves run on that remote machine. A plugin's actions, pages and labels appear only while their machine is selected, and its file, terminal and backend calls go to that machine.

- Plugin enablement is stored per machine. Select the machine in **Settings → PI WEB Plugins** to change it there.
- If this server and the remote machine both have a plugin with the same id, a plugin that is not machine-specific uses this server's copy for every machine; a machine-specific plugin uses each machine's own copy.
- Themes from remote machines are ignored, because the theme applies to the whole app.
- A fleet page (a global page about every machine, such as a fleet-wide session list) comes from this server's own copy of its plugin. It is listed once in Go to whichever machine is selected, and lists each machine's sessions and reachability from what this page already reads. A remote machine's copy of a fleet page is ignored while this server has the plugin; a plugin installed only on remote machines brings its fleet page from the first of them whose plugins the page loaded. Plugin authors: see the [fleet](plugin-api.md#fleet) in the API reference.
- Plugin compatibility is all-or-nothing across versions: a newer gateway refuses the whole plugin manifest of a remote machine that lacks the current plugin lifecycle contract, and an older gateway cannot reach Git status and diff on an updated machine. Update both, restart their web servers and the remote session daemon, then reload the tab.

## Recover from a broken plugin

These commands edit the global PI WEB config without contacting the session daemon, discovering packages or importing plugin code. Run them on the affected machine; add `--config /path/to/config.json` when its services use a non-default `PI_WEB_CONFIG`.

```bash
pi-web plugins disable <plugin-id> --restart
pi-web plugins safe-start show
pi-web plugins safe-start set bundled-only --restart
pi-web plugins safe-start set none --restart
pi-web plugins safe-start clear --restart
```

- `disable` sets `plugins.<id>.enabled` to `false` and keeps the rest of the config.
- `bundled-only` starts only bundled server halves; local, project and Pi-package server halves stay off.
- `none` starts no server halves at all; each project is shown as its folder workspace.
- `clear` returns the next start to ordinary discovery.
- `--restart` restarts the session daemon when PI WEB recognizes the installed service; otherwise the command prints what to run. The config is written before the restart is attempted.

A `serverPlugins.safeStart` value PI WEB does not understand is treated as `none` and reported; repair it with `safe-start show`, then `set` or `clear`. Safe start exists for a plugin that blocks or crashes the session daemon before PI WEB can contain it. Any restart may interrupt running sessions.

## Trust model

A plugin is trusted code with your permissions. Install plugins only from sources you trust.

- A browser half runs in the PI WEB page. It can read and write workspace files, run commands in terminals, and draw anything on the page.
- A server half runs inside the session daemon (or the web server) with the PI WEB service user's files, environment and processes, and shares its event loop. A plugin that blocks or loops can stall sessions, terminals and health checks.
- PI WEB attributes and isolates ordinary plugin failures (a failed import, activation, start or stop), but that is a stability boundary, not a security boundary.
- Project-local plugins load only from trusted projects.

## Packages

These Pi packages are maintained alongside PI WEB. Install one from **Settings → Pi Packages** with its source, or with `pi install <source>`. The installer's [Gang of Beads preset](install.md#gang-of-beads-preset) adds most of them in one step.

| Package | What it adds | Source |
|---|---|---|
| [pi-web-themes](https://github.com/Gang-of-Beads/pi-web-themes) | More PI WEB themes: PI WEB, Clay and Pro light/dark pairs, plus Classic, Night, Paper and High Contrast | `npm:@gang-of-beads/pi-web-themes` |
| [pi-web-workflows](https://github.com/Gang-of-Beads/pi-web-workflows) | Draws the pi-dynamic-workflows `workflow` tool as a live progress card | `npm:@gang-of-beads/pi-web-workflows` |
| [pi-web-background-runs](https://github.com/Gang-of-Beads/pi-web-background-runs) | Background tasks for pi (`bg_run`), from pi-background-tasks, which it loads, with a Background page and running count. Do not install pi-background-tasks beside it | `npm:@gang-of-beads/pi-web-background-runs` |
| [pi-subagents](https://github.com/Gang-of-Beads/pi-subagents) | Subagents for pi: hand work to child agents, one at a time, in parallel or as scripted workflows. Also carries the Subagents page, run transcripts, steering and the card to answer a child's question | `npm:@gang-of-beads/pi-subagents` |
| [pi-goal](https://github.com/Gang-of-Beads/pi-goal) | Goal mode for pi: clarify a goal with `/goal`, confirm its TODOs and let the agent carry them out | `npm:@gang-of-beads/pi-goal` |
| [pi-web-voice](https://github.com/Gang-of-Beads/pi-web-voice#readme) | A **Dictate** control in the composer, for a speech-to-text service you configure | `npm:@gang-of-beads/pi-web-voice` |
| [pi-web-file-preview](https://github.com/Gang-of-Beads/pi-web-file-preview#readme) | A `show_file` tool the agent uses to show you images, video, audio, PDFs, web pages, text and code in the conversation, each with a download | `npm:@gang-of-beads/pi-web-file-preview` |
| [pi-ask-user](https://github.com/Gang-of-Beads/pi-ask-user) | An `ask_user` tool the agent uses to ask you a question; PI WEB draws it as a card | `npm:@gang-of-beads/pi-ask-user` |
| [pi-multi-account](https://github.com/Gang-of-Beads/pi-multi-account) | Several OAuth accounts per provider, and Claude subscription billing | `npm:@gang-of-beads/pi-multi-account` |
| [pi-bash-autobg](https://github.com/Gang-of-Beads/pi-bash-autobg) | Moves a long-running bash call to the background instead of blocking the agent | `git:github.com/Gang-of-Beads/pi-bash-autobg` |

To propose another package for this table, open a pull request that adds its row; the criteria are in [Plugin conventions: listing](plugin-conventions.md#listing-a-package).

## Troubleshooting

- **A plugin does not appear.** Check **Settings → PI WEB Plugins** on the selected machine for its card and diagnostics. A plugin that is not listed was not discovered: the package is not installed through Pi or linked into `$PI_WEB_DATA_DIR/plugins`, or its `package.json` was rejected (the card or `pi-web logs` says why).
- **"Did not load in this browser".** The browser module failed to import or activate; the card gives the reason and the browser console has the details.
- **Failed, incompatible, unhealthy or conflict.** The server half failed in the phase the card names; `pi-web logs` on that machine has the error.
- **A plugin with a server half shows no pages.** Its browser half is withheld while the session daemon is unavailable or runs a different revision or settings than desired. While the daemon answers, the strip at the top of the page names the plugins whose page a restart of the session daemon brings back, and the page shows them again once it has restarted.
- **`duplicate-id`.** Two packages declare the same plugin id; the first one found wins (see [Where PI WEB finds plugins](#where-pi-web-finds-plugins)). Remove one of them.
- **`withheld-untrusted`.** A project-local plugin in a project you have not trusted. Trust the project, or remove its `.pi-web/plugins/` directory.
- **A remote machine's plugins are missing.** That machine lacks the plugin lifecycle contract this gateway needs; update and restart PI WEB there.
- **A plugin in the web server hears no session facts.** The web server relays [server facts](plugin-api.md#server-facts) from the session daemon. A session daemon older than the web server has no relay, and `pi-web logs` says, at info level, "the session daemon has no server facts route; the relay waits for it to restart onto a newer version", with the daemon's `runtimeVersion` and the reason (`daemon version` or `upgrade answered 404`); restart the session daemon. The web server checks again every few seconds and connects as soon as a newer session daemon answers; the plugin hears `facts.resumed` once the relay connects. A relay frame the web server cannot read, from a session daemon newer than it, is dropped and logged once per kind: "the server facts relay dropped a frame from the session daemon it cannot read"; restart the web server so it runs the same version as the session daemon.
- **The session daemon will not start because of a plugin.** Use [offline disable or safe start](#recover-from-a-broken-plugin).

To see what the browser is offered, open `pi-web-plugins/manifest.json` under the PI WEB address, for example `http://127.0.0.1:8504/pi-web-plugins/manifest.json`.
