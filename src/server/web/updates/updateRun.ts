import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { piWebDataDir } from "../../../config.js";
import type { PiWebUpdateRun } from "../../../shared/piWebUpdateState.js";

/**
 * The update this machine started, on disk: an update restarts the process that started it, so what
 * it was, and how its command ended, must outlive that process.
 *
 * Three files in the data directory. `update-run.json` is written before the command starts. The
 * command runs wrapped: its output goes to `update-run.log`, and its exit status to
 * `update-run.exit` when it ends, by the shell that ran it and not by this process, which may be gone.
 */

const TAIL_BYTES = 4_096;
const TAIL_LINES = 12;

export interface UpdateRunFiles {
  readonly record: string;
  readonly log: string;
  readonly exit: string;
}

export function updateRunFiles(dataDir: string = piWebDataDir()): UpdateRunFiles {
  return { record: join(dataDir, "update-run.json"), log: join(dataDir, "update-run.log"), exit: join(dataDir, "update-run.exit") };
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/** The command as the run records it: output to the log, exit status to its file once it ends. */
export function recordedCommand(command: string, files: UpdateRunFiles): string {
  return `( ${command}\n) > ${shellQuote(files.log)} 2>&1; echo $? > ${shellQuote(files.exit)}`;
}

/** Records the run, then starts its command; a command that could not be started leaves no run. */
export async function startUpdateRun(input: {
  readonly version: string;
  readonly by: PiWebUpdateRun["by"];
  readonly command: string;
  readonly start: (command: string) => Promise<void>;
  readonly files?: UpdateRunFiles;
  readonly now?: () => number;
}): Promise<void> {
  const files = input.files ?? updateRunFiles();
  await mkdir(join(files.record, ".."), { recursive: true });
  await Promise.all([rm(files.exit, { force: true }), rm(files.log, { force: true })]);
  await writeFile(files.record, `${JSON.stringify({ version: input.version, startedAt: new Date((input.now ?? Date.now)()).toISOString(), by: input.by })}\n`);
  try {
    await input.start(recordedCommand(input.command, files));
  } catch (error) {
    await rm(files.record, { force: true });
    throw error;
  }
}

async function tailOf(file: string): Promise<string | undefined> {
  try {
    const handle = await open(file, "r");
    try {
      const { size } = await handle.stat();
      const length = Math.min(size, TAIL_BYTES);
      const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
      const lines = buffer.toString("utf8").split("\n").map((line) => line.trimEnd()).filter((line) => line !== "");
      return lines.length === 0 ? undefined : lines.slice(-TAIL_LINES).join("\n");
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** The run on record with how far it got, or undefined when there is none that can be read. */
export async function readUpdateRun(files: UpdateRunFiles = updateRunFiles()): Promise<PiWebUpdateRun | undefined> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(files.record, "utf8"));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const version: unknown = Reflect.get(parsed, "version");
  const startedAt: unknown = Reflect.get(parsed, "startedAt");
  const by: unknown = Reflect.get(parsed, "by");
  if (typeof version !== "string" || typeof startedAt !== "string" || Number.isNaN(Date.parse(startedAt)) || (by !== "background" && by !== "reader")) return undefined;
  const exit = Number.parseInt(await readFile(files.exit, "utf8").catch(() => ""), 10);
  const tail = await tailOf(files.log);
  return { version, startedAt, by, ...(Number.isNaN(exit) ? {} : { exitCode: exit }), ...(tail === undefined ? {} : { tail }) };
}

/** Forget a run that installed what it was for. */
export async function clearUpdateRun(files: UpdateRunFiles = updateRunFiles()): Promise<void> {
  await Promise.all([rm(files.record, { force: true }), rm(files.exit, { force: true }), rm(files.log, { force: true })]);
}
