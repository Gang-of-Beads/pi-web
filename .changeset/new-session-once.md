---
"@gang-of-beads/pi-web": patch
---

One click on New session makes one session again. On a slow machine a read of the new session could answer "not found" while it was still starting; the page took that for a session a daemon restart had lost and made another, three to five per click. Making a new session again now repeats the request that created it, so a machine that still has the session answers with it; the page keeps that request on the cached new session record, so a reload or another tab repeats it too.
