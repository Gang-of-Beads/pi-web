---
"@gang-of-beads/pi-web": patch
---

Machines have a third way to connect, **Auto**, now the default for new ones: your browser talks to the machine directly when it can, and the PI WEB you opened forwards the traffic when it cannot. With **Auto**, a machine opens from every address you use for your PI WEB, not only from the one it approved.

**Connection…** in a machine's menu, and on its card in **Settings → Machines**, changes how it is reached without removing it. Machines already in your list keep their connection until you change it there. A machine that has not approved the address you opened PI WEB at now reads **Not approved** and says what to do, instead of Offline and an empty page.

A machine reached through the PI WEB you opened now also shows which of its sessions a restart interrupted.
