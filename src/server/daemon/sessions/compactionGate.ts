import { AsyncLocalStorage } from "node:async_hooks";
import { getString, isRecord } from "../../../shared/unknownValues.js";
import type { PiAgentSession } from "./piSessionService.js";

/** A preflight refusal is returned by the ordinary handoff. D13 already published its failure row. */
export class CompactionRefusal extends Error {
  constructor() {
    super("compacting the history failed");
  }
}

/** The reader has the prompt back; the summary itself may still succeed. */
export class PreflightWithdrawal extends Error {}

const HOLD = "pi-web.compaction.hold";

interface StartingPrompt {
  id: string;
  ready: Promise<void>;
  signal: () => void;
}

const submitted = new AsyncLocalStorage<StartingPrompt>();

interface Means { provider: string; modelId: string; thinkingLevel: string }

function meansOf(session: PiAgentSession): Means | undefined {
  const model = session.model;
  return model === undefined ? undefined : { provider: model.provider, modelId: model.id, thinkingLevel: session.thinkingLevel };
}

function sameModel(value: unknown, means: Means): boolean {
  return getString(value, "provider") === means.provider && getString(value, "modelId") === means.modelId;
}

function sameMeans(value: unknown, means: Means): boolean {
  return sameModel(value, means) && getString(value, "thinkingLevel") === means.thinkingLevel;
}

/** A branch carries its own hold across reopens. A switch away and back is still a change. */
function heldOn(branch: readonly unknown[], means: Means): boolean {
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (!isRecord(entry)) continue;
    if (entry["type"] === "compaction") return false;
    if (entry["type"] === "model_change" && !sameModel(entry, means)) return false;
    if (entry["type"] === "thinking_level_change" && getString(entry, "thinkingLevel") !== means.thinkingLevel) return false;
    if (entry["type"] === "custom" && entry["customType"] === HOLD) return sameMeans(entry["data"], means);
  }
  return false;
}

/**
 * pi 1.10 awaits _checkCompaction(last, false) inside _prepareRun before committing a direct
 * prompt. An abort there still writes the prompt, and throwing from the later preflight callback
 * strands the run. Reject only that check, still inside pi's preflight cleanup. A peer without
 * this seam gets the ordinary abort; never return a prompt pi can still write.
 */
function watchPreflight(session: PiAgentSession) {
  const check: unknown = Reflect.get(session, "_checkCompaction");
  if (typeof check !== "function") return undefined;
  let active: { owner: StartingPrompt | undefined; refusal?: Error } | undefined;
  const wrapped = async (...args: unknown[]): Promise<unknown> => {
    if (args[1] !== false) return Reflect.apply(check, session, args);
    const current: NonNullable<typeof active> = { owner: submitted.getStore() };
    active = current;
    try {
      const result: unknown = await Reflect.apply(check, session, args);
      if (current.refusal !== undefined) throw current.refusal;
      return result;
    } finally {
      if (active === current) active = undefined;
    }
  };
  if (!Reflect.set(session, "_checkCompaction", wrapped)) return undefined;
  const prompt = session.prompt.bind(session);
  const custom = session.sendCustomMessage.bind(session);
  session.prompt = (...args) => submitted.exit(prompt, ...args);
  session.sendCustomMessage = (...args) => submitted.exit(custom, ...args);
  return {
    prompt,
    started: () => { active?.owner?.signal(); },
    refuse: () => {
      if (!active) return false;
      active.refusal ??= new CompactionRefusal();
      return true;
    },
    withdraw: (owner: StartingPrompt) => {
      if (active?.owner !== owner || !session.isCompacting) return false;
      active.refusal = new PreflightWithdrawal();
      return true;
    },
  };
}

/**
 * A failed automatic summary can take minutes and cost another full prompt cache write at
 * every step (owner report, 2026-12-22). Hold off only threshold attempts, not an explicit
 * /compact or the recovery an overflowing request needs. Never turn off pi's shared settings.
 */
export class CompactionGate {
  private startedWith: Means | undefined;
  private skipping = false;
  private readonly preflight: ReturnType<typeof watchPreflight>;
  private starting: StartingPrompt | undefined;

  constructor(private readonly session: PiAgentSession) {
    this.preflight = watchPreflight(session);
  }

  /** An input hook may start a different prompt before this one reaches pi.
   * Bind only this invocation; nested user and custom messages exit its scope. */
  submit(id: string, ...args: Parameters<PiAgentSession["prompt"]>): Promise<void> {
    if (!this.preflight) return this.session.prompt(...args);
    let signal = (): void => undefined;
    const ready = new Promise<void>((resolve) => { signal = resolve; });
    const owner = { id, ready, signal };
    this.starting = owner;
    return submitted.run(owner, this.preflight.prompt, ...args);
  }

  handed(): void {
    this.starting?.signal();
    this.starting = undefined;
  }

  async withdraw(id: string): Promise<boolean> {
    const owner = this.starting;
    if (owner?.id !== id) return false;
    await owner.ready;
    return this.starting === owner && this.preflight?.withdraw(owner) === true;
  }

  refusePreflight(): boolean {
    return this.preflight?.refuse() === true;
  }

  /** pi checks the signal immediately after notifying listeners. Only hide our own aborted pair. */
  skip(event: unknown, stopping: boolean): boolean {
    if (!isRecord(event)) return false;
    if (event["type"] === "compaction_end") {
      const skipped = this.skipping && event["reason"] === "threshold" && event["aborted"] === true;
      this.skipping = false;
      return skipped;
    }
    if (event["type"] !== "compaction_start") return false;
    this.preflight?.started();
    this.skipping = false;
    this.startedWith = meansOf(this.session);
    if (event["reason"] !== "threshold" || this.session.abortCompaction === undefined) return false;
    if (!stopping && !(this.startedWith && heldOn(this.session.sessionManager.getBranch(), this.startedWith))) return false;
    this.skipping = true;
    this.session.abortCompaction();
    return true;
  }

  /** Only promise the hold if it could be recorded, and for the model that actually failed. */
  hold(at: string): boolean {
    const means = meansOf(this.session);
    const manager = this.session.sessionManager;
    if (!means || this.session.abortCompaction === undefined || manager.appendCustomEntry === undefined) return false;
    if (this.startedWith !== undefined && !sameMeans(this.startedWith, means)) return false;
    try {
      manager.appendCustomEntry(HOLD, { ...means, at });
      return true;
    } catch (error) {
      console.error("[compaction] could not record a hold", String(error));
      return false;
    }
  }
}
