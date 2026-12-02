import type { PiWebStatusResponse, PiWebUpdateMode, PiWebUpdateModes, PluginListRow } from "@gang-of-beads/pi-web/plugin-api";

/**
 * The "New versions" row of the PI WEB and the Extensions groups: Quiet, Ask or Auto (owner,
 * 2026-12-01, Updates v3.1). The modes form a ladder: what Auto cannot install falls back to Ask,
 * and Quiet still lists new versions on this page, with no pop-up and no badge.
 */

export type UpdateSubject = keyof PiWebUpdateModes;

export interface ModesActions {
  /** The modes as the reader sees them, a choice being saved standing in for the stored one; `undefined` until the machine said. */
  readonly shown: PiWebUpdateModes | undefined;
  /** The subject whose choice is being saved. */
  readonly saving: UpdateSubject | undefined;
  /** The subject whose last choice the machine refused; the stored mode is drawn again. */
  readonly failed: UpdateSubject | undefined;
  /** Save a subject's mode; absent where this page cannot. */
  readonly set: ((subject: UpdateSubject, mode: PiWebUpdateMode) => void) | undefined;
}

export const MODE_ORDER: readonly PiWebUpdateMode[] = ["quiet", "ask", "auto"];

const MODE_LABEL: Readonly<Record<PiWebUpdateMode, string>> = { quiet: "Quiet", ask: "Ask", auto: "Auto" };

/** Where the machine runs, as far as its background installs differ: a phone waits for Wi-Fi, Windows for no session running. */
export type ModeHost = "phone" | "windows" | "other";

const PI_WEB_AUTO_WORDS: Readonly<Record<ModeHost, string>> = {
  phone: "Installed in the background, on Wi-Fi.",
  windows: "Installed in the background once no session is running and no terminal is open; PI WEB stops while it installs.",
  other: "Installed in the background.",
};

const MODE_WORDS: Readonly<Record<UpdateSubject, Readonly<Record<PiWebUpdateMode, (host: ModeHost) => string>>>> = {
  piWeb: {
    quiet: () => "New releases are listed here, without a pop-up or a badge.",
    ask: () => "A pop-up offers each new release once.",
    auto: (host) => PI_WEB_AUTO_WORDS[host],
  },
  extensions: {
    quiet: () => "New versions are listed here, without a pop-up or a badge.",
    ask: () => "A pop-up offers each new version once.",
    auto: (host) => `Installed in the background${host === "phone" ? ", on Wi-Fi" : ""}; a version that does not load is put back. A git checkout with local changes is asked about.`,
  },
};

export interface ModeRowOptions {
  /** Why Auto cannot install this subject here; the option is then held and the reason said. */
  readonly autoRefusal: string | undefined;
  readonly host: ModeHost;
  readonly autoDaemonRestart: boolean;
}

/** No row for a machine older than the modes: it would refuse the setting. A host older than the choice row draws the mode as the row's value. */
export function modeRow(subject: UpdateSubject, status: PiWebStatusResponse, actions: ModesActions, options: ModeRowOptions): PluginListRow | undefined {
  const stored = status.updateModes;
  if (stored === undefined) return undefined;
  const selected = (actions.shown ?? stored)[subject];
  const refusal = options.autoRefusal === undefined ? undefined : `Auto is not possible here: ${options.autoRefusal}`;
  /** Auto saved where it cannot run is Ask in effect: say why, then what happens instead. */
  const said = selected === "auto" && refusal !== undefined ? [refusal, MODE_WORDS[subject].ask(options.host)] : [MODE_WORDS[subject][selected](options.host), refusal];
  const restart = selected === "auto" && refusal === undefined && options.autoDaemonRestart
    ? subject === "piWeb" ? "The session daemon restarts by itself once no session is running and no terminal is open." : "A plugin waiting only for the session daemon gets its restart once no session is running and no terminal is open."
    : undefined;
  const detail = [actions.failed === subject ? "Could not save this." : undefined, ...said, restart].filter((part) => part !== undefined).join(" ");
  const set = actions.set;
  const row: PluginListRow = { id: `mode:${subject}`, title: "New versions", value: MODE_LABEL[selected], detail };
  if (set === undefined) return row;
  return {
    ...row,
    choice: {
      options: MODE_ORDER.map((mode) => ({ id: mode, label: MODE_LABEL[mode], ...(mode === "auto" && refusal !== undefined ? { disabled: true } : {}) })),
      selected,
      /** Both rows are held while either saves: a save carries one subject, and a click on the other would be lost. */
      busy: actions.saving !== undefined,
      onSelect: (id) => {
        const mode = MODE_ORDER.find((candidate) => candidate === id);
        if (mode !== undefined && mode !== selected) set(subject, mode);
      },
    },
  };
}
