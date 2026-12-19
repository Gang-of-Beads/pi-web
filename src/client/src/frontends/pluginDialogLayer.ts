import { html, render } from "lit";
import { repeat } from "lit/directives/repeat.js";
import "../components/ModalSurface";
import { PLUGIN_DIALOG_CLASS, pluginDialogStyles } from "../components/pluginDialogStyles";
import { interactiveSurfaceStyles } from "../components/shared";
import { adoptSheets } from "../components/uiShared";
import type { PluginDialogHost } from "../plugins/pluginHostUi";
import type { PluginDialog, PluginDialogHandle } from "../plugins/types";

interface OpenDialog {
  readonly id: number;
  readonly dialog: PluginDialog;
  readonly close: () => void;
}

/**
 * The dialog layer of a page whose frontend draws none: plugin dialogs (`ui.showDialog`,
 * `ui.confirm`) open over the page on the surface the default frontend uses, so a plugin's
 * dialog works whatever frontend the reader chose. The plugin owns the content and its close
 * callbacks; this layer owns the surface. It keeps no history entry: Escape, the backdrop and the
 * plugin's own keys close a dialog, the back gesture does not. It lives as long as the page.
 */
export class PluginDialogLayer implements PluginDialogHost {
  private readonly element: HTMLElement;
  private readonly root: ShadowRoot;
  private open: readonly OpenDialog[] = [];
  private opened = 0;

  constructor(parent: HTMLElement) {
    this.element = parent.ownerDocument.createElement("div");
    this.root = this.element.attachShadow({ mode: "open" });
    adoptSheets(this.root, [interactiveSurfaceStyles, pluginDialogStyles]);
    parent.append(this.element);
  }

  showDialog(dialog: PluginDialog): PluginDialogHandle {
    const entry: OpenDialog = {
      id: ++this.opened,
      dialog,
      close: () => {
        if (!this.open.includes(entry)) return;
        this.open = this.open.filter((candidate) => candidate !== entry);
        this.draw();
        dialog.onClose?.();
      },
    };
    this.open = [...this.open, entry];
    this.draw();
    return { close: entry.close };
  }

  private draw(): void {
    render(repeat(this.open, (entry) => entry.id, (entry) => html`<div class=${PLUGIN_DIALOG_CLASS[entry.dialog.presentation ?? "overlay"]}><modal-surface .label=${entry.dialog.label} .onClose=${entry.close}>${entry.dialog.content}</modal-surface></div>`), this.root);
  }
}
