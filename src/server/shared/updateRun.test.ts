import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claimUpdateRun, clearUpdateRun, endUpdateRun, readUpdateRun, recordedCommand, startUpdateRun, updateRunFiles } from "./updateRun.js";

async function dir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "update-run-"));
}

describe("a tracked update run", () => {
  it("writes the run before starting, and keeps a command that cannot start as a failed run with its reason", async () => {
    const files = updateRunFiles(await dir());
    const started: string[] = [];
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "update-me", files, start: (command) => { started.push(command); return Promise.resolve(); } });
    expect((await readUpdateRun(files))?.version).toBe("2.0.0");
    const other = updateRunFiles(await dir());
    await expect(startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files: other, start: () => Promise.reject(new Error("no systemd")) })).rejects.toThrow("no systemd");
    expect(await readUpdateRun(other)).toMatchObject({ exitCode: 127, tail: "The update could not be started: no systemd" });
    expect(started[0]).toContain("update-me");
  });

  it("starts one run at a time, and another once the first ended", async () => {
    const files = updateRunFiles(await dir());
    const start = () => Promise.resolve();
    const [first, second] = await Promise.allSettled([
      startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start }),
      startUpdateRun({ version: "2.0.0", by: "background", command: "x", files, start }),
    ]);
    expect([first.status, second.status]).toEqual(["fulfilled", "rejected"]);
    const run = await readUpdateRun(files);
    await (await import("node:fs/promises")).writeFile(files.exit, `1 ${run?.startedAt ?? ""}\n`);
    await expect(startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start, now: () => Date.now() + 1000 })).resolves.toBeUndefined();
  });

  it("runs the command with its output and stamped exit status beside the record, quoted for a shell", async () => {
    const files = updateRunFiles(await dir());
    const command = recordedCommand("echo 'hi there'", files, "2026-11-30T10:00:00.000Z");
    expect(command).toContain(`echo 'hi there'`);
    expect(command).toContain(files.log);
    expect(command).toContain(`echo "$?" '2026-11-30T10:00:00.000Z' > '${files.exit}'`);
  });

  it("takes no exit status stamped for another run", async () => {
    const files = updateRunFiles(await dir());
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start: () => Promise.resolve() });
    await (await import("node:fs/promises")).writeFile(files.exit, "0 2020-01-01T00:00:00.000Z\n");
    expect((await readUpdateRun(files))?.exitCode).toBeUndefined();
  });

  it("answers the run without a status as running, and with one as ended", async () => {
    const files = updateRunFiles(await dir());
    await startUpdateRun({ version: "2.0.0", by: "background", command: "x", files, start: () => Promise.resolve() });
    expect((await readUpdateRun(files))?.exitCode).toBeUndefined();
    await (await import("node:fs/promises")).writeFile(files.exit, "3\n");
    await (await import("node:fs/promises")).writeFile(files.log, "line one\nline two\n");
    expect(await readUpdateRun(files)).toMatchObject({ exitCode: 3, tail: "line one\nline two" });
  });

  it("keeps only the last lines of a long log", async () => {
    const files = updateRunFiles(await dir());
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start: () => Promise.resolve() });
    await (await import("node:fs/promises")).writeFile(files.log, Array.from({ length: 100 }, (_, index) => `line ${String(index)}`).join("\n"));
    const read = await readUpdateRun(files);
    expect(read?.tail?.split("\n")).toHaveLength(60);
    expect(read?.tail?.endsWith("line 99")).toBe(true);
  });

  it("knows no run from a half-written record or an unknown author", async () => {
    const files = updateRunFiles(await dir());
    const fs = await import("node:fs/promises");
    await fs.mkdir(join(files.record, ".."), { recursive: true });
    await fs.writeFile(files.record, "{ not json");
    expect(await readUpdateRun(files)).toBeUndefined();
    await fs.writeFile(files.record, JSON.stringify({ version: "2.0.0", startedAt: "now", by: "someone" }));
    expect(await readUpdateRun(files)).toBeUndefined();
    await fs.writeFile(files.record, JSON.stringify({ version: "2.0.0", startedAt: new Date().toISOString(), by: "reader" }));
    expect((await readUpdateRun(files))?.version).toBe("2.0.0");
  });

  it("lets one Windows restart claim a recorded run, tells the other it is being applied, and ends only that run", async () => {
    const files = updateRunFiles(await dir());
    const now = Date.parse("2026-12-02T10:00:00.000Z");
    expect(await claimUpdateRun(files, now)).toEqual({ kind: "none" });
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, now: () => now, start: () => Promise.resolve() });
    const claims = await Promise.all([claimUpdateRun(files, now + 1000), claimUpdateRun(files, now + 1000)]);
    expect(claims.map((claim) => claim.kind).sort()).toEqual(["applying", "claimed"]);
    await endUpdateRun("2026-12-02T09:00:00.000Z", 0, files);
    expect((await readUpdateRun(files))?.exitCode).toBeUndefined();
    await endUpdateRun("2026-12-02T10:00:00.000Z", 1, files);
    expect(await readUpdateRun(files)).toMatchObject({ exitCode: 1 });
    expect(await claimUpdateRun(files, now + 2000)).toEqual({ kind: "none" });
  });

  it("claims no run that ended or outlived the timeout", async () => {
    const ended = updateRunFiles(await dir());
    const now = Date.parse("2026-12-02T10:00:00.000Z");
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files: ended, now: () => now, start: () => Promise.resolve() });
    await endUpdateRun("2026-12-02T10:00:00.000Z", 0, ended);
    expect(await claimUpdateRun(ended, now)).toEqual({ kind: "none" });
    const old = updateRunFiles(await dir());
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files: old, now: () => now, start: () => Promise.resolve() });
    expect(await claimUpdateRun(old, now + 31 * 60 * 1000)).toEqual({ kind: "none" });
  });

  it("leaves nothing behind when cleared", async () => {
    const files = updateRunFiles(await dir());
    const fs = await import("node:fs/promises");
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start: () => Promise.resolve() });
    await fs.writeFile(files.log, "out");
    await fs.writeFile(files.exit, "0");
    await clearUpdateRun("2020-01-01T00:00:00.000Z", files);
    expect((await readUpdateRun(files))?.version).toBe("2.0.0");
    await clearUpdateRun((await readUpdateRun(files))?.startedAt ?? "", files);
    expect(await fs.readdir(join(files.record, ".."))).toEqual([]);
    expect(await readFile(files.record, "utf8").catch(() => "gone")).toBe("gone");
  });
});
