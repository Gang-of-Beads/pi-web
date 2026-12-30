import { join } from "node:path";
import { errorMessage } from "../../../shared/unknownValues.js";
import { computePiWebPluginPackageRevision, DefaultPiPackageProvider, PiWebPluginCatalog, type PiWebPluginCatalogEntry } from "../../shared/piWebPluginCatalog.js";
import { projectPluginRoots } from "../../shared/plugins/projectPluginRoots.js";
import type { ModuleLease, RevisionDirectories } from "../../shared/plugins/revisionDirectories.js";
import { workspacePolicy } from "./projectPluginPolicy.js";

function workspaceCatalog(root: string, agentDir: string) {
  return new PiWebPluginCatalog({
    roots: [],
    projectPlugins: () => projectPluginRoots({ projectPaths: () => [root], agentDir: () => agentDir }),
    packageProvider: new DefaultPiPackageProvider(root, agentDir, "project"),
    configProvider: () => workspacePolicy(root),
  }).snapshot();
}

/** Pin files at session load, not at first browser visit. Nothing is executed
 * until the daemon verifies the registered workspace and its current trust. */
export class WorkspaceSources {
  readonly plugins: PiWebPluginCatalogEntry[] = [];
  readonly diagnostics: string[] = [];
  readonly leases = new Map<string, ModuleLease>();

  static async capture(root: string, agentDir: string, versions: RevisionDirectories): Promise<WorkspaceSources> {
    const result = new WorkspaceSources();
    try {
      const snapshot = await workspaceCatalog(root, agentDir);
      result.diagnostics.push(...snapshot.diagnostics.map((d) => d.message));
      for (const entry of snapshot.plugins) {
        try {
          const path = entry.packageRoot;
          const lease = result.leases.get(path) ?? await versions.acquire(path, entry.browserModule?.revision ?? entry.serverModule?.revision);
          result.leases.set(path, lease);
          result.plugins.push({
            ...entry, packageRoot: lease.root,
            ...(entry.browserModule && { browserModule: { ...entry.browserModule, revision: await computePiWebPluginPackageRevision(lease.root) } }),
            ...(entry.browserRoot && { browserRoot: { ...entry.browserRoot, directoryPath: join(lease.root, entry.browserRoot.path) } }),
          });
        } catch (error) {
          result.diagnostics.push(`${entry.id}: ${errorMessage(error)}`);
        }
      }
    } catch (error) {
      result.diagnostics.push(errorMessage(error));
    }
    return result;
  }

  identity(): string {
    return JSON.stringify([this.plugins.map((p) => [p.id, p.source, p.enabled, p.settingsRevision]),
      [...this.leases.values()].map((lease) => lease.revision), this.diagnostics]);
  }

  release(): void {
    for (const lease of this.leases.values()) lease.release();
    this.leases.clear();
  }
}
