import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { clearUpdateRun, readUpdateRun, recordedCommand, startUpdateRun, updateRunFiles } from "./updateRun.js";

async function dir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "update-run-"));
}

describe("a tracked update run", () => {
  it("writes the run before starting, and forgets it when the command cannot start", async () => {
    const files = updateRunFiles(await dir());
    const started: string[] = [];
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "update-me", files, start: (command) => { started.push(command); return Promise.resolve(); } });
    expect((await readUpdateRun(files))?.version).toBe("2.0.0");
    const other = updateRunFiles(await dir());
    await expect(startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files: other, start: () => Promise.reject(new Error("no systemd")) })).rejects.toThrow("no systemd");
    expect(await readUpdateRun(other)).toBeUndefined();
    expect(started[0]).toContain("update-me");
  });

  it("runs the command with its output and exit status beside the record, quoted for a shell", async () => {
    const files = updateRunFiles(await dir());
    const command = recordedCommand("echo 'hi there'", files);
    expect(command).toContain(`echo 'hi there'`);
    expect(command).toContain(files.log);
    expect(command).toContain(files.exit);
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
    await (await import("node:fs/promises")).writeFile(files.log, Array.from({ length: 40 }, (_, index) => `line ${String(index)}`).join("\n"));
    const read = await readUpdateRun(files);
    expect(read?.tail?.split("\n")).toHaveLength(12);
    expect(read?.tail?.endsWith("line 39")).toBe(true);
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

  it("leaves nothing behind when cleared", async () => {
    const files = updateRunFiles(await dir());
    const fs = await import("node:fs/promises");
    await startUpdateRun({ version: "2.0.0", by: "reader", command: "x", files, start: () => Promise.resolve() });
    await fs.writeFile(files.log, "out");
    await fs.writeFile(files.exit, "0");
    await clearUpdateRun(files);
    expect(await fs.readdir(join(files.record, ".."))).toEqual([]);
    expect(await readFile(files.record, "utf8").catch(() => "gone")).toBe("gone");
  });
});
