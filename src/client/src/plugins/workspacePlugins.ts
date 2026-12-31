import { machineScopedPluginId } from "../../../shared/machinePluginIds";
import { isPiWebPluginId, isReservedPiWebPluginId, isWorkspacePluginAddress } from "../../../shared/pluginIds";
import { isSessionCommandList } from "../../../shared/pluginSessionCommandNames";
import { isRecord } from "../../../shared/unknownValues";
import { request } from "../api/http";
import { resourcePath } from "../api/resourceSessions";
import type { AppState } from "../appState";
import { directMachines } from "../directMachineUrl";
import { resolveAppUrl } from "../appUrl";
import { selectedMachineId } from "../controllers/types";
import { importPluginModule, parsePluginModule, resolvePluginModuleUrl } from "./external";
import type { PluginRegistry } from "./registry";

function parseWorkspaceManifest(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value["plugins"])) throw new Error("Invalid workspace manifest");
  const owner = value["owner"];
  return value["plugins"].map((item: unknown) => {
    if (!isRecord(item) || typeof owner !== "string" || !/^[a-f0-9]{64}$/u.test(owner)) throw new Error("Invalid workspace plugin");
    const id = item["id"];
    const address = item["address"];
    const path = item["path"];
    const revision = item["revision"];
    if (typeof id !== "string" || !isPiWebPluginId(id) || isReservedPiWebPluginId(id)
      || typeof address !== "string" || !isWorkspacePluginAddress(address) || address.slice(address.indexOf(".") + 1) !== id
      || typeof path !== "string" || !path.endsWith(".js") && !path.endsWith(".mjs")
      || typeof revision !== "string" || !/^sha256:[0-9a-f]{64}$/u.test(revision)) throw new Error("Invalid workspace plugin entry");
    const segments = path.split("/").map(decodeURIComponent);
    if (segments.some((s) => !s || /[/\\]/u.test(s) || s === "." || s === "..")) throw new Error("Invalid workspace module path");
    return {
      id, address, path: segments.map(encodeURIComponent).join("/"), revision,
      runtime: `project.${owner}.${id}`,
      ...(isRecord(item["settings"]) ? { settings: item["settings"] } : {}),
      ...(isSessionCommandList(item["sessionCommands"]) ? { sessionCommands: item["sessionCommands"] } : {}),
    };
  });
}

/** The registry serves one selected workspace. Retire old actions synchronously;
 * a late module evaluation cannot register after the user has left. */
export class WorkspacePlugins {
  private key: string | undefined;
  private pending?: AbortController;
  private readonly loaded = new Map<string, string>();

  constructor(
    private readonly registry: PluginRegistry,
    private readonly changed: () => void,
    private readonly failed: (machine: string, id: string, error: unknown) => void,
  ) {}

  select(state: AppState, force = false): void {
    const machine = selectedMachineId(state);
    const workspace = state.selectedWorkspace;
    const session = state.selectedSession;
    const sessionId = session && session.archived !== true && session.id === state.status?.sessionId ? session.id : undefined;
    const waiting = session !== undefined && session.archived !== true && sessionId === undefined && state.isOpeningSession;
    const key = workspace && workspace.cwdMissing !== true && !waiting
      ? JSON.stringify([machine, workspace.projectId, workspace.id, workspace.path, sessionId])
      : undefined;
    if (this.key === key && !force) return;
    this.pending?.abort();
    if (key !== this.key) this.clear();
    this.key = key;
    if (!workspace || key === undefined) return;
    const controller = new AbortController();
    this.pending = controller;
    const path = `${resourcePath(machine, workspace)}/workspace-plugins${sessionId !== undefined ? `?sessionId=${encodeURIComponent(sessionId)}` : ""}`;
    void this.load(machine, workspace.projectId, workspace.id, sessionId, path, controller.signal).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      this.clear();
      this.failed(machine, "workspace", error);
      this.changed();
    });
  }

  dispose(): void {
    this.pending?.abort();
    this.clear();
  }

  private clear(): void {
    for (const id of this.loaded.keys()) this.registry.disposePlugin(id);
    this.loaded.clear();
  }

  private async load(machineId: string, projectId: string, workspaceId: string, sessionId: string | undefined, path: string, signal: AbortSignal): Promise<void> {
    const entries = await request(path, parseWorkspaceManifest, { signal, cache: "no-store" }, "isolated");
    const retired = () => signal.aborted;
    if (retired()) return;
    const keep = new Map(entries.map((item) => [item.runtime, item.address]));
    let changed = false;
    for (const [id, address] of this.loaded) {
      if (keep.get(id) === address) continue;
      this.registry.disposePlugin(id);
      this.loaded.delete(id);
      changed = true;
    }
    for (const entry of entries) {
      if (this.loaded.has(entry.runtime) || retired()) continue;
      const direct = directMachines().has(machineId);
      const asset = machineId === "local" || direct ? entry.address : machineScopedPluginId(machineId, entry.address);
      const manifest = direct ? `api/machines/${encodeURIComponent(machineId)}/pi-web-plugins/manifest.json` : "pi-web-plugins/manifest.json";
      const url = resolvePluginModuleUrl(`./${encodeURIComponent(asset)}/${entry.path}?v=${encodeURIComponent(entry.revision)}`, resolveAppUrl(manifest));
      try {
        const plugin = parsePluginModule(await importPluginModule(url), url);
        if (retired()) return;
        this.registry.register({
          id: entry.runtime, sourcePluginId: entry.id, machineId, machineSpecific: true, plugin,
          workspaceBinding: { address: entry.address, machineId, projectId, workspaceId, sessionId },
          ...(entry.settings ? { settings: entry.settings } : {}),
          ...(entry.sessionCommands ? { sessionCommands: entry.sessionCommands } : {}),
        });
        this.loaded.set(entry.runtime, entry.address);
        changed = true;
      } catch (error) {
        if (!retired()) this.failed(machineId, entry.id, error);
      }
    }
    if (changed && !retired()) this.changed();
  }
}
