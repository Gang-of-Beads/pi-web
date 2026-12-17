---
"@gang-of-beads/pi-web": patch
---

Vite 8.3.7 fixes a critical vulnerability in network-exposed development servers. Production PI WEB does not run Vite. The pnpm lockfile also updates semver, minimatch and Zod. For a source checkout, run `pnpm install --frozen-lockfile` and restart any development server. On Nix, upgrade the profile. Restart the web server and, once idle, the session daemon. npm and production Docker installs do not use this lockfile; pi 1.10.0 still pins older semver and minimatch versions there.
