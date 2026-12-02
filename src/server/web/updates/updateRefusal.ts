import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";
import { activityNames } from "../../shared/runningSessions.js";

/**
 * Why the machine's state refuses an update a reader asked for, as Settings → Machines offers it
 * (`fleetMachineOffer.ts`): one under way, a version installed and waiting for a restart, a machine
 * that updates by hand, or nothing newer. Not knowing (a failed or skipped release check) refuses
 * nothing.
 */
export function updateRefusal(status: PiWebStatusResponse): string | undefined {
  return stateRefusal(status) ?? windowsBusyRefusal(status) ?? windowsVersionRefusal(status);
}

/** Windows installs exactly the version it was asked for (`windowsSelfUpdate.ts`): without a release check that named one, it would only reinstall the one it has. */
function windowsVersionRefusal(status: PiWebStatusResponse): string | undefined {
  return status.components.web.platform === "win32" && status.release.latestVersion === undefined ? "the newest release is not known; check for updates first" : undefined;
}

/**
 * Windows stops PI WEB to update it (`windowsSelfUpdate.ts`), so an update starts there only while no
 * session runs (owner, 2026-12-01, D1b) and no terminal is open, which the stop would close (owner,
 * 2026-12-02); a daemon that does not say what runs is not taken as idle.
 */
export function windowsBusyRefusal(status: Partial<Pick<PiWebStatusResponse, "components" | "runningSessions" | "openTerminals">>): string | undefined {
  if (status.components?.web.platform !== "win32") return undefined;
  const running = activityNames(status);
  if (running === undefined) return "PI WEB stops while it updates on Windows, and the session daemon did not say whether a session is running or a terminal is open";
  if (running.length === 0) return undefined;
  return `PI WEB stops while it updates on Windows; try again once nothing runs there (now: ${running.join(", ")})`;
}

function stateRefusal(status: PiWebStatusResponse): string | undefined {
  const update = status.update;
  if (update === undefined) return undefined;
  switch (update.kind) {
    case "updating": return `an update to ${update.version} is already under way`;
    case "restart-web":
    case "restart-daemon": return `PI WEB ${update.installed} is already installed; restart PI WEB to finish`;
    case "manual": return "this machine updates by hand";
    case "current": return "there is nothing to install: this is the newest release";
    case "available":
    case "failed":
    case "background":
    case "unknown": return undefined;
  }
}
