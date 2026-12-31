import { css } from "lit";
import type { PluginDialog } from "../plugins/types";

/**
 * How a plugin dialog is presented, for whoever draws the dialog layer: one sheet and one class
 * table, so a dialog looks the same under every frontend. The sheet reads the document's `--pi-*`
 * tokens and `--pi-app-row-inset`, which only PI WEB's own frontend sets: where it is absent an
 * alert is sized against the whole viewport.
 */
export const PLUGIN_DIALOG_CLASS: Readonly<Record<NonNullable<PluginDialog["presentation"]>, string>> = {
  overlay: "plugin-dialog",
  fullscreen: "plugin-dialog plugin-dialog-fullscreen",
  alert: "plugin-dialog plugin-dialog-alert",
};

export const pluginDialogStyles = css`
  .plugin-dialog { position: fixed; inset: 0; z-index: var(--pi-layer-dialog); color: var(--pi-text); font: var(--pi-text-base) var(--pi-font-ui); line-height: inherit; }
  /* The surface sits below the app row's inset (ModalSurface's backdrop border), and on a phone
     100vh is the viewport with the browser's bars hidden: either way the bottom of a tall alert,
     its footer, was cut off where it cannot be scrolled to. */
  .plugin-dialog-alert { --modal-surface-width: min(480px, calc(100vw - 40px)); --modal-surface-max-height: calc(100vh - 40px - var(--pi-app-row-inset, 0px)); }
  @supports (height: 100dvh) { .plugin-dialog-alert { --modal-surface-max-height: calc(100dvh - 40px - var(--pi-app-row-inset, 0px)); } }
  /* The fullscreen presentation is the plugin page form: edge-to-edge, no
     card chrome, so content authored against a large canvas survives direct
     load instead of being squeezed into the centered overlay card. */
  .plugin-dialog-fullscreen { --modal-surface-width: 100%; --modal-surface-height: 100%; --modal-surface-max-height: 100%; --modal-surface-radius: 0; --modal-surface-border: 0; --modal-surface-shadow: none; }
`;
