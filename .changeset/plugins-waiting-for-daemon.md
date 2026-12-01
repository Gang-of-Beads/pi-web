---
"@gang-of-beads/pi-web": patch
---

A plugin whose page went missing because the session daemon still runs an older copy of its server half (after a PI WEB or pi package update) is now named: the strip at the top says which plugins wait for the session daemon and asks for its restart, and the Updates page says it in a message of its own. Once the daemon has restarted, from the strip, the Updates page or a terminal, the pages come back without reloading the tab and the strip goes away; a closed strip shows again when a plugin waits again later. The Updates page itself no longer depends on the session daemon, so a daemon left on an older build cannot hide it; the answers you gave its pop-up are kept.
