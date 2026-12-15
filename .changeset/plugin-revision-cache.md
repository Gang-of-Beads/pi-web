---
"@gang-of-beads/pi-web": patch
---

Pages load faster on a busy machine: PI WEB no longer reads and hashes every file of every plugin package on each plugin list request. It checks the files' sizes and times and hashes a package again only when it changed, so an update is still noticed as before.
