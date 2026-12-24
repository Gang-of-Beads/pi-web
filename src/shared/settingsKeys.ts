import type { PiWebConfigValues } from "./apiTypes.js";

/** Both writes edit the gateway file on a local machine. The machine route exposes only its own keys. */
export const MACHINE_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  "plugins", "pathAccess", "uploads", "maxUploadBytes", "logging", "agent", "updateCommand", "autoUpdate", "autoUpdatePackages", "updates",
] satisfies (keyof PiWebConfigValues)[]);

export const GATEWAY_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  ...MACHINE_SETTINGS_KEYS,
  "host", "port", "allowedHosts", "shortcuts", "listTiles", "environmentFacts", "piBuiltInExtensions",
]);
