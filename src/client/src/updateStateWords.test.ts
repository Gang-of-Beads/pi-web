import { describe, expect, it } from "vitest";
import { updateStateKey, updateStrip } from "./updateStateWords.js";

describe("what the version strip speaks about", () => {
  it("shows an update under way, a failure, and a web restart", () => {
    expect([
      updateStrip({ kind: "updating", version: "2.0.0", startedAt: "", by: "reader" }),
      updateStrip({ kind: "failed", version: "2.0.0", at: "", reason: "x" }),
      updateStrip({ kind: "restart-web", installed: "2.0.0", running: "1.0.0" }),
    ]).toEqual(["updating", "failed", "restart-web"]);
  });

  it("asks for a session-daemon restart only when the web build needs it", () => {
    expect([
      updateStrip({ kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: true }),
      updateStrip({ kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
    ]).toEqual(["restart-daemon", "none"]);
  });

  it("leaves news to the pop-up and the Updates page", () => {
    expect([
      updateStrip({ kind: "available", version: "2.0.0" }),
      updateStrip({ kind: "manual", version: "2.0.0" }),
      updateStrip({ kind: "background", version: "2.0.0" }),
      updateStrip({ kind: "current" }),
      updateStrip({ kind: "unknown", reason: "not-checked" }),
      updateStrip(undefined),
    ]).toEqual(["none", "none", "none", "none", "none", "none"]);
  });

  it("keys a dismissal by the state and what it is about", () => {
    expect([updateStateKey({ kind: "failed", version: "2.0.0", at: "", reason: "x" }), updateStateKey({ kind: "current" })])
      .toEqual(["failed:2.0.0", "current:"]);
  });
});
