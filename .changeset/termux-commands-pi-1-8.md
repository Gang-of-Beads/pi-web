---
"@gang-of-beads/pi-web": patch
---

Termux: the Updates page offers Restart and Update again where PI WEB's services could not find `/usr/bin/env`, which exists on Android only through termux-exec; without it the page said "This page cannot restart it here" and Auto was refused. PI WEB is now built and tested against pi 1.8.0. With PI WEB on Auto, a session daemon too old to say what is running (the first update into this behaviour) now gets a Restart to finish row and counts on the Updates badge, instead of waiting unseen; and the Restart key stays held until the daemon is back on the installed version, so a restart that is still draining a turn cannot be started twice.
