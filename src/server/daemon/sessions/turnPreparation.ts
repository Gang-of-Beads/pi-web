/**
 * The gap in pi's agent loop between taking what waits and writing it.
 *
 * When a turn ends, pi's loop drains its steering lane (and, once no tool call is left, its
 * follow-up lane). It writes those messages into the conversation when the next turn begins.
 * Between the two it prepares that turn, and pi's session compacts there (pi-coding-agent 1.10,
 * `_compactBeforeNextAssistantResponse`), which can take minutes. A run aborted in that gap still
 * wrote what its loop had taken and then made a request that was already aborted, so the reader's
 * Stop put their waiting messages into the conversation behind a reply that would never answer
 * them (owner report, 2026-12-22).
 *
 * The watch knows what the loop holds (the batch it drained last, less what it has written) and
 * whether it is preparing a turn, and lets the daemon end the run there: a preparation that was cut
 * rejects once pi's part of it has returned, pi's loop ends the run on that, and what it held is
 * never written. The caller gets those messages back and owns them again.
 *
 * It reads agent-core through the hook pi's own session chains on (`prepareNextTurnWithContext`)
 * and through the two lanes' `drain`. An agent without either is never inside a preparation here,
 * and is stopped as before: nothing is cut that cannot be given back.
 */

/** pi-agent-core's next-turn hook, as far as this module reads it: the turn is passed through unread. */
export type TurnPreparationHook = (turn: never, signal?: AbortSignal) => unknown;

export interface PreparingAgent {
  prepareNextTurnWithContext?: TurnPreparationHook | undefined;
  abort?: (() => void) | undefined;
}

export interface TurnPreparation {
  /** Whether pi's loop is preparing its next turn now. */
  readonly inside: boolean;
  /** What the loop took and has not written, oldest first; empty outside a preparation. */
  readonly holding: readonly unknown[];
  /** The loop wrote `message` into the conversation: it holds it no longer. */
  written(message: unknown): void;
  /**
   * End the run where this preparation ends, as aborted, with `ending` as the error its last
   * reply states. Answers what the loop held and now never writes; undefined outside a
   * preparation, where nothing was cut and the loop writes what it took.
   */
  cut(ending: Error): readonly unknown[] | undefined;
}

const NEVER_PREPARING: TurnPreparation = { inside: false, holding: [], written: () => undefined, cut: () => undefined };

const LANES = ["steeringQueue", "followUpQueue"] as const;

type Drain = () => unknown;
type Prepared = { readonly returned: unknown } | { readonly threw: unknown };

/** Each lane's `drain`, when agent-core has both; the loop takes messages through nothing else. */
function laneDrains(agent: object): { lane: object; drain: Drain }[] | undefined {
  const drains = LANES.flatMap((name) => {
    const lane: unknown = Reflect.get(agent, name);
    const drain: unknown = typeof lane === "object" && lane !== null ? Reflect.get(lane, "drain") : undefined;
    return typeof lane === "object" && lane !== null && typeof drain === "function" ? [{ lane, drain: (): unknown => Reflect.apply(drain, lane, []) }] : [];
  });
  return drains.length === LANES.length ? drains : undefined;
}

/**
 * Put messages a cut took from the loop back at the head of the steering lane, in their order:
 * they were drained before anything that waits there now. The next run reads them first, as the
 * run that was cut would have.
 */
export function returnToSteeringLane(agent: object, messages: readonly unknown[]): void {
  if (messages.length === 0) return;
  const lane: unknown = Reflect.get(agent, LANES[0]);
  if (typeof lane !== "object" || lane === null) return;
  const waiting: unknown = Reflect.get(lane, "messages");
  Reflect.set(lane, "messages", [...messages, ...(Array.isArray(waiting) ? Array.from<unknown>(waiting) : [])]);
}

/** A copy of what a drain answered: the loop keeps the array itself. */
function batchOf(taken: unknown): unknown[] {
  return Array.isArray(taken) ? Array.from<unknown>(taken) : [];
}

export function watchTurnPreparation(agent: PreparingAgent): TurnPreparation {
  const prepare = agent.prepareNextTurnWithContext;
  const drains = laneDrains(agent);
  if (typeof prepare !== "function" || drains === undefined) return NEVER_PREPARING;

  /** The batch drained last: the one the loop carries into the preparation that follows it. */
  let drained: unknown[] = [];
  let held: unknown[] = [];
  let depth = 0;
  let ending: Error | undefined;

  for (const { lane, drain } of drains) {
    Reflect.set(lane, "drain", () => {
      const taken = drain();
      drained = batchOf(taken);
      return taken;
    });
  }

  agent.prepareNextTurnWithContext = async (turn, signal) => {
    depth += 1;
    held = drained;
    drained = [];
    let prepared: Prepared;
    try {
      prepared = { returned: await prepare.call(agent, turn, signal) };
    } catch (error: unknown) {
      prepared = { threw: error };
    }
    depth -= 1;
    held = [];
    const cut = ending;
    ending = undefined;
    if (cut !== undefined) {
      /** The run reads as aborted, not failed, whichever came first: this return or the caller's own abort. */
      if (signal?.aborted !== true) agent.abort?.();
      throw cut;
    }
    if ("threw" in prepared) throw prepared.threw;
    return prepared.returned;
  };

  return {
    get inside() { return depth > 0; },
    get holding() { return depth > 0 ? held : []; },
    written(message) {
      if (held.includes(message)) held = held.filter((candidate) => candidate !== message);
      if (drained.includes(message)) drained = drained.filter((candidate) => candidate !== message);
    },
    cut(error) {
      if (depth === 0) return undefined;
      ending = error;
      const given = held;
      held = [];
      return given;
    },
  };
}
