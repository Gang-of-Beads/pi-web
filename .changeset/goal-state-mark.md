---
"@gang-of-beads/pi-web": patch
---

A session with an open goal shows it as a small ring where the tile's state mark goes, instead of a line of text under every tile: amber when a goal waits for you (review, clarification), grey when it is paused or ready to run, and the working colour when a goal says it is running while the session is idle. The goal's state and progress are the ring's tooltip, and on the Goals page. Tiles are one line shorter again and nothing clips on a phone. Plugins can do the same through `state` on a `listLabels` contribution.
