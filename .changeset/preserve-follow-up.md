---
"@gang-of-beads/pi-web": patch
---

Keep an extension’s queued follow-up when automatic compaction fails before the agent can read it. Recovered text stays a message even if it starts with a command name. If an image payload is missing or empty, PI WEB reports the affected message and recovers the others.
