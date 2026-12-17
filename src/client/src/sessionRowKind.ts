/**
 * What a session's row is: one the reader works in, one they archived, or one whose folder is gone,
 * shown in Archived with nothing moved (owner, 2026-11-14). Only the display follows the folder: the
 * archive, the pins and the file stay as they are, so a folder that comes back (a drive mounted again)
 * puts the session back where it was on the next listing. Navigate's and session search's lists,
 * row look, taps in every tap mode and menus, the list items plugins see, and whether a session can
 * open (`isOpenableSession`, the session target) read this one answer; deciding it in five places let
 * two of them disagree (review of the folder-gone lists, P2), and the open path deciding on the folder
 * alone refused an archived row the lists had opened (round 3, P2).
 *
 * `project-gone` is a session no listed project holds. It is shown in Archived too (owner,
 * 2026-11-23), but its folder exists, so it opens like any other: calling it folder-gone left a
 * healthy session with no way to open it (review, 2026-11-24).
 */
export type SessionRowKind = "live" | "archived" | "folder-gone" | "project-gone";

export function sessionRowKind(session: { readonly archived?: boolean; readonly cwdMissing?: boolean; readonly projectMissing?: boolean }): SessionRowKind {
  if (session.archived === true) return "archived";
  if (session.cwdMissing === true) return "folder-gone";
  return session.projectMissing === true ? "project-gone" : "live";
}
