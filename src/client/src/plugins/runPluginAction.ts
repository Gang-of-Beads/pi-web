import type { AppAction } from "../actions";
import { describeError } from "../notice";

/**
 * Run an action for the reader, under any frontend. An action explains its own refusals; one that
 * throws instead leaves the reader told what failed, not nothing, and the page goes on. The
 * promise resolves either way.
 */
export function runPluginAction(action: Pick<AppAction, "id" | "run">, say: (words: string) => void): Promise<void> {
  return Promise.resolve()
    .then(() => action.run())
    .catch((error: unknown) => {
      console.warn(`Action failed: ${action.id}`, error);
      say(`Action failed: ${describeError(error)}`);
    });
}
