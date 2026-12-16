import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { piWebDataDir } from "../../config.js";
import { UPDATE_NOT_STARTED_EXIT, UPDATE_RUN_TIMEOUT_MS, type PiWebUpdateRun } from "../../shared/piWebUpdateState.js";

/**
 * The update this machine started, on disk: an update restarts the process that started it, so what
 * it was, and how its command ended, must outlive that process.
 *
 * Three files in the data directory. `update-run.json` is written before the command starts. The
 * command runs wrapped: its output goes to `update-run.log`, and its exit status to
 * `update-run.exit` when it ends, by the shell that ran it and not by this process, which may be gone.
 * The status carries the run's start stamp, so a command that outlived its record (a run taken as
 * failed after 30 minutes and started again) cannot answer for the next one.
 *
 * This process is the only one that starts or forgets a run, so both wait for each other here: a
 * forget never removes a record another start has just written, and two starts cannot both pass
 * the one-run check.
 */

let runLock: Promise<void> = Promise.resolve();

function underRunLock<T>(operation: () => Promise<T>): Promise<T> {
  const next = runLock.then(operation);
  runLock = next.then(() => undefined, () => undefined);
  return next;
}

const TAIL_BYTES = 16_384;
const TAIL_LINES = 60;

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

/**
 * The command as the run records it: output to the log, exit status and the run's stamp to its file
 * once it ends.
 *
 * It runs with the folder of the Node that runs PI WEB first on PATH. The command starts in a login
 * shell, which finds node and npm again from its own profile, and that need not be the shell the
 * services start from: bash's macOS profile puts `/usr/local/bin` first, and a version manager set
 * up in another shell's profile is missing from it. An update installed and restarted by an older
 * Node failed half done (#171). With the folder first, `node` and the scripts that start through
 * `#!/usr/bin/env node` (npm, `pi-web`) run on the Node the services' environment chose, the one
 * known to run PI WEB. On Windows the restart task runs the update and this command is not run.
 */
export function recordedCommand(command: string, files: UpdateRunFiles, runId: string, nodeDir: string = dirname(process.execPath)): string {
  return `( PATH=${shellQuote(nodeDir)}\${PATH:+:$PATH}; export PATH\n${command}\n) > ${shellQuote(files.log)} 2>&1; echo "$?" ${shellQuote(runId)} > ${shellQuote(files.exit)}`;
}

/** Written whole and renamed into place, so a reader never sees half a record. */
async function writeWhole(file: string, content: string): Promise<void> {
  const partial = `${file}.${String(process.pid)}.tmp`;
  await writeFile(partial, content);
  await rename(partial, file);
}

/**
 * Records the run, then starts its command, unless a run is still under way (one at a time). A
 * command that could not be started is kept as a failed run with the reason, so the machine says
 * so and the background updater waits a day, instead of trying again every hour unseen.
 */
export function startUpdateRun(input: {
  readonly version: string;
  readonly by: PiWebUpdateRun["by"];
  readonly command: string;
  readonly start: (command: string) => Promise<void>;
  readonly files?: UpdateRunFiles;
  readonly now?: () => number;
}): Promise<void> {
  const files = input.files ?? updateRunFiles();
  const now = (input.now ?? Date.now)();
  return underRunLock(async () => {
    const under = await readUpdateRun(files);
    if (under !== undefined && under.exitCode === undefined && now - Date.parse(under.startedAt) < UPDATE_RUN_TIMEOUT_MS) throw new Error(`an update to ${under.version} is already under way`);
    await mkdir(join(files.record, ".."), { recursive: true });
    await Promise.all([rm(files.exit, { force: true }), rm(files.log, { force: true })]);
    const startedAt = new Date(now).toISOString();
    await writeWhole(files.record, `${JSON.stringify({ version: input.version, startedAt, by: input.by })}\n`);
    try {
      await input.start(recordedCommand(input.command, files, startedAt));
    } catch (error) {
      await writeFile(files.log, `${error instanceof Error ? error.message : String(error)}\n`);
      await writeWhole(files.exit, `${String(UPDATE_NOT_STARTED_EXIT)} ${startedAt}\n`);
      throw error;
    }
  });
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
  const exit = exitFor(await readFile(files.exit, "utf8").catch(() => ""), startedAt);
  const endedAt = exit === undefined ? undefined : await stat(files.exit).then((written) => written.mtime.toISOString(), () => undefined);
  const tail = await tailOf(files.log);
  return { version, startedAt, by, ...(exit === undefined ? {} : { exitCode: exit }), ...(endedAt === undefined ? {} : { endedAt }), ...(tail === undefined ? {} : { tail }) };
}

/** The exit status the file holds for this run; one stamped for another run is none. A status with no stamp is from a build before the stamp. */
function exitFor(line: string, startedAt: string): number | undefined {
  const [code, stamp] = line.trim().split(/\s+/u);
  const exit = Number.parseInt(code ?? "", 10);
  if (Number.isNaN(exit)) return undefined;
  return stamp === undefined || stamp === startedAt ? exit : undefined;
}

/**
 * What a Windows restart finds: a run to apply, now claimed for it; a run another restart is applying
 * (its log exists), which a restart must not cut into; or nothing to apply (no record, one that
 * ended, or one older than the timeout). The claim creates the run's log exclusively, so two
 * restarts cannot both apply it.
 */
export type UpdateRunClaim = { readonly kind: "claimed"; readonly run: PiWebUpdateRun } | { readonly kind: "applying"; readonly run: PiWebUpdateRun } | { readonly kind: "none" };

export async function claimUpdateRun(files: UpdateRunFiles = updateRunFiles(), nowMs: number = Date.now()): Promise<UpdateRunClaim> {
  const run = await readUpdateRun(files);
  if (run === undefined || run.exitCode !== undefined) return { kind: "none" };
  const age = nowMs - Date.parse(run.startedAt);
  if (age >= UPDATE_RUN_TIMEOUT_MS) return { kind: "none" };
  try {
    await (await open(files.log, "wx")).close();
  } catch {
    return { kind: "applying", run };
  }
  return { kind: "claimed", run };
}

/** Ends a run its applier ran itself (not wrapped in a shell), unless a newer run has been recorded since. */
export async function endUpdateRun(startedAt: string, exitCode: number, files: UpdateRunFiles = updateRunFiles()): Promise<void> {
  if ((await readUpdateRun(files))?.startedAt !== startedAt) return;
  await writeWhole(files.exit, `${String(exitCode)} ${startedAt}\n`);
}

/** Forget the run that started at `startedAt`; a newer run started meanwhile stays. */
export function clearUpdateRun(startedAt: string, files: UpdateRunFiles = updateRunFiles()): Promise<void> {
  return underRunLock(async () => {
    if ((await readUpdateRun(files))?.startedAt !== startedAt) return;
    await Promise.all([rm(files.record, { force: true }), rm(files.exit, { force: true }), rm(files.log, { force: true })]);
  });
}
