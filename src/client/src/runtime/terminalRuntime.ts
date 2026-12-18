import { terminalsApi as defaultApi, type RunTerminalCommandInput, type TerminalCommandRun, type TerminalCommandRunFilter, type Workspace } from "../api";
import type { TerminalCommandRunsInternalRuntime } from "../plugins/types";

type TimerId = ReturnType<typeof globalThis.setTimeout>;
type SetTimer = (handler: () => void, timeout: number) => TimerId;
type ClearTimer = (id: TimerId) => void;

export interface TerminalCommandRunsRuntimeDependencies {
  api?: Pick<typeof defaultApi, "runTerminalCommand" | "listCommandRuns" | "getCommandRun">;
  openTerminal: (workspace: Workspace | undefined, options?: { terminalId?: string | undefined }) => void | Promise<void>;
  /**
   * Taken when a command is asked for: whether opening its terminal is still what the reader
   * wants once the command has started. A reader who moved on meanwhile stays where they are (D8).
   */
  stillWanted?: () => () => boolean;
  visit?: AbortSignal | undefined;
  owner?: AbortSignal | undefined;
  pollIntervalMs?: number;
  setTimeout?: SetTimer;
  clearTimeout?: ClearTimer;
}

export function createTerminalCommandRunsRuntime(origin: string, deps: TerminalCommandRunsRuntimeDependencies): TerminalCommandRunsInternalRuntime {
  const api = deps.api ?? defaultApi;
  const pollIntervalMs = deps.pollIntervalMs ?? 1000;
  const setTimer = deps.setTimeout ?? defaultSetTimeout();
  const clearTimer = deps.clearTimeout ?? defaultClearTimeout();

  return {
    async runCommand(input: RunTerminalCommandInput) {
      deps.visit?.throwIfAborted();
      deps.owner?.throwIfAborted();
      const wanted = deps.stillWanted?.();
      const run = await api.runTerminalCommand(origin, input);
      if (input.open === true && deps.visit?.aborted !== true && deps.owner?.aborted !== true && (wanted?.() ?? true)) void deps.openTerminal(input.workspace, { terminalId: run.terminalId });
      const completed = waitForCommandRunCompletion(run, api, pollIntervalMs, setTimer, clearTimer, deps.owner);
      void completed.catch(() => undefined);
      return { run, completed };
    },
    listCommandRuns: async (filter?: TerminalCommandRunFilter) => {
      deps.visit?.throwIfAborted();
      return api.listCommandRuns(filter);
    },
    getCommandRun: async (runId: string) => {
      deps.visit?.throwIfAborted();
      return api.getCommandRun(runId);
    },
    open: (options?: { terminalId?: string | undefined }) => {
      if (deps.visit?.aborted !== true) void deps.openTerminal(undefined, options);
    },
  };
}

function waitForCommandRunCompletion(
  initialRun: TerminalCommandRun,
  api: Pick<typeof defaultApi, "getCommandRun">,
  pollIntervalMs: number,
  setTimer: SetTimer,
  clearTimer: ClearTimer,
  owner?: AbortSignal,
): Promise<TerminalCommandRun> {
  if (isTerminalCommandRunFinal(initialRun)) return Promise.resolve(initialRun);
  return new Promise((resolve, reject) => {
    let timer: TimerId | undefined;
    let settled = false;

    const settle = (result: TerminalCommandRun | Error) => {
      if (settled) return;
      settled = true;
      owner?.removeEventListener("abort", stop);
      if (timer !== undefined) clearTimer(timer);
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    const stop = () => { settle(new DOMException("Stopped observing the terminal command.", "AbortError")); };
    const poll = () => {
      if (settled) return;
      void api.getCommandRun(initialRun.id).then((run) => {
        if (settled) return;
        if (run === undefined) settle(new Error("The command record is unavailable. Its outcome is unknown."));
        else if (isTerminalCommandRunFinal(run)) settle(run);
        else timer = setTimer(poll, pollIntervalMs);
      }).catch((error: unknown) => { settle(error instanceof Error ? error : new Error(String(error))); });
    };
    if (owner?.aborted === true) { stop(); return; }
    owner?.addEventListener("abort", stop, { once: true });
    timer = setTimer(poll, pollIntervalMs);
  });
}

function isTerminalCommandRunFinal(run: TerminalCommandRun): boolean {
  return run.status === "succeeded" || run.status === "failed";
}

function defaultSetTimeout(): SetTimer {
  return (handler, timeout) => globalThis.setTimeout(handler, timeout);
}

function defaultClearTimeout(): ClearTimer {
  return (id) => { globalThis.clearTimeout(id); };
}
