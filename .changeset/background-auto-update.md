---
"@gang-of-beads/pi-web": patch
---

A machine can update its own PI WEB in the background, without a question or a pop-up. It is off until you turn it on: tick "Update PI WEB in the background from now on" in the update pop-up, or use **Background updates** on the Updates page or **Settings → General → Updates**. An npm install updates by itself; a machine with an update command runs that command with `PI_WEB_AUTO_UPDATE=1` set. Running sessions are not interrupted: the session daemon keeps the old version until you restart it. On Termux a phone that is not on Wi-Fi waits.
