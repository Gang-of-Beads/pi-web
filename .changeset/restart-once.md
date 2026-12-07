---
"@gang-of-beads/pi-web": patch
---

Two automatic actions can no longer repeat without end. On Auto, the session daemon is restarted once for each reason (a PI WEB version, a waiting extension) and for the same reason again a day later; a daemon that comes back still waiting was restarted every five minutes while nothing ran. And a page reloads itself once for each server version, and only where the browser can remember that it did, so neither blocked tab storage nor two installations answering different versions can make it reload again and again.
