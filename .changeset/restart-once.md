---
"@gang-of-beads/pi-web": patch
---

Two automatic actions can no longer repeat without end. On Auto, the session daemon is restarted once for a pending update or a waiting extension; a daemon that comes back still waiting is left for the Updates page's Restart, where it was restarted again every five minutes while nothing ran. And a page reloads itself for a new build only where the browser can remember that it did, so a page that comes back still old does not reload again and again where tab storage is blocked.
