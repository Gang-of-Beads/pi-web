# Press and drag to reorder (draft)

Owner, 2026-10-08: "pinned sessions and the projects list support press-and-drag to change places. Pinned is meant to be a fixed position, so pinned items should be reorderable, and so should list pages like machines and projects. On the phone, keep the gesture apart from bulk selection, or merge the two; look at it."

## What exists today

| List | Where its order comes from | Order the reader sees |
|---|---|---|
| Pinned sessions (global) | the machine's pin file, `pinnedSessionIds` (an array, append order) | rank, then latest activity, like every other section |
| Pinned sessions (this project) | the same file, `projectPins[projectId]` | rank, then latest activity |
| Pinned projects | the browser's local storage, per machine (`readPinnedProjectIds`) | pinned first, in the projects' own order |
| Projects | the machine's `projects.json` | present folders first (R6), then file order |
| Machines | the gateway's `machines.json` (machines plugin) | file order |

A pinned row therefore moves whenever its session works or turns unread: it is not a fixed place.

## Proposal

1. **A pinned section keeps the reader's order.** Its rows stand in the order of their pin array; state marks (working, unread, asking) still show on the row but no longer move it. The unpinned Active list keeps sorting by rank and activity.
2. **The order lives with the data it orders**, so every device sees the same order:
   - session pins: a `reorder` change on the pin store (the arrays already carry order), through `POST /session-pins` and its federated route;
   - pinned projects: move from local storage to the machine, beside the session pins (one pin file per machine), so their order follows the reader across devices like session pins do; the browser's local list is adopted once;
   - projects: an order field in `projects.json`, written by a reorder route;
   - machines: the machines plugin's store order, through its own operation.
3. **One reorder model** (`listReorder.ts`): `idle → pressing(row) → dragging(row, slot) → dropped(order) | cancelled`, a pure classifier; the list draws a drop line at `slot`, and the drop sends the whole new order (not a move), so a lost or repeated request cannot scramble it.
4. **Desktop:** press on a row and move more than 4 px to drag; a click still opens. Escape cancels.
5. **Phone (owner, 2026-10-09, ask 593df15e):** a long press enters the list's batch mode (`bulk-selection.md`); in batch mode, dragging a row moves it and tapping a row selects it for a batch action. One mode, one exit. Desktop stays as in 4: press and drag moves, a click opens.

## Phone gesture options

- **A. Merge with bulk selection.** A long press enters the list's edit mode (already designed in `bulk-selection.md`): check marks on the left for selection, and on reorderable lists a ≡ handle on the right; dragging a handle moves the row, tapping a row toggles it. One mode, one exit (✕ Done).
- **B. Separate, a handle that is always there.** Reorderable rows always show a small ≡ handle; dragging it reorders at once. A long press elsewhere on the row still enters bulk selection.
- **C. Separate, hold then move.** A long press that then moves drags the row; a long press released in place enters bulk selection. No extra chrome, but easy to confuse with a scroll or a missed hold.

## Open questions

- The phone gesture: answered (above), closest to A without a separate handle. Still to settle with a mockup before the gesture code: in batch mode a finger that lands on a row and moves at once either drags the row or scrolls the list; the plan is a short hold (about 200 ms) before a drag, so a quick swipe still scrolls.
- Whether the projects and machines lists become manual order everywhere, or only their pinned part.

## Slices (2026-10-09)

1. **Done `5c6eaead`:** batch mode on the Navigate page (selection, its own page, bulk actions).
2. **Pinned sessions keep the reader's order.** The pin file's arrays are the order; `pinOrder(scope, ids)` writes a whole order through the write tail (ids no longer pinned are dropped, ids pinned meanwhile on another device keep their place after the given ones), `POST /session-pins { order, projectId? }` and its federated route carry it. The Pinned section sorts by the pin array instead of rank and activity. `listReorder.ts` is the drag machine of D9; the desktop drags with a press past 4 px, the phone in batch mode with the press that entered it or a 200 ms hold.
3. **Done `88e9a47e`: projects and pinned projects.** `projects.json` keeps an order written by `POST /projects/order` (federated). Pinned projects moved to the machine's pin file in `c8c26b22` (`pinnedProjectIds`, adopted once per browser and machine). A drop shows its order at once and syncs after.
4. **Machines,** through the machines plugin's own route, `POST /machines/order`, not the registry face: the order lives in `machines.json` with the local machine's id among the others, so every machine moves. Machines have no batch mode, so on the phone a 500 ms hold arms the drag and its release opens nothing.

