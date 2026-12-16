---
"@gang-of-beads/pi-web": patch
---

The Update button runs the update with the Node.js that runs PI WEB. It used to find node and npm again in a bash login shell, which on macOS puts `/usr/local/bin` first and elsewhere can miss a version manager set up in another shell, so an older Node.js could install the release and then fail to restart it. An update to a release that needs a newer Node.js than the one running PI WEB is no longer started: the Updates page says which Node.js it needs, the installed version keeps running, and the background update waits for a newer release or the next day.
