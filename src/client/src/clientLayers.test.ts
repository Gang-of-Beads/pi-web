import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { preProcessFile } from "typescript";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL(".", import.meta.url));
const lower = new Set(["api", "controllers", "runtime", "sync"]);

/** Existing bridges, not layer-wide exemptions. Remove each edge when its contract moves out of the UI. */
const bridges: Record<string, string[]> = {
  "controllers/sessionController.ts": ["components/shared", "plugins/pluginSessionCommands"],
  "frontends/bootFrontend.ts": ["components/PiWebApp"],
  "frontends/frontendConversation.ts": ["components/shared"],
  "frontends/frontendViews.ts": ["components/ExtensionDialogCard", "components/WorkspacePanel", "components/shared"],
  "frontends/pluginDialogLayer.ts": ["components/ModalSurface", "components/pluginDialogStyles", "components/shared", "components/uiShared"],
  "plugins/offeredPages.ts": ["components/ExtensionWidgetPage"],
  "plugins/pluginHostUi.ts": [
    "components/actionMenu", "components/disclosureIcon", "components/modalLayerRegistry", "components/pluginList/PluginList",
    "components/pluginUi/PluginButton", "components/pluginUi/PluginExpandableRow", "components/pluginUi/PluginMessageField",
    "components/pluginUi/PluginOutput", "components/pluginUi/PluginToggle", "components/shared", "components/uiIcons", "components/uiShared",
  ],
  "plugins/rendererViews.ts": ["components/shared"],
  "plugins/runAskedBy.ts": ["components/shared"],
  "runtime/conversationDelivery.ts": ["components/shared"],
  "runtime/machineCommandRuns.ts": ["plugins/types"],
  "runtime/terminalRuntime.ts": ["plugins/types"],
  "runtime/workspaceBackend.ts": ["plugins/types"],
  "sync/connectionSummary.ts": ["components/bannerHold"],
};

/** Direct edges include re-exports, dynamic imports with a literal name and erased type dependencies. */
function upwardImports(file: string, layer: string): string[] {
  const source = readFileSync(file, "utf8");
  const targets = new Set<string>();
  for (const { fileName } of preProcessFile(source, true, true).importedFiles) {
    if (!fileName.startsWith(".")) continue;
    const target = relative(root, resolve(dirname(file), fileName)).split(sep).join("/").replace(/\.[jt]s$/u, "");
    const [to] = target.split("/");
    if (to === layer) continue;
    if (to === "components" || to === "frontends" || (to === "plugins" && lower.has(layer))) targets.add(target);
  }
  return [...targets].sort();
}

it("keeps the runtime, controllers and plugin host from growing new UI dependencies", () => {
  const found: Record<string, string[]> = {};
  for (const layer of [...lower, "plugins", "frontends"]) {
    const files = readdirSync(resolve(root, layer), { encoding: "utf8", recursive: true }).filter(name => name.endsWith(".ts") && !name.includes(".test"));
    expect(files.length, layer).toBeGreaterThan(0);
    for (const name of files) {
      const file = resolve(root, layer, name);
      const edges = upwardImports(file, layer);
      if (edges.length > 0) found[relative(root, file).split(sep).join("/")] = edges;
    }
  }
  expect(found).toEqual(bridges);
});
