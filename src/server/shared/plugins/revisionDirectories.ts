import { constants, existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runWithConcurrency } from "../../../shared/concurrency.js";
import { getString, isRecord } from "../../../shared/unknownValues.js";
import { computePiWebPluginPackageRevision } from "../piWebPluginCatalog.js";
import { contentsOf, copyStamp, forEachFile, hasContentsOf, installedTree, recallContents, type InstalledTree } from "./installedTree.js";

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

interface StoredCopy {
  readonly base: string;
  /** When it was last handed out or given back, or when it was begun if it was never finished. */
  readonly usedAt: number;
  /** What is written about it in `COMPLETE`. */
  readonly source?: string | undefined;
  readonly revision?: string | undefined;
  readonly stamp?: string | undefined;
  readonly settled?: boolean;
  readonly contents?: unknown;
}

/** Written last, so that a copy without it is one that was never finished. */
const COMPLETE = "complete.json";
const UNWANTED_MS = 7 * 24 * 60 * 60 * 1000;
const NOTES_AT_ONCE = 16;

/** Node takes a link to a folder for the folder, and removing a copy removes the link alone. */
const FOLDER_LINK = process.platform === "win32" ? "junction" : "dir";

const packageIn = (base: string, module = 0): string => join(base, String(module));
const copyAt = (root: string): string => dirname(root);

/**
 * Copies of installed packages, one for each revision of their contents.
 *
 * Node caches a native import by absolute URL, including the URLs of its children. Changing just the
 * entry URL can pair new code with yesterday's helpers. So code is loaded from a copy of the whole
 * graph, which stays as it is while the installed package is updated under a running session.
 *
 * Given a `store`, which nobody else may write to, copies outlive their users and the process: a start
 * that finds nothing changed loads the files it loaded last time, by the same paths, so what was compiled
 * from them and the prompts that name them stay good. Without a store a copy goes with its last user.
 */
export class RevisionDirectories {
  private readonly directories = new Map<string, Directory>();
  /** The stored copy each revision was last handed out from. */
  private readonly bases = new Map<string, string>();
  private readonly removals = new Set<Promise<void>>();
  /** The store is looked through and changed by one request at a time: a copy is never removed while another request picks it. */
  private storeTail: Promise<unknown> = Promise.resolve();
  private opened: Promise<string> | undefined;
  private stopped = false;

  constructor(private readonly store?: string) {}

  /** Leave nothing behind. A store stays for the next start, and for whoever else was given it. */
  async dispose(): Promise<void> {
    if (this.store === undefined) {
      this.stopped = true;
      for (const record of this.directories.values()) this.retire(record);
      this.directories.clear();
    }
    await Promise.all([...this.inUse()].map(markUsed));
    await Promise.all(this.removals);
  }

  async acquire(path: string, expected?: string): Promise<ModuleLease> {
    const store = await this.openStore();
    const tree = await installedTree(path);
    if (expected !== undefined && expected !== await computePiWebPluginPackageRevision(path)) throw new Error("The plugin changed before activation.");
    const { revision } = tree;
    for (;;) {
      if (this.stopped) throw new Error("Plugin revisions have been closed.");
      const record = this.directories.get(revision) ?? { promise: this.directoryFor(store, path, tree), users: 0 };
      this.directories.set(revision, record);
      record.users++;
      try {
        const root = await record.promise;
        const current = this.directories.get(revision) === record && (store === undefined || existsSync(join(copyAt(root), COMPLETE)));
        if (current) return this.lease(path, revision, record, root);
      } catch (error) {
        this.forget(revision, record);
        throw error;
      }
      this.forget(revision, record);
    }
  }

  /**
   * Remove copies nobody runs on: those of a package that is used from another copy, and those nobody has wanted for a
   * week. To be called at a start once the user's packages have been asked for: what is wanted next must not be taken
   * for what is not.
   */
  async tidy(): Promise<void> {
    const store = await this.openStore();
    if (store === undefined) return;
    await this.inTurn(async () => {
      const copies = await storedCopies(store);
      const inUse = this.inUse();
      const replaced = new Set(copies.flatMap(({ base, source }) => source !== undefined && inUse.has(base) ? [source] : []));
      await this.removeUnused(copies.filter(({ source, usedAt }) => usedAt < Date.now() - UNWANTED_MS || (source !== undefined && replaced.has(source))));
    });
  }

  private inUse(): Set<string> {
    return new Set([...this.directories.keys()].flatMap((revision) => this.bases.get(revision) ?? []));
  }

  /** The store by its real path, which is what the paths of a plugin's files are compared with. */
  private async openStore(): Promise<string | undefined> {
    const { store } = this;
    if (store === undefined) return undefined;
    this.opened ??= mkdir(store, { recursive: true }).then(() => realpath(store)).then(async (path) => {
      for (const { contents } of await storedCopies(path).catch(() => [])) recallContents(contents);
      return path;
    });
    try {
      return await this.opened;
    } catch (error) {
      this.opened = undefined;
      throw error;
    }
  }

  private forget(revision: string, record: Directory): void {
    record.users--;
    if (this.directories.get(revision) === record) this.directories.delete(revision);
  }

  /** One that is counted among the users of `record` already. */
  private lease(source: string, revision: string, record: Directory, root: string): ModuleLease {
    let held = true;
    return {
      root, source, revision,
      retain: () => {
        if (this.directories.get(revision) !== record) throw new Error("Plugin revision was retired.");
        record.users++;
        return this.lease(source, revision, record, root);
      },
      release: () => {
        if (!held) return;
        held = false;
        if (--record.users !== 0 || this.directories.get(revision) !== record) return;
        this.directories.delete(revision);
        if (this.store === undefined) this.retire(record);
        else void markUsed(copyAt(root));
      },
    };
  }

  private retire(record: Directory): void {
    this.remove(record.promise.then(copyAt, () => undefined));
  }

  private remove(copy: Promise<string | undefined>): void {
    const removal = copy.then((base) => base === undefined ? undefined : rm(base, { recursive: true, force: true }))
      .catch((error: unknown) => { console.warn("Could not retire a plugin revision", error); });
    this.removals.add(removal);
    void removal.finally(() => { this.removals.delete(removal); });
  }

  private async inTurn<T>(change: () => Promise<T>): Promise<T> {
    const turn = this.storeTail.then(change);
    this.storeTail = turn.catch(() => undefined);
    return turn;
  }

  private async directoryFor(store: string | undefined, source: string, tree: InstalledTree): Promise<string> {
    if (store === undefined) return packageIn(await copyTree(source, tree, tmpdir(), "pi-web-modules-"));
    return this.inTurn(async () => {
      await mkdir(store, { recursive: true });
      const prefix = `${tree.revision.slice(0, 16)}-`;
      const copies = await storedCopies(store, prefix);
      const note = { source: tree.modules[0]?.root, revision: tree.revision, contents: contentsOf(tree) };
      const complete = async (base: string, check: Awaited<ReturnType<typeof copyStamp>>): Promise<void> => {
        await writeFile(join(base, `${COMPLETE}.new`), JSON.stringify({ base, ...check, ...note }));
        await rename(join(base, `${COMPLETE}.new`), join(base, COMPLETE));
      };
      const stampOf = (base: string, verify: boolean) => copyStamp(tree.modules, (index) => packageIn(base, index), verify);
      for (const copy of copies) {
        if (copy.revision !== tree.revision || copy.stamp === undefined) continue;
        const check = await stampOf(copy.base, copy.settled !== true).catch(() => undefined);
        if (check?.stamp !== copy.stamp) continue;
        await complete(copy.base, check).catch(() => undefined);
        this.bases.set(tree.revision, copy.base);
        return packageIn(copy.base);
      }
      const base = await copyTree(source, tree, store, prefix, async (folder) => complete(folder, await stampOf(folder, false)));
      this.bases.set(tree.revision, base);
      const older = await storedCopies(store).catch(() => []);
      await this.removeUnused(older.filter((copy) => copy.source === note.source && copy.base !== base));
      return packageIn(base);
    });
  }

  /** The note goes first: without it nobody picks what is left of a copy, however much that is. */
  private async removeUnused(copies: readonly StoredCopy[]): Promise<void> {
    const inUse = this.inUse();
    for (const { base } of copies) {
      if (inUse.has(base)) continue;
      const unlisted = await rm(join(base, COMPLETE), { force: true }).then(() => true, () => false);
      if (unlisted) this.remove(Promise.resolve(base));
    }
  }
}

async function markUsed(base: string): Promise<void> {
  const now = new Date();
  await utimes(join(base, COMPLETE), now, now).catch(() => undefined);
}

/** The one last used first. */
async function storedCopies(store: string, prefix = ""): Promise<StoredCopy[]> {
  const copies: StoredCopy[] = [];
  const entries = await readdir(store, { withFileTypes: true });
  await runWithConcurrency(entries.map((entry) => async () => {
    if (!entry.name.startsWith(prefix) || !entry.isDirectory() || !/^[a-f0-9]{16}-[A-Za-z0-9]{6}$/u.test(entry.name)) return;
    const copy = await storedCopy(join(store, entry.name));
    if (copy !== undefined) copies.push(copy);
  }), NOTES_AT_ONCE);
  return copies.sort((a, b) => b.usedAt - a.usedAt);
}

/**
 * Undefined once it is gone: what was replaced is removed while others are looked at. The links between its modules
 * name the place it was made in, so one that was moved or copied with its data directory counts as unfinished.
 */
async function storedCopy(base: string): Promise<StoredCopy | undefined> {
  const note = await readFile(join(base, COMPLETE), "utf8").then((text): unknown => JSON.parse(text)).catch(() => undefined);
  const complete = isRecord(note) && note["base"] === base;
  const info = await stat(complete ? join(base, COMPLETE) : base).catch(() => undefined);
  if (info === undefined) return undefined;
  return complete
    ? { base, usedAt: info.mtimeMs, source: getString(note, "source"), revision: getString(note, "revision"), stamp: getString(note, "stamp"), settled: note["settled"] === true, contents: note["contents"] }
    : { base, usedAt: info.mtimeMs };
}

/** Copy a package with its dependencies below `parent`, linked to each other. Its contents are those of `tree`, or this fails. */
async function copyTree(source: string, { modules, revision }: InstalledTree, parent: string, prefix: string, finish?: (base: string) => Promise<void>): Promise<string> {
  const base = await mkdtemp(join(parent, prefix));
  try {
    for (const [index, module] of modules.entries()) {
      const target = packageIn(base, index);
      await mkdir(target);
      for (const entry of module.entries) {
        if (entry.kind === "directory") await mkdir(join(target, entry.path));
        else if (entry.kind === "link") await symlink(entry.target, join(target, entry.path));
      }
      await forEachFile(module.entries, (path) => copyFile(join(module.root, path), join(target, path), constants.COPYFILE_FICLONE));
      if (!await hasContentsOf(target, module)) throw new Error("Plugin contents changed while staging.");
      for (const [name, dependency] of module.links) {
        const link = join(target, "node_modules", name);
        await mkdir(dirname(link), { recursive: true });
        await symlink(packageIn(base, dependency), link, FOLDER_LINK);
      }
    }
    const after = await installedTree(source);
    if (after.revision !== revision || after.modules.some(({ stamp }, index) => stamp !== modules[index]?.stamp)) throw new Error("The plugin changed while loading. Retry the update.");
    await finish?.(base);
    return base;
  } catch (error) {
    await rm(base, { recursive: true, force: true });
    throw error;
  }
}
