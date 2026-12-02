---
"@gang-of-beads/pi-web": patch
---

On the Updates page, Update and Try again now say "Starting…" until the machine reports the update, and an update that is running or did not install opens to show the update command's last lines (up to 60), so the reason for a failure can be read in full. A failure no longer stays on the page after its version was installed another way and PI WEB restarted on it, and a page read before that can no longer start a needless reinstall. An update started from the pop-up now shows at once too.
