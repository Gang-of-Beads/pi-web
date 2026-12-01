---
"@gang-of-beads/pi-web": patch
---

Extensions on Auto now include git checkouts: a new commit is installed in the background like a new npm version, checked that it loads, and put back to the previous commit when it does not. A checkout with changes of its own (uncommitted, untracked or ignored files, or commits not pushed) is not updated in the background; the Updates page and the pop-up mark it "has local changes", and its Update… says first that the changes will be lost.
