import { describe, expect, it, vi } from "vitest";
import type { PiWebComponentStatus, PiWebStatusResponse, PiWebUpdateState, PluginListGroup, PluginListModel, PluginListRow, PluginRuntimeState } from "@gang-of-beads/pi-web/plugin-api";
import type { PiPackageUpdateFact } from "./updatesOffer";
import { updatesPageModel, type InfoLine, type RestartProcess, type UpdatesPageActions } from "./updatesPage";
import { badgeCount } from "./updatesLogic";

/**
 * The Updates page, design v3.1 (owner, 2026-12-01): "Restart to finish" only while a restart is
 * due, PI WEB with its version on the first row and its "New versions" choice, Extensions with what
 * is new first and the rest in one row that opens, and This machine with its details behind
 * "About this machine". The badge on Updates counts what should remind the reader.
 */

function component(overrides: Partial<PiWebComponentStatus> = {}): PiWebComponentStatus {
  return { component: "web", label: "Web/UI", runtimeVersion: "2.202612.0", installedVersion: "2.202612.0", stale: false, available: true, ...overrides };
}

function status(overrides: Partial<PiWebStatusResponse> = {}): PiWebStatusResponse {
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-12-01T10:00:00.000Z",
    components: { web: component({ installation: { kind: "npm-global" } }), sessiond: component({ component: "sessiond", label: "Session daemon" }) },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false, latestVersion: "2.202612.0", checkedAt: "2026-12-01T10:11:00.000Z" },
    commands: { update: "npm install -g @gang-of-beads/pi-web", autoUpdate: "auto", restartWeb: "restart-web", restartSessiond: "restart-sessiond" },
    messages: [],
    update: { kind: "current" },
    updateModes: { piWeb: "ask", extensions: "ask" },
    ...overrides,
  };
}

const pkg = (name: string, state: PiPackageUpdateFact["state"], patch: Partial<PiPackageUpdateFact> = {}): PiPackageUpdateFact => ({ source: `npm:${name}`, displayName: name, kind: "npm", installed: "1.0.0", ...(state === "newer" ? { available: "1.1.0" } : {}), state, serverPluginProcesses: [], ...patch });

const listed = (packages: readonly PiPackageUpdateFact[]): NonNullable<PiWebStatusResponse["piPackages"]> => ({ listing: "listed", checking: false, checkedAt: "2026-12-01T10:11:00.000Z", packages: [...packages] });

interface Recorded {
  readonly restarts: RestartProcess[];
  readonly updates: string[];
  readonly modes: [string, string][];
  readonly drawn: (readonly InfoLine[])[];
  readonly logs: string[];
}

function actions(patch: Partial<UpdatesPageActions> = {}): { actions: UpdatesPageActions; recorded: Recorded } {
  const recorded: Recorded = { restarts: [], updates: [], modes: [], drawn: [], logs: [] };
  return {
    recorded,
    actions: {
      check: () => undefined,
      checking: false,
      update: (version) => { recorded.updates.push(version); },
      restart: (process) => { recorded.restarts.push(process); },
      restarting: false,
      updateStarting: false,
      log: { open: false, toggle: () => undefined },
      drawLog: (text) => { recorded.logs.push(text); return text; },
      restartFailure: undefined,
      setUpdateCommand: () => undefined,
      copy: () => undefined,
      modes: { shown: undefined, saving: undefined, failed: undefined, set: (subject, mode) => { recorded.modes.push([subject, mode]); } },
      piPackages: { updater: undefined, rowControls: true, rest: { open: false, toggle: () => undefined } },
      about: { open: false, toggle: () => undefined },
      drawLines: (lines) => { recorded.drawn.push(lines); return lines; },
      ...patch,
    },
  };
}

const clock = (iso: string): string => iso.slice(11, 16);

/** Drawn five seconds after the status was generated, unless the test says otherwise. */
function model(value: PiWebStatusResponse, patch: Partial<UpdatesPageActions> = {}, now = Date.parse(value.generatedAt) + 5_000): { page: PluginListModel; recorded: Recorded } {
  const built = actions(patch);
  return { page: updatesPageModel(value, built.actions, clock, now), recorded: built.recorded };
}

const group = (page: PluginListModel, id: string): PluginListGroup | undefined => page.groups.find((candidate) => candidate.id === id);
const row = (page: PluginListModel, groupId: string, rowId: string): PluginListRow | undefined => group(page, groupId)?.rows.find((candidate) => candidate.id === rowId);
const firstLine = (page: PluginListModel) => {
  const first = group(page, "pi-web")?.rows[0];
  return [first?.title, first?.status?.label ?? first?.value, first?.detail];
};

describe("the Updates page's groups", () => {
  it("opens with PI WEB when nothing is due, and keeps the install details behind About this machine", () => {
    const { page } = model(status());
    expect(page.groups.map((candidate) => [candidate.heading, candidate.rows.map((candidate) => candidate.id)])).toEqual([
      ["PI WEB", ["version", "mode:piWeb"]],
      ["Extensions", ["unreported", "mode:extensions"]],
      ["This machine", ["manual-restart-web", "manual-restart-sessiond", "manual-restart-all", "about"]],
    ]);
  });

  it("draws the version row's status on the title's line for every state", () => {
    const states: PiWebUpdateState[] = [
      { kind: "current" },
      { kind: "available", version: "2.202612.1" },
      { kind: "background", version: "2.202612.1", waiting: "wifi" },
      { kind: "updating", version: "2.202612.1", startedAt: "2026-12-01T10:12:00.000Z", by: "reader", tail: "added 3 packages" },
      { kind: "failed", version: "2.202612.1", at: "2026-12-01T10:12:00.000Z", reason: "The update command failed (exit 1)", tail: "npm error code EBUSY" },
      { kind: "restart-web", installed: "2.202612.1", running: "2.202612.0" },
      { kind: "unknown", reason: "daemon-silent" },
    ];
    expect(states.map((update) => firstLine(model(status({ update })).page))).toEqual([
      ["2.202612.0", "up to date", "Checked 10:11 · global npm package"],
      ["2.202612.1 is available", "available", "You have 2.202612.0"],
      ["2.202612.1 is available", "will install", "Installed in the background once this phone is on Wi-Fi."],
      ["Updating to 2.202612.1…", "updating", "Started 10:12 · added 3 packages"],
      ["2.202612.1 did not install", "failed", "10:12 · The update command failed (exit 1) · npm error code EBUSY"],
      ["2.202612.1", "installed", "The web server runs 2.202612.0 until it restarts."],
      ["2.202612.0", "unknown", "The session daemon did not answer, so its version is not known."],
    ]);
  });

  it("opens a run's row on the command's last lines, and holds the key from the press until the run is seen", () => {
    const failed = model(status({ update: { kind: "failed", version: "2.202612.1", at: "2026-12-01T10:12:00.000Z", reason: "The update command failed (exit 1)", tail: "pi-web-update: flake.nix has uncommitted changes" } }), { log: { open: true, toggle: () => undefined } });
    const row = group(failed.page, "pi-web")?.rows[0];
    row?.expansion?.body();
    const current = group(model(status()).page, "pi-web")?.rows[0];
    const starting = model(status({ update: { kind: "available", version: "2.202612.1" } }), { updateStarting: true });
    const key = group(starting.page, "pi-web")?.actions?.find((action) => action.id === "update");
    key?.run();
    expect([row?.expansion?.expanded, failed.recorded.logs, current?.expansion, [key?.label, key?.busy, key?.disabled], starting.recorded.updates]).toEqual([
      true, ["pi-web-update: flake.nix has uncommitted changes"], undefined, ["Starting…", true, true], [],
    ]);
  });

  it("offers Update for a new release and Try again after a failure, and runs it for that version", () => {
    const available = model(status({ update: { kind: "available", version: "2.202612.1" } }));
    const failed = model(status({ update: { kind: "failed", version: "2.202612.1", at: "x", reason: "r" } }));
    group(available.page, "pi-web")?.actions?.find((action) => action.id === "update")?.run();
    expect([
      group(available.page, "pi-web")?.actions?.map((action) => action.label),
      group(failed.page, "pi-web")?.actions?.map((action) => action.label),
      available.recorded.updates,
    ]).toEqual([["Update", "Check now"], ["Try again", "Check now"], ["2.202612.1"]]);
  });

  it("offers Update now where Auto would install the release at its next check", () => {
    const waiting = model(status({ update: { kind: "background", version: "2.202612.1" }, updateModes: { piWeb: "auto", extensions: "ask" } }));
    group(waiting.page, "pi-web")?.actions?.find((action) => action.id === "update")?.run();
    expect([group(waiting.page, "pi-web")?.actions?.map((action) => action.label), waiting.recorded.updates]).toEqual([["Update now", "Check now"], ["2.202612.1"]]);
  });

  it("keeps the Update key on an extension Auto will install by itself", () => {
    const update = vi.fn(() => Promise.resolve());
    const updater = { busy: () => false, outcome: () => undefined, update, updateAll: () => Promise.resolve(), onChange: () => () => undefined };
    const { page } = model(status({ piPackages: listed([pkg("b", "newer", { background: true })]), updateModes: { piWeb: "ask", extensions: "auto" } }), { piPackages: { updater, rowControls: true, rest: { open: false, toggle: () => undefined } } });
    const key = group(page, "pi-packages")?.rows.find((candidate) => candidate.id === "package:npm:b")?.action;
    key?.run();
    expect([key?.label, update.mock.calls.length]).toEqual(["Update", 1]);
  });

  it("names the command with Copy on a machine that updates by hand, or asks for one", () => {
    const copied: string[] = [];
    const docker = status({ update: { kind: "manual", version: "2.202612.1" }, commands: { update: "pi-web-docker update" } });
    const { page } = model(docker, { copy: (text) => { copied.push(text); } });
    const first = group(page, "pi-web")?.rows[0];
    first?.action?.run();
    const nix = { components: { web: component({ installation: { kind: "unknown", manager: "nix" } }), sessiond: component({ component: "sessiond", label: "Session daemon" }) } };
    const none = model(status({ ...nix, update: { kind: "manual", version: "2.202612.1" }, commands: {} })).page;
    const windows = model(status({ update: { kind: "manual", version: "2.202612.1" }, commands: {}, messages: [{ id: "update-available", severity: "info", title: "t", body: "Close PI WEB, then run npm install -g @gang-of-beads/pi-web." }] })).page;
    expect([first?.detail, copied, group(none, "pi-web")?.actions?.map((action) => action.label), group(windows, "pi-web")?.actions?.map((action) => action.label), group(windows, "pi-web")?.rows[0]?.detail]).toEqual([
      "Run on the machine: pi-web-docker update",
      ["pi-web-docker update"],
      ["Set an update command", "Check now"],
      ["Check now"],
      "You have 2.202612.0. Close PI WEB, then run npm install -g @gang-of-beads/pi-web.",
    ]);
  });
});

describe("the New versions choice", () => {
  it("draws Quiet, Ask and Auto with the chosen one, its value for an older host, and saves a change", () => {
    const { page, recorded } = model(status({ updateModes: { piWeb: "auto", extensions: "quiet" } }));
    const mode = row(page, "pi-web", "mode:piWeb");
    mode?.choice?.onSelect("ask");
    mode?.choice?.onSelect("auto");
    expect([mode?.value, mode?.choice?.selected, mode?.choice?.options.map((option) => option.label), mode?.detail, recorded.modes]).toEqual([
      "Auto", "auto", ["Quiet", "Ask", "Auto"], "Installed in the background.", [["piWeb", "ask"]],
    ]);
  });

  it("holds Auto with the reason where PI WEB cannot install itself", () => {
    const refused = (patch: Partial<PiWebStatusResponse>) => {
      const mode = row(model(status({ commands: {}, ...patch })).page, "pi-web", "mode:piWeb");
      return [mode?.choice?.options.find((option) => option.id === "auto")?.disabled, mode?.detail];
    };
    expect([
      refused({ components: { web: component({ installation: { kind: "docker", dockerMode: "runtime" } }), sessiond: component({ component: "sessiond" }) } }),
      refused({ components: { web: component({ platform: "win32" }), sessiond: component({ component: "sessiond" }) } }),
      refused({}),
    ]).toEqual([
      [true, "A pop-up offers each new release once. Auto is not possible here: a container cannot replace its own image."],
      [true, "A pop-up offers each new release once. Auto is not possible here: on Windows it needs an npm install run by PI WEB's scheduled tasks."],
      [true, "A pop-up offers each new release once. Auto is not possible here: PI WEB does not run under its own service here."],
    ]);
  });

  it("says what happens instead when Auto was saved where it cannot run", () => {
    const mode = row(model(status({ commands: {}, updateModes: { piWeb: "auto", extensions: "ask" } })).page, "pi-web", "mode:piWeb");
    expect([mode?.choice?.selected, mode?.detail]).toEqual(["auto", "Auto is not possible here: PI WEB does not run under its own service here. A pop-up offers each new release once."]);
  });

  it("holds both rows while either subject saves", () => {
    const { page } = model(status(), { modes: { shown: { piWeb: "quiet", extensions: "ask" }, saving: "piWeb", failed: undefined, set: () => undefined } });
    expect([row(page, "pi-web", "mode:piWeb")?.choice?.busy, row(page, "pi-packages", "mode:extensions")?.choice?.busy]).toEqual([true, true]);
  });

  it("draws the choice being saved, says a refusal, and leaves the row out for a machine older than the modes", () => {
    const saving = row(model(status(), { modes: { shown: { piWeb: "quiet", extensions: "ask" }, saving: "piWeb", failed: undefined, set: () => undefined } }).page, "pi-web", "mode:piWeb");
    const failed = row(model(status(), { modes: { shown: undefined, saving: undefined, failed: "piWeb", set: () => undefined } }).page, "pi-web", "mode:piWeb");
    const older = status();
    delete older.updateModes;
    expect([saving?.choice?.selected, saving?.choice?.busy, failed?.detail, row(model(older).page, "pi-web", "mode:piWeb")]).toEqual([
      "quiet", true, "Could not save this. A pop-up offers each new release once.", undefined,
    ]);
  });
});

describe("Restart to finish", () => {
  const restartGroup = (value: PiWebStatusResponse) => {
    const { page, recorded } = model(value);
    const found = group(page, "restart");
    found?.actions?.[0]?.run();
    return { heading: found?.heading, rows: found?.rows.map((candidate) => [candidate.title, candidate.detail]), restarted: recorded.restarts, first: page.groups[0]?.id };
  };

  it("keeps manual Restart available while Auto waits for an open terminal", () => {
    const behind = status({ update: { kind: "restart-daemon", installed: "2", running: "1", required: false } });
    expect(group(model(behind).page, "restart")).toBeUndefined();
    const waitedADay = restartGroup({ ...behind, update: { kind: "restart-daemon", installed: "2", running: "1", required: false, overdue: true } });
    expect([waitedADay.rows?.[0]?.[0], waitedADay.restarted]).toEqual(["PI WEB 2 is installed", ["sessiond"]]);
    const autoWaitedADay = restartGroup({ ...behind, update: { kind: "restart-daemon", installed: "2", running: "1", required: false, overdue: true }, updateModes: { piWeb: "auto", extensions: "ask" }, runningSessions: [], openTerminals: 0 });
    expect(autoWaitedADay.rows?.[0]?.[1]).toContain("Auto has waited a day for a moment when no session is running and no terminal is open.");
    const pending = restartGroup({ ...behind, updateModes: { piWeb: "auto", extensions: "ask" }, runningSessions: [], openTerminals: 1 });
    expect(pending.rows?.[0]?.[1]).toContain("Auto is waiting for open terminals to close.");
    expect(pending.restarted).toEqual(["sessiond"]);
    const olderDaemon = restartGroup({ ...behind, updateModes: { piWeb: "auto", extensions: "ask" } });
    expect([olderDaemon.rows?.[0]?.[1], olderDaemon.restarted]).toEqual(["The session daemon still runs 1. Sessions running on this machine stop while the session daemon restarts. Auto cannot restart this session daemon by itself: it is too old to say whether a terminal is open. Restart it once.", ["sessiond"]]);
  });

  it("restarts only the web server for a web restart, which stops no session", () => {
    expect(restartGroup(status({ update: { kind: "restart-web", installed: "2.202612.1", running: "2.202612.0" } }))).toEqual({
      heading: "Restart to finish",
      first: "restart",
      rows: [["PI WEB 2.202612.1 is installed", "The web server still runs 2.202612.0. Restarting it does not stop sessions."]],
      restarted: ["web"],
    });
  });

  it("names what a daemon restart stops, and restarts the daemon alone for plugins that wait", () => {
    expect(restartGroup(status({ waitingForDaemonRestart: ["Background runs"], runningSessions: ["pi web", "nix-config"] }))).toEqual({
      heading: "Restart to finish",
      first: "restart",
      rows: [["Background runs waits for a restart", "Its page is not shown until the session daemon restarts. Restarting stops 2 running sessions: “pi web” and “nix-config”."]],
      restarted: ["sessiond"],
    });
  });

  it("restarts both when the web server and the daemon are due, and says the daemon's consequence once", () => {
    expect(restartGroup(status({ update: { kind: "restart-web", installed: "2.202612.1", running: "2.202612.0" }, waitingForDaemonRestart: ["Goal"], runningSessions: [] }))).toMatchObject({
      rows: [["PI WEB 2.202612.1 is installed", "The web server still runs 2.202612.0."], ["Goal waits for a restart", "Its page is not shown until the session daemon restarts. Nothing is running right now."]],
      restarted: ["all"],
    });
  });

  it("offers no key where the machine's services do not run PI WEB, and says to restart it by hand", () => {
    const { page } = model(status({ waitingForDaemonRestart: ["Goal"], commands: { update: "u", restartWeb: "restart-web" } }));
    const about = model(status({ commands: {} }));
    row(about.page, "machine", "about")?.expansion?.body();
    expect([group(page, "restart")?.actions, group(page, "restart")?.rows.map((candidate) => candidate.title), about.recorded.drawn[0]?.map((line) => line.title)]).toEqual([
      [],
      ["Goal waits for a restart", "Restart PI WEB the way it was started"],
      ["Installed from", "Update command", "Web/UI", "Session daemon"],
    ]);
  });

  it("never says what runs from a status older than half a minute", () => {
    const value = status({ waitingForDaemonRestart: ["Goal"], runningSessions: [] });
    const stale = group(model(value, {}, Date.parse(value.generatedAt) + 60_000).page, "restart");
    expect(stale?.rows[0]?.detail).toBe("Its page is not shown until the session daemon restarts. Sessions running on this machine stop while the session daemon restarts.");
  });

  it("offers no key where one installed service does not run this PI WEB, as the restart route refuses", () => {
    const split = status({
      waitingForDaemonRestart: ["Goal"],
      components: { web: component({ serviceRestart: "runs-under-service" }), sessiond: component({ component: "sessiond", label: "Session daemon", serviceRestart: "not-under-service-manager" }) },
    });
    expect(group(model(split).page, "restart")?.actions).toEqual([]);
  });

  it("offers no key in a container, whose restart runs on its host, and names the command", () => {
    const docker = status({
      components: { web: component({ installation: { kind: "docker", dockerMode: "runtime" } }), sessiond: component({ component: "sessiond", label: "Session daemon" }) },
      commands: { restart: "pi-web-docker restart", restartWeb: "pi-web-docker restart-web", restartSessiond: "pi-web-docker restart-sessiond" },
      update: { kind: "restart-web", installed: "2.202612.1", running: "2.202612.0" },
    });
    const found = group(model(docker).page, "restart");
    expect([found?.actions, found?.rows.map((candidate) => candidate.detail)]).toEqual([[], [
      "The web server still runs 2.202612.0.",
      "This page cannot restart it here. Run: pi-web-docker restart-web A restart of the session daemon stops running sessions.",
    ]]);
  });

  it("says a refused restart, and holds the key while one runs", () => {
    const { page } = model(status({ update: { kind: "restart-daemon", installed: "2", running: "1", required: true } }), { restarting: true, restartFailure: { title: "The restart did not finish", detail: "no service manager" } });
    const found = group(page, "restart");
    expect([found?.rows.map((candidate) => candidate.id), found?.actions?.map((action) => [action.label, action.busy])]).toEqual([["restart-daemon", "restart-failure"], [["Restarting…", true]]]);
  });
});

describe("the Extensions group", () => {
  it("lists what is new first with its key, then the rest in one row that opens", () => {
    const value = status({ piPackages: listed([pkg("pi-web-voice", "current"), pkg("pi-subagents", "newer"), pkg("pi-dufs", "current"), pkg("pinned", "pinned"), pkg("pi-goal", "current")]) });
    const { page, recorded } = model(value, { piPackages: { updater: { outcome: () => undefined, busy: () => false, update: () => Promise.resolve(), updateAll: () => Promise.resolve(), onChange: () => () => undefined }, rowControls: true, rest: { open: true, toggle: () => undefined } } });
    const extensions = group(page, "pi-packages");
    const settled = extensions?.rows.find((candidate) => candidate.id === "settled");
    settled?.expansion?.body();
    expect({
      heading: extensions?.heading,
      rows: extensions?.rows.map((candidate) => [candidate.title, candidate.status?.label ?? candidate.value, candidate.action?.label]),
      detail: settled?.detail,
      opened: recorded.drawn[0]?.map((line) => [line.title, line.value]),
    }).toEqual({
      heading: "Extensions · checked 10:11",
      rows: [["pi-subagents", "1.0.0 → 1.1.0", "Update"], ["4 more", "nothing to update", undefined], ["New versions", "Ask", undefined]],
      detail: "pi-web-voice, pi-dufs, pinned and 1 more",
      opened: [["pi-web-voice", "up to date · 1.0.0"], ["pi-dufs", "up to date · 1.0.0"], ["pinned", "pinned · 1.0.0"], ["pi-goal", "up to date · 1.0.0"]],
    });
  });

  it("keeps the mode, Check now and a background failure when the listing is missing or failed", () => {
    const failure = { id: "pi-packages-update-failed", severity: "warning", title: "t", body: "a: did not load" } as const;
    const missing = group(model(status({ messages: [failure] })).page, "pi-packages");
    const failed = group(model(status({ messages: [failure], piPackages: { listing: "failed", checking: false, packages: [], listingError: "npm error" } })).page, "pi-packages");
    expect([missing, failed].map((found) => [found?.rows.map((candidate) => candidate.id), found?.actions?.map((action) => action.label)])).toEqual([
      [["message:pi-packages-update-failed", "unreported", "mode:extensions"], ["Check now"]],
      [["message:pi-packages-update-failed", "listing-failed", "mode:extensions"], ["Check now"]],
    ]);
  });

  it("says a git checkout has local changes, and asks before its Update", () => {
    const mine = pkg("mine", "newer", { source: "git:github.com/me/mine", displayName: "github.com/me/mine", kind: "git", installed: "4bbd446", available: "e4f5a6b", localChanges: true });
    const { page } = model(status({ piPackages: listed([mine]) }), { piPackages: { updater: { outcome: () => undefined, busy: () => false, update: () => Promise.resolve(), updateAll: () => Promise.resolve(), onChange: () => () => undefined }, rowControls: true, rest: { open: false, toggle: () => undefined } } });
    const found = row(page, "pi-packages", "package:git:github.com/me/mine");
    expect([found?.title, found?.status?.label, found?.detail, found?.action?.label]).toEqual(["mine", "4bbd446 → e4f5a6b", "github.com/me · has local changes", "Update…"]);
  });

  it("counts every extension in the row when none is new", () => {
    const { page } = model(status({ piPackages: listed([pkg("a", "current"), pkg("b", "current")]) }));
    const settled = row(page, "pi-packages", "settled");
    expect([settled?.title, settled?.value]).toEqual(["2 extensions", "up to date"]);
  });

  it("says a background update's result on the group, never in a separate message group", () => {
    const { page } = model(status({
      piPackages: listed([pkg("a", "current")]),
      messages: [
        { id: "pi-packages-update-failed", severity: "warning", title: "Background pi package update failed", body: "a: did not load" },
        { id: "sessiond-unavailable", severity: "warning", title: "Session daemon version unavailable", body: "ECONNREFUSED" },
      ],
    }));
    expect([group(page, "pi-packages")?.rows[0]?.title, group(page, "machine")?.rows.map((candidate) => candidate.title), page.groups.some((candidate) => candidate.id === "messages")]).toEqual([
      "A background update failed",
      ["Session daemon version unavailable", "Restart the web server", "Restart the session daemon", "Restart both", "About this machine"],
      false,
    ]);
  });
});

describe("About this machine", () => {
  it("opens to the install, the update command with Change and both services", () => {
    const { page, recorded } = model(status());
    const about = row(page, "machine", "about");
    about?.expansion?.body();
    expect(recorded.drawn[0]?.map((line) => [line.title, line.value ?? line.status?.label ?? line.detail, line.action?.label])).toEqual([
      ["Installed from", "global npm package", undefined],
      ["Update command", "npm install -g @gang-of-beads/pi-web", "Change"],
      ["Web/UI", "running 2.202612.0", undefined],
      ["Session daemon", "running 2.202612.0", undefined],
    ]);
  });

  it("keeps the three restarts on the page itself, each starting its own process, and only where the services can", () => {
    const { page, recorded } = model(status());
    const restarts = ["manual-restart-web", "manual-restart-sessiond", "manual-restart-all"].map((id) => row(page, "machine", id));
    for (const candidate of restarts) candidate?.action?.run();
    expect(restarts.map((candidate) => [candidate?.title, candidate?.detail, candidate?.action?.label])).toEqual([
      ["Restart the web server", "Sessions keep running; open pages reconnect.", "Restart"],
      ["Restart the session daemon", "Stops running sessions and closes open PI WEB terminals.", "Restart…"],
      ["Restart both", "The web server and the session daemon; stops running sessions.", "Restart…"],
    ]);
    expect(recorded.restarts).toEqual(["web", "sessiond", "all"]);
    const elsewhere = model(status({ commands: {} })).page;
    expect(group(elsewhere, "machine")?.rows.map((candidate) => candidate.id)).toEqual(["about"]);
    const offered = (commands: PiWebStatusResponse["commands"]): string[] => group(model(status({ commands })).page, "machine")?.rows.map((candidate) => candidate.id) ?? [];
    expect([offered({ restartWeb: "restart-web" }), offered({ restartSessiond: "restart-sessiond" })]).toEqual([["manual-restart-web", "about"], ["manual-restart-sessiond", "about"]]);
  });

  it("offers Windows its one restart as what it is: both", () => {
    const windows = status({ components: { web: component({ platform: "win32", installation: { kind: "npm-global" } }), sessiond: component({ component: "sessiond", label: "Session daemon" }) }, commands: { restartSessiond: "pi-web restart" } });
    const { page, recorded } = model(windows);
    const rows = group(page, "machine")?.rows ?? [];
    rows[0]?.action?.run();
    expect([rows.map((candidate) => candidate.title), recorded.restarts]).toEqual([["Restart both", "About this machine"], ["all"]]);
    const due = model({ ...windows, update: { kind: "restart-web", installed: "2", running: "1" } });
    group(due.page, "restart")?.actions?.[0]?.run();
    expect([group(due.page, "restart")?.rows.map((candidate) => candidate.id), due.recorded.restarts]).toEqual([["restart-web"], ["all"]]);
  });

  it("holds every row while one restart runs, and says under them that a restart did not start", () => {
    const held = model(status(), { restarting: true }).page;
    const failed = model(status(), { restartFailure: { title: "The restart did not finish", detail: "no service manager" } }).page;
    const due = model(status({ update: { kind: "restart-daemon", installed: "2", running: "1", required: true } }), { restartFailure: { title: "The restart did not finish", detail: "no service manager" } }).page;
    const ids = (page: typeof held): string[] => group(page, "machine")?.rows.map((candidate) => candidate.id) ?? [];
    expect(group(held, "machine")?.rows.slice(0, 3).map((candidate) => [candidate.action?.label, candidate.action?.disabled, candidate.action?.busy])).toEqual([["Restarting…", true, true], ["Restarting…", true, true], ["Restarting…", true, true]]);
    expect([ids(failed).includes("manual-restart-failure"), row(failed, "machine", "manual-restart-failure")?.title, row(failed, "machine", "manual-restart-failure")?.detail, ids(due).includes("manual-restart-failure")]).toEqual([true, "The restart did not finish", "no service manager", false]);
  });
});

describe("the number on Updates", () => {
  const badge = (value: PiWebStatusResponse): number => badgeCount({ piWebStatus: value } satisfies PluginRuntimeState);

  it("counts a new version only where its group asks", () => {
    const news = { update: { kind: "available", version: "2.202612.1" }, piPackages: listed([pkg("a", "newer"), pkg("b", "newer", { background: true })]) } as const;
    expect([
      badge(status({ ...news, updateModes: { piWeb: "ask", extensions: "ask" } })),
      badge(status({ ...news, updateModes: { piWeb: "quiet", extensions: "quiet" } })),
      badge(status({ update: { kind: "background", version: "2.202612.1" }, piPackages: listed([pkg("b", "newer", { background: true })]), updateModes: { piWeb: "auto", extensions: "auto" } })),
      badge(status({ update: { kind: "available", version: "2.202612.1" }, updateModes: { piWeb: "auto", extensions: "auto" } })),
    ]).toEqual([2, 0, 0, 1]);
  });

  it("always counts failures and a due restart, in Quiet too", () => {
    const quiet = { updateModes: { piWeb: "quiet", extensions: "quiet" } } as const;
    expect([
      badge(status({ ...quiet, update: { kind: "failed", version: "2", at: "x", reason: "r" } })),
      badge(status({ ...quiet, waitingForDaemonRestart: ["Goal"] })),
      badge(status({ ...quiet, update: { kind: "restart-daemon", installed: "2", running: "1", required: false } })),
      badge(status({ ...quiet, update: { kind: "restart-daemon", installed: "2", running: "1", required: false, overdue: true } })),
      badge(status({ ...quiet, messages: [{ id: "sessiond-unavailable", severity: "warning", title: "t", body: "b" }, { id: "pi-packages-update-failed", severity: "warning", title: "t", body: "b" }] })),
    ]).toEqual([1, 1, 0, 1, 2]);
  });

  it("counts every message from a PI WEB older than the update state", () => {
    const older = status({ messages: [{ id: "a", severity: "info", title: "t", body: "b" }] });
    delete older.update;
    expect(badge(older)).toBe(1);
  });
});
