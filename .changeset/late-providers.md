---
"@gang-of-beads/pi-web": patch
---

A model provider that a Pi extension registers after the session daemon has started now appears in sessions without a daemon restart, when its ID is new. An account added to an account-managing extension while PI WEB runs used to stay missing from every model list until the daemon restarted. Such a provider is visible to every session on the machine, and disappears again when the extension unregisters it. Providers the daemon knew at startup, Pi built-ins included, still cannot be replaced or removed while it runs: an account that existed at startup stays listed after it is removed, until the daemon restarts.
