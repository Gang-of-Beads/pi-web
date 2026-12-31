---
"@gang-of-beads/pi-web": patch
---

Stop retrying a compaction summary that OpenAI ended at its 15-minute limit for one response. Each retry sent the whole history again and ended at the same mark, so the failure took an hour and four requests to show. The conversation now says so after the first one.
