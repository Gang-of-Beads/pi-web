import { SERVICE_RESTART_NOTES, type PiWebComponentStatus, type PiWebInstallationInfo, type PiWebPackageManager, type PiWebReleaseStatus, type PiWebStatusMessage, type PiWebStatusResponse, type PiWebUpdateState, type PiWebStatusSeverity, type PluginListAction, type PluginListModel, type PluginListRow, type PluginListTone } from "@gang-of-beads/pi-web/plugin-api";
import { AUTO_UPDATE_WORDS, autoUpdateState } from "./autoUpdate.js";
import { MOBILE_DATA_LABEL, MOBILE_DATA_WORDS, updateGate, type MobileDataChoice } from "./mobileData.js";
import { formatVersion, installationLabel } from "./updatesLogic.js";
import { piPackagesGroup, type PiPackageGroupActions } from "./piPackageRows.js";

/**
 * The Updates page as the host draws it (owner, 2026-10-06: mockup
 * `updates.png`: do not hand the reader commands to run here).
 *
 * The page used to hand the reader shell commands to copy or run. It now says
 * what is installed and running, and every action is a button: the plugin
 * starts the command in a terminal the reader can follow, and the command's
 * text never reaches the page. Each row's state is named by one classifier and
 * drawn through one table, so an unhandled state fails to compile.
 */
export type RestartTarget = "web" | "sessiond";

export interface UpdatesPageActions {
  /** Check for a release now; absent when the host cannot. */
  readonly check: (() => void) | undefined;
  readonly checking: boolean;
  /** Start an update command; absent when this page cannot run commands. */
  readonly update: ((command: string, version: string) => void) | undefined;
  /** Why the reader's latest Update did not start, and the version it was for: told while that version is still the one to install. */
  readonly updateFailure?: { readonly words: string; readonly version: string } | undefined;
  /** Start a restart command; absent when this page cannot run commands. */
  readonly restart: ((target: RestartTarget, command: string) => void) | undefined;
  /** Open the Settings field where the update command is saved; absent on older hosts. */
  readonly setUpdateCommand: (() => void) | undefined;
  readonly piPackages: PiPackageGroupActions;
  /** How this device treats mobile data, and the setter the page's own row uses. */
  readonly mobileData: MobileDataChoice;
  readonly setMobileData: ((choice: MobileDataChoice) => void) | undefined;
  /** Whether the connection this page is drawn on is metered. */
  readonly metered: boolean;
  /** Turn the machine's automatic update on or off; absent when this page cannot save it. */
  readonly setAutoUpdate?: ((enabled: boolean) => void) | undefined;
  /** A save of the switch is in flight. */
  readonly autoUpdateSaving?: boolean;
  /** What the reader last saved here, shown until the machine's status says the same. */
  readonly autoUpdateSaved?: boolean | undefined;
  /** The last save of the switch failed. */
  readonly autoUpdateFailed?: boolean;
}

/** The automatic update's row and its key; no row for a machine whose PI WEB is older than the switch. */
function autoUpdateRow(status: PiWebStatusResponse, actions: UpdatesPageActions): { rows: PluginListRow[]; actions: PluginListAction[] } {
  const read = autoUpdateState(status);
  if (read === "unknown") return { rows: [], actions: [] };
  const state = read === "unavailable" || actions.autoUpdateSaved === undefined ? read : actions.autoUpdateSaved ? "on" : "off";
  const set = actions.setAutoUpdate;
  const key: PluginListAction[] = set === undefined || state === "unavailable" ? [] : [{
    id: "auto-update",
    label: state === "on" ? "Stop updating in the background" : "Update in the background",
    disabled: actions.autoUpdateSaving === true,
    run: () => { set(state !== "on"); },
  }];
  const words = AUTO_UPDATE_WORDS[state];
  const said = actions.autoUpdateFailed === true ? { ...words, detail: `Could not save this. ${words.detail}` } : words;
  return { rows: [{ id: "automatic", title: "Background updates", ...said }], actions: key };
}

export type ClockTime = (iso: string) => string | undefined;

type RowBody = Omit<PluginListRow, "id" | "title">;

const detailOf = (detail: string | undefined): Pick<PluginListRow, "detail"> => detail === undefined || detail === "" ? {} : { detail };

type LatestState = "skipped" | "failed" | "newer" | "current" | "unknown";

function latestState(release: PiWebReleaseStatus): LatestState {
  if (release.skipped === true) return "skipped";
  if (release.error !== undefined) return "failed";
  if (release.latestVersion === undefined) return "unknown";
  return release.updateAvailable ? "newer" : "current";
}

const LATEST_ROW: Readonly<Record<LatestState, (release: PiWebReleaseStatus, checked: string | undefined) => RowBody>> = {
  skipped: () => ({ value: "not checked", detail: "This machine skips the release check." }),
  failed: (release, checked) => ({ status: { label: "check failed", tone: "problem" }, ...detailOf([release.error, checked].filter((part) => part !== undefined).join(" · ")) }),
  newer: (release, checked) => ({ status: { label: formatVersion(release.latestVersion), tone: "attention" }, ...detailOf(checked) }),
  current: (_release, checked) => ({ status: { label: "up to date", tone: "good" }, ...detailOf(checked) }),
  unknown: (_release, checked) => ({ value: "unknown", ...detailOf(checked) }),
};

const MANAGED_WORDS: Readonly<Record<PiWebPackageManager, { readonly withCommand: string; readonly withoutCommand: string }>> = {
  nix: { withCommand: "Updated by this machine's update command.", withoutCommand: "Managed by your nix configuration. Save an update command in Settings to update from here." },
};

function installedDetail(installation: PiWebInstallationInfo | undefined, hasUpdateCommand: boolean): string | undefined {
  const manager = installation?.manager;
  if (manager === undefined) return installation?.path;
  const words = MANAGED_WORDS[manager];
  return hasUpdateCommand ? words.withCommand : words.withoutCommand;
}

type ServiceState = "unavailable" | "stale" | "current";

function serviceState(component: PiWebComponentStatus): ServiceState {
  if (!component.available) return "unavailable";
  return component.stale ? "stale" : "current";
}

const SERVICE_ROW: Readonly<Record<ServiceState, (component: PiWebComponentStatus) => RowBody>> = {
  current: (component) => ({ status: { label: `running ${formatVersion(component.runtimeVersion)}`, tone: "good" } }),
  stale: (component) => ({ status: { label: "restart needed", tone: "attention" }, detail: `running ${formatVersion(component.runtimeVersion)} · installed ${formatVersion(component.installedVersion)}` }),
  unavailable: (component) => ({ status: { label: "unavailable", tone: "problem" }, ...detailOf(component.error) }),
};

/**
 * The first note the Services rows draw, web then session daemon, read from a status of any shape:
 * the update pop-up says it on its PI WEB line, so the line follows the same status as this page.
 *
 * It stays in this browser-only module: `SERVICE_RESTART_NOTES` is a runtime import from the host
 * contract, which esbuild inlines into the browser bundle but which the server half, loaded
 * unbundled, cannot resolve. In a module the server half imports (`piWebUpdateOffer.ts`) it failed
 * the updates server plugin with ERR_MODULE_NOT_FOUND.
 */
export function servicesRestartNote(status: unknown): string | undefined {
  const notes = Object.entries(SERVICE_RESTART_NOTES);
  const components = fieldOf(status, "components");
  return ["web", "sessiond"]
    .map((component) => fieldOf(fieldOf(components, component), "serviceRestart"))
    .map((state) => notes.find(([known]) => known === state)?.[1])
    .find((note) => note !== undefined);
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Object.entries(value).find(([name]) => name === key)?.[1] : undefined;
}

function serviceRow(id: string, component: PiWebComponentStatus): PluginListRow {
  const body = SERVICE_ROW[serviceState(component)](component);
  const restartWords = component.serviceRestart === undefined ? undefined : SERVICE_RESTART_NOTES[component.serviceRestart];
  return { id, title: component.label, ...body, ...detailOf([body.detail, restartWords].filter((part) => part !== undefined).join(" · ")) };
}

/**
 * What the state's row says under its words: the failure's reason and the command's last lines, the
 * version at stake, why it is unknown or waits. A machine that updates by hand also gets the command
 * to run there, since it has no key that would run it.
 */
function stateDetail(state: PiWebUpdateState, clock: ClockTime, command: string | undefined): string | undefined {
  if (state.kind === "manual" && command !== undefined && command !== "") return `${state.version}\nRun on the machine: ${command}`;
  if (state.kind === "failed") return [state.reason, state.tail].filter((part) => part !== undefined).join("\n");
  if (state.kind === "updating") return [`started ${clock(state.startedAt) ?? state.startedAt}`, state.tail].filter((part) => part !== undefined).join("\n");
  if (state.kind === "unknown") return UNKNOWN_REASON[state.reason];
  if (state.kind === "background" && state.waiting === "wifi") return `${state.version}, once this phone is on Wi-Fi`;
  return "version" in state ? state.version : undefined;
}

const UNKNOWN_REASON: Readonly<Record<Extract<PiWebUpdateState, { kind: "unknown" }>["reason"], string>> = {
  "not-checked": "This machine does not check for new releases.",
  "check-failed": "The release check failed.",
  "no-version": "This machine does not say which version it runs.",
  "daemon-silent": "The session daemon did not answer, so its version is not known.",
};

/**
 * The machine's state, or for a PI WEB older than the state (a page newer than its server), what
 * its release check and commands say, so the page still offers the update it can run.
 */
function updateStateOf(status: PiWebStatusResponse): PiWebUpdateState | undefined {
  if (status.update !== undefined) return status.update;
  const latest = status.release.latestVersion;
  if (!status.release.updateAvailable || latest === undefined) return undefined;
  return status.commands.update !== undefined && status.commands.update !== "" ? { kind: "available", version: latest } : { kind: "manual", version: latest };
}

/** The state's row in this page's own words; the shell has its own for the strip. */
const STATE_WORDS: Readonly<Record<PiWebUpdateState["kind"], { readonly title: string; readonly value: string }>> = {
  updating: { title: "Updating PI WEB", value: "updating" },
  failed: { title: "The update did not install", value: "failed" },
  "restart-web": { title: "PI WEB is installed; the web process still runs the old one", value: "restart web" },
  "restart-daemon": { title: "PI WEB is installed; the session daemon still runs the old one", value: "restart daemon" },
  background: { title: "A new release will be installed in the background", value: "will update" },
  available: { title: "A new release is available", value: "available" },
  manual: { title: "A new release is available; this machine updates by hand", value: "by hand" },
  current: { title: "Up to date", value: "up to date" },
  unknown: { title: "The update state is not known", value: "unknown" },
};

/** What each state's row wears: only a failure is a problem, only an available release asks for a key. */
const STATE_TONE: Readonly<Record<PiWebUpdateState["kind"], PluginListTone>> = {
  updating: "neutral",
  failed: "problem",
  "restart-web": "attention",
  "restart-daemon": "attention",
  background: "neutral",
  available: "attention",
  manual: "neutral",
  current: "good",
  unknown: "neutral",
};

const RESTART_LABEL: Readonly<Record<RestartTarget, string>> = { web: "Restart web", sessiond: "Restart session daemon" };

function restartActions(status: PiWebStatusResponse, actions: UpdatesPageActions): PluginListAction[] {
  const restart = actions.restart;
  if (restart === undefined) return [];
  const commands: readonly (readonly [RestartTarget, string | undefined])[] = [["web", status.commands.restartWeb], ["sessiond", status.commands.restartSessiond]];
  return commands.flatMap(([target, command]) => command === undefined || command === ""
    ? []
    : [{ id: `restart-${target}`, label: RESTART_LABEL[target], run: () => { restart(target, command); } }]);
}

/**
 * PI WEB's update restarts the web process, which would cut a pi package update short, so it waits
 * while one runs; and it is offered only where the machine's state says the machine can run it: a
 * machine that updates by hand shows its command and no key that would be refused.
 */
function updateAction(status: PiWebStatusResponse, actions: UpdatesPageActions): PluginListAction | undefined {
  const update = actions.update;
  const command = status.commands.update;
  const state = updateStateOf(status);
  const latest = state !== undefined && (state.kind === "available" || state.kind === "failed") ? state.version : undefined;
  if (update === undefined || latest === undefined || command === undefined || command === "") return undefined;
  if (state?.kind === "failed") return { id: "update", label: "Try again", primary: true, disabled: actions.piPackages.updater?.busy() === true, run: () => { update(command, latest); } };
  const gate = updateGate(actions.mobileData, actions.metered);
  return {
    id: "update",
    // On mobile data with "only on Wi-Fi" the button says so rather than pretending it will download.
    label: gate === "warn" ? `Update to ${latest} on mobile data` : `Update to ${latest}`,
    primary: true,
    disabled: actions.piPackages.updater?.busy() === true,
    run: () => { update(command, latest); },
  };
}

/** A managed install with no update command links to the Settings field that can hold one (owner, 2026-10-07). */
function setCommandAction(installation: PiWebInstallationInfo | undefined, hasUpdateCommand: boolean, actions: UpdatesPageActions): PluginListAction | undefined {
  const open = actions.setUpdateCommand;
  if (open === undefined || hasUpdateCommand || installation?.manager === undefined) return undefined;
  return { id: "set-command", label: "Set an update command", run: open };
}

function checkAction(actions: UpdatesPageActions): PluginListAction | undefined {
  const check = actions.check;
  return check === undefined ? undefined : { id: "check", label: actions.checking ? "Checking…" : "Check now", disabled: actions.checking, run: check };
}

/**
 * Status messages whose fact a row of this page always draws: a restart needed
 * or a daemon that did not answer is its Services row, a pi package update is
 * its Pi packages row. `drawnByRows` is the single rule for which messages get
 * no row of their own, update-available included. Every other message (the
 * Docker fallback's, and any the server adds later) gets a row of its own, so
 * whatever the page's badge counts is on the page, once. The message's command
 * is never drawn.
 */
const DRAWN_BY_ROWS: ReadonlySet<string> = new Set(["web-stale", "sessiond-stale", "sessiond-unavailable", "pi-package-updates"]);

/**
 * Whether the update-available advice is already said by the page in a state: by the state's row
 * itself (an update under way, or one the background will run), by the Update key when the page
 * draws one (a new release, a failed run), or never (a machine that updates by hand, whose advice
 * says how - under `pi-web run`, restart the container - beside the command its row shows; and every
 * state without a release to offer).
 */
const ADVICE_SAID: Readonly<Record<PiWebUpdateState["kind"], "row" | "key" | "never">> = {
  updating: "row",
  background: "row",
  available: "key",
  failed: "key",
  manual: "never",
  "restart-web": "never",
  "restart-daemon": "never",
  current: "never",
  unknown: "never",
};

/** An update available gets a row of its own unless the page says it already; see `ADVICE_SAID`. A PI WEB older than the state goes by its command. */
function drawnByRows(message: PiWebStatusMessage, state: PiWebUpdateState | undefined, keyDrawn: boolean, hasUpdateCommand: boolean): boolean {
  if (message.id !== "update-available") return DRAWN_BY_ROWS.has(message.id);
  if (state === undefined) return hasUpdateCommand;
  const said = ADVICE_SAID[state.kind];
  return said === "row" || (said === "key" && keyDrawn);
}

const SEVERITY_TONE: Readonly<Record<PiWebStatusSeverity, PluginListTone>> = { info: "neutral", warning: "attention", error: "problem" };

function messageRow(message: PiWebStatusMessage): PluginListRow {
  return { id: message.id, title: message.title, status: { label: message.severity, tone: SEVERITY_TONE[message.severity] }, ...detailOf(message.body) };
}

/** The choice row's actions, in the order the labels are written. */
const CHOICE_ORDER: readonly MobileDataChoice[] = ["ask", "auto", "never"];

const PAGE_WORDS = {
  empty: "This machine reported nothing to update.",
  reading: "Checking PI WEB update status…",
  failed: "This machine did not say how PI WEB is installed.",
  stale: "Could not refresh - showing the last read.",
} as const;

const RUN_NOTE = "An update runs on the machine, and its last lines show in the row above. A restart opens in a new terminal on the Terminal page, so you can follow it.";

export function updatesPageModel(status: PiWebStatusResponse | undefined, actions: UpdatesPageActions, clock: ClockTime): PluginListModel {
  if (status === undefined) return { read: "reading", groups: [], words: PAGE_WORDS };
  const release = status.release;
  const checkedAt = release.checkedAt === undefined ? undefined : clock(release.checkedAt);
  const checked = checkedAt === undefined ? undefined : `checked ${checkedAt}`;
  const web = status.components.web;
  const hasUpdateCommand = status.commands.update !== undefined && status.commands.update !== "";
  const restarts = restartActions(status, actions);
  const updateState = updateStateOf(status);
  const update = updateState?.kind === "updating" ? undefined : updateAction(status, actions);
  const refused = actions.updateFailure;
  const refusal = refused !== undefined && (updateState?.kind === "available" || updateState?.kind === "failed") && updateState.version === refused.version ? refused.words : undefined;
  const stateRow: PluginListRow[] = updateState === undefined ? [] : [{
    id: "state",
    title: STATE_WORDS[updateState.kind].title,
    status: { label: STATE_WORDS[updateState.kind].value, tone: STATE_TONE[updateState.kind] },
    ...detailOf(stateDetail(updateState, clock, status.commands.update)),
  }, ...(refusal === undefined ? [] : [{ id: "update-failure", title: "The update did not start", status: { label: "failed", tone: "problem" as const }, detail: refusal }])];
  const automatic = autoUpdateRow(status, actions);
  const piWeb = [checkAction(actions), update, setCommandAction(web.installation, hasUpdateCommand, actions), ...automatic.actions].filter((action) => action !== undefined);
  const runs = restarts.length > 0 || update !== undefined;
  const packagesCheckedAt = status.piPackages?.checkedAt === undefined ? undefined : clock(status.piPackages.checkedAt);
  const packages = piPackagesGroup(status.piPackages, actions.piPackages, packagesCheckedAt);
  return {
    read: "ready",
    words: PAGE_WORDS,
    groups: [
      { id: "messages", heading: "Messages", rows: status.messages.filter((message) => !drawnByRows(message, updateState, update !== undefined, hasUpdateCommand)).map(messageRow) },
      {
        id: "pi-web",
        heading: "PI WEB",
        rows: [
          ...stateRow,
          { id: "version", title: "Version", value: formatVersion(web.runtimeVersion) },
          { id: "latest", title: "Latest", ...LATEST_ROW[latestState(release)](release, checked) },
          { id: "installed", title: "Installed from", value: installationLabel(web.installation), ...detailOf(installedDetail(web.installation, hasUpdateCommand)) },
          ...automatic.rows,
        ],
        actions: piWeb,
      },
      /** Only a phone has mobile data to spare: on a desktop the choice can never change anything. */
      ...(status.components.web.platform !== "termux" ? [] : [{
        id: "downloads",
        heading: "Downloads",
        rows: [{
          id: "mobile-data",
          title: "On mobile data",
          value: MOBILE_DATA_LABEL[actions.mobileData],
          detail: actions.metered ? `This phone is on mobile data. ${MOBILE_DATA_WORDS[actions.mobileData]}` : MOBILE_DATA_WORDS[actions.mobileData],
        }],
        actions: actions.setMobileData === undefined ? [] : CHOICE_ORDER
          .filter((choice) => choice !== actions.mobileData)
          .map((choice) => ({ id: `mobile-${choice}`, label: MOBILE_DATA_LABEL[choice], run: () => { actions.setMobileData?.(choice); } })),
      }]),
      {
        id: "services",
        heading: "Services",
        rows: [serviceRow("web", web), serviceRow("sessiond", status.components.sessiond)],
        actions: restarts,
      },
      packages.group,
    ],
    notes: [...packages.notes, ...(runs ? [RUN_NOTE] : [])],
  };
}
