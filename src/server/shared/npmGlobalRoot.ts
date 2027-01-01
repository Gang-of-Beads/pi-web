import { execFile, type ChildProcess } from "node:child_process";
import { Socket } from "node:net";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Long enough for the slowest phone, so that only an npm that hangs runs into it, once per start. */
const NPM_ANSWER_MS = 30_000;

interface NpmQuestion {
  readonly askedAt: number;
  readonly answer: Promise<string | undefined>;
}

let question: NpmQuestion | undefined;

/**
 * Where npm keeps global packages; undefined where no npm says so.
 *
 * That stays the same while PI WEB runs, so npm is asked once and a directory it named is kept. Every
 * status read used to ask again, and one npm that never answered held them all.
 *
 * Throws when npm has had its time. That is not "no npm": a global install called a checkout for it
 * would name the wrong way to update.
 */
export async function readNpmGlobalRoot(): Promise<string | undefined> {
  question ??= { askedAt: performance.now(), answer: askNpm() };
  const asked = question;
  const root = await answeredWithin(asked.answer, asked.askedAt + NPM_ANSWER_MS - performance.now());
  if (root === undefined && question === asked) question = undefined;
  return root;
}

function answeredWithin<T>(answer: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error("npm has not said where it keeps global packages")); }, Math.max(0, ms));
    timer.unref();
    void answer.then(resolve, reject).finally(() => { clearTimeout(timer); });
  });
}

/** npm is a `.cmd` script on Windows, which only a shell can start. */
async function askNpm(): Promise<string | undefined> {
  const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", "npm root -g"]] : ["npm", ["root", "-g"]];
  try {
    const asked = execFileAsync(command, args, { encoding: "utf8" });
    letGo(asked.child);
    const root = (await asked).stdout.trim();
    return root === "" ? undefined : root;
  } catch {
    return undefined;
  }
}

/** Neither an npm that never answers nor the wait for it may keep PI WEB from stopping. */
function letGo(child: ChildProcess): void {
  child.unref();
  for (const output of [child.stdout, child.stderr]) if (output instanceof Socket) output.unref();
}
