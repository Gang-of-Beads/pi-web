---
"@gang-of-beads/pi-web": patch
---

Opening a session that was not running no longer leaves out the rows its extensions draw, such as their custom entries, until a reload: the page reads the newest messages again once the session has started.
