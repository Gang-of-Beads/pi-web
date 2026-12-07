import { describe, expect, it } from "vitest";
import { launchResourceLoaderOptions, launchToolOptions, parseSessionLaunch, SESSION_LAUNCH_CUSTOM_TYPE, sessionLaunchOf } from "./sessionLaunch.js";

describe("the launch a create request asks for", () => {
  it("is nothing when the request names none", () => {
    expect([parseSessionLaunch(undefined), parseSessionLaunch({})]).toEqual([undefined, undefined]);
  });

  it("keeps each field as given, an empty list included", () => {
    expect(parseSessionLaunch({ extensions: [], tools: ["read", "bash"], excludeTools: ["write"], appendSystemPrompt: "Render one clip." })).toEqual({
      extensions: [],
      tools: ["read", "bash"],
      excludeTools: ["write"],
      appendSystemPrompt: "Render one clip.",
    });
  });

  it.each([
    ["a launch that is not an object", "none"],
    ["a field it does not know", { extension: [] }],
    ["a list that is not a list", { tools: "read" }],
    ["an entry that is not a string", { tools: [1] }],
    ["an empty entry", { extensions: [" "] }],
    ["an over-long list", { tools: Array.from({ length: 201 }, () => "read") }],
    ["an empty appended prompt", { appendSystemPrompt: "" }],
    ["an appended prompt that is not text", { appendSystemPrompt: ["x"] }],
  ])("refuses %s", (_name, value) => {
    expect(() => parseSessionLaunch(value)).toThrow(/launch/u);
  });
});

describe("the launch a session file records", () => {
  const entry = (data: unknown): unknown => ({ type: "custom", customType: SESSION_LAUNCH_CUSTOM_TYPE, data });

  it("is read from the session's own entry, and is nothing without one", () => {
    expect([
      sessionLaunchOf([{ type: "message" }, entry({ tools: ["read"] })]),
      sessionLaunchOf([{ type: "custom", customType: "pi-web.subsession.link", data: { tools: ["bash"] } }]),
      sessionLaunchOf([]),
    ]).toEqual([{ tools: ["read"] }, undefined, undefined]);
  });

  it("is the first one written: a later entry does not widen the session", () => {
    expect(sessionLaunchOf([entry({ tools: ["read"] }), entry({ tools: ["read", "bash"] })])).toEqual({ tools: ["read"] });
  });

  it("refuses a record it cannot honour instead of opening the session without it", () => {
    expect(() => sessionLaunchOf([entry({ sandbox: true })])).toThrow(/sandbox/u);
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
