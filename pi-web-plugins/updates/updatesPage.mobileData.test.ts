import { describe, expect, it, vi } from "vitest";
import type { PiWebStatusResponse } from "@gang-of-beads/pi-web/plugin-api";
import { updatesPageModel, type UpdatesPageActions } from "./updatesPage";

function status(): PiWebStatusResponse {
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-11-24T00:00:00.000Z",
    components: {
      web: { component: "web", label: "Web/UI", runtimeVersion: "1.0.0", installedVersion: "1.0.0", stale: false, available: true, platform: "termux" },
      sessiond: { component: "sessiond", label: "Session daemon", runtimeVersion: "1.0.0", installedVersion: "1.0.0", stale: false, available: true },
    },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: true, latestVersion: "2.0.0" },
    commands: { update: "pi-web update" },
    update: { kind: "available", version: "2.0.0" },
    messages: [],
  };
}

function actions(overrides: Partial<UpdatesPageActions> = {}): UpdatesPageActions {
  return {
    check: () => undefined,
    checking: false,
    update: () => undefined,
    restart: undefined,
    setUpdateCommand: undefined,
    piPackages: { updater: undefined, rowControls: false, popupEnabled: undefined, popupSave: "settled", togglePopup: undefined },
    mobileData: "ask",
    setMobileData: () => undefined,
    metered: false,
    ...overrides,
  };
}

const rowOf = (model: ReturnType<typeof updatesPageModel>, id: string) =>
  model.groups.flatMap((group) => group.rows).find((row) => row.id === id);

describe("the mobile-data row", () => {
  it("names the current choice and offers the other two", () => {
    const setMobileData = vi.fn();
    const model = updatesPageModel(status(), actions({ setMobileData }), () => undefined);

    expect(rowOf(model, "mobile-data")?.value).toBe("Ask first");
    const group = model.groups.find((entry) => entry.id === "downloads");
    expect(group?.actions?.map((action) => action.id)).toEqual(["mobile-auto", "mobile-never"]);

    group?.actions?.[1]?.run();
    expect(setMobileData).toHaveBeenCalledWith("never");
  });

  it("says when the device is on mobile data, and when it is not", () => {
    const onMobile = updatesPageModel(status(), actions({ metered: true }), () => undefined);
    expect(rowOf(onMobile, "mobile-data")?.detail).toMatch(/This phone is on mobile data/);
    const wired = updatesPageModel(status(), actions({ metered: false }), () => undefined);
    expect(rowOf(wired, "mobile-data")?.detail).not.toMatch(/This phone is on mobile data/);
  });
});

describe("the update button on mobile data", () => {
  it("says the download uses mobile data when the choice is to wait for Wi-Fi", () => {
    const model = updatesPageModel(status(), actions({ mobileData: "never", metered: true }), () => undefined);
    expect(model.groups.find((group) => group.id === "pi-web")?.actions?.find((action) => action.id === "update")?.label)
      .toBe("Update to 2.0.0 on mobile data");
  });

  it("keeps the plain label when the download is free to proceed", () => {
    for (const overrides of [{ mobileData: "auto" as const, metered: true }, { mobileData: "never" as const, metered: false }]) {
      const model = updatesPageModel(status(), actions(overrides), () => undefined);
      expect(model.groups.find((group) => group.id === "pi-web")?.actions?.find((action) => action.id === "update")?.label)
        .toBe("Update to 2.0.0");
    }
  });

  it("leaves the row away on a machine that is not a phone", () => {
    const desktop = status();
    desktop.components.web.platform = "linux";
    const groups = updatesPageModel(desktop, actions({}), () => undefined).groups.map((group) => group.id);
    expect(groups).not.toContain("downloads");
  });
});

describe("a machine that updates by hand", () => {
  it("shows the command to run there and the advice, and no key that would be refused", () => {
    const manual: PiWebStatusResponse = {
      ...status(),
      commands: { update: "pi-web-docker update" },
      update: { kind: "manual", version: "2.0.0" },
      messages: [{ id: "update-available", severity: "info", title: "PI WEB update available", body: "PI WEB 2.0.0 is available. Run the update command to update PI WEB and restart its services." }],
    };
    const model = updatesPageModel(manual, actions(), () => undefined);
    expect(rowOf(model, "state")?.detail).toBe("2.0.0\nRun on the machine: pi-web-docker update");
    expect(rowOf(model, "update-available")).toBeDefined();
    expect(model.groups.flatMap((group) => group.actions ?? []).some((action) => action.id === "update")).toBe(false);
  });

  it("leaves the advice to the Latest row and its key where the machine runs its own update", () => {
    const model = updatesPageModel({ ...status(), messages: [{ id: "update-available", severity: "info", title: "PI WEB update available", body: "Run the update command." }] }, actions(), () => undefined);
    expect(rowOf(model, "update-available")).toBeUndefined();
  });

  it("keeps the advice where no key is drawn for a new release (a host that cannot ask first)", () => {
    const model = updatesPageModel({ ...status(), messages: [{ id: "update-available", severity: "info", title: "PI WEB update available", body: "Run the update command." }] }, actions({ update: undefined }), () => undefined);
    expect(rowOf(model, "update-available")).toBeDefined();
  });
});

describe("an update that did not start", () => {
  it("is told while its version is still the one to install, and not once the state moved on", () => {
    const updateFailure = { words: "the update command could not be started: ENOENT", version: "2.0.0" };
    expect(rowOf(updatesPageModel(status(), actions({ updateFailure }), () => undefined), "update-failure")?.detail).toBe(updateFailure.words);
    const updating: PiWebStatusResponse = { ...status(), update: { kind: "updating", version: "2.0.0", startedAt: "2026-11-24T00:00:00.000Z", by: "background" } };
    expect(rowOf(updatesPageModel(updating, actions({ updateFailure }), () => undefined), "update-failure")).toBeUndefined();
    const newer: PiWebStatusResponse = { ...status(), update: { kind: "available", version: "2.0.1" } };
    expect(rowOf(updatesPageModel(newer, actions({ updateFailure }), () => undefined), "update-failure")).toBeUndefined();
  });
});
