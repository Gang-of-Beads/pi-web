import type { PiWebStatusResponse } from "@gang-of-beads/pi-web/plugin-api";

/**
 * The machine's automatic update, as the Updates page and the pop-up say it. The switch is the
 * machine's own (`autoUpdate` in its config); the machine does the updating, in the background.
 */

export type AutoUpdateState = "on" | "off" | "unavailable" | "unknown";

/** `unknown` for a PI WEB older than the switch, which a status does not tell from one that has it off. */
export function autoUpdateState(status: PiWebStatusResponse): AutoUpdateState {
  if (status.autoUpdate === undefined) return "unknown";
  if (status.commands.autoUpdate === undefined || status.commands.autoUpdate === "") return "unavailable";
  return status.autoUpdate.enabled ? "on" : "off";
}

export const AUTO_UPDATE_WORDS: Readonly<Record<Exclude<AutoUpdateState, "unknown">, { value: string; detail: string }>> = {
  on: { value: "On", detail: "A new release is installed in the background: no question, no pop-up. PI WEB leaves the session daemon and its sessions running; it keeps the old version until you restart it." },
  off: { value: "Off", detail: "PI WEB asks before it updates. Turn this on to have new releases installed in the background." },
  unavailable: { value: "Not available", detail: "This machine has no update it can run in the background. That takes PI WEB running under its own service, from an npm install or with an update command; Windows and Docker have none." },
};

/** Saves the switch in the machine's config through the host, which resolves the path. */
export function saveAutoUpdate(fetchJson: (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>, machineId: string, enabled: boolean): Promise<unknown> {
  return fetchJson(`api/machines/${encodeURIComponent(machineId)}/config`, { method: "PUT", body: { config: { autoUpdate: enabled } } });
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** Whether the pop-up may offer to turn the automatic update on: the machine has one, and it is off. Read from an unparsed status. */
export function autoUpdateOffered(status: unknown): boolean {
  const command = field(field(status, "commands"), "autoUpdate");
  return field(field(status, "autoUpdate"), "enabled") === false && typeof command === "string" && command !== "";
}

/** How long a started background update gets before a version still not installed counts as one that did not work. */
export const AUTO_UPDATE_GRACE_MS = 60 * 60 * 1000;

/**
 * Whether the background update did not install the newest release: it was started for that
 * version over an hour ago and the release is still newer than what runs. Read from an unparsed status.
 */
export function autoUpdateStalled(status: unknown, now: number): boolean {
  const attempted = field(field(status, "autoUpdate"), "attempted");
  const release = field(status, "release");
  const at = Date.parse(String(field(attempted, "at")));
  return field(release, "updateAvailable") === true && field(attempted, "version") === field(release, "latestVersion") && now - at > AUTO_UPDATE_GRACE_MS;
}

/**
 * Whether the machine updates itself, so there is nothing to ask: the switch is on, it has an
 * update to run, and that update has not already failed for the newest release. Read from an unparsed status.
 */
export function autoUpdateRuns(status: unknown, now: number): boolean {
  const command = field(field(status, "commands"), "autoUpdate");
  return field(field(status, "autoUpdate"), "enabled") === true && typeof command === "string" && command !== "" && !autoUpdateStalled(status, now);
}
