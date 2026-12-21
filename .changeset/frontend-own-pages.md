---
"@gang-of-beads/pi-web": patch
---

A link that asks this machine to approve another machine's access opens in PI WEB's own frontend whichever frontend you chose, so the approval page is always there. Plugin authors: under a frontend from a plugin, `visit.send` no longer hands a command the page answers itself (`/model`, `/thinking`, `/login` and six more) to the machine, which refused it; it resolves to `pageCommand` with the command and its argument. The plugin API reference now lists everything version 1 does not hand a frontend.
