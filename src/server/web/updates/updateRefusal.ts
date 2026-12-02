import type { PiWebStatusResponse } from "../../../shared/apiTypes.js";

/**
 * Why the machine's state refuses an update a reader asked for, as Settings → Machines offers it
 * (`fleetMachineOffer.ts`): one under way, a version installed and waiting for a restart, a machine
 * that updates by hand, or nothing newer. Not knowing (a failed or skipped release check) refuses
 * nothing.
 */
export function updateRefusal(status: PiWebStatusResponse): string | undefined {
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
