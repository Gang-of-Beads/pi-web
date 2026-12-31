/**
 * What the row menu offers, per kind of row.
 *
 * Every list row is one thing on the left and one control on the right: the
 * name, and the menu that acts on it. What "acting on it" means depends on the
 * kind, and naming those sets in one place keeps the page a dumb executor -
 * a row cannot grow an action the product never agreed to.
 */

export type NavigateRowKind = "session" | "project" | "machine";

export type NavigateRowActionId = "open" | "pin" | "unpin" | "pin-project" | "unpin-project" | "rename" | "archive" | "restore" | "delete-archived" | "continue-elsewhere" | "mark-read" | "copy-path" | "close-project" | "machine-connection" | "remove-machine";

export interface NavigateRowAction {
  id: NavigateRowActionId;
  label: string;
  /** Why the action cannot be taken here; the entry shows disabled with it. */
  unavailable?: string;
}

export interface NavigateRowFacts {
  pinned?: boolean;
  /** A session's pin in the project the list stands in (B49); undefined where none can be set. */
  projectPinned?: boolean | undefined;
  renamable?: boolean;
  /** Why the row cannot be renamed on its machine, when a rename would otherwise be offered. */
  renameUnavailable?: string;
  /** The host can change this session's archive state: persisted, and on the machine it acts on. */
  archivable?: boolean;
  archived?: boolean;
  /** The session's row is a folder-gone one (`sessionRowKind`): it cannot open, and is listed in Archived without being archived. */
  folderMissing?: boolean;
  closable?: boolean;
  /** A machine this PI WEB can drop from its list: any but its own. */
  removable?: boolean;
  /** The host has the dialog that changes how this machine is reached. */
  connectable?: boolean;
  hasPath?: boolean;
  /** The session finished something the reader has not looked at. */
  unread?: boolean;
}

const OPEN: Record<NavigateRowKind, string> = {
  session: "Open",
  project: "Open",
  machine: "Switch to this machine",
};

/** The selectable groups of the Navigate page; a selection stays inside one (state diagram D9). */
export type NavigateBulkGroup = "live" | "archived" | "projects";

/** The bulk actions each group offers; the host's executors are keyed by these, so a missing one is a type error. */
export interface NavigateBulkActionIds {
  readonly live: "archive" | "pin" | "unpin" | "mark-read";
  readonly archived: "restore" | "delete-archived";
  readonly projects: "pin" | "unpin" | "close-project";
}

export type NavigateBulkActionId = NavigateBulkActionIds[NavigateBulkGroup];

export interface NavigateBulkAction {
  readonly id: NavigateBulkActionId;
  readonly label: string;
  /** The selected rows this action fits; it acts on these and no others. */
  readonly ids: readonly string[];
}

interface BulkRule<Id extends NavigateBulkActionId> {
  readonly id: Id;
  readonly label: string;
  readonly fits: (facts: NavigateRowFacts) => boolean;
}

/**
 * What a selection can do, per group (docs/design/bulk-selection.md; owner, 2026-10-09: the keys are verbs).
 * An action is offered when it fits at least one selected row and acts only on those, so a
 * mixed selection offers both Pin and Unpin instead of neither.
 */
const BULK_RULES: { readonly [Group in NavigateBulkGroup]: readonly BulkRule<NavigateBulkActionIds[Group]>[] } = {
  live: [
    { id: "archive", label: "Archive", fits: (facts) => facts.archivable === true },
    { id: "pin", label: "Pin", fits: (facts) => facts.pinned !== true },
    { id: "unpin", label: "Unpin", fits: (facts) => facts.pinned === true },
    { id: "mark-read", label: "Mark as read", fits: (facts) => facts.unread === true },
  ],
  archived: [
    { id: "restore", label: "Restore", fits: (facts) => facts.archivable === true },
    { id: "delete-archived", label: "Delete permanently", fits: (facts) => facts.archivable === true },
  ],
  projects: [
    { id: "pin", label: "Pin", fits: (facts) => facts.pinned !== true },
    { id: "unpin", label: "Unpin", fits: (facts) => facts.pinned === true },
    { id: "close-project", label: "Close project", fits: (facts) => facts.closable === true },
  ],
};

export function navigateBulkActions(group: NavigateBulkGroup, rows: readonly { readonly id: string; readonly facts: NavigateRowFacts }[]): NavigateBulkAction[] {
  const rules: readonly BulkRule<NavigateBulkActionId>[] = BULK_RULES[group];
  return rules.flatMap((rule) => {
    const ids = rows.filter((row) => rule.fits(row.facts)).map((row) => row.id);
    return ids.length === 0 ? [] : [{ id: rule.id, label: rule.label, ids }];
  });
}

/** The host's entries that end a row's menu, below any plugin's (r145): those that remove, close, archive or delete the row. */
const DESTRUCTIVE_ROW_ACTION: Readonly<Record<NavigateRowActionId, boolean>> = {
  open: false,
  pin: false,
  unpin: false,
  "pin-project": false,
  "unpin-project": false,
  rename: false,
  archive: true,
  restore: false,
  "delete-archived": true,
  "continue-elsewhere": false,
  "mark-read": false,
  "copy-path": false,
  "close-project": true,
  "machine-connection": false,
  "remove-machine": true,
};

/**
 * A session whose folder is gone cannot open: it can continue in a folder that exists, as a copy
 * that leaves it where it is (owner, 2026-11-14), its pins stay the reader's to change, and it can
 * still be marked read and archived, as it could while it was listed live; a row in Archived is in
 * no bulk selection, so these are its own entries (review of the folder-gone lists, round 2, P2).
 * Rename is not offered: a rename goes through the session's runtime, which needs its folder.
 */
function folderMissingSessionActions(facts: NavigateRowFacts): NavigateRowAction[] {
  const actions: NavigateRowAction[] = [{ id: "continue-elsewhere", label: "Continue in another folder…" }];
  actions.push(facts.pinned === true ? { id: "unpin", label: "Unpin globally" } : { id: "pin", label: "Pin globally" });
  if (facts.projectPinned !== undefined) actions.push(facts.projectPinned ? { id: "unpin-project", label: "Unpin in this project" } : { id: "pin-project", label: "Pin in this project" });
  if (facts.unread === true) actions.push({ id: "mark-read", label: "Mark as read" });
  if (facts.archivable === true) actions.push({ id: "archive", label: "Archive" });
  return actions;
}

/** A row's host entries split where plugin entries go: after the host's own, before its destructive ones. */
export function rowMenuParts(actions: readonly NavigateRowAction[]): { readonly leading: NavigateRowAction[]; readonly destructive: NavigateRowAction[] } {
  return {
    leading: actions.filter((action) => !DESTRUCTIVE_ROW_ACTION[action.id]),
    destructive: actions.filter((action) => DESTRUCTIVE_ROW_ACTION[action.id]),
  };
}

export function navigateRowActions(kind: NavigateRowKind, facts: NavigateRowFacts = {}): NavigateRowAction[] {
  if (kind === "session" && facts.folderMissing === true) return folderMissingSessionActions(facts);
  const actions: NavigateRowAction[] = [{ id: "open", label: OPEN[kind] }];
  if (kind === "session" && facts.archived === true) {
    if (facts.archivable === true) actions.push({ id: "restore", label: "Restore" }, { id: "delete-archived", label: "Delete permanently" });
    return actions;
  }
  if (kind === "session") {
    actions.push(facts.pinned === true ? { id: "unpin", label: "Unpin globally" } : { id: "pin", label: "Pin globally" });
    if (facts.projectPinned !== undefined) actions.push(facts.projectPinned ? { id: "unpin-project", label: "Unpin in this project" } : { id: "pin-project", label: "Pin in this project" });
    if (facts.renamable === true) actions.push({ id: "rename", label: "Rename" });
    if (facts.archivable === true) actions.push({ id: "archive", label: "Archive" });
  }
  if (kind === "machine") {
    if (facts.renamable === true) actions.push({ id: "rename", label: "Rename" });
    if (facts.connectable === true) actions.push({ id: "machine-connection", label: "Connection…" });
    if (facts.removable === true) actions.push({ id: "remove-machine", label: "Remove" });
  }
  if (kind === "project") {
    actions.push(facts.pinned === true ? { id: "unpin", label: "Unpin" } : { id: "pin", label: "Pin to top" });
    if (facts.hasPath === true) actions.push({ id: "copy-path", label: "Copy path" });
    if (facts.renamable === true) actions.push({ id: "rename", label: "Rename", ...(facts.renameUnavailable === undefined ? {} : { unavailable: facts.renameUnavailable }) });
    if (facts.closable === true) actions.push({ id: "close-project", label: "Close project" });
  }
  return actions;
}
