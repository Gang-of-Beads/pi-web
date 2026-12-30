import { SettingsManager } from "@earendil-works/pi-coding-agent";
import { isRecord } from "../../shared/unknownValues.js";
import { readProjectTrust } from "../shared/plugins/projectTrustReader.js";

type Storage = Parameters<typeof SettingsManager.fromStorage>[0];

function hasLock(value: unknown): value is Storage {
  return isRecord(value) && typeof value["withLock"] === "function";
}

function packages(text?: string): string {
  const value: unknown = text === undefined ? {} : JSON.parse(text.replace(/^\uFEFF/u, ""));
  if (!isRecord(value)) throw new Error("Invalid Pi settings.");
  return JSON.stringify(value["packages"] ?? []);
}

/** Pi writes the whole package array after an asynchronous install. Check
 * the read version inside Pi's lock, not before waiting for the install.
 * shortcut: Pi exposes fromStorage but not the file adapter; use its
 * public factory when the SDK exports one. Without a lock, fail closed. */
export function packageSettings(cwd: string, agentDir: string, projectTrusted: boolean): SettingsManager {
  const initial = SettingsManager.create(cwd, agentDir, { projectTrusted });
  const storage: unknown = Reflect.get(initial, "storage");
  if (!hasLock(storage)) throw new Error("This Pi version cannot safely change package settings.");
  const reads = new Map<string, string>();
  const settings = SettingsManager.fromStorage({
    withLock: (scope, callback) => {
      storage.withLock(scope, (current) => {
        const value = callback(current);
        if (value !== undefined) {
          if (scope === "project" && !readProjectTrust(cwd, agentDir).trusted) throw new Error("Workspace trust was revoked during installation.");
          if (packages(current) !== reads.get(scope)) throw new Error("Pi packages changed during installation. Check installed files and refresh the list.");
        }
        reads.set(scope, packages(value ?? current));
        return value;
      });
    },
  }, { projectTrusted });
  const [failure] = settings.drainErrors();
  if (failure) throw failure.error;
  return settings;
}
