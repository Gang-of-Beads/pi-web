import type { PiWebUpdateMode, PiWebUpdateModes } from "./pluginApiTypes.js";

/**
 * How new versions reach a machine: one choice for PI WEB and one for its extensions (owner,
 * 2026-12-01). The three are steps of one ladder, not separate options:
 *
 * - `quiet`: the Updates page lists what is new; nothing pops up.
 * - `ask`: a pop-up offers each new version once.
 * - `auto`: what the machine can install by itself it installs in the background; what it cannot
 *   (a git checkout with local changes, PI WEB on a machine that cannot update itself) is asked
 *   about, as `ask` would.
 */
export type UpdateMode = PiWebUpdateMode;

export type UpdateModes = PiWebUpdateModes;

/** The `updates` key of a machine's config: a subject left out keeps the choice its older switches made. */
export type PiWebUpdatesConfig = Partial<UpdateModes>;

export function isUpdateMode(value: unknown): value is UpdateMode {
  return value === "quiet" || value === "ask" || value === "auto";
}

/**
 * The modes a machine's config says. A machine that saved the older switches keeps what it chose:
 * `autoUpdate` and `autoUpdatePackages` on read as Auto, and the extensions pop-up turned off (kept
 * with the pop-up's answers) reads as Quiet.
 */
export function updateModesOf(config: { readonly updates?: PiWebUpdatesConfig; readonly autoUpdate?: boolean; readonly autoUpdatePackages?: boolean }, extensionsPopupOff: boolean): UpdateModes {
  return {
    piWeb: config.updates?.piWeb ?? (config.autoUpdate === true ? "auto" : "ask"),
    extensions: config.updates?.extensions ?? (config.autoUpdatePackages === true ? "auto" : extensionsPopupOff ? "quiet" : "ask"),
  };
}
