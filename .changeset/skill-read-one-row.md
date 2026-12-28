---
"@gang-of-beads/pi-web": patch
---

A skill file the agent reads is one row. "Loaded ask-user" now holds what the read returned, behind a disclosure, as the file is written. The read used to leave a second row, "read result", inside the next events group, and its text went through the Markdown renderer, so the skill's front matter was drawn as a large heading. A read that failed says "Could not load ask-user" and opens on the tool's error. The result is in that row both while the agent works and after a reload. A tool result whose call is not on the page is drawn as plain text as well.
