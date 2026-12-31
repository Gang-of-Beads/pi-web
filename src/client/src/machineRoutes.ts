import type { Machine, MachineConnection } from "../../shared/apiTypes";
import { deadlineSignal } from "./api/requestDeadline";
import { directMachinesOf, directMachineUrl, setDirectMachines, type DirectMachine, type DirectMachines } from "./directMachineUrl";

/**
 * How this page reaches each machine saved as Auto (docs/design/browser-direct-machines.md, "Auto";
 * owner, 2027-01-01: when the browser cannot connect, fall back to the relay by itself).
 *
 * The machine list belongs to the PI WEB that serves the page and an approval belongs to one address
 * of it, so the same list opened at another address names machines that do not answer that page. An
 * Auto machine is asked whether it answers this one. Until it says so, and whenever it does not, its
 * paths stay on this PI WEB, which forwards them, so a machine not asked yet is already usable. A
 * machine saved as This browser is never forwarded; it is asked only why it did not answer.
 *
 * Nothing asks on a timer. A machine is asked when the list first names it, when a Machines list
 * checks it, when a request or a socket to it goes unanswered, and when the page comes back into view
 * or online.
 */

/** What a machine says to this page: it answers it, it is there but has not approved the page's address, or nothing. */
export type DirectAnswer = "answers" | "not-approved" | "silent";

/**
 * The page's own code for a read a machine refused because it has not approved this page's address.
 * A browser reports that refusal exactly like a dead link, so only asking tells the two apart.
 */
export const PAGE_NOT_APPROVED_CODE = "page-not-approved";

const FORWARDED_BECAUSE: Readonly<Record<DirectAnswer, string | undefined>> = {
  answers: undefined,
  "not-approved": "It has not approved this page's address, so this PI WEB forwards its traffic.",
  silent: "This browser cannot reach it, so this PI WEB forwards its traffic.",
};

/** How long a machine has to answer; the first reads of an Auto machine wait for it. */
const DIRECT_ANSWER_DEADLINE_MS = 3_000;

/** How soon a machine this PI WEB forwards for is asked again when it is not reached that way either: the pace at which lost reads are retried. */
const ASK_FORWARDED_AGAIN_MS = 15_000;

/** The answer this page gets to read there, if any. Its own fetch: the silence of another machine says nothing about this page's server. */
async function answerAt(machineId: string, machine: DirectMachine, endpoint: string): Promise<Response | undefined> {
  const url = directMachineUrl(`api/machines/${encodeURIComponent(machineId)}/${endpoint}`, new Map([[machineId, machine]]));
  if (url === undefined) return undefined;
  const deadline = deadlineSignal(DIRECT_ANSWER_DEADLINE_MS);
  try {
    return await fetch(url, { cache: "no-store", credentials: "omit", signal: deadline.signal });
  } catch {
    return undefined;
  } finally {
    deadline.done();
  }
}

/** Any page may read the state of a request for access, even of one that does not exist; only an approved page may read who is approved. */
async function askMachine(machineId: string, machine: DirectMachine): Promise<DirectAnswer> {
  const [there, approved] = await Promise.all([answerAt(machineId, machine, "machine-access/requests/none"), answerAt(machineId, machine, "machine-access/approved")]);
  if (approved?.ok === true) return "answers";
  return there === undefined ? "silent" : "not-approved";
}

/** The address and token a machine was asked at; what it said there is no answer for another one. */
function targetOf(machine: DirectMachine): string {
  return JSON.stringify([machine.baseUrl, machine.accessToken]);
}

export class MachineRoutes {
  private machines: readonly Machine[] = [];
  /** Every listed machine this browser may reach itself, whether it does now or not. */
  private reachable: DirectMachines = new Map();
  private readonly answers = new Map<string, { readonly target: string; readonly answer: DirectAnswer; readonly at: number }>();
  private readonly asking = new Map<string, { readonly target: string; readonly answer: Promise<DirectAnswer> }>();

  constructor(private readonly askOne: typeof askMachine = askMachine) {}

  /** The machine list as it is now. Its paths are routed before anything reads a machine. */
  follow(machines: readonly Machine[]): void {
    this.machines = machines;
    this.reachable = directMachinesOf(machines);
    this.route();
    for (const machine of machines) void this.settled(machine.id);
  }

  /** Resolves once it is known how this page reaches the machine: an Auto machine not asked yet is asked. */
  async settled(machineId: string): Promise<void> {
    if (this.isAuto(machineId) && this.answerOf(machineId) === undefined) await this.ask(machineId);
  }

  /** Asks an Auto machine again before it is checked; any other machine is always reached the same way. */
  async refreshed(machineId: string): Promise<void> {
    if (this.isAuto(machineId)) await this.ask(machineId);
  }

  /** The page is back in view or online, perhaps on another network: any Auto machine may answer it now, or no longer. */
  wake(): void {
    for (const machine of this.machines) void this.refreshed(machine.id);
  }

  /**
   * The machine was not reached, directly or through this PI WEB. One reached directly is asked at
   * once. One forwarded may be in reach of this browser alone, so it is asked again too, but not for
   * each failed retry.
   */
  connectionLost(machineId: string): void {
    const askedAt = this.answers.get(machineId)?.at ?? 0;
    if (this.isForwarded(machineId) && Date.now() - askedAt < ASK_FORWARDED_AGAIN_MS) return;
    void this.refreshed(machineId);
  }

  /** Ask a machine this browser may reach itself, once at a time; undefined for any other machine. */
  async ask(machineId: string): Promise<DirectAnswer | undefined> {
    const machine = this.reachable.get(machineId);
    if (machine === undefined) return undefined;
    const target = targetOf(machine);
    const running = this.asking.get(machineId);
    if (running?.target === target) return running.answer;
    const asked = { target, answer: this.askOne(machineId, machine) };
    this.asking.set(machineId, asked);
    const answer = await asked.answer;
    if (this.asking.get(machineId) !== asked) return answer;
    this.asking.delete(machineId);
    this.answers.set(machineId, { target, answer, at: Date.now() });
    this.route();
    return answer;
  }

  /** Why this PI WEB stands in for this browser now; undefined when it does not. */
  forwardedBecause(machineId: string): string | undefined {
    return this.isForwarded(machineId) ? FORWARDED_BECAUSE[this.answerOf(machineId) ?? "silent"] : undefined;
  }

  /** The side that reaches the machine now. */
  connectionNow(machine: Pick<Machine, "id" | "connectFrom">): MachineConnection {
    return this.isForwarded(machine.id) ? "server" : machine.connectFrom ?? "server";
  }

  /** Where a machine this browser may reach itself is, on whichever way it is reached now. */
  addressOf(machineId: string): string | undefined {
    return this.reachable.get(machineId)?.baseUrl;
  }

  isForwarded(machineId: string): boolean {
    return this.isAuto(machineId) && this.answerOf(machineId) !== "answers";
  }

  private isAuto(machineId: string): boolean {
    return this.reachable.has(machineId) && this.machines.find((machine) => machine.id === machineId)?.serverFallback === true;
  }

  private answerOf(machineId: string): DirectAnswer | undefined {
    const machine = this.reachable.get(machineId);
    const held = this.answers.get(machineId);
    return machine !== undefined && held?.target === targetOf(machine) ? held.answer : undefined;
  }

  private route(): void {
    setDirectMachines(new Map([...this.reachable].filter(([machineId]) => !this.isForwarded(machineId))));
  }
}

/** The page's one set of routes, beside the URL boundary they decide (`directMachineUrl.ts`). */
export const machineRoutes = new MachineRoutes();
