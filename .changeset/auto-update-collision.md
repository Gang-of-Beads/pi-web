---
"@gang-of-beads/pi-web": patch
---

PI WEB on Auto now installs new releases by itself on machines whose extensions are on Auto too. The extension updater runs on the same hourly beat, so the PI WEB update found it under way every hour and waited for the next one, without end; it now tries again five minutes later. Machines on 2.202612.4 or earlier with both on Auto need this update installed once by hand (**Update now** on the Updates page).
