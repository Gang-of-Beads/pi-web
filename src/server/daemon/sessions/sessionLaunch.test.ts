import { describe, expect, it } from "vitest";
import { LaunchCarry, launchResourceLoaderOptions, launchToolOptions, parseSessionLaunch, SESSION_LAUNCH_CUSTOM_TYPE, sessionLaunchOf } from "./sessionLaunch.js";

const entry = (data: unknown): unknown => ({ type: "custom", customType: SESSION_LAUNCH_CUSTOM_TYPE, data });

describe("the launch a create request asks for", () => {
  it("is nothing when the request names none", () => {
    expect([parseSessionLaunch(undefined), parseSessionLaunch({})]).toEqual([undefined, undefined]);
  });

  it("keeps each field as given, an empty list included, without the blanks around an entry", () => {
    expect(parseSessionLaunch({ extensions: [], tools: ["read", " bash "], excludeTools: ["write"], appendSystemPrompt: "Render one clip." })).toEqual({
      extensions: [],
      tools: ["read", "bash"],
      excludeTools: ["write"],
      appendSystemPrompt: "Render one clip.",
    });
  });

  it("takes an extension as an absolute path or a package source", () => {
    const sources = ["/ext/a.ts", "~/ext/b.ts", "C:\\ext\\c.ts", "npm:pi-schedule@1.2.3", "git:github.com/x/y", "https://example.com/x.git"];
    expect(parseSessionLaunch({ extensions: sources })).toEqual({ extensions: sources });
  });

  it.each([
    ["a launch that is not an object", "none"],
    ["a field it does not know", { extension: [] }],
    ["a list that is not a list", { tools: "read" }],
    ["an entry that is not a string", { tools: [1] }],
    ["an empty entry", { tools: [" "] }],
    ["an over-long entry", { tools: ["x".repeat(4_097)] }],
    ["an over-long list", { tools: Array.from({ length: 201 }, () => "read") }],
    ["a relative extension path, which another folder would read as another file", { extensions: ["./tools/x.ts"] }],
    ["a bare extension name", { extensions: ["pi-schedule"] }],
    ["a tool modifier, which restricts nothing", { tools: ["-bash"] }],
    ["a tool modifier among names", { tools: ["read", "+bash"] }],
    ["a modifier in the exclusions", { excludeTools: ["-bash"] }],
    ["an empty appended prompt", { appendSystemPrompt: "" }],
    ["an appended prompt that is not text", { appendSystemPrompt: ["x"] }],
  ])("refuses %s", (_name, value) => {
    expect(() => parseSessionLaunch(value)).toThrow(/launch/u);
  });

  it("says an over-long entry or appended prompt is over-long", () => {
    expect(() => parseSessionLaunch({ tools: ["x".repeat(4_097)] })).toThrow(/at most 4096 characters/u);
    expect(() => parseSessionLaunch({ appendSystemPrompt: "x".repeat(100_001) })).toThrow(/at most 100000 characters/u);
  });
});

describe("the launch a session file records", () => {
  it("is the session's first entry, and is nothing without one", () => {
    expect([
      sessionLaunchOf([entry({ tools: ["read"] }), { type: "message" }]),
      sessionLaunchOf([{ type: "custom", customType: "pi-web.subsession.link", data: { tools: ["bash"] } }]),
      sessionLaunchOf([]),
    ]).toEqual([{ tools: ["read"] }, undefined, undefined]);
  });

  it("is never an entry written later: an extension can neither narrow nor widen a session, nor break it", () => {
    expect([
      sessionLaunchOf([{ type: "message" }, entry({ tools: [] })]),
      sessionLaunchOf([entry({ tools: ["read"] }), entry({ tools: ["read", "bash"] })]),
      sessionLaunchOf([{ type: "message" }, entry({ sandbox: true })]),
    ]).toEqual([undefined, { tools: ["read"] }, undefined]);
  });

  it("refuses a first entry it cannot honour instead of opening the session without it", () => {
    expect(() => sessionLaunchOf([entry({ sandbox: true })])).toThrow(/sandbox/u);
  });
});

/** A session manager as pi hands it to the runtime factory: its entries, its file, and what is appended. */
function manager(file: string | undefined, entries: unknown[] = []) {
  return {
    entries,
    getEntries: () => entries,
    getSessionFile: () => file,
    appendCustomEntry: (customType: string, data?: unknown) => { entries.push({ type: "custom", customType, data }); return "entry"; },
  };
}

describe("the launch a session started by /new takes over", () => {
  const launch = { extensions: [], tools: ["read"] };

  it("is the launch of the session it replaces, written as its own first entry", () => {
    const carry = new LaunchCarry();
    carry.launchFor(manager("/sessions/old.jsonl", [entry(launch)]), undefined);
    const next = manager("/sessions/new.jsonl");
    expect(carry.launchFor(next, { reason: "new", previousSessionFile: "/sessions/old.jsonl" })).toEqual(launch);
    expect(next.entries).toEqual([entry(launch)]);
  });

  it("goes on to the session after that one", () => {
    const carry = new LaunchCarry();
    carry.launchFor(manager("/sessions/old.jsonl", [entry(launch)]), undefined);
    carry.launchFor(manager("/sessions/new.jsonl"), { reason: "new", previousSessionFile: "/sessions/old.jsonl" });
    expect(carry.launchFor(manager("/sessions/newer.jsonl"), { reason: "new", previousSessionFile: "/sessions/new.jsonl" })).toEqual(launch);
  });

  it("is nothing after a session that had none, for another reason to start, or for a session that already has entries", () => {
    const carry = new LaunchCarry();
    carry.launchFor(manager("/sessions/plain.jsonl"), undefined);
    carry.launchFor(manager("/sessions/old.jsonl", [entry(launch)]), undefined);
    const resumed = manager("/sessions/resumed.jsonl");
    const written = manager("/sessions/written.jsonl", [{ type: "message" }]);
    expect([
      carry.launchFor(manager("/sessions/a.jsonl"), { reason: "new", previousSessionFile: "/sessions/plain.jsonl" }),
      carry.launchFor(resumed, { reason: "resume", previousSessionFile: "/sessions/old.jsonl" }),
      carry.launchFor(written, { reason: "new", previousSessionFile: "/sessions/old.jsonl" }),
      carry.launchFor(manager("/sessions/b.jsonl"), { reason: "new" }),
    ]).toEqual([undefined, undefined, undefined, undefined]);
    expect([resumed.entries, written.entries]).toEqual([[], [{ type: "message" }]]);
  });
});

describe("what a launch changes when the session's runtime is built", () => {
  const base = { additionalExtensionPaths: ["/pi-web/own.ts"], appendSystemPromptOverride: (sections: string[]): string[] => [...sections, "PI WEB section"] };

  it("leaves PI WEB's options alone without a launch", () => {
    expect([launchResourceLoaderOptions(base, undefined), launchResourceLoaderOptions(undefined, undefined), launchToolOptions(undefined)]).toEqual([base, undefined, {}]);
  });

  it("loads only PI WEB's own extensions and the ones named", () => {
    expect([
      launchResourceLoaderOptions(base, { extensions: [] }),
      launchResourceLoaderOptions(undefined, { extensions: ["npm:pi-schedule"] }),
    ]).toMatchObject([
      { noExtensions: true, additionalExtensionPaths: ["/pi-web/own.ts"] },
      { noExtensions: true, additionalExtensionPaths: ["npm:pi-schedule"] },
    ]);
  });

  it("keeps every extension when the launch does not speak of them", () => {
    expect(launchResourceLoaderOptions(base, { tools: ["read"] })).toEqual(base);
  });

  it("adds its prompt after pi's sections and PI WEB's", () => {
    expect([
      launchResourceLoaderOptions(base, { appendSystemPrompt: "Render one clip." })?.appendSystemPromptOverride?.(["pi section"]),
      launchResourceLoaderOptions(undefined, { appendSystemPrompt: "Render one clip." })?.appendSystemPromptOverride?.(["pi section"]),
    ]).toEqual([["pi section", "PI WEB section", "Render one clip."], ["pi section", "Render one clip."]]);
  });

  it("gives pi the tool lists as written", () => {
    expect([launchToolOptions({ tools: [] }), launchToolOptions({ tools: ["read"], excludeTools: ["mcp__*"] }), launchToolOptions({ extensions: [] })]).toEqual([
      { tools: [] },
      { tools: ["read"], excludeTools: ["mcp__*"] },
      {},
    ]);
  });
});
