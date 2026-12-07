---
"@gang-of-beads/pi-web": patch
---

Termux: commands PI WEB starts on a phone can run `#!/usr/bin/env` scripts again. The services run without the termux-exec preload a Termux shell has, so `pi-web` itself failed with "bad interpreter" from a PI WEB terminal or an agent's shell, and an update from the Updates page installed the new version and then failed at `pi-web restart`. PI WEB now gives the processes it starts the same preload Termux's login does.
