import { open } from "node:fs/promises";
import { CURRENT_SESSION_VERSION, migrateSessionEntries, parseSessionEntries, type FileEntry } from "@earendil-works/pi-coding-agent";
import { branchFromFileEntries, isCurrentVersionFile } from "./fileBranch.js";

type ReadPurpose = "display" | "plugin" | "delivery";

/**
 * A page can request many images before the session opens. Reading and parsing a large
 * transcript once per image exhausted the daemon heap. Share only overlapping display
 * reads of the same file revision. Plugins own mutable data and delivery needs a fresh
 * identity check, so neither borrows a display read.
 */
export class SessionFileReads {
  private readonly pending = new Map<string, Promise<FileEntry[]>>();

  async branch(path: string, purpose: ReadPurpose = "display"): Promise<unknown[] | undefined> {
    const entries = await this.entries(path, purpose);
    return entries === undefined ? undefined : branchFromFileEntries(entries);
  }

  /** Images may belong to a branch no longer selected. Only passive readers may migrate in memory. */
  async entries(path: string, purpose: ReadPurpose = "display"): Promise<readonly FileEntry[] | undefined> {
    const entries = await this.read(path, purpose);
    if (entries === undefined) return undefined;
    if (purpose === "plugin") migrateSessionEntries(entries);
    else if (!isCurrentVersionFile(entries, CURRENT_SESSION_VERSION)) return undefined;
    return entries;
  }

  private async read(path: string, purpose: ReadPurpose): Promise<FileEntry[] | undefined> {
    try {
      await using file = await open(path, "r");
      if (purpose !== "display") return parseSessionEntries(await file.readFile("utf8"));

      const { dev, ino, size, mtimeNs, ctimeNs } = await file.stat({ bigint: true });
      const key = [dev, ino, size, mtimeNs, ctimeNs, path].join(":");
      let read = this.pending.get(key);
      if (read === undefined) {
        read = file.readFile("utf8").then(parseSessionEntries).finally(() => {
          this.pending.delete(key);
        });
        this.pending.set(key, read);
      }
      return await read;
    } catch {
      return undefined;
    }
  }
}
