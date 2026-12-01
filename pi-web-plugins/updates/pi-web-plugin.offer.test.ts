// @vitest-environment happy-dom
import { html, render, svg } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginDialog } from "@gang-of-beads/pi-web/plugin-api";
import { createPluginHostUi } from "../../src/client/src/plugins/pluginHostUi.js";
import plugin from "./pi-web-plugin.js";

/**
 * The offer read a top-level `version` the status never carries, so it stayed silent on every
 * machine from the day it shipped (fd56eb53). This drives the plugin from a status shaped like a
 * real `pi-web/status` answer to the "Updates on <machine>" popup a reader sees: PI WEB's own update
 * and a pi package update in one dialog (owner, 2026-10-21), a package updated inline through the
 * machine's core route, and the versions settled by "Skip these versions". No command is handed out.
 */
describe("the updates plugin offers a newer PI WEB and pi packages", () => {
  afterEach(() => { document.body.replaceChildren(); });

  it("opens one dialog for both kinds, updates a package through the machine's route, and records the versions", async () => {
    const dialogs: PluginDialog[] = [];
    const ui = createPluginHostUi({ showDialog: (dialog) => { dialogs.push(dialog); return { close: () => { dialog.onClose?.(); } }; } });
    const readPiWebStatus = () => Promise.resolve({
      packageName: "@gang-of-beads/pi-web",
      generatedAt: "2026-10-01T14:09:11.652Z",
      components: { web: { component: "web", runtimeVersion: "2.202609.28", installedVersion: "2.202609.28" } },
      release: { latestVersion: "2.202610.1", updateAvailable: true },
      commands: { update: "pi-web update" },
      update: { kind: "available", version: "2.202610.1" },
      piPackages: {
        listing: "listed",
        checkedAt: "2026-10-01T14:00:00.000Z",
        checking: false,
        packages: [
          { source: "npm:pi-tool", displayName: "pi-tool", kind: "npm", installed: "1.2.0", available: "1.3.0", state: "newer", serverPluginProcesses: [] },
          { source: "npm:pi-pinned@1.0.0", displayName: "pi-pinned", kind: "npm", installed: "1.0.0", state: "pinned", serverPluginProcesses: [] },
        ],
      },
    });
    const offerCalls: unknown[] = [];
    const posted: unknown[] = [];
    const fetchJson = (path: string, init?: { method?: string; body?: unknown }) => {
      if (path === "api/machines/local/pi-web/update/offer") {
        offerCalls.push(init === undefined ? "read" : [init.method, init.body]);
        return Promise.resolve({ answeredVersions: [], answeredPackages: [], packagesEnabled: true });
      }
      posted.push([path, init]);
      return Promise.resolve({ action: "update", packages: [] });
    };

    plugin.activate({ apiVersion: 2, pluginId: "updates", runtimePluginId: "updates", html, svg, fetchJson, ui, readPiWebStatus, openPage: () => undefined });
    await vi.waitFor(() => { expect(dialogs).toHaveLength(1); });
    const dialog = dialogs[0];
    if (dialog === undefined) throw new Error(`expected the offer, got ${String(dialogs.length)} dialogs`);
    const host = document.createElement("div");
    document.body.append(host);
    render(dialog.content, host);
    const button = (label: string) => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent.trim() === label);
    const packageLine = [...host.querySelectorAll("li")].find((line) => line.textContent.includes("pi-tool"));
    packageLine?.querySelector("button")?.click();
    await vi.waitFor(() => { expect([...host.querySelectorAll("li")].find((line) => line.textContent.includes("pi-tool"))?.querySelector(".status")?.textContent).toBe("updated"); });
    button("Skip these versions")?.click();
    await vi.waitFor(() => { expect(offerCalls.filter((call) => call !== "read")).toHaveLength(1); });

    expect({ label: dialog.label, posted, offerCalls, commandShown: host.textContent.includes("pi-web update"), pinnedOffered: host.textContent.includes("pi-pinned") }).toEqual({
      label: "Updates on this machine",
      posted: [["api/machines/local/pi-packages/update", { method: "POST", body: { source: "npm:pi-tool" } }]],
      commandShown: false,
      pinnedOffered: false,
      offerCalls: ["read", "read", ["POST", { answeredVersion: "2.202610.1", answeredPackages: ["npm:pi-tool@1.3.0"] }]],
    });
  });

  function machine(modes: { piWeb: string; extensions: string }) {
    const dialogs: PluginDialog[] = [];
    const ui = createPluginHostUi({ showDialog: (dialog) => { dialogs.push(dialog); return { close: () => { dialog.onClose?.(); } }; } });
    const reads: string[] = [];
    const saved: unknown[] = [];
    const readPiWebStatus = () => Promise.resolve({
      components: { web: { component: "web", runtimeVersion: "2.202612.0", installedVersion: "2.202612.0" } },
      release: { latestVersion: "2.202612.1", updateAvailable: true },
      commands: { update: "pi-web update", autoUpdate: "pi-web update --auto" },
      update: { kind: "available", version: "2.202612.1" },
      updateModes: modes,
      piPackages: { listing: "listed", checking: false, packages: [{ source: "npm:pi-tool", displayName: "pi-tool", kind: "npm", installed: "1.2.0", available: "1.3.0", state: "newer", serverPluginProcesses: [] }] },
    });
    const fetchJson = (path: string) => {
      reads.push(path);
      return Promise.resolve({ answeredVersions: [], answeredPackages: [], packagesEnabled: true });
    };
    plugin.activate({ apiVersion: 2, pluginId: "updates", runtimePluginId: "updates", html, svg, fetchJson, ui, readPiWebStatus, openPage: () => undefined, applyPiWebUpdate: () => Promise.resolve(), savePiWebUpdateModes: (next) => { saved.push(next); return Promise.resolve(); } });
    return { dialogs, reads, saved };
  }

  it("opens nothing when both groups are Quiet", async () => {
    const { dialogs, reads } = machine({ piWeb: "quiet", extensions: "quiet" });
    await vi.waitFor(() => { expect(reads).toContain("api/machines/local/pi-web/update/offer"); });
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(dialogs).toHaveLength(0);
  });

  it("turns both listed groups to Auto from the pop-up's checkbox", async () => {
    const { dialogs, saved } = machine({ piWeb: "ask", extensions: "ask" });
    await vi.waitFor(() => { expect(dialogs).toHaveLength(1); });
    const host = document.createElement("div");
    document.body.append(host);
    const dialog = dialogs[0];
    if (dialog === undefined) throw new Error("expected the offer");
    render(dialog.content, host);
    const box = host.querySelector<HTMLInputElement>("label.automatic input");
    if (box === null) throw new Error("expected the checkbox");
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    await vi.waitFor(() => { expect(saved).toEqual([{ piWeb: "auto", extensions: "auto" }]); });
  });
});
