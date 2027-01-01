import { describe, expect, it } from "vitest";
import { compareRanked, sessionRank } from "./sessionOrder";

describe("session rank ordering", () => {
  it("puts active work before unread turns, and both before read sessions", () => {
    const rank = (category: "error" | "asking" | "working" | "idle", unread = false) =>
      sessionRank({ category, unread, interrupted: false });
    const ordered = [
      { rank: rank("error"), at: 0 },
      { rank: rank("asking"), at: 0 },
      { rank: rank("working"), at: 0 },
      { rank: rank("idle", true), at: 0 },
      { rank: rank("idle"), at: 0 },
    ];
    const sorted = [...ordered].reverse().sort(compareRanked).map((entry) => entry.rank);
    expect(sorted).toEqual(["error", "asking", "working", "unread", "read"]);
  });

  it("keeps rank ahead of last activity within one rank", () => {
    const ordered = [
      { rank: sessionRank({ category: "idle", unread: true, interrupted: false }), at: 1000 },
      { rank: sessionRank({ category: "working", unread: false, interrupted: false }), at: 0 },
    ];
    expect(ordered.sort(compareRanked).map((entry) => entry.rank)).toEqual(["working", "unread"]);
  });

  it("keeps a restart-interrupted session at error rank", () => {
    expect(sessionRank({ category: "idle", unread: false, interrupted: true })).toBe("error");
  });
});
