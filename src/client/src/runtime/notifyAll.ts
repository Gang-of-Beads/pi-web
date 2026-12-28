/** A reader may unsubscribe a sibling or add a new listener during dispatch. Only surviving original subscriptions hear the change. */
export function notifyAll<T>(listeners: ReadonlySet<(value: T) => void>, value: T, label: string): void {
  for (const listener of [...listeners]) {
    if (!listeners.has(listener)) continue;
    try {
      listener(value);
    } catch (error) {
      console.error(`A ${label} listener failed`, error);
    }
  }
}
