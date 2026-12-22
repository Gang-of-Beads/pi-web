import { describe, expect, it } from "vitest";
import { frontendAddress, frontendChoice } from "./frontendChoice";

const plugin = "example:app";

describe("the owner of the page at startup", () => {
  it.each([
    ["", undefined, { kind: "default", why: "notChosen" }],
    ["", "not-qualified", { kind: "default", why: "notChosen" }],
    ["?frontend=default", plugin, { kind: "default", why: "forced" }],
    ["?machine-access=approval", plugin, { kind: "default", why: "ownPage" }],
    ["?machine-access=approval&frontend=default", plugin, { kind: "default", why: "forced" }],
    ["?machine-access=", plugin, { kind: "plugin", id: plugin }],
    ["?frontend=other", plugin, { kind: "plugin", id: plugin }],
    ["?project=project&session=session", plugin, { kind: "plugin", id: plugin }],
  ] as const)("resolves %s with stored choice %s", (search, choice, expected) => {
    expect(frontendChoice(search, choice)).toEqual(expected);
  });

  it("releases just the default override, keeping the deployment path, route and fragment", () => {
    const address = "https://example.test/console/?project=a%2Fb&frontend=default&session=s#entry";
    const next = frontendAddress(address, false);
    expect(next).toBe("https://example.test/console/?project=a%2Fb&session=s#entry");
    expect(frontendChoice(new URL(next).search, plugin)).toEqual({ kind: "plugin", id: plugin });
  });
});
