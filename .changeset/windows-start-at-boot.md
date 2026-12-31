---
"@gang-of-beads/pi-web": patch
---

Fix PI WEB staying down after a Windows PC restarts when it is installed to start at boot (`pi-web status` showed last result 0x80070003): its tasks could run before Windows had loaded the console driver they needed. Updating does not change the tasks you already have, so run `pi-web install` once afterwards from PowerShell opened as administrator, with the options you installed with, such as `--config`.
