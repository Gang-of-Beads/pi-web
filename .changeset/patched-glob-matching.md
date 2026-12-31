---
"@gang-of-beads/pi-web": patch
---

Update minimatch and its matching helpers in Nix and source builds to address excessive CPU use when compiling certain glob patterns (GHSA-p9q2-3w37-w9wr). npm installs keep the version Pi pins until Pi updates it.
