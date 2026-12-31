import type { Settings, SettingsPatch, SettingsSnapshot, SettingsTarget, SettingsValues } from "../../../core.js";
import type { PiWebConfigResponse } from "../../../shared/apiTypes";
import { configResponseHasServerSettings, isJsonSettingsObject, publicPiWebConfig, targetSupportsServerSettings } from "../../../shared/pluginConfigPrivacy";
import { GATEWAY_SETTINGS_KEYS, MACHINE_SETTINGS_KEYS } from "../../../shared/settingsKeys";
import { canonicalJson, getString, isRecord } from "../../../shared/unknownValues";
import { configApi } from "../api/clients";
import { InstantRefusal } from "../instantActions";
import { deepFrozen } from "../runtime/deepFrozen";
import { nonblank, perform } from "./operation";

function publicPatch(patch: SettingsPatch, machineId: string | undefined): SettingsPatch {
  const keys = machineId === undefined ? GATEWAY_SETTINGS_KEYS : MACHINE_SETTINGS_KEYS;
  if (!isJsonSettingsObject(patch) || Object.keys(patch).some(key => !keys.has(key)) || configResponseHasServerSettings({ config: patch })) {
    throw new InstantRefusal("Supply public JSON settings that can be saved for this target.");
  }
  if (patch.plugins !== undefined && !isRecord(patch.plugins)) throw new InstantRefusal("Supply a plugin map.");
  return structuredClone(patch);
}

function updatedConfig(previous: SettingsValues, { host, port, ...changes }: SettingsPatch, machineId: string | undefined): SettingsValues {
  if (changes.plugins !== undefined) {
    const plugins = { ...previous.plugins };
    for (const [pluginId, update] of Object.entries(changes.plugins)) {
      if (!isRecord(update)) throw new InstantRefusal("Invalid public plugin settings.");
      Object.defineProperty(plugins, pluginId, { enumerable: true, value: { ...plugins[pluginId], ...update } });
    }
    changes.plugins = plugins;
  }
  if (machineId !== undefined) return changes;
  const next = { ...previous, ...changes };
  if (host === null) delete next.host;
  else if (host !== undefined) next.host = host;
  if (port === null) delete next.port;
  else if (port !== undefined) next.port = port;
  return next;
}

/** A gateway PUT replaces the whole config; a machine PUT patches keys. Neither may accidentally save a stale editor over another writer. */
export function clientSettings(listed: (machineId: string) => boolean, signal: AbortSignal): Settings {
  const available = (id: string | undefined) => id === undefined || listed(id);
  const saving = new Set<string>();
  function snapshot(id: string | undefined, response: PiWebConfigResponse): SettingsSnapshot {
    const target: SettingsTarget = id === undefined ? "gateway" : Object.freeze({ machineId: id });
    const writable = targetSupportsServerSettings(response);
    const previous = publicPiWebConfig(response.config);
    const baseline = JSON.stringify(canonicalJson(previous));
    const fileKey = id ?? "local";
    let submitted = false;
    return Object.freeze<SettingsSnapshot>({
      target, writable, exists: response.exists, path: response.path,
      envOverrides: Object.freeze({ ...response.envOverrides }),
      config: deepFrozen(previous),
      effectiveConfig: deepFrozen(publicPiWebConfig(response.effectiveConfig)),
      save: async patch => {
        if (!writable) return { kind: "unsupported" };
        return perform(signal, !submitted && !saving.has(fileKey) && available(id), async () => {
          const changes = publicPatch(patch, id);
          submitted = true;
          saving.add(fileKey);
          try {
            const current = await configApi.config(id, signal);
            const config = publicPiWebConfig(current.config);
            if (signal.aborted || !available(id) || !targetSupportsServerSettings(current) || JSON.stringify(canonicalJson(config)) !== baseline) {
              throw new InstantRefusal("Settings changed. Read the current settings before saving.");
            }
            const next = updatedConfig(config, changes, id);
            const answer = await configApi.saveConfig(next, id);
            if (!targetSupportsServerSettings(answer)) throw new Error("The machine did not confirm private settings preservation.");
            return snapshot(id, answer);
          } finally {
            saving.delete(fileKey);
          }
        });
      },
    });
  }
  return Object.freeze<Settings>({
    read: target => {
      const id = getString(target, "machineId");
      return perform(signal, target === "gateway" || (nonblank(id) && listed(id)), async () => snapshot(id, await configApi.config(id, signal)));
    },
    shareTheme: theme => perform(signal, theme === null || (isRecord(theme) && nonblank(theme.themeId) && typeof theme.auto === "boolean"), async () => snapshot(undefined, await configApi.saveSharedTheme(theme))),
  });
}
