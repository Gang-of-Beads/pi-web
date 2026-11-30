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

Each machine's session board (`SessionBoardController`) is read without making it the browsed one
(`read`), and drawn from `known`: the live board, else the one this browser remembered. A machine whose
board has not answered whole is named under the list ("Not answered yet"), so a short list is never
taken for a complete one. A session whose folder is gone cannot open and is left out of the ranked
list. A row of another machine only opens; its menu (pin, rename) stays with the machine it lives on.

## Order

- No query: live sessions only, the ones this browser opened most recently first (`pi-web.quick-open.recent`,
  newest first, fifty kept), then by last activity.
- A query: every match, live before archived, then by match (title start, a word start in the title,
  inside the title, the project, machine or folder name, the first message), then by recent opens, then
  by activity. Every word of the query must match.
- While one query stands, rows that arrive keep the rows on screen where they are and join below them,
  as VS Code appends its slower results; a new query or scope ranks everything again.

## The keyboard

- The switcher starts on the session most likely wanted: with no query, the most recently opened
  session that is not the one on screen; with a query, the first row. The cursor stays on its row while
  rows arrive, and is placed again for a new query or scope, or when its row is gone.
- Up and down move the cursor (one column in the ranked list, so down is the eye's down); Enter opens
  its row, on whichever machine it lives. A rename, a row menu or the path's options keep their keys.
- Off a touch screen the switcher hangs from the top of the window, so rows arriving grow it downwards
  and the search box stays where the reader types; on a phone it stays the bottom sheet.
