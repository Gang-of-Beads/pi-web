import type { PluginDialog, PluginDialogHandle } from "./types";
import type { PluginDialogHost } from "./pluginHostUi";

interface QueuedDialog {
  /** Whose turn it belongs to: the plugin that asked, by its package's plugin id. */
  readonly turn: string;
  /** Throws when the host cannot present it. */
  present(): void;
  /** Ends it without its having been shown: its plugin hears `onClose`. */
  drop(): void;
}

/**
 * One plugin's dialogs at a time (docs/design/frontend-plugin-host.md, "Conflicting contributions").
 *
 * Two plugins that each ask the reader something used to stack in the order their requests
 * happened to arrive, the later one covering the earlier. Here a dialog asked for while another
 * plugin's is open waits its turn, first asked first shown. A dialog the showing plugin opens from
 * its own dialog still stacks on it and returns to it. The app's own confirmations do not pass
 * through here: they answer what the reader just did and stack at once.
 *
 * The turn belongs to the plugin by its package's id, not to one activation or one machine's copy
 * of it: plugins keep `ui` in module state, and a second copy of a plugin draws through the
 * element class the first copy defined, so a dialog and the one opened from it may be asked
 * through different activations' `ui`. Turning a plugin off ends the dialogs that activation asked
 * for (`onClose`, so a confirmation resolves false), shown or still waiting. A `ui` whose
 * activation has already ended is not refused, for the same reason: its dialogs take the plugin's
 * turn and end when the reader closes them.
 */
export class DialogQueue {
  private readonly waiting: QueuedDialog[] = [];
  private readonly shown = new Set<QueuedDialog>();

  constructor(private readonly host: PluginDialogHost) {}

  open(pluginId: string, owner: AbortSignal, dialog: PluginDialog): PluginDialogHandle {
    let handle: PluginDialogHandle | undefined;
    let ended = false;
    const forget = (): boolean => {
      if (ended) return false;
      ended = true;
      owner.removeEventListener("abort", close);
      this.shown.delete(queued);
      const index = this.waiting.indexOf(queued);
      if (index >= 0) this.waiting.splice(index, 1);
      return true;
    };
    const end = (): void => {
      if (!forget()) return;
      try {
        dialog.onClose?.();
      } finally {
        this.showNext();
      }
    };
    const close = (): void => {
      if (handle === undefined) end();
      else handle.close();
    };
    const queued: QueuedDialog = {
      turn: pluginId,
      present: () => {
        this.shown.add(queued);
        handle = this.host.showDialog({ ...dialog, onClose: end });
      },
      drop: end,
    };
    if (!owner.aborted) owner.addEventListener("abort", close, { once: true });
    if (!this.hasTurn(queued.turn)) {
      this.waiting.push(queued);
      return { close };
    }
    try {
      queued.present();
    } catch (error) {
      forget();
      throw error;
    }
    return { close };
  }

  private hasTurn(turn: string): boolean {
    if (this.shown.size === 0) return this.waiting.length === 0;
    for (const queued of this.shown) if (queued.turn === turn) return true;
    return false;
  }

  /** A waiting dialog the host cannot present is logged and ended, never thrown into the dialog that just closed. */
  private showNext(): void {
    while (this.shown.size === 0) {
      const next = this.waiting.shift();
      if (next === undefined) return;
      try {
        next.present();
      } catch (error) {
        console.error("[plugin] A waiting dialog could not be shown", error);
        try {
          next.drop();
        } catch (closeError) {
          console.error("[plugin] A dialog that was never shown failed while closing", closeError);
        }
      }
    }
  }
}
