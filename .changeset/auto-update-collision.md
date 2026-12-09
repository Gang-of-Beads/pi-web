---
"@gang-of-beads/pi-web": patch
---

PI WEB on Auto now installs new releases by itself on machines whose extensions are on Auto too. The extension updater runs on the same hourly beat, so the PI WEB update found it under way every hour and waited for the next one, without end; it now tries again every five minutes until the extension update is over. A machine already on an affected version gets this release by itself after its web server restarts once: its first check, two minutes after it starts, comes before the extension updater's. On 2.202612.4 use **Restart the web server** on the Updates page, which keeps sessions running; on older versions restart the `pi-web` service, or run `pi-web restart`, which restarts the session daemon too.
