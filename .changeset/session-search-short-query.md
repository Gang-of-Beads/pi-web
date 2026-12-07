---
"@gang-of-beads/pi-web": patch
---

Searching the session list with a short word filters it again. Every session's file lies under the same agent directory, and the search read the whole path, so "pi" matched each session through `~/.pi/agent`; two or three letters were also found scattered through almost any first message. A session is now matched by its name, its first message, its id or its file's name, and only a query of four letters or more may be an abbreviation.
