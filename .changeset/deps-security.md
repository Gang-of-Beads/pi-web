---
"@gang-of-beads/pi-web": patch
---

Security updates: ws 8.23.1 (with @fastify/websocket 11.3.8), dompurify 3.5.1 (used by the Mermaid diagram plugin) and cross-spawn 7.1.2 (development tooling), closing the open advisories for these packages. The session daemon uses ws too, so restart it (or let it restart by itself when idle) to run the new version.
