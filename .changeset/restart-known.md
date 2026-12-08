---
"@gang-of-beads/pi-web": patch
---

Updates and restarts: an open page notices an updated web server as soon as it reconnects, not at the next five-minute check. A restart started from the Updates page counts as done only once the restarted process is a new one, so the buttons no longer come back early and a request that never arrived is no longer taken for a restart; a restart that was taken and not seen back says "The restart did not finish", and the rows say "Restarting…" only after you confirm. A development install's web service is restarted by the restart route, and a PI WEB in a container no longer offers restarts that are refused.
