---
"@gang-of-beads/pi-web": patch
---

Speed up session creation by reusing unchanged Pi packages across sessions and restarts. With 22 packages installed, opening a session after closing the others took about 0.3 seconds instead of 12 seconds in one local test. The first session on a new installation can still take a few seconds while Pi compiles the extensions.

Keep other extensions working after `/reload` when one package is too large to copy. PI WEB reports packages loaded in place, which may need a daemon restart to pick up changes.
