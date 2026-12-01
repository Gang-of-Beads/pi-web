// @vitest-environment happy-dom
import { render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import type { PluginListRow, PluginListRowChoice } from "../../../../shared/pluginApiTypes";
import { renderChoiceRow } from "./PluginChoice";

/** The Updates page's Quiet · Ask · Auto (owner, 2026-12-01): one radio group named by the row's title, the chosen option marked, a held option disabled. */
describe("a list row's choice", () => {
  afterEach(() => { document.body.replaceChildren(); });

  function drawn(choice: Omit<PluginListRowChoice, "onSelect">, picked: string[] = []) {
    const row: PluginListRow = { id: "mode", title: "New versions", detail: "A pop-up offers each new release once." };
    const host = document.createElement("div");
    document.body.append(host);
    render(renderChoiceRow(row, { ...choice, onSelect: (id) => { picked.push(id); } }, "row-mode"), host);
    const radios = [...host.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    return { host, radios, picked };
  }

  const options = [{ id: "quiet", label: "Quiet" }, { id: "ask", label: "Ask" }, { id: "auto", label: "Auto", disabled: true }];

  it("is a radio group named by the title and described by the detail, with the chosen option checked", () => {
    const { host, radios } = drawn({ options, selected: "ask" });
    const group = host.querySelector("[role=radiogroup]");
    expect({
      name: host.querySelector(`#${group?.getAttribute("aria-labelledby") ?? ""}`)?.textContent,
      description: host.querySelector(`#${group?.getAttribute("aria-describedby") ?? ""}`)?.textContent,
      labels: [...host.querySelectorAll(".segment")].map((segment) => [segment.textContent.trim(), segment.classList.contains("chosen")]),
      checked: radios.map((radio) => radio.checked),
      disabled: radios.map((radio) => radio.disabled),
    }).toEqual({
      name: "New versions",
      description: "A pop-up offers each new release once.",
      labels: [["Quiet", false], ["Ask", true], ["Auto", false]],
      checked: [false, true, false],
      disabled: [false, false, true],
    });
  });

  it("reports another option once, and nothing for the one already chosen", () => {
    const { radios, picked } = drawn({ options, selected: "ask" });
    radios[0]?.dispatchEvent(new Event("change"));
    radios[1]?.dispatchEvent(new Event("change"));
    expect(picked).toEqual(["quiet"]);
  });

  it("holds every option while a choice is saved, keeping them focusable and putting a change back", () => {
    const { host, radios, picked } = drawn({ options, selected: "quiet", busy: true });
    const ask = radios[1];
    if (ask === undefined) throw new Error("expected the Ask radio");
    ask.checked = true;
    ask.dispatchEvent(new Event("change"));
    expect([
      host.querySelector("[role=radiogroup]")?.getAttribute("aria-busy"),
      radios.map((radio) => [radio.disabled, radio.getAttribute("aria-disabled")]),
      radios.map((radio) => radio.checked),
      picked,
    ]).toEqual(["true", [[false, "true"], [false, "true"], [true, "true"]], [true, false, false], []]);
  });

  it("names its group by an encoded id, so a row id with a space still names it", () => {
    const row: PluginListRow = { id: "release mode", title: "Release mode" };
    const host = document.createElement("div");
    render(renderChoiceRow(row, { options, selected: "ask", onSelect: () => undefined }, "row release mode"), host);
    const labelledBy = host.querySelector("[role=radiogroup]")?.getAttribute("aria-labelledby") ?? "";
    expect([labelledBy.includes(" "), host.querySelector(`[id="${labelledBy}"]`)?.textContent]).toEqual([false, "Release mode"]);
  });
});
