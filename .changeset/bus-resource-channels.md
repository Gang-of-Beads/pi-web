---
"@gang-of-beads/pi-web": patch
---

Extensions can now let the page load files they choose: a new `resource` bus channel answers with a file on the session's machine, which a plugin shows or offers for download through `session.bus.resourceUrl`, streamed with seeking and under PI WEB's usual preview rules, also from a remote machine. Transcript tool and message renderers now receive the session, with its bus, so a row can show what its extension published.
