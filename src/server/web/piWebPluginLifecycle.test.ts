import { describe, expect, it } from "vitest";
import type { PiWebPluginCatalogEntry, PiWebPluginCatalogSnapshot } from "../shared/piWebPluginCatalog.js";
import { reconcilePiWebPluginLifecycle } from "./piWebPluginLifecycle.js";
import type { ServerPluginRuntimeRecord } from "../shared/plugins/serverPluginRuntime.js";
import { createWorkspaceProviderRuntimeSnapshot } from "../shared/workspaces/workspaceCatalog.js";

describe("PI WEB plugin desired/active lifecycle reconciliation", () => {
  it("publishes browser-only changes immediately but pairs dual entries only with the active compatible snapshot", () => {
    const desired = snapshot([
      entry("browser-on", { browser: "browser-1" }),
      entry("browser-off", { browser: "browser-1", enabled: false }),
      entry("became-browser-only", { browser: "browser-1" }),
      entry("active-dual", { browser: "browser-1", server: "server-1" }),
      entry("desired-off-active", { browser: "browser-1", server: "server-1", enabled: false }),
      entry("stale-server", { browser: "browser-2", server: "server-2" }),
      entry("stale-browser", { browser: "browser-2", server: "server-1" }),
      entry("stale-settings", { browser: "browser-1", server: "server-1", settingsRevision: "settings-2" }),
      entry("stale-source", { browser: "browser-1", server: "server-1" }),
      entry("failed", { browser: "browser-1", server: "server-1" }),
      entry("health-threw", { browser: "browser-1", server: "server-1" }),
      entry("incompatible", { browser: "browser-1", server: "server-1" }),
      entry("missing", { browser: "browser-1", server: "server-1" }),
    ]);
    const records = [
      record("active-dual", "active"),
      record("became-browser-only", "active"),
      record("desired-off-active", "active"),
      record("stale-server", "active", { moduleRevision: "server-1", browserRevision: "browser-2" }),
      record("stale-browser", "active", { browserRevision: "browser-1" }),
      record("stale-settings", "active"),
      record("stale-source", "active", { source: "another-package" }),
      record("failed", "failed", { phase: "start", message: "startup exploded" }),
      record("health-threw", "active"),
      record("incompatible", "incompatible", { phase: "validate", message: "future API" }),
      record("active-only", "active"),
    ];
    const runtime = createWorkspaceProviderRuntimeSnapshot(records, [
      { pluginId: "active-dual", health: { status: "healthy", details: { token: "must-not-leak" } } },
      { pluginId: "desired-off-active", health: { status: "degraded", message: "limited" } },
      { pluginId: "stale-server", health: { status: "healthy" } },
      { pluginId: "stale-browser", health: { status: "healthy" } },
      { pluginId: "stale-settings", health: { status: "healthy" } },
      { pluginId: "stale-source", health: { status: "healthy" } },
      { pluginId: "failed", health: { status: "unhealthy", message: "not available" } },
      { pluginId: "health-threw", health: { status: "unhealthy", message: "Health check failed" }, phase: "health", error: "probe exploded" },
      { pluginId: "active-only", health: { status: "healthy" } },
    ]);

    const reconciled = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: runtime } }, moduleUrl);

    expect(reconciled.browserPlugins.map(({ plugin }) => plugin.id)).toEqual(["active-dual", "became-browser-only", "browser-on", "desired-off-active"]);
    expect(reconciled.browserPlugins.find(({ plugin }) => plugin.id === "active-dual")?.backendRevision).toBe("server-1");
    expect(reconciled.browserPlugins.find(({ plugin }) => plugin.id === "became-browser-only")).not.toHaveProperty("backendRevision");
    expect(reconciled.waitingForDaemon).toEqual(["Missing", "Stale browser", "Stale server", "Stale settings", "Stale source"]);
    expect(plugin(reconciled, "active-dual").server?.health).toEqual({ status: "healthy" });
    expect(plugin(reconciled, "became-browser-only")).toMatchObject({
      server: { state: "active", staleRevision: true, restartRequired: true },
    });
    expect(plugin(reconciled, "desired-off-active")).toMatchObject({
      enabled: false,
      server: { state: "active", health: { status: "degraded" }, restartRequired: true, staleRevision: false },
    });
    expect(plugin(reconciled, "stale-server").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(plugin(reconciled, "stale-browser").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(plugin(reconciled, "stale-settings").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(plugin(reconciled, "stale-source").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(plugin(reconciled, "failed").server).toMatchObject({ state: "failed", phase: "start", message: "startup exploded", restartRequired: true });
    expect(plugin(reconciled, "health-threw").server).toMatchObject({ state: "active", phase: "health", message: "probe exploded", health: { status: "unhealthy" } });
    expect(plugin(reconciled, "incompatible").server).toMatchObject({ state: "incompatible", phase: "validate", message: "future API", restartRequired: true });
    expect(plugin(reconciled, "missing").server).toMatchObject({ state: "missing", restartRequired: true });
    expect(plugin(reconciled, "active-only")).toMatchObject({ discovered: false, enabled: false, server: { state: "active", restartRequired: true } });
    expect(reconciled.response.serverRuntime).toMatchObject({ status: "available", restartRequired: true });
  });

  it.each(["bundled-only", "none"] as const)("surfaces %s safe mode, disabled state, conflicts, and secret-free recovery commands", (safeStart) => {
    const desired = snapshot(
      [entry("conflicted", { browser: "browser-1", server: "server-1" })],
      [{ code: "duplicate-id", source: "desired-copy", message: "Duplicate PI WEB plugin id: conflicted", pluginId: "conflicted" }],
    );
    const runtime = createWorkspaceProviderRuntimeSnapshot(
      [record("conflicted", "disabled", { message: `disabled by ${safeStart} safe start` })],
      [],
      safeStart,
      [{ code: "duplicate-id", source: "active-copy", message: "Duplicate PI WEB plugin id: conflicted", pluginId: "conflicted" }],
    );

    const reconciled = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: runtime } }, moduleUrl, safeStart);
    const conflicted = plugin(reconciled, "conflicted");

    expect(reconciled.browserPlugins).toEqual([]);
    expect(conflicted).toMatchObject({ conflict: true, server: { state: "disabled", restartRequired: false } });
    expect(reconciled.response.diagnostics).toEqual([
      expect.objectContaining({ kind: "conflict", snapshot: "desired", pluginId: "conflicted" }),
      expect.objectContaining({ kind: "conflict", snapshot: "active", pluginId: "conflicted" }),
    ]);
    expect(reconciled.response.serverRuntime).toMatchObject({ status: "available", safeStart, desiredSafeStart: safeStart, restartRequired: false });
    expect(conflicted.server?.disableCommand).toBe("pi-web plugins disable conflicted --restart");
    expect(Object.values(reconciled.response.serverRuntime.recovery).join("\n")).not.toMatch(/token|authorization|bearer/iu);
  });

  it("infers disabled server state when no-server-plugin safe start bypassed catalog discovery", () => {
    const desired = snapshot([entry("suppressed", { browser: "browser-1", server: "server-1" })]);
    const runtime = createWorkspaceProviderRuntimeSnapshot([], [], "none");

    const reconciled = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: runtime } }, moduleUrl, "none");

    expect(reconciled.browserPlugins).toEqual([]);
    expect(plugin(reconciled, "suppressed").server).toMatchObject({ state: "disabled", restartRequired: false });
    expect(reconciled.response.serverRuntime).toMatchObject({ safeStart: "none", desiredSafeStart: "none", restartRequired: false });

    const clearing = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: runtime } }, moduleUrl, "off");
    expect(plugin(clearing, "suppressed").server).toMatchObject({ state: "disabled", restartRequired: true });
    expect(clearing.response.serverRuntime).toMatchObject({ safeStart: "none", desiredSafeStart: "off", restartRequired: true });
  });

  it.each(["unavailable", "incompatible"] as const)("keeps browser-only plugins available while withholding server-backed plugins when sessiond is %s", (status) => {
    const desired = snapshot([
      entry("browser-only", { browser: "browser-1" }),
      entry("server-backed", { browser: "browser-1", server: "server-1" }),
    ]);

    const reconciled = reconcilePiWebPluginLifecycle(
      desired,
      { status, message: status === "unavailable" ? "connect ECONNREFUSED" : "unsupported protocol" },
      moduleUrl,
    );

    expect(reconciled.browserPlugins.map(({ plugin }) => plugin.id)).toEqual(["browser-only"]);
    expect(plugin(reconciled, "server-backed").server).toMatchObject({ state: "unknown", restartRequired: false });
    expect(reconciled.response.serverRuntime).toMatchObject({ status });
    expect(typeof reconciled.response.serverRuntime.message).toBe("string");
  });

  it("judges a web-addressed plugin by the web snapshot even while the daemon is unavailable", () => {
    const desired = snapshot([
      entry("web-hosted", { browser: "browser-1", server: "server-1", runs: "web" }),
      entry("daemon-hosted", { browser: "browser-1", server: "server-1" }),
    ]);
    const webRuntime = createWorkspaceProviderRuntimeSnapshot(
      [record("web-hosted", "active")],
      [{ pluginId: "web-hosted", health: { status: "healthy" } }],
    );

    const reconciled = reconcilePiWebPluginLifecycle(
      desired,
      { status: "unavailable", message: "connect ECONNREFUSED", views: { web: webRuntime } },
      moduleUrl,
    );

    expect(plugin(reconciled, "web-hosted").server).toMatchObject({ state: "active", restartRequired: false });
    expect(plugin(reconciled, "web-hosted").server?.activeRevision).toBe("server-1");
    expect(plugin(reconciled, "daemon-hosted").server).toMatchObject({ state: "unknown" });
    expect(reconciled.response.serverRuntime).toMatchObject({ status: "unavailable" });
    expect(reconciled.browserPlugins.map(({ plugin }) => plugin.id)).toEqual(["web-hosted"]);
  });

  it("reports a web-addressed plugin restart-required against the web snapshot alone", () => {
    const desired = snapshot([
      entry("web-stale", { browser: "browser-1", server: "server-2", runs: "both" }),
      entry("daemon-current", { browser: "browser-1", server: "server-1" }),
    ]);
    const daemonRuntime = createWorkspaceProviderRuntimeSnapshot(
      [record("daemon-current", "active"), record("web-stale", "active", { moduleRevision: "server-2" })],
      [],
    );
    const webRuntime = createWorkspaceProviderRuntimeSnapshot(
      [record("web-stale", "active", { moduleRevision: "server-1" })],
      [],
    );

    const reconciled = reconcilePiWebPluginLifecycle(
      desired,
      { status: "available", views: { daemon: daemonRuntime, web: webRuntime } },
      moduleUrl,
    );

    expect(plugin(reconciled, "web-stale").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(plugin(reconciled, "daemon-current").server).toMatchObject({ state: "active", restartRequired: false });
    expect(reconciled.response.serverRuntime).toMatchObject({ status: "available", restartRequired: true });
  });

  it("treats a safe-start mismatch in either process as restart-required", () => {
    const desired = snapshot([entry("web-hosted", { browser: "browser-1", server: "server-1", runs: "web" })]);
    const daemonRuntime = createWorkspaceProviderRuntimeSnapshot([], [], "none");
    const webRuntime = createWorkspaceProviderRuntimeSnapshot([], [], "bundled-only");

    const reconciled = reconcilePiWebPluginLifecycle(
      desired,
      { status: "available", views: { daemon: daemonRuntime, web: webRuntime } },
      moduleUrl,
      "none",
    );

    expect(reconciled.response.serverRuntime).toMatchObject({ safeStart: "none", restartRequired: true });
  });

  it("does not report restart-required when both processes already apply the desired safe start", () => {
    const desired = snapshot([entry("web-hosted", { browser: "browser-1", server: "server-1", runs: "web" })]);
    const daemonRuntime = createWorkspaceProviderRuntimeSnapshot([], [], "none");
    const webRuntime = createWorkspaceProviderRuntimeSnapshot([], [], "none");

    const reconciled = reconcilePiWebPluginLifecycle(
      desired,
      { status: "available", views: { daemon: daemonRuntime, web: webRuntime } },
      moduleUrl,
      "none",
    );

    expect(reconciled.response.serverRuntime).toMatchObject({ safeStart: "none", restartRequired: false });
  });

  it("requires both processes to be current before publishing a both-addressed browser module", () => {
    const desired = snapshot([entry("dual", { browser: "browser-1", server: "server-1", runs: "both" })]);
    const freshDaemon = createWorkspaceProviderRuntimeSnapshot(
      [record("dual", "active")],
      [{ pluginId: "dual", health: { status: "healthy" } }],
    );
    const freshWeb = createWorkspaceProviderRuntimeSnapshot(
      [record("dual", "active")],
      [{ pluginId: "dual", health: { status: "healthy" } }],
    );
    const staleDaemon = createWorkspaceProviderRuntimeSnapshot(
      [record("dual", "active", { moduleRevision: "server-0" })],
      [{ pluginId: "dual", health: { status: "healthy" } }],
    );
    const failedWeb = createWorkspaceProviderRuntimeSnapshot(
      [record("dual", "failed", { phase: "start", message: "startup exploded" })],
      [],
    );

    const bothFresh = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: freshDaemon, web: freshWeb } }, moduleUrl);
    expect(plugin(bothFresh, "dual").server).toMatchObject({ state: "active", staleRevision: false, restartRequired: false });
    expect(bothFresh.browserPlugins.map(({ plugin }) => plugin.id)).toEqual(["dual"]);

    const daemonStale = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: staleDaemon, web: freshWeb } }, moduleUrl);
    expect(plugin(daemonStale, "dual").server).toMatchObject({ state: "active", staleRevision: true, restartRequired: true });
    expect(daemonStale.browserPlugins).toEqual([]);

    const daemonMissing = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { web: freshWeb } }, moduleUrl);
    expect(plugin(daemonMissing, "dual").server).toMatchObject({ state: "missing", restartRequired: true });
    expect(plugin(daemonMissing, "dual").server?.activeRevision).toBe("server-1");

    const webFailed = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon: freshDaemon, web: failedWeb } }, moduleUrl);
    expect(plugin(webFailed, "dual").server).toMatchObject({ state: "failed", restartRequired: true, message: "startup exploded" });
    expect(webFailed.browserPlugins).toEqual([]);
  });

  it("names the plugins whose page a daemon restart brings back, by their server half's name, and only those", () => {
    const desired = snapshot([
      entry("background-runs", { browser: "browser-2", server: "server-2" }),
      entry("on-web", { browser: "browser-2", server: "server-2", runs: "web" }),
      entry("on-both", { browser: "browser-1", server: "server-2", runs: "both" }),
      entry("both-stale", { browser: "browser-1", server: "server-2", runs: "both" }),
      entry("turned-off", { browser: "browser-2", server: "server-2", enabled: false }),
      entry("enabled-since", { browser: "browser-1", server: "server-1" }),
      entry("server-only", { server: "server-2" }),
      entry("claimed-twice", { browser: "browser-2", server: "server-2" }),
      entry("updates", { browser: "browser-2" }),
    ], [{ code: "duplicate-id", source: "another-package", message: "Duplicate PI WEB plugin id: claimed-twice", pluginId: "claimed-twice" }]);
    const daemon = createWorkspaceProviderRuntimeSnapshot([
      record("background-runs", "active", { name: "Background runs" }),
      record("on-both", "active", { runs: "both" }),
      record("both-stale", "active", { runs: "both" }),
      record("turned-off", "active"),
      record("enabled-since", "disabled"),
      record("server-only", "active"),
      record("claimed-twice", "active"),
      record("updates", "active", { name: "Updates" }),
    ], []);
    const web = createWorkspaceProviderRuntimeSnapshot([
      record("on-web", "active", { runs: "web" }),
      record("on-both", "active", { runs: "both", moduleRevision: "server-2" }),
      record("both-stale", "active", { runs: "both" }),
    ], []);

    const reconciled = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { daemon, web } }, moduleUrl);
    const unavailable = reconcilePiWebPluginLifecycle(desired, { status: "unavailable", message: "daemon down", views: { web } }, moduleUrl);

    expect({
      waiting: reconciled.waitingForDaemon,
      published: reconciled.browserPlugins.map(({ plugin }) => plugin.id),
      whileTheDaemonIsDown: unavailable.waitingForDaemon,
    }).toEqual({
      waiting: ["Background runs", "Enabled since", "On both"],
      published: ["updates"],
      whileTheDaemonIsDown: [],
    });
  });

  it("renders a web-only record of a since-removed plugin as undiscovered", () => {
    const desired = snapshot([]);
    const webRuntime = createWorkspaceProviderRuntimeSnapshot(
      [record("gone", "active", { runs: "web" })],
      [{ pluginId: "gone", health: { status: "healthy" } }],
    );

    const reconciled = reconcilePiWebPluginLifecycle(desired, { status: "available", views: { web: webRuntime } }, moduleUrl);

    expect(plugin(reconciled, "gone")).toMatchObject({ id: "gone", discovered: false, enabled: false });
    expect(plugin(reconciled, "gone").server).toMatchObject({ state: "active", restartRequired: true });
  });
});

function entry(
  id: string,
  options: { browser?: string; server?: string; enabled?: boolean; settingsRevision?: string; runs?: "daemon" | "web" | "both" } = {},
): PiWebPluginCatalogEntry {
  return {
    id,
    packageRoot: `/plugins/${id}`,
    ...(options.browser === undefined ? {} : { browserModule: { path: "browser.js", filePath: `/plugins/${id}/browser.js`, revision: options.browser } }),
    ...(options.server === undefined ? {} : { serverModule: { path: "server.js", filePath: `/plugins/${id}/server.js`, revision: options.server } }),
    ...(options.runs === undefined ? {} : { runs: options.runs }),
    source: "fixture",
    scope: "local",
    machineSpecific: options.browser !== undefined && options.server !== undefined,
    enabled: options.enabled ?? true,
    settings: {},
    settingsRevision: options.settingsRevision ?? "settings-1",
  };
}

function record(
  pluginId: string,
  state: ServerPluginRuntimeRecord["state"],
  patch: Partial<ServerPluginRuntimeRecord> = {},
): ServerPluginRuntimeRecord {
  return {
    pluginId,
    source: "fixture",
    scope: "local",
    moduleRevision: "server-1",
    browserRevision: "browser-1",
    settingsRevision: "settings-1",
    machineSpecific: true,
    state,
    ...patch,
  };
}

function snapshot(
  plugins: PiWebPluginCatalogEntry[],
  diagnostics: PiWebPluginCatalogSnapshot["diagnostics"] = [],
): PiWebPluginCatalogSnapshot {
  return { plugins, diagnostics: [...diagnostics] };
}

function moduleUrl(value: PiWebPluginCatalogEntry): string {
  return `/pi-web-plugins/${value.id}/browser.js?v=${value.browserModule?.revision ?? "missing"}`;
}

function plugin(reconciled: ReturnType<typeof reconcilePiWebPluginLifecycle>, pluginId: string) {
  const value = reconciled.response.plugins.find(({ id }) => id === pluginId);
  if (value === undefined) throw new Error(`Missing reconciled plugin ${pluginId}`);
  return value;
}
