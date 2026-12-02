import { describe, expect, it } from "vitest";
import { applyWindowsUpdate, packedTarballName, type WindowsUpdatePorts } from "./windowsSelfUpdate.js";

type Step = "pack" | "stop" | "install" | "start";

/** Fake effects that record what ran, in order, and fail where a test says. */
function fakePorts(fails: Partial<Record<string, "throw" | "false">> = {}, running: readonly string[] | undefined = []): { ports: WindowsUpdatePorts; ran: string[]; lines: string[] } {
  const ran: string[] = [];
  const lines: string[] = [];
  const step = (name: Step, detail: string): void => {
    const key = `${name} ${detail}`.trim();
    ran.push(key);
    if (fails[key] === "throw") throw new Error(`${key} broke`);
  };
  const ports: WindowsUpdatePorts = {
    log: (line) => { lines.push(line); },
    pack: (version) => { step("pack", version); return Promise.resolve(`/tmp/${version}.tgz`); },
    running: () => Promise.resolve(running),
    stop: () => { step("stop", ""); return Promise.resolve(); },
    install: (tarball) => { step("install", tarball); return Promise.resolve(); },
    start: () => {
      const tries = ran.filter((entry) => entry === "start").length + 1;
      step("start", "");
      return Promise.resolve(fails[`start#${String(tries)}`] !== "false");
    },
  };
  return { ports, ran, lines };
}

const update = { version: "2.202701.0", previous: "2.202612.0", allowScripts: " --allow-scripts=node-pty" };

describe("a Windows update the restart task applies", () => {
  it("downloads both versions, then stops, installs the new one and starts it", async () => {
    const { ports, ran, lines } = fakePorts();
    expect(await applyWindowsUpdate(update, ports)).toBe(0);
    expect(ran).toEqual(["pack 2.202701.0", "pack 2.202612.0", "stop", "install /tmp/2.202701.0.tgz", "start"]);
    expect(lines.at(-1)).toBe("PI WEB 2.202701.0 is installed and running.");
  });

  it("stops nothing when a download fails", async () => {
    const { ports, ran, lines } = fakePorts({ "pack 2.202612.0": "throw" });
    expect(await applyWindowsUpdate(update, ports)).toBe(1);
    expect(ran).toEqual(["pack 2.202701.0", "pack 2.202612.0"]);
    expect(lines.at(-1)).toBe("The download failed, so PI WEB was not stopped: pack 2.202612.0 broke");
  });

  it("installs nothing when the services do not stop, and starts them again", async () => {
    const { ports, ran } = fakePorts({ stop: "throw" });
    expect(await applyWindowsUpdate(update, ports)).toBe(1);
    expect(ran).toEqual(["pack 2.202701.0", "pack 2.202612.0", "stop", "start"]);
  });

  it("says how to start PI WEB when a failed stop leaves it down", async () => {
    const { ports, lines } = fakePorts({ stop: "throw", "start#1": "false" });
    expect(await applyWindowsUpdate(update, ports)).toBe(2);
    expect(lines.slice(-2)).toEqual(["PI WEB did not start again.", "From PowerShell opened as administrator, run `pi-web start`."]);
  });

  it("does not stop PI WEB when work starts during the downloads or the daemon cannot confirm it is idle", async () => {
    const busy = fakePorts({}, ["1 open terminal"]);
    expect(await applyWindowsUpdate(update, busy.ports)).toBe(1);
    expect(busy.ran).toEqual(["pack 2.202701.0", "pack 2.202612.0"]);
    expect(busy.lines.at(-1)).toContain("Work is still open (1 open terminal)");
    const silent = fakePorts();
    expect(await applyWindowsUpdate(update, { ...silent.ports, running: () => Promise.resolve(undefined) })).toBe(1);
    expect(silent.ran).toEqual(busy.ran);
  });

  it("puts the previous version back when the new one does not install", async () => {
    const { ports, ran, lines } = fakePorts({ "install /tmp/2.202701.0.tgz": "throw" });
    expect(await applyWindowsUpdate(update, ports)).toBe(1);
    expect(ran.slice(3)).toEqual(["install /tmp/2.202701.0.tgz", "install /tmp/2.202612.0.tgz", "start"]);
    expect(lines.at(-1)).toBe("PI WEB 2.202612.0 is running again.");
  });

  it("puts the previous version back when the new one does not start", async () => {
    const { ports, ran } = fakePorts({ "start#1": "false" });
    expect(await applyWindowsUpdate(update, ports)).toBe(1);
    expect(ran.slice(3)).toEqual(["install /tmp/2.202701.0.tgz", "start", "install /tmp/2.202612.0.tgz", "start"]);
  });

  it("says how to recover by hand when the previous version does not come back either", async () => {
    const started = fakePorts({ "start#1": "false", "start#2": "false" });
    expect(await applyWindowsUpdate(update, started.ports)).toBe(2);
    expect(started.lines.at(-1)).toContain("did not start either. From PowerShell opened as administrator, run `npm install -g @gang-of-beads/pi-web@2.202612.0 --allow-scripts=node-pty`, then `pi-web start`.");
    const installed = fakePorts({ "install /tmp/2.202701.0.tgz": "throw", "install /tmp/2.202612.0.tgz": "throw" });
    expect(await applyWindowsUpdate(update, installed.ports)).toBe(2);
    expect(installed.lines.at(-1)).toContain("could not be put back: install /tmp/2.202612.0.tgz broke.");
  });

  it("finds the tarball under npm's name for the scoped package", () => {
    expect(packedTarballName("2.202612.0")).toBe("gang-of-beads-pi-web-2.202612.0.tgz");
  });
});
