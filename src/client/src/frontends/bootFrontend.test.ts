// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { PiWebApp } from "../components/PiWebApp";
import { PluginRegistry } from "../plugins/registry";
import { bootFrontend } from "./bootFrontend";
import { storeFrontend } from "./frontendChoice";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

describe("default frontend startup", () => {
  it.each(["blocked storage", "forced default", "machine approval"] as const)("mounts the built-in application with %s", async (reason) => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    expect(storeFrontend("example:app")).toBe(true);
    if (reason === "blocked storage") {
      vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    } else {
      history.replaceState(null, "", reason === "forced default" ? "?frontend=default" : "?machine-access=approval");
    }
    bootFrontend();
    const app = document.querySelector("pi-web-app");
    expect(app).toBeInstanceOf(PiWebApp);
    if (!(app instanceof PiWebApp)) throw new Error("Missing application root");
    await app.updateComplete;
    expect(app.isConnected).toBe(true);
    expect(document.querySelectorAll("pi-web-app")).toHaveLength(1);
  });

  it.each([undefined, "example:app"])("can leave the forced default through Settings with %s saved", async (saved) => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    vi.spyOn(PluginRegistry.prototype, "getFrontends").mockReturnValue([
      { id: "example:app", title: "Example", pluginId: "example", localId: "app", mount: () => undefined },
    ]);
    const replace = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
    expect(storeFrontend(saved)).toBe(true);
    history.replaceState(null, "", "?settings=plugins&frontend=default&project=a%2Fb#entry");
    bootFrontend();
    const app = document.querySelector("pi-web-app");
    if (!(app instanceof PiWebApp)) throw new Error("Missing application root");
    const settings = () => app.shadowRoot?.querySelector("settings-dialog")?.shadowRoot;
    const choice = () => settings()?.querySelector("settings-plugins-panel")?.shadowRoot?.querySelector("#frontend-choice");
    await vi.waitFor(() => { expect(choice()).toBeInstanceOf(HTMLSelectElement); });
    const select = choice();
    if (!(select instanceof HTMLSelectElement)) throw new Error("Missing frontend choice");
    expect(select.value).not.toBe("example:app");
    select.value = "example:app";
    expect(select.value).toBe("example:app");
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await app.updateComplete;
    expect(replace).not.toHaveBeenCalled();
    const close = settings()?.querySelector<HTMLButtonElement>("button[aria-label=\"Close settings\"]");
    if (!close) throw new Error("Missing Settings close button");
    close.click();
    expect(replace).toHaveBeenCalledOnce();
    const next = new URL(String(replace.mock.calls[0]?.[0]));
    expect(next.searchParams.has("frontend")).toBe(false);
    expect(next.searchParams.get("project")).toBe("a/b");
    expect(next.hash).toBe("#entry");
  });
});
