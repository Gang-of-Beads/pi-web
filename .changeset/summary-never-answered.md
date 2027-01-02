---
"@gang-of-beads/pi-web": patch
---

A compaction summary that no provider ever answered is tried again as before, even when its timeouts add up to 15 minutes. It was mistaken for one that ran into the provider's 15-minute limit.
