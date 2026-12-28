---
"@gang-of-beads/pi-web": patch
---

Clear the top loading bar when the machine starts answering again, even between tool calls. A heartbeat can clear a connection warning without waiting for another message or a page refresh. Missing chat updates and unconfirmed sends are still checked separately.
