import { describe, expect, it } from "vitest";
import { stripChoice, stripDismissalKey, updateStateKey, updateStrip } from "./updateStateWords.js";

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

  it("takes a page older than its server from the version answer, and every restart from the state", () => {
    expect([
      stripChoice("reload", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
      stripChoice("restart", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }),
      stripChoice("restart", { kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: true }),
      stripChoice("restart", { kind: "restart-web", installed: "2.0.0", running: "1.0.0" }),
      stripChoice("restart", { kind: "current" }),
    ]).toEqual(["reload", "none", "restart-daemon", "restart-web", "none"]);
  });

  it("keys a dismissal by the state and what it is about", () => {
    expect([updateStateKey({ kind: "failed", version: "2.0.0", at: "", reason: "x" }), updateStateKey({ kind: "current" })])
      .toEqual(["failed:2.0.0", "current:"]);
  });
});

describe("what closing the strip hides", () => {
  const failed = { kind: "failed", version: "2.0.0", at: "2026-11-30T00:00:00.000Z", reason: "exit 1" } as const;

  it("hides the strip that is drawn: the state's, even while the page's versions say restart", () => {
    expect(stripDismissalKey(stripChoice("restart", failed), "restart:1.0.0:2.0.0", failed)).toBe(updateStateKey(failed));
  });

  it("hides a reload by the versions it is about", () => {
    expect(stripDismissalKey(stripChoice("reload", failed), "reload:1.0.0:2.0.0", failed)).toBe("reload:1.0.0:2.0.0");
  });
});
