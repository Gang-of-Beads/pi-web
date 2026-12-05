---
"@gang-of-beads/pi-web": patch
---

Termux: PI WEB's terminals and the commands it runs in them start again. They ended at once with "execvp(3) failed: No such file or directory" when `SHELL` was not set for the services, because `/bin/bash` exists on Android only through termux-exec; the shell is now Termux's own bash.
