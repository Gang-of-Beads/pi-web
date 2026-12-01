import { describe, expect, it } from "vitest";
import { isUpdateMode, updateModesOf } from "./updateModes.js";

describe("a machine's update modes", () => {
  it("default to Ask for both subjects", () => {
    expect(updateModesOf({}, false)).toEqual({ piWeb: "ask", extensions: "ask" });
  });

  it("keep what the older switches chose: background updates read as Auto, a pop-up turned off as Quiet", () => {
    expect([
      updateModesOf({ autoUpdate: true }, false),
      updateModesOf({ autoUpdatePackages: true }, true),
      updateModesOf({}, true),
    ]).toEqual([
      { piWeb: "auto", extensions: "ask" },
      { piWeb: "ask", extensions: "auto" },
      { piWeb: "ask", extensions: "quiet" },
    ]);
  });

  it("let a saved mode win over the older switches, one subject at a time", () => {
    expect(updateModesOf({ updates: { piWeb: "quiet" }, autoUpdate: true, autoUpdatePackages: true }, true)).toEqual({ piWeb: "quiet", extensions: "auto" });
  });

  it("know only the three modes", () => {
    expect(["quiet", "ask", "auto", "Auto", "", undefined].map(isUpdateMode)).toEqual([true, true, true, false, false, false]);
  });
});
