import { describe, expect, it } from "vitest";
import type { SessionInfo } from "./api";
import {
  heldQuickOpenOrder,
  movedQuickOpenKey,
  noteRecentOpen,
  quickOpenMatch,
  quickOpenPreselect,
  quickOpenRowKey,
  rankQuickOpen,
  readQuickOpenScope,
  readRecentOpens,
  writeQuickOpenScope,
  type QuickOpenRow,
} from "./quickOpen";

function session(id: string, patch: Partial<SessionInfo> = {}): SessionInfo {
  return { id, path: `/sessions/${id}.jsonl`, cwd: "/work/app", created: "2026-11-01T00:00:00.000Z", modified: "2026-11-01T00:00:00.000Z", messageCount: 2, firstMessage: "", ...patch };
}

function row(machineId: string, id: string, patch: Partial<SessionInfo> = {}, place: Partial<Pick<QuickOpenRow, "machineName" | "project">> = {}): QuickOpenRow {
  return { machineId, machineName: place.machineName ?? machineId, session: session(id, patch), ...(place.project === undefined ? {} : { project: place.project }) };
}

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
}

const keys = (rows: readonly QuickOpenRow[]) => rows.map(quickOpenRowKey);

describe("quick open match", () => {
  const deploy = row("a", "s1", { name: "Deploy MCP server with bearer auth", firstMessage: "please deploy the mcp gateway" }, { project: "playground", machineName: "hxd-mbp-work" });

  it.each([
    ["the title's start", "deploy", 0],
    ["a word start in the title", "bearer", 1],
    ["inside the title", "erver", 2],
    ["the project", "playgr", 3],
    ["the machine", "mbp", 3],
    ["the first message only", "gateway", 4],
    ["every token, added up", "deploy bearer", 1],
  ] as const)("matches %s", (_name, query, tier) => {
    expect(quickOpenMatch(deploy, query)).toBe(tier);
  });

  it("does not match when one token is nowhere", () => {
    expect(quickOpenMatch(deploy, "deploy kubernetes")).toBeUndefined();
  });
});

describe("quick open ranking", () => {
  it("with no query lists live sessions, the recently opened first, then by activity", () => {
    const rows = [
      row("a", "old", { modified: "2026-11-01T00:00:00.000Z" }),
      row("b", "new", { modified: "2026-11-20T00:00:00.000Z" }),
      row("a", "opened", { modified: "2026-10-01T00:00:00.000Z" }),
      row("a", "gone", { archived: true, modified: "2026-11-25T00:00:00.000Z" }),
      row("b", "missing", { cwdMissing: true }),
    ];
    expect(keys(rankQuickOpen(rows, "", [{ machineId: "a", sessionId: "opened", at: 1 }]))).toEqual(["a:opened", "b:new", "a:old"]);
  });

  it("with a query ranks by match, then live before archived, then recent opens, then activity", () => {
    const rows = [
      row("a", "word", { name: "Fix the deploy script", modified: "2026-11-29T00:00:00.000Z" }),
      row("b", "start", { name: "Deploy staging", modified: "2026-11-01T00:00:00.000Z" }),
      row("b", "archived-start", { name: "Deploy prod", archived: true }),
      row("a", "start-opened", { name: "Deploy docs", modified: "2026-10-01T00:00:00.000Z" }),
      row("a", "nothing", { name: "Lunch" }),
    ];
    expect(keys(rankQuickOpen(rows, "deploy", [{ machineId: "a", sessionId: "start-opened", at: 1 }]))).toEqual(["a:start-opened", "b:start", "b:archived-start", "a:word"]);
  });

  it("lists a session whose folder is gone for a query only, with the archived ones", () => {
    const rows = [row("a", "gone", { name: "Deploy old", cwdMissing: true }), row("a", "live", { name: "Deploy new" })];
    expect(keys(rankQuickOpen(rows, "", []))).toEqual(["a:live"]);
    expect(keys(rankQuickOpen(rows, "deploy", []))).toEqual(["a:live", "a:gone"]);
  });

  it("tells the same session on two machines apart", () => {
    expect(keys(rankQuickOpen([row("a", "same", { name: "Same" }), row("b", "same", { name: "Same" })], "same", []))).toEqual(["a:same", "b:same"]);
  });
});

describe("where the keyboard starts", () => {
  const listed = ["a:current", "a:one", "b:two", "b:three"];

  it("with no query, on the session opened before the one on screen", () => {
    const recent = [{ machineId: "a", sessionId: "current", at: 3 }, { machineId: "b", sessionId: "three", at: 2 }, { machineId: "a", sessionId: "one", at: 1 }];
    expect(quickOpenPreselect(listed, "", recent, "a:current")).toBe("b:three");
  });

  it("with no query and nothing opened before, on the first row that is not on screen", () => {
    expect(quickOpenPreselect(listed, "", [], "a:current")).toBe("a:one");
  });

  it("with a query, on the best match, even the session on screen", () => {
    expect(quickOpenPreselect(listed, "cur", [{ machineId: "b", sessionId: "two", at: 1 }], "a:current")).toBe("a:current");
  });

  it("on nothing when nothing is listed", () => {
    expect(quickOpenPreselect([], "", [], undefined)).toBeUndefined();
  });

  it("moves inside the list, from the end when it was nowhere", () => {
    expect([
      movedQuickOpenKey(listed, "a:one", 1),
      movedQuickOpenKey(listed, "b:three", 1),
      movedQuickOpenKey(listed, "a:current", -1),
      movedQuickOpenKey(listed, undefined, -1),
      movedQuickOpenKey([], undefined, 1),
    ]).toEqual(["b:two", "b:three", "a:current", "b:three", undefined]);
  });
});

describe("rows that arrive while a query stands", () => {
  it("keep the rows on screen in place and add the new ones after them", () => {
    expect(heldQuickOpenOrder(["x", "y", "z"], ["new", "z", "x", "y"])).toEqual(["x", "y", "z", "new"]);
  });

  it("drop a row that is gone and rank everything afresh for a new query", () => {
    expect(heldQuickOpenOrder(["x", "y"], ["y", "w"])).toEqual(["y", "w"]);
    expect(heldQuickOpenOrder(undefined, ["w", "y"])).toEqual(["w", "y"]);
  });
});

describe("what this browser remembers", () => {
  it("keeps recent opens newest first, once each, and survives junk", () => {
    const storage = memoryStorage();
    noteRecentOpen("a", "one", 1, storage);
    noteRecentOpen("b", "two", 2, storage);
    noteRecentOpen("a", "one", 3, storage);
    expect(readRecentOpens(storage).map((entry) => `${entry.machineId}:${entry.sessionId}`)).toEqual(["a:one", "b:two"]);
    storage.setItem("pi-web.quick-open.recent", "{oops");
    expect(readRecentOpens(storage)).toEqual([]);
    storage.setItem("pi-web.quick-open.recent", JSON.stringify([{ machineId: "a" }, { machineId: "a", sessionId: "s", at: 1 }]));
    expect(readRecentOpens(storage)).toEqual([{ machineId: "a", sessionId: "s", at: 1 }]);
  });

  it("searches every machine until the reader narrows it, and remembers the choice", () => {
    const storage = memoryStorage();
    expect(readQuickOpenScope(storage)).toBe("all");
    writeQuickOpenScope("machine", storage);
    expect(readQuickOpenScope(storage)).toBe("machine");
    writeQuickOpenScope("all", storage);
    expect(readQuickOpenScope(storage)).toBe("all");
  });
});
