---
"@gang-of-beads/pi-web": patch
---

Updates on Auto now finish by themselves: after a background update leaves the session daemon on the old version, or an extension update leaves a plugin waiting only for it, PI WEB restarts the session daemon itself once nothing would be cut off: no session running (no turn, no background run, none opening) and no PI WEB terminal open, since a restart closes the terminals. It checks every five minutes and again right before the restart; until then the Updates page asks for the restart as before. On Windows, where an update stops PI WEB, an update now also waits until no terminal is open. A session still opening (for example waiting on a question its extension asks at start) now counts as running wherever PI WEB names the sessions a restart would stop.
