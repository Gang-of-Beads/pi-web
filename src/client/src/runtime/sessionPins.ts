import { sessionPinsApi, type MachinePins } from "../api/clients";

interface MachineEntry {
  answer?: MachinePins;
  stale: boolean;
  read?: Promise<void>;
  writes: number;
}

/** Each machine owns one answer. A change heard during a read asks again rather than being overwritten by the old read. */
export class SessionPins {
  private readonly entries = new Map<string, MachineEntry>();
  private disposed = false;

  constructor(
    private readonly changed: (id: string, pins: MachinePins | undefined) => void,
    private readonly load: (id: string) => Promise<MachinePins> = id => sessionPinsApi.pins(id),
  ) {}

  known(id: string): MachinePins | undefined {
    return this.entries.get(id)?.answer;
  }

  fresh(id: string): boolean {
    const entry = this.entries.get(id);
    return entry?.answer !== undefined && !entry.stale && entry.read === undefined;
  }

  invalidate(id: string): void {
    const entry = this.entries.get(id);
    if (entry !== undefined) entry.stale = true;
  }

  ensure(id: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const entry = this.entry(id);
    if (entry.read !== undefined) return entry.read;
    if (!entry.stale) return Promise.resolve();
    entry.read = this.read(id, entry);
    return entry.read;
  }

  async write(id: string, send: () => Promise<MachinePins>): Promise<MachinePins> {
    if (this.disposed) throw new Error("This client has been disposed.");
    const entry = this.entry(id);
    const order = ++entry.writes;
    try {
      const answer = await send();
      if (this.entries.get(id) === entry && order === entry.writes) {
        entry.answer = answer;
        entry.stale = entry.read !== undefined;
        this.changed(id, answer);
      }
      return answer;
    } catch (error) {
      entry.stale = true;
      throw error;
    } finally {
      if (this.entries.get(id) === entry && (order !== entry.writes || entry.stale || entry.answer === undefined)) {
        entry.stale = true;
        void this.ensure(id);
      }
    }
  }

  retainMachines(ids: ReadonlySet<string>): void {
    for (const key of this.entries.keys()) {
      if (!ids.has(key)) this.entries.delete(key);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.entries.clear();
  }

  private entry(id: string): MachineEntry {
    const entry = this.entries.get(id) ?? { stale: true, writes: 0 };
    this.entries.set(id, entry);
    return entry;
  }

  private async read(id: string, entry: MachineEntry): Promise<void> {
    do {
      entry.stale = false;
      const order = entry.writes;
      try {
        const answer = await this.load(id);
        if (this.entries.get(id) !== entry) return;
        if (order === entry.writes) entry.answer = answer;
        else entry.stale = true;
      } catch {
        if (this.entries.get(id) !== entry) return;
        entry.stale = true;
        break;
      }
    } while (entry.stale);
    delete entry.read;
    this.changed(id, entry.stale ? undefined : entry.answer);
  }
}
