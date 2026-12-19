---
"@gang-of-beads/pi-web": patch
---

A plugin page can go on working in a workspace after you leave it. `context.task()` gives the page that workspace's files, backend and terminal commands for follow-up steps, such as running the tests once a build it started has finished. They last until the plugin is turned off or the tab closes, and never move you to another page.
