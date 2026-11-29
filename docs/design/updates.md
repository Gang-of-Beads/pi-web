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
| `background` | a release is newer, the machine updates unattended, its switch is on | `waiting: wifi` on a phone off Wi-Fi |
| `available` | a release is newer and the reader can start it | the pop-up's only state |
| `manual` | a release is newer and the machine updates by hand | steps, no key |
| `current` | nothing else holds | |
| `unknown` | the check said nothing | `not-checked`, `check-failed`, `no-version` |

`required` on `restart-daemon` is the difference between a strip and the Updates page only. A daemon
one build behind serves the same page, so restarting it (which ends running sessions) is asked for
only when the web build says it needs the newer one.

## The run

Every update is one tracked run (`src/server/web/updates/updateRun.ts`), the reader's and the
background's alike:

- `update-run.json` is written before the command starts; the command runs wrapped so its output
  lands in `update-run.log` and its exit status in `update-run.exit`, by the shell that ran it.
- One run at a time; a second request during one is refused with the version under way.
- No exit status for 30 minutes is a timeout and a failure.
- A run is under way until its status file says it ended. A successful restart cannot end it early,
  and a non-zero status is a failure whatever the versions are: a same version can be reinstalled.
- An exit status of 0 clears the record; a failed one stays until a newer release appears or the
  background updater retries (once a version a day).

## Who says what

- Strip: `updating`, `failed`, `restart-web`, `restart-daemon`, plus a page older than its own server
  (which reads as reload). Never a state that is only news. Closable per state and version.
- Pop-up: `available` only, re-reads the status once before showing, and no longer offers a version
  the machine already answered. It starts the update through `POST /api/pi-web/update/apply`.
- Updates page: the state in a row with its reason and the command's last lines; keys per state.
- Settings → Machines: the state in a word; the fleet Update skips a machine that is updating.
- The page reloads itself for a new build when nothing is in the way: no running turn, nothing typed,
  no dialog, a visible tab. Otherwise the strip waits for a tap.

## Not this

Windows still updates by hand (its services must stop first). Docker and `pi-web run` have no
background update.
