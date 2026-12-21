// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { PiWebApp } from "./PiWebApp";
import { piWebAppMemberOwner } from "./piWebAppClient.testSupport";

/**
 * An explicit theme pick wins outright. The owner chose Clay Paper under
 * system dark, the auto pair-binding kept rendering the dark member, and the
 * light theme read as broken. Picking a theme now turns auto off; following
 * the system again is the Auto toggle's own deliberate act.
 */
describe("an explicit theme pick wins over the system preference", () => {
  it("turns auto off when a specific theme is chosen", () => {
    const appearance = piWebAppMemberOwner(new PiWebApp(), "themePreference");
    Reflect.set(appearance, "themePreference", { themeId: "themes:clay-soft", auto: true });
    Reflect.set(appearance, "applyPreferredTheme", () => undefined);
    Reflect.set(appearance, "sources", { themes: () => [{ id: "themes:clay-paper", name: "Clay Paper", description: "", order: 1, colorScheme: "light", tokens: {} }] });

    const select: unknown = Reflect.get(appearance, "selectTheme");
    if (typeof select !== "function") throw new Error("selectTheme unavailable");
    Reflect.apply(select, appearance, ["themes:clay-paper"]);

    expect(Reflect.get(appearance, "themePreference")).toEqual({ themeId: "themes:clay-paper", auto: false });
  });
});
