---
"@gang-of-beads/pi-web": patch
---

When automatic compaction fails, the agent stops instead of continuing with the full history and trying the same summary at every step. Waiting messages return to the composer in order, including messages with attachments. A successful `/compact` or a change of model or thinking level enables threshold compaction again. Recovery from a context overflow is still available. Pressing Stop during a tool no longer starts another threshold compaction on the way out.
