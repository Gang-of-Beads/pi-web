---
"@gang-of-beads/pi-web": patch
---

A plugin can now bring a frontend: its own drawing of the whole page in place of PI WEB's. Choose one under Frontend in Settings → PI WEB Plugins; the choice is kept in this browser, and closing Settings after a choice reloads the page. PI WEB keeps the machines connected and delivers what you write under any frontend, and other plugins' pages, transcript rows, actions and dialogs and the questions of a session's extensions can be shown by it. If the chosen frontend is missing, fails while starting or has not started within 20 seconds, PI WEB's own frontend takes that load and says why, and `?frontend=default` in the address always loads PI WEB's own; so does turning the frontend's plugin off from another browser. Plugin authors: see Frontends in the plugin API reference.
