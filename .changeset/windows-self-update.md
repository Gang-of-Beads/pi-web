---
"@gang-of-beads/pi-web": patch
---

Windows: the Updates page updates an npm install of PI WEB, and Auto installs new releases there. Because Windows keeps the terminal module locked while PI WEB runs, the update runs only while no session is running (Auto waits until none is). It stops PI WEB, installs the new version and starts it again; if the new version does not install or start, it puts the previous one back. A session whose turn has ended but which still has background runs now counts as running wherever PI WEB names the sessions a restart would stop.
