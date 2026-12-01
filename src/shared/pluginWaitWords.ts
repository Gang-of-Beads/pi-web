/**
 * "Updates waits", "Updates and Goals wait": the plugins that wait for a restart, as the strip and
 * the Updates page's message both say it (owner, 2026-12-01: name the plugin that waits).
 */
export function pluginsWait(names: readonly string[]): string {
  if (names.length <= 1) return `${names[0] ?? "A plugin"} waits`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""} wait`;
}
