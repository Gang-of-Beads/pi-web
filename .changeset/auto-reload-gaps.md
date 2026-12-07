---
"@gang-of-beads/pi-web": patch
---

A page left open now notices a server update by itself and reloads when nothing is in the way. It used to ask for the server's version only when it loaded and when its tab came back, so a page that stayed on screen through a background update kept the old build, and a reload held back by open Settings was not tried again when Settings closed. The page now asks again every five minutes while visible and retries the reload when Settings closes.
