import { createHash, hash } from "node:crypto";
import { lstatSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runWithConcurrency } from "../../../shared/concurrency.js";
import { getString, isRecord } from "../../../shared/unknownValues.js";

/**
 * What is installed at a path: one package with everything it depends on, and a revision of all their contents.
 *
 * Every session start asks for the revision of every extension package. On the machine this was measured on that is
 * 17,000 files: 1.3 s to read them, 0.1 s to look at their names, sizes and times. Reading them each time, and
 * copying them again whenever no other session was open, made a start take 12 s instead of 0.1 s (owner report,
 * 2027-01-02). So contents are read once, and again only for a module that no longer looks the same.
 */
export interface InstalledTree {
  /** Identifies the contents and their place, whatever their times. */
  readonly revision: string;
  /** The package itself first, then what it depends on. */
  readonly modules: readonly InstalledModule[];
}

/** What reading a module told, good for as long as the module keeps its stamp. */
export interface ModuleContents {
  readonly root: string;
  /** Changes with any name, size, time or link target in the module. */
  readonly stamp: string;
  readonly revision: string;
  readonly dependencies: readonly string[];
}

export interface InstalledModule extends ModuleContents, Look {
  /** Dependency name to the index of its module. */
  readonly links: ReadonlyMap<string, number>;
}

export type TreeEntry =
  | { readonly kind: "directory"; readonly path: string }
  | { readonly kind: "file"; readonly path: string; readonly executable: boolean }
  | { readonly kind: "link"; readonly path: string; readonly target: string };

interface Look {
  /** Every file, folder and link of the module, in a fixed order; not its `.git`, nor the `node_modules` its dependencies are in. */
  readonly entries: readonly TreeEntry[];
  readonly stamp: string;
  /** Whether `stamp` is certain to change with the contents from now on. */
  readonly settled: boolean;
}

const MAX_ENTRIES = 16_384;
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_MODULES = 512;
/** A file written twice within one tick of the clock keeps its time. Older than this, a second write shows. */
const SETTLED_MS = 2_000;
const FILES_AT_ONCE = 16;
/** How long looking may hold up everything else the process does, give or take one module. */
const TURN_MS = 8;

class Turns {
  private started = performance.now();

  async next(): Promise<void> {
    if (performance.now() - this.started <= TURN_MS) return;
    await nextTurn();
    this.started = performance.now();
  }
}

const providedByPi = new Set(["typebox", "@earendil-works/pi-agent-core", "@earendil-works/pi-ai", "@earendil-works/pi-coding-agent", "@earendil-works/pi-tui"]);

/** The contents last read at each module root. */
const known = new Map<string, ModuleContents>();

/** Take over what another process has read, as `contentsOf` gave it: only what has changed since is read again. */
export function recallContents(contents: unknown): void {
  const items: readonly unknown[] = Array.isArray(contents) ? contents : [];
  for (const item of items) {
    const root = getString(item, "root");
    const stamp = getString(item, "stamp");
    const revision = getString(item, "revision");
    const dependencies: unknown = isRecord(item) ? item["dependencies"] : undefined;
    if (root === undefined || stamp === undefined || revision === undefined || !Array.isArray(dependencies) || known.has(root)) continue;
    known.set(root, { root, stamp, revision, dependencies: dependencies.filter((name) => typeof name === "string") });
  }
}

export function contentsOf({ modules }: InstalledTree): readonly ModuleContents[] {
  return modules.filter(({ settled }) => settled).map(({ root, stamp, revision, dependencies }) => ({ root, stamp, revision, dependencies }));
}

/** File descriptors are a process budget. Concurrent session starts must not each spend the entire allowance. */
let fileBatch = Promise.resolve();

export function forEachFile(entries: readonly TreeEntry[], use: (path: string) => Promise<void>): Promise<void> {
  const batch = fileBatch.then(() => runWithConcurrency(entries.flatMap((entry) => entry.kind === "file" ? [() => use(entry.path)] : []), FILES_AT_ONCE));
  fileBatch = batch.catch(() => undefined);
  return batch;
}

/** What may be copied for one package with its dependencies. */
class TreeBudget {
  private entries = 0;
  private bytes = 0;

  entry(): void {
    if (++this.entries > MAX_ENTRIES) throw new Error("Too many files for live replacement.");
  }

  file(size: number): void {
    this.bytes += size;
    if (this.bytes > MAX_BYTES) throw new Error("Plugin tree too large for live replacement.");
  }
}

function linkTarget(root: string, file: string): string {
  const target = readlinkSync(file);
  const destination = relative(root, realpathSync(file));
  if (isAbsolute(target) || isAbsolute(destination) || destination === ".." || destination.startsWith(`..${sep}`)) throw new Error("Plugin link leaves its revision directory.");
  return target;
}

/** Synchronous, since asking the thread pool for every file takes five times as long; the caller yields between modules. */
function lookAt(root: string, budget: TreeBudget): Look {
  const entries: TreeEntry[] = [];
  const stamp = createHash("sha256");
  let newest = 0;
  const visit = (folder: string): void => {
    const items = readdirSync(join(root, folder), { withFileTypes: true });
    for (const item of items.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)) {
      if (item.name === ".git" || item.name === "node_modules") continue;
      budget.entry();
      const path = join(folder, item.name);
      if (item.isDirectory()) {
        entries.push({ kind: "directory", path });
        stamp.update(JSON.stringify([path]));
        visit(path);
      } else if (item.isSymbolicLink()) {
        const target = linkTarget(root, join(root, path));
        entries.push({ kind: "link", path, target });
        stamp.update(JSON.stringify([path, target]));
      } else if (item.isFile()) {
        const info = lstatSync(join(root, path), { bigint: true });
        const size = Number(info.size);
        budget.file(size);
        entries.push({ kind: "file", path, executable: (info.mode & 0o111n) !== 0n });
        stamp.update(JSON.stringify([path, size, String(info.mode), String(info.mtimeNs), String(info.ctimeNs), String(info.dev), String(info.ino)]));
        newest = Math.max(newest, Number(info.mtimeMs), Number(info.ctimeMs));
      } else throw new Error("Unsupported plugin file.");
    }
  };
  visit("");
  return { entries, stamp: stamp.digest("hex"), settled: newest < Date.now() - SETTLED_MS };
}

async function revisionOf(root: string, entries: readonly TreeEntry[]): Promise<string> {
  const digests = new Map<string, string>();
  await forEachFile(entries, async (path) => { digests.set(path, hash("sha256", await readFile(join(root, path)))); });
  return hash("sha256", JSON.stringify(entries.map((entry) => {
    switch (entry.kind) {
      case "directory": return [entry.path];
      case "link": return [entry.path, entry.target];
      case "file": return [entry.path, digests.get(entry.path), entry.executable];
    }
  })));
}

export async function packageMetadata(root: string): Promise<unknown> {
  const text = await readFile(join(root, "package.json"), "utf8");
  return JSON.parse(text.replace(/^\uFEFF/u, ""));
}

async function dependenciesAt(root: string, entries: readonly TreeEntry[]): Promise<readonly string[]> {
  if (!entries.some((entry) => entry.path === "package.json")) return [];
  const pkg = await packageMetadata(root);
  if (!isRecord(pkg)) throw new Error("Invalid package metadata");
  const groups = [pkg["dependencies"], pkg["optionalDependencies"], pkg["peerDependencies"]].filter(isRecord);
  return [...new Set(groups.flatMap((group) => Object.keys(group)))].filter((name) => !providedByPi.has(name)).sort();
}

async function contentsAt(root: string, { entries, stamp, settled }: Look): Promise<ModuleContents> {
  const before = known.get(root);
  if (before?.stamp === stamp) return before;
  const contents = { root, stamp, revision: await revisionOf(root, entries), dependencies: await dependenciesAt(root, entries) };
  if (lookAt(root, new TreeBudget()).stamp !== stamp) throw new Error("The package changed while reading it. Retry the update.");
  if (settled) known.set(root, contents);
  return contents;
}

function installedDependency(source: string, name: string): string | undefined {
  if (!/^(?:@[a-z0-9_~-][a-z0-9_.~-]*\/)?[a-z0-9_~-][a-z0-9_.~-]*$/iu.test(name)) throw new Error("Invalid dependency name");
  for (let here = source; dirname(here) !== here; here = dirname(here)) {
    try {
      return realpathSync(join(here, "node_modules", name));
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * Include resolved transitive and peer dependencies, including hoisted ones.
 * The catalog intentionally excludes node_modules from a browser package hash.
 */
export async function installedTree(path: string): Promise<InstalledTree> {
  const modules: InstalledModule[] = [];
  const budget = new TreeBudget();
  const seen = new Map<string, number>();
  const turns = new Turns();
  const visit = async (root: string): Promise<number> => {
    const previous = seen.get(root);
    if (previous !== undefined) return previous;
    const index = modules.length;
    if (index >= MAX_MODULES) throw new Error("Too many dependencies for live replacement.");
    await turns.next();
    const look = lookAt(root, budget);
    const contents = await contentsAt(root, look);
    const links = new Map<string, number>();
    seen.set(root, index);
    modules.push({ ...look, ...contents, links });
    for (const name of contents.dependencies) {
      const dependency = installedDependency(root, name);
      if (dependency !== undefined) links.set(name, await visit(dependency));
    }
    return index;
  };
  await visit(await realpath(path));
  return { revision: hash("sha256", JSON.stringify(modules.map(({ root, revision, links }) => [root, revision, [...links]]))), modules };
}

export async function installedRevision(path: string): Promise<string> {
  return (await installedTree(path)).revision;
}

/** A stored copy has its own file times and inodes. A missing or modified file, or a dependency pointing elsewhere, invalidates it. */
export async function copyStamp(modules: readonly InstalledModule[], rootOf: (index: number) => string, verify: boolean): Promise<{ stamp: string; settled: boolean }> {
  const turns = new Turns();
  const budget = new TreeBudget();
  const stamp = createHash("sha256");
  let settled = true;
  for (const [index, module] of modules.entries()) {
    await turns.next();
    const root = rootOf(index);
    const look = lookAt(root, budget);
    settled &&= look.settled;
    if (verify && await revisionOf(root, look.entries) !== module.revision) throw new Error("Stored package contents changed.");
    stamp.update(look.stamp);
    for (const [name, dependency] of module.links) {
      if (realpathSync(join(root, "node_modules", name)) !== realpathSync(rootOf(dependency))) throw new Error("The copied package has a different dependency.");
    }
  }
  return { stamp: stamp.digest("hex"), settled };
}

/** Whether the files at `root` have the contents `module` was found with. */
export async function hasContentsOf(root: string, module: InstalledModule): Promise<boolean> {
  return await revisionOf(root, module.entries) === module.revision;
}
