---
"@gang-of-beads/pi-web": patch
---

A Stop that arrives late no longer cuts the wrong turn. The page says where it stood in the session when Stop was pressed; if that turn (or `!` command, or compaction) has since ended, the Stop stops nothing, so a turn you started afterwards is not ended and recorded as "You stopped this turn". Every Stop is written to the session daemon's log.

A turn that was running when the session daemon restarted, crashed or lost power now says so in its transcript: "This turn was interrupted: the session daemon restarted while it was running." The row is permanent and shows on every device. Idle sessions get none.
