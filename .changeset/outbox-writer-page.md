---
"@gang-of-beads/pi-web": patch
---

With PI WEB open in more than one tab of a browser, a `!` command no longer reads "Not confirmed yet" after it ran, and a typed command such as `/session`, `/tree`, `/fork` or `/compact` answers in the tab you typed it in. Every open tab used to send each message, and whichever heard the machine first settled it, so the tab you were in often did nothing. The tab you act in now sends what you wrote there, and keeps doing so across a reload; another tab sends it after 15 seconds without an answer, for a tab that was closed or cannot reach the machine. A tab still running an older PI WEB keeps the old behaviour until it is reloaded.
