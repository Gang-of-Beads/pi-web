---
"@gang-of-beads/pi-web": patch
---

A new session you are typing in no longer disappears when its machine's session daemon restarts before the first message. The page used to switch to "This session no longer exists" and leave a stray "New session" row; it now starts the session again in place, keeping what you typed.
