---
"@gang-of-beads/pi-web": patch
---

Updating PI WEB is one state per machine that every surface reads: under way, failed (with the command's last lines), waiting for a web or session-daemon restart, installed in the background, available, or by hand. The strip, the update pop-up, the Updates page and Settings can no longer contradict each other, and each update - the background update and the reader's alike - is followed to its end instead of vanishing once its command starts. The pop-up asks only while a release waits for the reader, and never for a version already on its way. A page whose build is newer no longer waits for a tap: it reloads itself when nothing is in the way (no running turn, nothing typed, no open dialog), and shows the Reload strip when something is. Restarting the session daemon is asked only when the web build needs a newer daemon. A pi package update that could not reach the machine says so instead of "Failed to fetch".
