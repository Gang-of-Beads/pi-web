---
"@gang-of-beads/pi-web": patch
---

A program that starts sessions through `POST /api/sessions` can now say what each one loads: `launch.extensions` (only these extensions; an empty list loads none of the installed ones), `launch.tools` and `launch.excludeTools`, and `launch.appendSystemPrompt`. They mean what the same `pi` flags mean. The session keeps its launch across a daemon restart, a fork and `/new`. A machine that reads `launch` lists the capability `sessions.launch`; restart the session daemon once after updating. Without `launch`, a session starts as before.
