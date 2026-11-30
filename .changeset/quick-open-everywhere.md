---
"@gang-of-beads/pi-web": patch
---

Open session (Cmd/Ctrl+P) now searches every machine, like VS Code's quick open: an **All machines** key narrows it to the selected machine and is remembered; rows come at once from what the browser knows and are refreshed from each machine without moving the rows on screen; with nothing typed the keyboard starts on the session you opened before, so Cmd+P, Enter goes back to it; with a query the best match comes first (title start, a word start, the title, the project or machine, the first message, then how recently you opened it). Up and down move, Enter opens, also on another machine.
