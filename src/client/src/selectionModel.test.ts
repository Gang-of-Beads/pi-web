import { describe, expect, it } from "vitest";
import { BROWSING, selectionTransition, type SelectionEvent, type SelectionState } from "./selectionModel";

type Group = "live" | "archived";

function run(events: readonly SelectionEvent<Group>[], from: SelectionState<Group> = BROWSING): SelectionState<Group> {
  return events.reduce(selectionTransition, from);
}

function chosen(state: SelectionState<Group>): { group?: Group; ids: string[] } {
  return state.phase === "browsing" ? { ids: [] } : { group: state.group, ids: [...state.ids].sort() };
}

describe("selection groups", () => {
  it("an empty selection takes the group of the first row chosen (the desktop Select key starts with live)", () => {
    expect(chosen(run([{ type: "start", group: "live" }, { type: "tap", group: "archived", id: "a1" }]))).toEqual({ group: "archived", ids: ["a1"] });
  });

  it("once a row is chosen, a row of the other group is refused", () => {
    expect(chosen(run([{ type: "start", group: "live" }, { type: "tap", group: "live", id: "l1" }, { type: "tap", group: "archived", id: "a1" }]))).toEqual({ group: "live", ids: ["l1"] });
  });

  it("emptied again, the selection is open to either group", () => {
    expect(chosen(run([
      { type: "start", group: "live" },
      { type: "tap", group: "archived", id: "a1" },
      { type: "tap", group: "archived", id: "a1" },
      { type: "tap", group: "live", id: "l2" },
    ]))).toEqual({ group: "live", ids: ["l2"] });
  });

  it("Select all on an empty selection takes the group it names, and on a chosen one only its own", () => {
    expect(chosen(run([{ type: "start", group: "live" }, { type: "select-all", group: "archived", ids: ["a1", "a2"] }]))).toEqual({ group: "archived", ids: ["a1", "a2"] });
    expect(chosen(run([{ type: "start", group: "live" }, { type: "tap", group: "live", id: "l1" }, { type: "select-all", group: "archived", ids: ["a1"] }]))).toEqual({ group: "live", ids: ["l1"] });
  });

  it("a hold while browsing starts in the held row's group, and an action needs a chosen row", () => {
    expect(chosen(run([{ type: "hold", group: "archived", id: "a1" }]))).toEqual({ group: "archived", ids: ["a1"] });
    expect(run([{ type: "start", group: "live" }, { type: "choose", action: "archive" }]).phase).toBe("selecting");
  });
});
