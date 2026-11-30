import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Whether an updated pi package's extensions load, asked the way a new session asks: pi's package
 * manager resolves the package's extension files and pi's loader loads them (owner, 2026-11-30: a
 * version that installs but does not come up is put back too).
 *
 * It runs in a throwaway node process with PI WEB's own pi core, so whatever an extension starts
 * while it loads ends with that process and never runs inside the web process. Only the package
 * asked about is loaded: the probe's agent and project folders are empty scratch folders, so no
 * other extension is discovered beside it.
 */
export type ExtensionLoadCheck =
  | { readonly kind: "loads" }
  | { readonly kind: "fails"; readonly reason: string }
  | { readonly kind: "unknown"; readonly reason: string };

/** Longer than any extension should take to load; one that takes this long would hold every new session as long. */
const PROBE_TIMEOUT_MS = 60_000;

const PROBE_SCRIPT = `
const input = JSON.parse(process.env.PI_WEB_EXTENSION_PROBE);
const pi = await import(input.sdk);
const settingsManager = pi.SettingsManager.create(input.scratch, input.agentDir);
const manager = new pi.DefaultPackageManager({ cwd: input.scratch, agentDir: input.agentDir, settingsManager });
const resolved = await manager.resolve(async () => "skip");
const paths = resolved.extensions.filter((entry) => entry.enabled && entry.metadata.source === input.source).map((entry) => entry.path);
const result = await pi.discoverAndLoadExtensions(paths, input.scratch, input.scratchAgent);
process.stdout.write(JSON.stringify({ paths: paths.length, loaded: result.extensions.length, errors: result.errors }));
process.exit(0);
`;

export interface ExtensionLoadProbeOptions {
  readonly agentDir: string;
  readonly source: string;
  /** Runs node with the script; the default is this process's own node. */
  readonly run?: (script: string, env: NodeJS.ProcessEnv, timeoutMs: number) => Promise<string>;
  /** Where PI WEB's pi core is, as an import URL. */
  readonly sdk?: string;
}

export async function checkExtensionsLoad(options: ExtensionLoadProbeOptions): Promise<ExtensionLoadCheck> {
  const scratch = await mkdtemp(join(tmpdir(), "pi-web-extension-probe-"));
  try {
    const scratchAgent = join(scratch, "agent");
    const input = { sdk: options.sdk ?? import.meta.resolve("@earendil-works/pi-coding-agent"), agentDir: options.agentDir, source: options.source, scratch, scratchAgent };
    const output = await (options.run ?? runNode)(PROBE_SCRIPT, { ...process.env, PI_WEB_EXTENSION_PROBE: JSON.stringify(input) }, PROBE_TIMEOUT_MS);
    return probeVerdict(output);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    return /timed out|ETIMEDOUT|SIGTERM/u.test(reason) ? { kind: "fails", reason: `its extensions did not finish loading within ${String(PROBE_TIMEOUT_MS / 1000)} s` } : { kind: "unknown", reason };
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** What the probe printed, read as a verdict: a load error fails, nothing to read is unknown. */
export function probeVerdict(output: string): ExtensionLoadCheck {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return { kind: "unknown", reason: "the load check printed nothing it could read" };
  }
  if (typeof parsed !== "object" || parsed === null) return { kind: "unknown", reason: "the load check printed nothing it could read" };
  const errors: unknown = Reflect.get(parsed, "errors");
  if (!Array.isArray(errors)) return { kind: "unknown", reason: "the load check printed nothing it could read" };
  const first: unknown = errors[0];
  /** Nothing found to load is no proof that it loads: a package of skills only, or a source pi resolved differently. */
  if (first === undefined) return Reflect.get(parsed, "paths") === 0 ? { kind: "unknown", reason: "pi found no extension of this package to load" } : { kind: "loads" };
  const words: unknown = typeof first === "object" && first !== null ? Reflect.get(first, "error") : undefined;
  return { kind: "fails", reason: `its extension does not load: ${typeof words === "string" ? words : "unknown error"}` };
}

function runNode(script: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ["--input-type=module", "-e", script], { env, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, killSignal: "SIGKILL" }, (error, stdout, stderr) => {
      if (error !== null) {
        reject(new Error(error.killed === true ? "the load check timed out" : `${error.message}${stderr === "" ? "" : `: ${stderr.trim().split("\n").at(-1) ?? ""}`}`));
        return;
      }
      resolve(stdout);
    });
  });
}
