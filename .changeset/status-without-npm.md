---
"@gang-of-beads/pi-web": patch
---

An npm that hangs no longer holds the status and Updates pages without end, or keeps PI WEB from stopping. PI WEB asks npm once instead of at every status read, and after 30 seconds without an answer says that it does not know how it was installed.
