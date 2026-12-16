# Updating PI WEB: one state per machine

Implemented 2026-11-29. Owner decisions: the page reloads itself when it is idle (D1), a
session-daemon restart is asked for only when the build needs one (D2), and an update started by the
reader runs without a terminal (D3). The Chinese version with the comparison and the options that
were not taken is in the owner's scratch notes; this is the rule that shipped.

## Why

Five surfaces decided for themselves from parts of a status: the version strip, the update pop-up,
the Updates page, Settings and the background updater. They contradicted each other on one screen
(the pop-up offered an update the strip already reported as installed), and nothing knew an update
was under way: the command left and no one followed it.

## The state

`piWebUpdateState` (`src/shared/piWebUpdateState.ts`) reads facts and answers one state, first match
wins. Every surface reads it and nothing decides again.

| State | Holds when | Meaning |
|---|---|---|
| `updating` | a tracked run has not ended | the new package is being installed |
| `failed` | the run ended without installing its version | with the command's exit status and last lines |
| `restart-web` | the installed build is newer than the web process | the package is in; the process is not |
| `restart-daemon` | the installed build is newer than the daemon, and the web build's `SESSIOND_REQUIRED_VERSION` is newer than the daemon | as above, for the daemon, and the web build needs it |
| `background` | a release is newer, the machine updates unattended, its switch is on | `waiting: wifi` on a phone off Wi-Fi; `waiting: idle` on Windows while a session runs |
| `available` | a release is newer and the machine can start its update itself | offered by the pop-up with Update |
| `manual` | a release is newer and the machine updates by hand (no command, or one it cannot start detached: Docker, `pi-web run`, Windows without an npm install run by PI WEB's tasks) | the command to run there, with Copy; no Update key |
| `current` | nothing else holds | |
| `unknown` | nothing above holds and something is not known | `not-checked`, `check-failed`, `no-version`, `daemon-silent` (the session daemon did not answer; a newer release, and a release check that was skipped or failed, are said first) |

`required` on `restart-daemon` is the difference between a strip and the Updates page only. A daemon
one build behind serves the same page, so restarting it (which ends running sessions) is asked for
only when the web build says it needs the newer one.

A plugin waiting for the daemon asks for it too (owner, 2026-12-01). A plugin whose server half the
daemon runs an older copy of, or none (after a PI WEB or pi package update, or a plugin that hands
core a face turned on since it started), has its browser half withheld until the daemon restarts,
so its pages go missing. The status names those plugins in `waitingForDaemonRestart` (the plugins
whose `pluginRestartVerdict` is `daemon`), by the name their server half gave, else by their id made
readable, and only while the daemon answers. The strip asks for the daemon's restart whatever the
state, after an update the reader started, a failed one and the web process's own restart have been
said: none of those restarts the daemon, and while an update Auto installs by itself runs nothing
is said, the daemon's restart included. The Updates page says it in its "Restart to finish" group. Where the subject that
installed it is on Auto (PI WEB for `restart-daemon`, extensions for waiting plugins),
the web process restarts the daemon itself once `runningSessions` is known and empty and
`openTerminals` is 0 (`idleDaemonRestart.ts`: every five minutes, confirmed on a fresh status and
on the daemon's own last answer; one restart per reason, a PI WEB version or a waiting plugin,
refused or not, and the same reason again a day later). A
current copy that failed or refused its API is not waiting (the Plugins page reports it), nor is a
plugin whose web process runs an older copy too, since a daemon restart alone would not bring it back.

A status that says something about to change is answered live rather than from the web process's
one-minute cache (`livePiWebStatus`): an update under way, a session daemon that does not answer,
plugins waiting for it, and a daemon restart the reader is asked for, one the build requires or one
that has waited a day (`overdue`; it names the sessions running now). A restart started from the page forgets the cached status, and once the
page's realtime socket opens again it reads the plugin manifest and the status again, so a daemon
restart made from the Updates page or a terminal brings the pages back without a reload. The strip's
own restart reloads the page only once the daemon answers again with none of those plugins waiting.

## Modes

Updates v3.1 (owner, 2026-12-01): two subjects, PI WEB and its extensions, each **Quiet**, **Ask**
or **Auto**, kept by the machine as `updates: { piWeb, extensions }` (`src/shared/updateModes.ts`).
The three are one ladder, not separate switches: Quiet lists a new version on the Updates page and
nothing more, Ask also offers it once in the pop-up, and Auto installs what the machine can install
by itself and asks about the rest, as Ask would. The older switches are read as modes until a mode
is saved (`autoUpdate` and `autoUpdatePackages` as Auto, the extensions pop-up turned off as Quiet).
The status carries `updateModes`; `autoUpdate.enabled` stays for pages older than the modes.

The badge on Updates counts what should remind the reader: a failed update, a due restart, a daemon
that does not answer, and a new version only where its subject asks (`badgeCount`). Mobile data is
not a setting: a phone machine's background installs wait for Wi-Fi, and an Update pressed while the
machine (not the browser) is on mobile data asks first (`onMobileData` in the status).

A due restart names what it stops: the daemon reports the sessions with work under way in its
`/runtime` answer, and the status carries them as `runningSessions`, which is why a status with a due
daemon restart is answered live. The Updates page names them from that status. The strip, whose
status may be minutes old, ends its sentence by the machine's live working flag ("nothing is running
right now" when it is not set, no claim when it is) and names the sessions in the question it asks
before restarting the daemon, from a status read then.

## The run

Every update is one tracked run (`src/server/web/updates/updateRun.ts`), the reader's and the
background's alike:

- `update-run.json` is written before the command starts; the command runs wrapped so its output
  lands in `update-run.log` and its exit status in `update-run.exit`, by the shell that ran it.
- One run at a time; a second request during one is refused with the version under way.
- No exit status for 30 minutes is a timeout and a failure.
- A run is under way until its status file says it ended. A successful restart cannot end it early,
  and a non-zero status is a failure whatever the versions are: a same version can be reinstalled.
  A failure is over once its version runs in a web process started after the run ended (installed
  another way; never for a git checkout, whose version moves with the pull before the build).
  The status carries the run's start stamp, so a command that outlived its record cannot answer for
  the next run. A run with no status after 30 minutes whose version is installed did install (its
  shell died with a reboot).
- A run that installed its version is forgotten; a failed one stays until a newer release appears,
  a retry (the reader's, or the background updater's once a version a day), or the version runs as
  above. A reader's start is refused where the state has nothing to install (one under way, a
  version waiting for its restart, a machine that updates by hand, the newest release already),
  as Settings → Machines offers it, so a page read before an install elsewhere cannot start a
  reinstall. A command that could
  not be started is kept as a failed run with the reason.
- The command runs with the folder of the Node that runs PI WEB first on `PATH`, after the login
  shell's profile: that shell need not be the one the services start from (bash's macOS profile
  puts `/usr/local/bin` first), and an older Node installed the release and then crashed its
  restart (#171).
- An update PI WEB works out itself (npm, `pi update` from npm, any update on Windows) to a release
  whose `engines.node` this Node does not meet is not started: the run is recorded as not started
  (exit status -1, which no shell gives) with the Node it needs, the caller is told, and the
  background updater waits a day or for a newer release, as after any failure. Nothing runs and
  nothing restarts, so the installed version keeps running; on Windows the services are not
  stopped. The npm command names the release it installs and does not pass `--engine-strict`,
  which would also hold every dependency's `engines`.
- Starting and forgetting runs wait for each other in the web process, so two starts cannot both
  pass the one-run check and a forget never removes a record a start has just written.
- A status with a run under way is answered live and not cached.

## Who says what

- Strip: `updating`, `failed`, `restart-web`, `restart-daemon` of the server the page came from, one
  sentence each and at most one button (v3.1): Restart restarts only what has to restart, the web
  process for `restart-web` and the daemon for `restart-daemon` and waiting plugins, asking first
  when that stops sessions; where this server's own services cannot restart it, Open Updates instead.
  Left out while this server's Updates page is on screen, except the reload strip. Shown
  while that machine is selected, plus a page older than its own server (which reads as reload, on
  any machine). With another machine selected its state is on its Updates page, and this server's
  waits for the reader to come back: the strip's Restart restarts this server, so it never speaks for
  another. Never a state that is only news, nor an update Auto installs by itself while it runs. Closable per state and version: the dismissal is the
  drawn strip's. While a run is under way the page reads the status again every ten seconds, so its
  end shows at once. The page reloads itself once per server version per tab.
- Pop-up: `available`, and `manual` with the command to run on the machine and Copy, unless PI WEB's
  mode is Quiet; extensions with a new version unless theirs is. It re-reads the status once before
  showing, and no longer offers a version the machine already answered. Not now (and closing it)
  asks again tomorrow, Skip these versions settles them, and "Install new versions automatically"
  sets the listed subjects to Auto. It starts the update through `POST /api/pi-web/update/apply`. What
  the machine remembers of its answers is the web process's (`GET` and `POST /api/pi-web/update/offer`,
  `src/server/web/updates/updateOffer.ts`), kept in the files the Updates plugin's server half used:
  that server half ran in the session daemon, and a daemon left on an older build held the whole
  plugin back, so the Updates page went missing exactly when a restart was due.
- What the background installs is not offered (owner, 2026-11-30): PI WEB's own release then reads
  `background`, never `available`, and a pi package the background package update takes (an npm
  package of the user's scope with a newer version, while extensions are on Auto) comes marked
  `background` in the status and is left out of the pop-up. The Updates page still lists it, with its key.
- Updates page: "Restart to finish" while a restart is due, then PI WEB (the state on its first row,
  with its reason; a run's row opens on the command's last 60 lines; the mode), Extensions (new versions first, the
  rest in one row that opens, and the mode), and This machine (what has no other row, and About this
  machine with the install, the update command, the services and a manual restart).
- Settings → Machines: the state in a word; the fleet Update skips a machine that is updating.
- The page reloads itself for a new build when nothing is in the way: no turn running in any session
  of the machine, nothing typed or attached in the composer, no dialog, sheet or Settings open, a
  visible tab. Otherwise the strip waits for a tap, and a turn that ends looks again.

## Pi packages in the background

Extensions on Auto (`autoUpdatePackages` until 2026-12-01; owner, 2026-11-30) update apart from PI WEB, with its own record
(`src/server/web/updates/packagesUpdate.ts`). It is not a state of `piWebUpdateState`: the machine
state is about PI WEB's own version, and an extension update needs no restart and no reload. Its word
reaches the reader as status messages on the Updates page: what the latest run installed, for a day
while it stays installed, and each package's failure while the version it left installed still is
(a later success, a manual update or a removal retires it; a newer release does not, and another
package's run does not).

- npm packages and git checkouts of the user's scope (git since 2026-12-01; the version is the
  commit), through pi's package manager (`update(source)`). The way back is exact for both: pi
  installs the previous version, or the previous full commit as `source@<sha>` into the same
  checkout (`install`, not persisted; pi's checkout path does not depend on the ref). A checkout
  with changes of its own (`localChanges`: uncommitted or untracked files, commits not on its
  upstream) is never taken, since pi's update resets it; the reader is asked instead, and the
  Update key warns first.
- Three tries a day per `source@version`, five minutes apart; the third failure is told and the
  version waits for the next day. A failure that left another version installed puts the previous
  one back, and a way back that fails three times is told at once. A try is counted before it
  starts and always ends with a reason, so a restart or an error mid-run never spends a try in
  silence. A PI WEB update under way holds the run, which looks again five minutes later; a PI WEB
  update waits while a package update runs, whoever starts it.
- A version that installs is loaded once the way a new session loads it: pi's package manager
  resolves the package's extension files and pi's loader loads them, in a throwaway node process with
  PI WEB's own pi core and empty scratch folders, so nothing an extension starts while loading runs in
  the web process and no other extension is loaded beside it (`extensionLoadProbe.ts`). One that does
  not load, or takes longer than a minute, is put back as a failed try. A check that cannot run
  (no active profile, nothing found to load) keeps the version and is logged.

## Not this

Docker and `pi-web run` have no background update. Windows updates only while no session runs:
its services must stop for the install, so a reader's update is refused while one runs and the
background update waits (`waiting: "idle"`).
