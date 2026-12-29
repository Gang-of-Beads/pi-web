import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readFile, readdir, readlink, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { isRecord } from "../../../shared/unknownValues.js";
import { isNodeErrorWithCode } from "../workspaces/pathSafety.js";
import { computePiWebPluginPackageRevision } from "../piWebPluginCatalog.js";

export interface ModuleLease {
  root: string;
  source: string;
  revision: string;
  retain(): ModuleLease;
  release(): void;
}

interface Directory {
  promise: Promise<string>;
  users: number;
}

interface ModuleSource {
  root: string;
  revision: string;
  links: Map<string, number>;
}

const providedByPi = new Set(["typebox", "@earendil-works/pi-agent-core", "@earendil-works/pi-ai", "@earendil-works/pi-coding-agent", "@earendil-works/pi-tui"]);

async function installedDependency(source: string, name: string): Promise<string | undefined> {
  if (!/^(?:@[a-z0-9_~-][a-z0-9_.~-]*\/)?[a-z0-9_~-][a-z0-9_.~-]*$/iu.test(name)) throw new Error("Invalid dependency name");
  for (let here = source; dirname(here) !== here; here = dirname(here)) {
    const path = await realpath(join(here, "node_modules", name)).catch(() => undefined);
    if (path !== undefined) return path;
  }
  return undefined;
}

interface ModuleBudget {
  bytes: number;
  entries: number;
}

/** A server dependency may contain native binaries larger than the browser asset budget.
 * Never publish this tree. Verify the copy's bytes before any code imports it. */
async function treeRevision(root: string, budget: ModuleBudget, target?: string): Promise<string> {
  const hash = createHash("sha256");
  const visit = async (path: string): Promise<void> => {
    if (target !== undefined) await mkdir(join(target, path), { recursive: true });
    const files = await readdir(join(root, path), { withFileTypes: true });
    for (const item of files.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1)) {
      if (item.name === ".git" || item.name === "node_modules") continue;
      if (++budget.entries > 16_384) throw new Error("Too many files for live replacement.");
      const key = join(path, item.name);
      const file = join(root, key);
      hash.update(JSON.stringify(key));
      if (item.isDirectory()) {
        hash.update("directory");
        await visit(key);
      } else if (item.isSymbolicLink()) {
        const link = await readlink(file);
        const dest = relative(root, await realpath(file));
        if (isAbsolute(link) || isAbsolute(dest) || dest === ".." || dest.startsWith(`..${sep}`)) throw new Error("Plugin link leaves its revision directory.");
        hash.update("link").update(JSON.stringify(link));
        if (target !== undefined) await symlink(link, join(target, key));
      } else if (item.isFile()) {
        await using fd = await open(file, "r");
        const { size } = await fd.stat();
        budget.bytes += size;
        if (budget.bytes > 128 * 1024 * 1024) throw new Error("Plugin tree too large for live replacement.");
        hash.update(`file:${String(size)}:`);
        if (target !== undefined) await copyFile(file, join(target, key), constants.COPYFILE_FICLONE);
        hash.update(await fd.readFile());
      } else throw new Error("Unsupported plugin file.");
    }
  };
  await visit("");
  return hash.digest("hex");
}

/** Include resolved transitive and peer dependencies, including hoisted ones.
 * The catalog intentionally excludes node_modules from a browser package hash. */
async function graph(path: string) {
  const modules: ModuleSource[] = [];
  const budget = { bytes: 0, entries: 0 };
  const seen = new Map<string, number>();
  const visit = async (root: string): Promise<number> => {
    const previous = seen.get(root);
    if (previous !== undefined) return previous;
    const index = modules.length;
    if (index >= 512) throw new Error("Too many dependencies for live replacement.");
    const item: ModuleSource = { root, revision: await treeRevision(root, budget), links: new Map() };
    seen.set(root, index);
    modules.push(item);
    const pkg: unknown = JSON.parse(await readFile(join(root, "package.json"), "utf8").catch((error: unknown) => {
      if (!isNodeErrorWithCode(error, "ENOENT")) throw error;
      return "{}";
    }));
    if (!isRecord(pkg)) throw new Error("Invalid package metadata");
    const groups = [pkg["dependencies"], pkg["optionalDependencies"], pkg["peerDependencies"]].filter(isRecord);
    for (const name of [...new Set(groups.flatMap((group) => Object.keys(group)))].sort()) {
      if (providedByPi.has(name)) continue;
      const dep = await installedDependency(root, name);
      if (dep !== undefined) item.links.set(name, await visit(dep));
    }
    return index;
  };
  await visit(await realpath(path));
  const signature = modules.map(({ root, revision, links }) => [root, revision, [...links]]);
  return { revision: createHash("sha256").update(JSON.stringify(signature)).digest("hex"), modules };
}

export async function installedRevision(path: string): Promise<string> {
  return (await graph(path)).revision;
}

/**
 * Node caches a native import by absolute URL, including the URLs of its children.
 * Changing just the entry URL can pair new code with yesterday's helpers.
 */
export class RevisionDirectories {
  private readonly directories = new Map<string, Directory>();
  private readonly retiring = new Set<Promise<void>>();
  private stopped = false;

  async dispose(): Promise<void> {
    this.stopped = true;
    for (const record of this.directories.values()) this.retire(record);
    this.directories.clear();
    await Promise.all(this.retiring);
  }

  private retire(record: Directory): void {
    const remove = record.promise.then((path) => rm(dirname(path), { recursive: true, force: true }), () => undefined)
      .catch((error: unknown) => { console.warn("Could not retire a plugin revision", error); });
    this.retiring.add(remove);
    void remove.finally(() => { this.retiring.delete(remove); });
  }

  async acquire(path: string, expected?: string): Promise<ModuleLease> {
    const { modules, revision } = await graph(path);
    if (expected !== undefined && expected !== await computePiWebPluginPackageRevision(path)) throw new Error("The plugin changed before activation.");
    if (this.stopped) throw new Error("Plugin revisions have been closed.");
    let record = this.directories.get(revision);
    if (!record) {
      record = { promise: materialize(path, modules, revision), users: 0 };
      this.directories.set(revision, record);
    }
    try {
      const root = await record.promise;
      const retain = (): ModuleLease => {
        if (this.directories.get(revision) !== record) throw new Error("Plugin revision was retired.");
        record.users++;
        let held = true;
        return { root, source: path, revision, retain, release: () => {
          if (!held) return;
          held = false;
          if (--record.users !== 0 || this.directories.get(revision) !== record) return;
          this.directories.delete(revision);
          this.retire(record);
        } };
      };
      return retain();
    } catch (error) {
      if (this.directories.get(revision) === record) this.directories.delete(revision);
      throw error;
    }
  }
}

async function materialize(source: string, modules: ModuleSource[], revision: string): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), "pi-web-modules-"));
  const path = (i: number) => join(base, String(i));
  const budget = { bytes: 0, entries: 0 };
  try {
    for (const [index, item] of modules.entries()) {
      if (await treeRevision(item.root, budget, path(index)) !== item.revision
        || await treeRevision(path(index), { bytes: 0, entries: 0 }) !== item.revision) throw new Error("Plugin contents changed while staging.");
    }
    for (const [index, item] of modules.entries()) {
      for (const [name, dep] of item.links) {
        const link = join(path(index), "node_modules", name);
        await mkdir(dirname(link), { recursive: true });
        await symlink(path(dep), link, process.platform === "win32" ? "junction" : "dir");
      }
    }
    if (await installedRevision(source) !== revision) throw new Error("The plugin changed while loading. Retry the update.");
    return path(0);
  } catch (error) {
    await rm(base, { recursive: true, force: true });
    throw error;
  }
}
