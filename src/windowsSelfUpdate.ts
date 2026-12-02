import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, openSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { PI_WEB_PACKAGE_NAME } from "./server/shared/npmAllowScripts.js";

/**
 * PI WEB's own update on Windows (owner, 2026-12-01, D1b).
 *
 * Windows keeps node-pty's native module locked while the services run, so the package cannot be
 * replaced under them, and the web process cannot stop its own scheduled task and stay alive to
 * finish. The web process therefore records the run (`updateRun.ts`) and hands a restart to the
 * "PI WEB restart" scheduled task, as its Restart does; a `pi-web restart` that finds a run to apply
 * applies it instead of only restarting: both tarballs first, so a download that fails stops
 * nothing; then stop, install, start; and when the new version does not install or start, the
 * previous one back and started. The restart task needs nothing `pi-web install` did not already
 * register, so an installation updates from the browser without being installed again.
 */

/** The run to apply, the version this CLI is, to go back to, and npm's flag that lets node-pty build. */
export interface WindowsUpdate {
  readonly version: string;
  readonly previous: string;
  /** With its leading space, or empty (`npmAllowScriptsFlag`). */
  readonly allowScripts: string;
}

/** The effects the update needs, injected so its order and its way back run without npm or services. */
export interface WindowsUpdatePorts {
  readonly log: (line: string) => void;
  /** Downloads `@gang-of-beads/pi-web@<version>` and answers the tarball's path. */
  readonly pack: (version: string) => Promise<string>;
  /** The sessions the stop would cut off now; undefined when the daemon does not say. */
  readonly running: () => Promise<readonly string[] | undefined>;
  readonly stop: () => Promise<void>;
  /** Installs a tarball globally. */
  readonly install: (tarball: string) => Promise<void>;
  /** Starts the services with the installed package; false when they did not come up. */
  readonly start: () => Promise<boolean>;
}

/** The run's exit status: 0 installed and started, 1 not installed but the previous version runs, 2 not even that. */
export type WindowsUpdateExit = 0 | 1 | 2;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function applyWindowsUpdate(update: WindowsUpdate, ports: WindowsUpdatePorts): Promise<WindowsUpdateExit> {
  let next: string;
  let previous: string;
  try {
    ports.log(`Downloading PI WEB ${update.version}, and ${update.previous} to go back to…`);
    next = await ports.pack(update.version);
    previous = await ports.pack(update.previous);
  } catch (error) {
    ports.log(`The download failed, so PI WEB was not stopped: ${message(error)}`);
    return 1;
  }
  /** The web process checked before it asked; a session may have started during the downloads. A daemon that does not say leaves that check standing. */
  const running = await ports.running().catch(() => undefined) ?? [];
  if (running.length > 0) {
    ports.log(`${running.join(", ")} started meanwhile, so PI WEB was not stopped. Update again once no session is running.`);
    return 1;
  }
  try {
    ports.log("Stopping PI WEB…");
    await ports.stop();
  } catch (error) {
    ports.log(`PI WEB could not be stopped, so nothing was installed: ${message(error)}`);
    if (await startAgain(ports)) return 1;
    ports.log("From PowerShell opened as administrator, run `pi-web start`.");
    return 2;
  }
  try {
    ports.log(`Installing PI WEB ${update.version}…`);
    await ports.install(next);
    ports.log("Starting PI WEB…");
    if (await ports.start()) {
      ports.log(`PI WEB ${update.version} is installed and running.`);
      return 0;
    }
    ports.log(`PI WEB ${update.version} did not start.`);
  } catch (error) {
    ports.log(`PI WEB ${update.version} did not install: ${message(error)}`);
  }
  return goBack(update, previous, ports);
}

/** A stop that failed part-way may have stopped one service: start them, so nothing is left down. */
async function startAgain(ports: WindowsUpdatePorts): Promise<boolean> {
  try {
    if (await ports.start()) return true;
    ports.log("PI WEB did not start again.");
  } catch (error) {
    ports.log(`PI WEB could not be started again: ${message(error)}`);
  }
  return false;
}

async function goBack(update: WindowsUpdate, previous: string, ports: WindowsUpdatePorts): Promise<WindowsUpdateExit> {
  const manual = `From PowerShell opened as administrator, run \`npm install -g ${PI_WEB_PACKAGE_NAME}@${update.previous}${update.allowScripts}\`, then \`pi-web start\`.`;
  try {
    ports.log(`Putting PI WEB ${update.previous} back…`);
    await ports.install(previous);
    if (await ports.start()) {
      ports.log(`PI WEB ${update.previous} is running again.`);
      return 1;
    }
    ports.log(`PI WEB ${update.previous} did not start either. ${manual}`);
  } catch (error) {
    ports.log(`PI WEB ${update.previous} could not be put back: ${message(error)}. ${manual}`);
  }
  return 2;
}

/** npm's file name for a packed scoped package: `@scope/name` becomes `scope-name`. */
export function packedTarballName(version: string): string {
  return `${PI_WEB_PACKAGE_NAME.replace(/^@/u, "").replace("/", "-")}-${version}.tgz`;
}

/** Runs a child with its output appended to the log, and answers its exit status. */
function runLogged(logFile: string, command: string, args: readonly string[], options: { verbatim?: boolean } = {}): Promise<number> {
  const out = openSync(logFile, "a");
  try {
    const child = spawn(command, [...args], {
      stdio: ["ignore", out, out],
      windowsHide: true,
      windowsVerbatimArguments: options.verbatim === true,
      env: { ...process.env, PATH: `${process.env["PATH"] ?? ""}${delimiter}${dirname(process.execPath)}` },
    });
    return new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => { resolve(code ?? 1); });
    });
  } finally {
    closeSync(out);
  }
}

/** An npm command through cmd.exe, which alone starts `npm.cmd`; every argument is quoted by the caller. */
function npm(logFile: string, words: string): Promise<number> {
  return runLogged(logFile, "cmd.exe", ["/d", "/s", "/c", `"npm ${words}"`], { verbatim: true });
}

/** The real effects: npm on PATH, and this CLI's own `stop` and `start`, run fresh so `start` is the new version's. */
export async function windowsUpdatePorts(input: { readonly cliPath: string; readonly logFile: string; readonly allowScripts: string; readonly running: () => Promise<readonly string[] | undefined> }): Promise<{ ports: WindowsUpdatePorts; cleanUp: () => Promise<void> }> {
  const workDir = await mkdtemp(join(tmpdir(), "pi-web-update-"));
  const cli = (verb: string): Promise<number> => runLogged(input.logFile, process.execPath, [...process.execArgv, input.cliPath, verb]);
  const ports: WindowsUpdatePorts = {
    log: (line) => {
      appendFileSync(input.logFile, `${line}\n`);
      console.log(line);
    },
    pack: async (version) => {
      const code = await npm(input.logFile, `pack ${PI_WEB_PACKAGE_NAME}@${version} --pack-destination "${workDir}"`);
      const tarball = join(workDir, packedTarballName(version));
      if (code !== 0 || !existsSync(tarball)) throw new Error(`npm pack ${PI_WEB_PACKAGE_NAME}@${version} failed (exit ${String(code)})`);
      return tarball;
    },
    running: input.running,
    stop: async () => {
      const code = await cli("stop");
      if (code !== 0) throw new Error(`pi-web stop failed (exit ${String(code)})`);
    },
    install: async (tarball) => {
      const code = await npm(input.logFile, `install -g "${tarball}"${input.allowScripts}`);
      if (code !== 0) throw new Error(`npm install -g failed (exit ${String(code)})`);
    },
    start: async () => (await cli("start")) === 0,
  };
  return { ports, cleanUp: () => rm(workDir, { recursive: true, force: true }) };
}
