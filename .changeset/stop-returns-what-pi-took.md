---
"@gang-of-beads/pi-web": patch
---

Stop pressed while the agent compacts its history in the middle of a turn gives back every waiting message, including the ones the agent had already picked up for its next step. Those used to be written into the conversation with no reply: "This turn was stopped", then your queued messages, then "Interrupted before it finished". They now return to the composer with the rest, in the order you sent them, and the conversation ends on the one "This turn was stopped". `/new` during such a compaction moves them to the new session the same way.
