---
"@gang-of-beads/pi-web": patch
---

Pi packages (extensions) can be updated in the background too, under their own `autoUpdatePackages` switch, apart from PI WEB's: `package.json` and the lockfile are copied first, a failed install puts them back and reinstalls, the version is tried three times and then you are told. An extension update applies from the next session, so nothing running is interrupted. On Termux a phone off Wi-Fi waits. The Updates page's mobile-data row now appears on phones only, and Settings has the second switch.
