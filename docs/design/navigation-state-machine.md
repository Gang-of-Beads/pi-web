# The navigation state machine

Every surface the reader can be on, every control that moves between them, and
the rule each transition obeys. Written because four navigation surfaces grew
independently and the owner could reach a page with no way back: "jumping around between all the machine
and project pages, I don't know how to get back".

The machine has two layers that must not be confused:

- **Place** — where the reader is: a main view (Chat, Navigate, or a tool) with
  a scope (machine › project › folder › session). Places are addressable: the
  URL restores them.
- **Layer** — what is over the place: one modal at a time (a dialog, a sheet, a
  picker). A layer never changes the place unless the reader picks something in
  it, and closing a layer always returns to the place underneath.

The closure rule this document enforces: **from every state, the reader can
reach every other state without using the browser's back button, and every
layer has a dismissal that returns to the place it opened over.**

## Places

```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> Navigate: no session restored
    Boot --> Chat: session restored from the URL

    Navigate --> Chat: open a session
    Navigate --> Navigate: choose machine / project (path narrows)
    Navigate --> Navigate: tap a level on the path (path widens)
    Navigate --> Chat: + New session

    Chat --> Navigate: grid key ⊞, or the session title on a phone (over the session) / panel (desktop)
    Chat --> Tool: Go to ≡ picks a tool
    Tool --> Chat: Go to ≡ closes the page (phone, medium) / the column's ✕ folds it (wide; Go to reopens it on that page)
    Tool --> GoTo: Back ‹ returns to the Go to list
    Tool --> Tool: Go to ≡ picks another tool
    Tool --> Navigate: grid key ⊞ (wide; where Back covers it, the Go to menu's grid key)
    Navigate --> Tool: open a session, the tool it was on returns
```

Rules that make the place layer closed:

1. On a phone the session title opens standard Navigate, as the grid entry does: the navigation layer
   over the chat, or the navigation main view when no chat is open; holding it renames the session. In
   the wide layout a click on the title renames the session (owner, 2026-12-14), and the grid key opens
   the resident panel. A session that cannot be renamed (archived, or still being created) keeps the
   title opening Navigate.
   Navigate is reachable from every place through the grid key in
   the window's top-left corner on every layout (owner, 2026-10-16), which on
   desktop opens and folds the navigation panel. Go to holds the top-right
   corner: it opens the Go to list, and closes the list or the page it shows.
   Over a page opened from Go to, Back holds the top-left of the place pages
   show in and returns to the list; where pages replace the chat it covers the
   grid key, and the Go to menu carries the grid key instead (owner,
   2026-10-16). Each key stands in whichever bar is at its corner
   (`cornerKeys.ts`); a page holding the whole canvas carries them all.
2. Navigate never dead-ends: narrowing and widening are the same control (the
   path), so the reader can always get back to "All projects".
3. Chat is reachable from Navigate by opening a session, and from a tool by the
   way back; on the wide layout it stays beside the page column. Go to lists the
   pages only (owner, 2026-10-14): the grid key reaches Navigate and the way back
   reaches Chat, so a tool is never the only way back to anything.
4. A place change writes the URL, so a reload lands on the same place.

## Layers

```mermaid
stateDiagram-v2
    state "Place (Chat / Navigate / Tool)" as Place
    Place --> NavigateOverlay: title or grid key over a phone chat
    NavigateOverlay --> Place: Back / back gesture / Escape
    Place --> GoTo: ≡
    GoTo --> Place: pick a destination / close / back gesture
    Place --> Settings: Settings
    Settings --> Place: close / back gesture
    Place --> CommandPicker: / in the composer
    CommandPicker --> Place: pick / Escape
    Place --> ModelDialog: model chip
    ModelDialog --> Place: pick / close
    Place --> ThinkingDialog: thinking chip
    ThinkingDialog --> Place: pick / close
    Place --> ThemeDialog: /theme
    ThemeDialog --> Place: pick / close
    Place --> SessionTree: session row menu → Browse
    SessionTree --> Place: close
    Place --> ActionPalette: action palette
    ActionPalette --> Place: run / close
    Place --> PluginDialog: a plugin asks for one
    PluginDialog --> Place: submit / cancel
    Place --> ExtensionDialog: the agent asks
    ExtensionDialog --> Place: answer / cancel
```

Rules that make the layer stack closed:

1. At most one layer is open. Opening a second closes the first; the shell's
   modal-layer registry owns that and is what the back gesture reads.
2. Every layer has three dismissals: its own close control, the platform back
   gesture, and Escape on a keyboard.
3. A layer that changes the place (Go to, Navigate's session rows, the tree)
   closes itself as part of the change, so the reader is never left with a
   layer over a place it does not belong to.
4. A layer never opens another place behind itself.
5. A session opened from the Navigate layer, picked or started new, gets a history entry above the
   layer's own (owner, 2026-11-26: "whatever the previous page was, go back to that"). Back from
   that session shows the list again over the page it was opened over, and Back once more closes the
   list; Forward walks the same entries the other way. A scope change made in the list (a machine, a
   project, widening) writes the layer's entry as before, so Back then returns to the list at that
   scope as the main view. Every other layer's entry is taken by the next place change, as before.
6. A place being restored is not an empty place. From the moment a restore starts for a URL that
   names a session until it ends, the phone shows the chat area saying "Opening session…", or the
   named target's own words once the listing has answered, and not the Navigate list. Boot still
   shows the list during its first reads, before the restore starts. A restored URL that names no
   project and no session clears the session that was selected.

## Scope, which is not a place

Machine and project are scope, not navigation: they narrow what a place
shows. The single mistake this whole rework corrects is treating them as pages.
Scope changes only ever happen inside Navigate, and they never leave it.

```mermaid
stateDiagram-v2
    [*] --> AllProjects
    AllProjects --> Project: choose a project
    Project --> AllProjects: tap "All projects" on the path
    AllProjects --> Machine: choose a machine (only when more than one)
    Machine --> AllProjects: the machine's projects load
    Project --> Session: open a session (leaves for Chat)
```

## Review: where the machine is not yet closed

| Gap | Where | Status |
| --- | --- | --- |
| The keyboard session search remains distinct from standard navigation | `PiWebApp.quickSwitcherOpen` | Intentional search shortcut/action; the session title no longer opens either this search or the retired context sheet. Like every app shortcut it waits while a dialog is open, the phone's Navigate overlay included |
| A session opened from a remote machine's pins changes machine and place at once | `navigateModel` pinned rows | Allowed by design, but the machine level must show the move, otherwise the path lies about where the session came from |
| The tool places are addressable but Go to is the only way between them | `AppGoToSheet` | Acceptable: the Go to key holds the window's top-right corner in every layout and closes any page, and Back returns from a page to the list, so no tool is a dead end |
| Boot with an unreachable machine | route restore | Must land on Navigate with the machine level showing the failure, never on an empty Chat |

## Retired workspace-management sheet

The built-in context sheet has no default entry. Its workspace selection/management UI, `workspaceLabels` display, per-worktree Trusted toggle, details and actions are retired rather than moved into another Navigate layer, so the path narrows machine → project: a folder other than a project's own is reached through its sessions, keyboard session search, or by adding it as a project. Physical directories, Git worktree links, session files and saved trust decisions are not deleted. Generic provider/page APIs and existing session-location and folder-rename safety remain; plugins can supply their own workspace-management page.

The standard navigation overlay uses `ModalSurface` for dialog semantics, focus containment/restoration and Escape. A sessionless phone navigation view and the desktop resident panel remain non-modal. Desktop title activation opens the rename dialog; the grid key, not the title, expands the panel.

## What a change to navigation must prove

1. Name the state it adds or removes in this document.
2. Show the transition into it and the transition out of it, both reachable
   with one control from the place the reader was on.
3. Keep at most one layer open, and keep the back gesture bound to it.
4. Check in a real browser that the reader can walk in and back out again,
   and fail the check loudly if either direction disappears.
