import { describe, expect, it } from "vitest";
import { joinTakenBack } from "./composerTakeBack";

describe("joinTakenBack", () => {
  it("gives an empty composer the returned message as it was", () => {
    expect(joinTakenBack("", "the failed prompt")).toBe("the failed prompt");
    expect(joinTakenBack("  \n", "the failed prompt")).toBe("the failed prompt");
  });

  it("puts returned words before the half-typed draft without trimming it", () => {
    expect(joinTakenBack("my new draft\n", "the failed prompt")).toBe("the failed prompt\n\nmy new draft\n");
  });

  it("leaves the draft alone when nothing came back", () => {
    expect(joinTakenBack("my new draft", "   ")).toBe("my new draft");
  });
});
