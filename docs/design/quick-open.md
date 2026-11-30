# Quick open across machines

Owner, 2026-11-30: Cmd/Ctrl+P as VS Code's Ctrl+P, across machines. Decisions: a scope key,
remembered, every machine by default; rows from what the browser knows first, then from each
machine; the row the keyboard is on never moves under it; with nothing typed, the session opened
before the one on screen; with a query, match quality first, then how recently the reader opened it.

## Scope

The **All machines** key in the switcher's header (`quickOpen.ts`, `pi-web.quick-open.scope` in this
browser's storage). On: one ranked list of every machine's sessions, each row saying its machine; the
project and folder path is hidden, since project ids are per machine. Off: the switcher as it was, the
selected machine's sections and path, with the keyboard additions below.

## Rows

Each machine's session board (`SessionBoardController`) and project list are read without making the
machine the browsed one (`read`), drawn from `known` (the live board, else the one this browser
remembered) and, while the sheet stays open on every machine, kept being read by a board `watch` until
each answers (a machine that wakes up fills in without the sheet being opened again). The machine on
screen adds what its own lists show and its sessions being created, as its own scope does; another
machine's pinned rows are the ones it still pins. Every row is made one way (`quickOpenRow`) and says
one subtitle (`sessionSubtitle`), the machine first.

A machine whose board has not answered whole is named under the list ("Not answered yet"), and an empty
list says "so far" rather than a plain no: a short list is never taken for a complete one. A row of
another machine only opens; its menu (pin, rename) stays with the machine it lives on. A session whose
folder is gone opens its menu (continue in another folder) on the machine on screen, so it is listed
there for a query, with the archived ones; on another machine it opens nowhere and is left out.

## Order

- No query: live sessions only, the ones this browser opened most recently first (`pi-web.quick-open.recent`,
  newest first, fifty kept), then by last activity.
- A query: every match, by match first (title start, a word start in the title, inside the title, the
  project, machine or folder name, the first message), then live before archived, then by recent opens,
  then by activity. Every word of the query must match. Archived sessions are reached by typing.
- While one query stands, the empty one too, rows that arrive keep the rows on screen where they are and
  join below them, as VS Code appends its slower results; a new query or scope ranks everything again.

## The keyboard

- The switcher starts on the session most likely wanted: with no query, the most recently opened
  session that is not the one on screen; with a query, the first row. With no query, until the reader
  moves it, the cursor goes on looking for that session as later machines answer (the rows stay put,
  only the cursor moves). Once moved, or with a query, it stays on its row while rows arrive, and is
  placed again for a new query or scope, or when its row is gone.
- The search field names the cursor's row as its active one (`aria-activedescendant`), so a screen
  reader announces what Enter opens. The All machines key keeps the focus in the search field.
- Up and down move the cursor (one column in the ranked list, so down is the eye's down); Enter opens
  its row, on whichever machine it lives. A rename, a row menu or the path's options keep their keys.
- Off a touch screen the switcher hangs from the top of the window, so rows arriving grow it downwards
  and the search box stays where the reader types; on a phone it stays the bottom sheet.
