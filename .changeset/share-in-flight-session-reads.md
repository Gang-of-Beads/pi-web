---
"@gang-of-beads/pi-web": patch
---

Fix a session daemon crash when opening a long conversation with many images. Images and history pages that load at the same time now share one read of the session file.
