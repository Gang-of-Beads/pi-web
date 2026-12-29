import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { PiPackageSourceKind } from "../../shared/apiTypes.js";

/** A source's kind, name and pin; an npm source also carries what `npm view` is asked: the spec with its range or tag, else the bare name. */
type SourceFacts =
  | { readonly kind: "npm"; readonly displayName: string; readonly pinned: boolean; readonly npmSpec: string }
  | { readonly kind: Exclude<PiPackageSourceKind, "npm">; readonly displayName: string; readonly pinned: boolean };

/**
 * The source's kind, name and pin, mirroring pi's private `parseSource`.
 * shortcut: this copies pi's source grammar; switch to pi's export if pi ever exports one.
 */
export function piPackageSourceFacts(source: string): SourceFacts {
  const trimmed = source.trim();
  if (trimmed.startsWith("npm:")) return npmSourceFacts(trimmed.slice("npm:".length).trim());
  if (isLocalPathSource(trimmed)) return { kind: "local", displayName: trimmed, pinned: false };
  const hasGitPrefix = trimmed.startsWith("git:");
  const spec = hasGitPrefix ? trimmed.slice("git:".length).trim() : trimmed;
  if (!hasGitPrefix && !/^(https?|ssh|git):\/\//iu.test(spec)) return { kind: "local", displayName: trimmed, pinned: false };
  const ref = gitRef(spec);
  return { kind: "git", displayName: gitDisplayName(spec, ref), pinned: ref !== undefined };
}

function npmSourceFacts(spec: string): SourceFacts {
  const match = /^(@?[^@]+(?:\/[^@]+)?)(?:@(.+))?$/u.exec(spec);
  const name = match?.[1] ?? spec;
  const version = match?.[2];
  return {
    kind: "npm",
    displayName: name,
    pinned: version !== undefined && EXACT_VERSION.test(version),
    npmSpec: version === undefined ? name : spec,
  };
}

const EXACT_VERSION = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;

function isLocalPathSource(source: string): boolean {
  return !["npm:", "git:", "github:", "http:", "https:", "ssh:", "builtin:"].some((prefix) => source.startsWith(prefix));
}

function gitRepositoryPath(spec: string): string {
  const scp = /^git@[^:]+:(.+)$/u.exec(spec);
  if (scp?.[1] !== undefined) return scp[1];
  if (spec.includes("://")) {
    try {
      return new URL(spec).pathname.replace(/^\/+/u, "");
    } catch {
      return "";
    }
  }
  return spec.slice(spec.indexOf("/") + 1);
}

function gitRef(spec: string): string | undefined {
  const hash = spec.indexOf("#");
  if (hash >= 0) return nonEmpty(spec.slice(hash + 1));
  const path = gitRepositoryPath(spec);
  const at = path.indexOf("@");
  return at > 0 ? nonEmpty(path.slice(at + 1)) : undefined;
}

/**
 * The repository as host and path, without the credentials a URL may carry, whatever characters
 * they hold: everything up to the last "@" before the path goes, and an scp-like `user@host:path`
 * keeps `host/path`. A ref was cut off before, so no "@" of the path is left to cut at.
 */
function gitDisplayName(spec: string, ref: string | undefined): string {
  const withoutRef = ref === undefined ? spec : spec.slice(0, spec.length - ref.length - 1);
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//iu.exec(withoutRef)?.[0];
  const rest = withoutRef.slice(scheme?.length ?? 0);
  const hostAndPath = rest.slice(rest.lastIndexOf("@") + 1);
  return (scheme === undefined ? hostAndPath.replace(/^([^/:]+):/u, "$1/") : hostAndPath).replace(/\.git$/u, "");
}

function nonEmpty(value: string): string | undefined {
  return value === "" ? undefined : value;
}

export function packageIdentity(source: string, base: string): string {
  const info = piPackageSourceFacts(source);
  if (info.kind !== "local") return `${info.kind}:${info.displayName}`;
  const path = resolve(base, source.startsWith("~/") ? join(homedir(), source.slice(2)) : source);
  return "local:" + (process.platform === "win32" ? path.toLowerCase() : path);
}
