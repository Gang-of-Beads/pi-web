import { describe, expect, it } from "vitest";
import type { PiWebStatusResponse } from "../../shared/apiTypes";
import type { PiWebUpdateState } from "../../shared/pluginApiTypes";
import { fleetMachineOffer } from "./fleetMachineOffer";

function status(update: PiWebUpdateState | undefined, withCommand = true): PiWebStatusResponse {
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt: "2026-11-30T00:00:00.000Z",
    components: {
      web: { component: "web", label: "Web/UI", stale: false, available: true, serviceRestart: "runs-under-service" },
      sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true, serviceRestart: "runs-under-service" },
    },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false },
    commands: withCommand ? { update: "pi-web update" } : {},
    ...(update === undefined ? {} : { update }),
    messages: [],
  };
}

const AT = "2026-11-30T00:00:00.000Z";

describe("the fleet row's Update, by the machine's state", () => {
  it.each([
    [{ kind: "available", version: "2.0.0" }, true],
    [{ kind: "background", version: "2.0.0" }, true],
    [{ kind: "failed", version: "2.0.0", at: AT, reason: "exit 1" }, true],
    [{ kind: "unknown", reason: "not-checked" }, true],
    [{ kind: "updating", version: "2.0.0", startedAt: AT, by: "reader" }, false],
    [{ kind: "manual", version: "2.0.0" }, false],
    [{ kind: "restart-web", installed: "2.0.0", running: "1.0.0" }, false],
    [{ kind: "restart-daemon", installed: "2.0.0", running: "1.0.0", required: false }, false],
    [{ kind: "current" }, false],
  ] as const)("%o offers Update: %s", (update, offered) => {
    expect(fleetMachineOffer({ kind: "read", status: status(update) }).update).toBe(offered);
  });

  it("goes by the command alone for a machine older than the state, and withholds it with a note when there is none", () => {
    expect(fleetMachineOffer({ kind: "read", status: status(undefined) }).update).toBe(true);
    const offer = fleetMachineOffer({ kind: "read", status: status({ kind: "available", version: "2.0.0" }, false) });
    expect(offer.update).toBe(false);
    expect(offer.notes).toContain("Save an update command in Settings to update from here.");
  });
});
