import { daemonRestartStops, pluginsWait, SERVICE_RESTART_NOTES, type PiWebComponentStatus, type PiWebInstallationInfo, type PiWebStatusMessage, type PiWebStatusResponse, type PiWebServiceRestartState, type PiWebStatusSeverity, type PiWebUpdateState, type PluginButton, type PluginListAction, type PluginListGroup, type PluginListModel, type PluginListRow, type PluginListTone } from "@gang-of-beads/pi-web/plugin-api";
import { formatVersion, installationLabel } from "./updatesLogic.js";
import { piPackagesGroup, type PiPackageGroupActions } from "./piPackageRows.js";
import { modeRow, type ModeHost, type ModesActions, type UpdateSubject } from "./updateModesRow.js";

/**
 * The Updates page as the host draws it (owner, 2026-12-01: design v3.1, in today's look).
 *
 * Four groups, each opening with the one row that says where things stand: "Restart to finish"
 * only while a restart is due, "PI WEB" with its version and how new versions arrive, "Extensions"
 * with what has a new version, and "This machine", with the restarts to start by hand and the
 * install details, which open on request. A message is said on the row it is about; the page has no group repeating them.
 * Every action is a button; a command's text shows only where the machine cannot run it itself.
 */

/** What the core restart route restarts: only what has to restart (owner, 2026-12-01). */
export type RestartProcess = "web" | "sessiond" | "all";

/** A line of an opened row's body: the list row's anatomy, drawn by the plugin inside the row. */
export interface InfoLine {
  readonly id: string;
  readonly title: string;
  readonly value?: string;
  readonly status?: { readonly label: string; readonly tone: PluginListTone };
  readonly detail?: string;
  readonly action?: PluginButton;
}

/** A row that opens: whether it is open, and its toggle. */
export interface Opening {
  readonly open: boolean;
  readonly toggle: () => void;
}

export interface UpdatesPageActions {
  /** Check for new versions now; absent when the host cannot. */
  readonly check: (() => void) | undefined;
  readonly checking: boolean;
  /** Start PI WEB's update to a version, asking first; absent when this page cannot. */
  readonly update: ((version: string) => void) | undefined;
  /** An update the reader confirmed is being started: the machine has not said it runs yet. */
  readonly updateStarting: boolean;
  /** The row of an update run opens to the command's last lines. */
  readonly log: Opening;
  readonly drawLog: (text: string) => unknown;
  /** Why the reader's latest Update did not start, and the version it was for: told while that version is still the one to install. */
  readonly updateFailure?: { readonly words: string; readonly version: string } | undefined;
  /** Restart what has to restart, asking first when that stops sessions; absent when this page cannot. */
  readonly restart: ((process: RestartProcess) => void) | undefined;
  readonly restarting: boolean;
  /** What went wrong with the latest restart from this page: it did not start, or was not seen back. */
  readonly restartFailure: { readonly title: string; readonly detail: string } | undefined;
  /** Open the Settings field where the update command is saved; absent on older hosts. */
  readonly setUpdateCommand: (() => void) | undefined;
  /** Copy a command for the reader to run on the machine; absent where the page cannot. */
  readonly copy: ((text: string) => void) | undefined;
  readonly modes: ModesActions;
  readonly piPackages: PiPackageGroupActions;
  readonly about: Opening;
  /** Draws an opened row's lines. */
  readonly drawLines: (lines: readonly InfoLine[]) => unknown;
}

export type ClockTime = (iso: string) => string | undefined;

type RowBody = Omit<PluginListRow, "id" | "title">;

const detailOf = (detail: string | undefined): Pick<PluginListRow, "detail"> => detail === undefined || detail === "" ? {} : { detail };

const joined = (separator: string, ...parts: readonly (string | undefined)[]): string => parts.filter((part) => part !== undefined && part !== "").join(separator);

/**
 * The machine's state, or for a PI WEB older than the state (a page newer than its server), what
 * its release check and commands say, so the page still offers the update it can run.
 */
function updateStateOf(status: PiWebStatusResponse): PiWebUpdateState {
  if (status.update !== undefined) return status.update;
  const latest = status.release.latestVersion;
  if (status.release.updateAvailable && latest !== undefined) return hasText(status.commands.update) && updateStartsHere(status) ? { kind: "available", version: latest } : { kind: "manual", version: latest };
  if (status.release.skipped === true) return { kind: "unknown", reason: "not-checked" };
  if (status.release.error !== undefined) return { kind: "unknown", reason: "check-failed" };
  return latest === undefined ? { kind: "unknown", reason: "not-checked" } : { kind: "current" };
}

const hasText = (value: string | undefined): value is string => value !== undefined && value !== "";

const lastLine = (text: string | undefined): string | undefined => text?.split("\n").filter((line) => line.trim() !== "").at(-1);

/** Docker and Windows cannot start an update detached; the machine's own state says so, an older status does not. */
const updateStartsHere = (status: PiWebStatusResponse): boolean => status.components.web.installation?.kind !== "docker" && status.components.web.platform !== "win32";

const BACKGROUND_WAIT: Readonly<Record<NonNullable<Extract<PiWebUpdateState, { kind: "background" }>["waiting"]> | "none", string>> = {
  none: "Installed in the background at the next check.",
  wifi: "Installed in the background once this phone is on Wi-Fi.",
  idle: "Installed in the background once no session is running and no terminal is open. PI WEB stops while it updates here.",
};

const UNKNOWN_REASON: Readonly<Record<Extract<PiWebUpdateState, { kind: "unknown" }>["reason"], string>> = {
  "not-checked": "This machine does not check for new releases.",
  "check-failed": "The release check failed.",
  "no-version": "This machine does not say which version it runs.",
  "daemon-silent": "The session daemon did not answer, so its version is not known.",
};

interface VersionFacts {
  /** The version this machine has: installed, else running. */
  readonly has: string;
  /** Where it was checked and installed from: "Checked 10:11 · global npm package". */
  readonly checked: string;
  readonly clock: ClockTime;
  readonly command: string | undefined;
  /** How the machine says to update it by hand, from its `update-available` message. */
  readonly advice: string | undefined;
  /** Said where Auto restarts the session daemon by itself. */
  readonly selfRestarts?: string | undefined;
}

type VersionRow = { readonly title: string } & RowBody;

/** The PI WEB group's first row, by state: the version or the new one, and its status on the title's line. */
function versionRow(state: PiWebUpdateState, facts: VersionFacts): VersionRow {
  switch (state.kind) {
    case "current": return { title: facts.has, status: { label: "up to date", tone: "good" }, ...detailOf(facts.checked) };
    case "available": return { title: `${state.version} is available`, status: { label: "available", tone: "attention" }, detail: `You have ${facts.has}` };
    case "manual": return { title: `${state.version} is available`, detail: hasText(facts.command) ? `Run on the machine: ${facts.command}` : joined(" ", `You have ${facts.has}.`, facts.advice ?? "Update it on the machine.") };
    case "background": return { title: `${state.version} is available`, status: { label: "will install", tone: "neutral" }, detail: BACKGROUND_WAIT[state.waiting ?? "none"] };
    case "updating": return { title: `Updating to ${state.version}…`, status: { label: "updating", tone: "neutral" }, detail: joined(" · ", `Started ${facts.clock(state.startedAt) ?? state.startedAt}`, lastLine(state.tail)) };
    case "failed": return { title: `${state.version} did not install`, status: { label: "failed", tone: "problem" }, detail: joined(" · ", facts.clock(state.at) ?? state.at, state.reason, lastLine(state.tail)) };
    case "restart-web": return { title: state.installed, status: { label: "installed", tone: "good" }, detail: `The web server runs ${state.running} until it restarts.` };
    case "restart-daemon": return { title: state.installed, status: { label: "installed", tone: "good" }, detail: joined(" ", `The session daemon runs ${state.running} until it restarts.`, facts.selfRestarts) };
    case "unknown": return { title: facts.has, value: "unknown", detail: UNKNOWN_REASON[state.reason] };
  }
}

/**
 * What an update run wrote, for the row that opens on it (owner, 2026-12-02: "a failed update
 * should open to show why"): the command's last lines while it runs and after it failed.
 */
function runLog(state: PiWebUpdateState): string | undefined {
  if (state.kind !== "updating" && state.kind !== "failed") return undefined;
  return hasText(state.tail) ? state.tail : undefined;
}

/** A machine that updates by hand gets the command to copy, beside the row that names it. */
function copyKey(state: PiWebUpdateState, command: string | undefined, copy: ((text: string) => void) | undefined): PluginButton | undefined {
  if (state.kind !== "manual" || !hasText(command) || copy === undefined) return undefined;
  return { label: "Copy", run: () => { copy(command); } };
}

/** Auto installs at its next hourly check, or after an extension update under way; the reader can have it now (owner, 2026-12-05). */
const UPDATE_LABEL = { available: "Update", failed: "Try again", background: "Update now" } as const;

/**
 * PI WEB's update restarts the web process, which would cut a package update short, so it waits
 * while one runs; and it is offered only where the machine's state says the machine can run it.
 */
function updateAction(state: PiWebUpdateState, command: string | undefined, actions: UpdatesPageActions): PluginListAction | undefined {
  const update = actions.update;
  if (update === undefined || !hasText(command) || (state.kind !== "available" && state.kind !== "failed" && state.kind !== "background")) return undefined;
  const version = state.version;
  /** From the press until the machine's status says the run started, the key itself says so: the row moves only then. */
  if (actions.updateStarting) return { id: "update", label: "Starting…", primary: true, busy: true, disabled: true, run: () => undefined };
  return { id: "update", label: UPDATE_LABEL[state.kind], primary: true, disabled: actions.piPackages.updater?.busy() === true, run: () => { update(version); } };
}

/** A managed install with no update command links to the Settings field that can hold one (owner, 2026-10-07). */
function setCommandAction(state: PiWebUpdateState, status: PiWebStatusResponse, actions: UpdatesPageActions): PluginListAction | undefined {
  const open = actions.setUpdateCommand;
  if (open === undefined || hasText(status.commands.update) || state.kind !== "manual" || status.components.web.installation?.manager === undefined) return undefined;
  return { id: "set-command", label: "Set an update command", run: open };
}

/** Held while an update starts too: a check begun then would answer from before the run and end "Starting…" early. */
function checkAction(actions: UpdatesPageActions, id: string): PluginListAction | undefined {
  const check = actions.check;
  return check === undefined ? undefined : { id, label: actions.checking ? "Checking…" : "Check now", disabled: actions.checking || actions.updateStarting, run: check };
}

const MODE_HOSTS: Readonly<Partial<Record<NonNullable<PiWebStatusResponse["components"]["web"]["platform"]>, ModeHost>>> = { termux: "phone", win32: "windows" };

const modeHost = (status: PiWebStatusResponse): ModeHost => MODE_HOSTS[status.components.web.platform ?? "linux"] ?? "other";

/** Why Auto cannot install PI WEB here, in the order a reader can do something about it. */
function piWebAutoRefusal(status: PiWebStatusResponse): string | undefined {
  if (hasText(status.commands.autoUpdate)) return undefined;
  const web = status.components.web;
  if (web.installation?.kind === "docker" || web.installation?.dockerMode !== undefined) return "a container cannot replace its own image.";
  if (web.platform === "win32") return "on Windows it needs an npm install run by PI WEB's scheduled tasks.";
  if (!hasText(status.commands.restartWeb)) return "PI WEB does not run under its own service here.";
  return "it needs an npm install or an update command.";
}

function piWebGroup(status: PiWebStatusResponse, state: PiWebUpdateState, actions: UpdatesPageActions, clock: ClockTime): PluginListGroup {
  const web = status.components.web;
  const command = status.commands.update;
  const checkedAt = status.release.checkedAt === undefined ? undefined : clock(status.release.checkedAt);
  const facts: VersionFacts = {
    has: formatVersion(web.installedVersion ?? web.runtimeVersion),
    checked: joined(" · ", checkedAt === undefined ? undefined : `Checked ${checkedAt}`, installationLabel(web.installation)),
    clock,
    command,
    advice: status.messages.find((message) => message.id === "update-available")?.body,
    selfRestarts: selfRestarting(status, "piWeb"),
  };
  const copy = copyKey(state, command, actions.copy);
  const log = runLog(state);
  const opens = log === undefined ? {} : { expansion: { expanded: actions.log.open, onToggle: actions.log.toggle, body: () => actions.drawLog(log) } };
  const first: PluginListRow = { id: "version", ...versionRow(state, facts), ...(copy === undefined ? opens : { action: copy }) };
  const refused = actions.updateFailure;
  /** A refusal the run already records as its failure is said once, by the failed row. */
  const recordedLine = state.kind === "failed" ? lastLine(state.tail) : undefined;
  const recorded = refused !== undefined && recordedLine !== undefined && recordedLine !== "" && (refused.words.includes(recordedLine) || recordedLine.includes(refused.words));
  const refusal: PluginListRow[] = refused !== undefined && !recorded && (state.kind === "available" || state.kind === "failed" || state.kind === "background") && state.version === refused.version
    ? [{ id: "update-failure", title: "The update did not start", status: { label: "failed", tone: "problem" }, detail: refused.words }]
    : [];
  const mode = modeRow("piWeb", status, actions.modes, { autoRefusal: piWebAutoRefusal(status), host: modeHost(status), autoDaemonRestart: canAutoRestartDaemon(status) });
  return {
    id: "pi-web",
    heading: "PI WEB",
    rows: [first, ...refusal, ...(mode === undefined ? [] : [mode])],
    actions: [updateAction(state, command, actions), setCommandAction(state, status, actions), checkAction(actions, "check")].filter((action) => action !== undefined),
  };
}

/** A status older than this does not say what runs now: sessions start and end by the minute. */
const RUNNING_FRESH_MS = 30_000;

/**
 * The sessions a status says run, only from a status generated moments ago: "nothing is running"
 * from a cached answer could cut a turn off unasked. An older one says nothing, and the question
 * then words it generally.
 */
export function freshRunningSessions(status: unknown, now: number): readonly string[] | undefined {
  const names = fieldOf(status, "runningSessions");
  const generated = fieldOf(status, "generatedAt");
  const at = typeof generated === "string" ? Date.parse(generated) : Number.NaN;
  if (!Array.isArray(names) || Number.isNaN(at) || now - at > RUNNING_FRESH_MS) return undefined;
  return names.filter((name): name is string => typeof name === "string");
}

export function restartConfirmation(status: unknown, now: number): string {
  const running = freshRunningSessions(status, now);
  const terminals = fieldOf(status, "openTerminals");
  if (running?.length === 0 && terminals !== 0) return "Restarting closes any open PI WEB terminals and stops their commands.";
  return `${daemonRestartStops(running)} Restarting also closes any open PI WEB terminals.`;
}

/**
 * Auto restarts the daemon itself once nothing runs and no terminal is open (`idleDaemonRestart.ts`),
 * for what its subject installed: said only where that can happen, by the server's own gates.
 */
function selfRestarting(status: PiWebStatusResponse, subject: UpdateSubject): string | undefined {
  if (status.updateModes?.[subject] !== "auto" || status.components.web.platform === "win32" || !canRestart(status, "sessiond")) return undefined;
  if (subject === "piWeb" && !hasText(status.commands.autoUpdate)) return undefined;
  /** A daemon from before the report (the first update into it) is never taken as idle: say so, with the key, rather than wait unseen. */
  if (!canAutoRestartDaemon(status)) return "Auto cannot restart this session daemon by itself: it is too old to say whether a terminal is open. Restart it once.";
  if ((status.openTerminals ?? 0) > 0) return "Auto is waiting for open terminals to close. You can restart now; this closes them.";
  /** The day is the PI WEB daemon's; how long a plugin has waited is not measured. */
  if (subject === "piWeb" && status.update?.kind === "restart-daemon" && status.update.overdue === true) return "Auto has waited a day for a moment when no session is running and no terminal is open. You can restart now; timers in idle sessions stop until those sessions are opened again.";
  return "With Auto it restarts by itself once no session is running and no terminal is open, once for each update; if it is still waiting after that, restart it here. Timers in idle sessions stop until those sessions are opened again.";
}

function canAutoRestartDaemon(status: PiWebStatusResponse): boolean {
  return status.components.web.platform !== "win32" && status.runningSessions !== undefined && status.openTerminals !== undefined && canRestart(status, "sessiond");
}

/** What a due restart restarts: the web process, the session daemon, or both. */
interface DueRestart {
  readonly process: RestartProcess;
  readonly rows: readonly PluginListRow[];
}

function dueRestart(status: PiWebStatusResponse, state: PiWebUpdateState, now: number): DueRestart | undefined {
  const keyed = canRestart(status, "web");
  const waiting = status.waitingForDaemonRestart ?? [];
  const web = state.kind === "restart-web" ? state : undefined;
  /** A daemon behind for a day is on the badge and the strip in every mode: the page they point to has its row and its key (review r44, r46). */
  const daemon = state.kind === "restart-daemon" && (state.required || state.overdue === true || selfRestarting(status, "piWeb") !== undefined) ? state : undefined;
  if (web === undefined && daemon === undefined && waiting.length === 0) return undefined;
  const daemonInvolved = daemon !== undefined || waiting.length > 0;
  const stops = (status.openTerminals ?? 0) > 0 ? restartConfirmation(status, now) : daemonRestartStops(freshRunningSessions(status, now));
  const daemonStops = joined(" ", stops, selfRestarting(status, "piWeb"));
  const pluginStops = joined(" ", stops, selfRestarting(status, "extensions"));
  const rows: PluginListRow[] = [];
  if (web !== undefined) rows.push({ id: "restart-web", title: `PI WEB ${web.installed} is installed`, status: { label: "restart", tone: "attention" }, detail: daemonInvolved || !keyed ? `The web server still runs ${web.running}.` : `The web server still runs ${web.running}. Restarting it does not stop sessions.` });
  if (daemon !== undefined) rows.push({ id: "restart-daemon", title: `PI WEB ${daemon.installed} is installed`, status: { label: "restart", tone: "attention" }, detail: waiting.length > 0 ? `The session daemon still runs ${daemon.running}.` : `The session daemon still runs ${daemon.running}. ${daemonStops}` });
  if (waiting.length > 0) rows.push({ id: "plugins-waiting", title: `${pluginsWait(waiting)} for a restart`, status: { label: "restart", tone: "attention" }, detail: `${waiting.length === 1 ? "Its page is" : "Their pages are"} not shown until the session daemon restarts. ${pluginStops}` });
  return { process: restartsTogether(status) ? "all" : web === undefined ? "sessiond" : daemonInvolved ? "all" : "web", rows };
}

function restartGroup(status: PiWebStatusResponse, due: DueRestart | undefined, actions: UpdatesPageActions): PluginListGroup[] {
  if (due === undefined) return [];
  const restart = canRestart(status, due.process) ? actions.restart : undefined;
  const failure: PluginListRow[] = actions.restartFailure === undefined ? [] : [{ id: "restart-failure", title: actions.restartFailure.title, status: { label: "failed", tone: "problem" }, detail: actions.restartFailure.detail }];
  const byHand: PluginListRow[] = canRestart(status, due.process) ? [] : [{ id: "restart-by-hand", title: "Restart PI WEB the way it was started", detail: joined(" ", "This page cannot restart it here.", restartByHandCommand(status, due.process), "A restart of the session daemon stops running sessions.") }];
  return [{
    id: "restart",
    heading: "Restart to finish",
    rows: [...due.rows, ...byHand, ...failure],
    actions: restart === undefined ? [] : [{ id: "restart", label: actions.restarting ? "Restarting…" : "Restart", primary: true, busy: actions.restarting, disabled: actions.restarting, run: () => { restart(due.process); } }],
  }];
}

type ServiceState = "unavailable" | "stale" | "current";

function serviceState(component: PiWebComponentStatus): ServiceState {
  if (!component.available) return "unavailable";
  return component.stale ? "stale" : "current";
}

const SERVICE_LINE: Readonly<Record<ServiceState, (component: PiWebComponentStatus) => Omit<InfoLine, "id" | "title">>> = {
  current: (component) => ({ status: { label: `running ${formatVersion(component.runtimeVersion)}`, tone: "good" } }),
  stale: (component) => ({ status: { label: `running ${formatVersion(component.runtimeVersion)}`, tone: "attention" }, detail: `${formatVersion(component.installedVersion)} is installed; it runs after a restart.` }),
  unavailable: (component) => ({ status: { label: "not answering", tone: "problem" }, ...detailOf(component.error) }),
};

function serviceLine(id: string, component: PiWebComponentStatus): InfoLine {
  const body = SERVICE_LINE[serviceState(component)](component);
  const restartWords = component.serviceRestart === undefined ? undefined : SERVICE_RESTART_NOTES[component.serviceRestart];
  return { id, title: component.label, ...body, ...detailOf(joined(" · ", body.detail, restartWords)) };
}

/**
 * The first note the services draw, web then session daemon, read from a status of any shape: the
 * update pop-up says it on its PI WEB line, so the line follows the same status as this page.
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

function installedLine(installation: PiWebInstallationInfo | undefined): InfoLine {
  return { id: "installed", title: "Installed from", value: installationLabel(installation), ...detailOf(installation?.path) };
}

function commandLine(status: PiWebStatusResponse, actions: UpdatesPageActions): InfoLine {
  const command = status.commands.update;
  const change = actions.setUpdateCommand;
  return {
    id: "command",
    title: "Update command",
    detail: hasText(command) ? command : "None set",
    ...(change === undefined ? {} : { action: { label: "Change", run: change } }),
  };
}

/**
 * Whether the machine's own services restart what a restart needs: the restart commands the status
 * names only where the installed services run this PI WEB, as the restart route requires.
 */
function canRestart(status: PiWebStatusResponse, process: RestartProcess): boolean {
  /** A container's restart commands run on the host; the restart route refuses inside it. */
  if (status.components.web.installation?.kind === "docker") return false;
  if (installationRestart(status) === "refused") return false;
  const web = hasText(status.commands.restartWeb);
  const daemon = hasText(status.commands.restartSessiond);
  if (restartsTogether(status)) return daemon;
  return process === "web" ? web : process === "sessiond" ? daemon : web && daemon;
}

/**
 * Windows has one restart, of both processes together (`pi-web restart`, which its status names as
 * the daemon's command). Every restart there is that one and is asked for as what it is: the three
 * manual rows drew a lone "Restart the session daemon" that restarted the web server too, and a due
 * web restart said the page could not restart it (reviews r47-r49, bob).
 */
function restartsTogether(status: PiWebStatusResponse): boolean {
  return status.components.web.platform === "win32";
}

const RESTART_OFFERED: ReadonlySet<PiWebServiceRestartState> = new Set(["runs-under-service", "installation-runs-under-service"]);

/**
 * The restart route's own rule (`installationRestartState`): every component that has a service
 * installed must run under it, whichever component restarts. Unchecked where no state was read.
 */
function installationRestart(status: PiWebStatusResponse): "unchecked" | "confirmed" | "refused" {
  const states = [status.components.web.serviceRestart, status.components.sessiond.serviceRestart].filter((state) => state !== undefined);
  if (states.length === 0) return "unchecked";
  const installed = states.filter((state) => state !== "no-service-installed");
  return installed.length > 0 && installed.every((state) => RESTART_OFFERED.has(state)) ? "confirmed" : "refused";
}

const BY_HAND_COMMAND: Readonly<Record<RestartProcess, (commands: PiWebStatusResponse["commands"]) => string | undefined>> = {
  web: (commands) => commands.restartWeb,
  sessiond: (commands) => commands.restartSessiond,
  all: (commands) => commands.restart,
};

/** The command a reader runs for the restart this page cannot start, where the status names one (a container's, run on its host). */
function restartByHandCommand(status: PiWebStatusResponse, process: RestartProcess): string | undefined {
  const command = BY_HAND_COMMAND[process](status.commands);
  return hasText(command) ? `Run: ${command}` : undefined;
}

/** What each manual restart is called and what it costs; the daemon's and the one of both ask first, naming what runs. */
const MANUAL_RESTART: Readonly<Record<RestartProcess, { readonly title: string; readonly detail: string; readonly label: string }>> = {
  web: { title: "Restart the web server", detail: "Sessions keep running; open pages reconnect.", label: "Restart" },
  sessiond: { title: "Restart the session daemon", detail: "Stops running sessions and closes open PI WEB terminals.", label: "Restart…" },
  all: { title: "Restart both", detail: "The web server and the session daemon; stops running sessions.", label: "Restart…" },
};
const MANUAL_RESTARTS: readonly RestartProcess[] = ["web", "sessiond", "all"];

/** The restarts this machine can be asked for by hand: its one restart where both go together. */
function manualRestarts(status: PiWebStatusResponse): readonly RestartProcess[] {
  if (restartsTogether(status)) return canRestart(status, "all") ? ["all"] : [];
  return MANUAL_RESTARTS.filter((process) => canRestart(status, process));
}

/**
 * The restarts a reader starts by hand, one row each, always on the page where the services can
 * (owner, 2026-12-08: the one key under About was not found, and the web server, the daemon and both
 * are three things to ask for). One restart runs at a time, so all rows are held and say so
 * together. A restart that did not start is said here unless a due restart's group already says it.
 */
function manualRestartRows(status: PiWebStatusResponse, due: DueRestart | undefined, actions: UpdatesPageActions): PluginListRow[] {
  const restart = actions.restart;
  if (restart === undefined) return [];
  const rows = manualRestarts(status).map((process): PluginListRow => ({
    id: `manual-restart-${process}`,
    title: MANUAL_RESTART[process].title,
    detail: MANUAL_RESTART[process].detail,
    action: { label: actions.restarting ? "Restarting…" : MANUAL_RESTART[process].label, busy: actions.restarting, disabled: actions.restarting, run: () => { restart(process); } },
  }));
  const failure: PluginListRow[] = due !== undefined || actions.restartFailure === undefined ? [] : [{ id: "manual-restart-failure", title: actions.restartFailure.title, status: { label: "failed", tone: "problem" }, detail: actions.restartFailure.detail }];
  return [...rows, ...failure];
}

const SEVERITY_TONE: Readonly<Record<PiWebStatusSeverity, PluginListTone>> = { info: "neutral", warning: "attention", error: "problem" };

function messageRow(message: PiWebStatusMessage): PluginListRow {
  return { id: `message:${message.id}`, title: message.title, status: { label: message.severity, tone: SEVERITY_TONE[message.severity] }, ...detailOf(message.body) };
}

/**
 * The status messages a row of this page already says: the release by the PI WEB group, a due
 * restart by its group and the services under About, package news by the Extensions group. Any
 * other message - a daemon that does not answer, the Docker fallback's, one a newer machine adds -
 * is a row of "This machine", above its details, so whatever the badge counts is on the page.
 */
const SAID_BY_ROWS: ReadonlySet<string> = new Set(["update-available", "web-stale", "sessiond-stale", "plugins-waiting", "pi-package-updates", "pi-packages-update-failed", "pi-packages-update"]);

function machineGroup(status: PiWebStatusResponse, due: DueRestart | undefined, actions: UpdatesPageActions): PluginListGroup {
  const lines: InfoLine[] = [
    installedLine(status.components.web.installation),
    commandLine(status, actions),
    serviceLine("web", status.components.web),
    serviceLine("sessiond", status.components.sessiond),
  ];
  return {
    id: "machine",
    heading: "This machine",
    rows: [
      ...status.messages.filter((message) => !SAID_BY_ROWS.has(message.id)).map(messageRow),
      ...manualRestartRows(status, due, actions),
      {
        id: "about",
        title: "About this machine",
        detail: "Install, update command, services",
        expansion: { expanded: actions.about.open, onToggle: actions.about.toggle, body: () => actions.drawLines(lines) },
      },
    ],
  };
}

const PAGE_WORDS = {
  empty: "This machine reported nothing to update.",
  reading: "Checking PI WEB update status…",
  failed: "This machine did not say how PI WEB is installed.",
  stale: "Could not refresh - showing the last read.",
} as const;

export function updatesPageModel(status: PiWebStatusResponse | undefined, actions: UpdatesPageActions, clock: ClockTime, now: number = Date.now()): PluginListModel {
  if (status === undefined) return { read: "reading", groups: [], words: PAGE_WORDS };
  const state = updateStateOf(status);
  const due = dueRestart(status, state, now);
  const packagesCheckedAt = status.piPackages?.checkedAt === undefined ? undefined : clock(status.piPackages.checkedAt);
  const packages = piPackagesGroup(status, actions.piPackages, packagesCheckedAt, { mode: modeRow("extensions", status, actions.modes, { autoRefusal: undefined, host: modeHost(status), autoDaemonRestart: canAutoRestartDaemon(status) }), check: checkAction(actions, "check-extensions"), drawLines: actions.drawLines });
  return {
    read: "ready",
    words: PAGE_WORDS,
    groups: [...restartGroup(status, due, actions), piWebGroup(status, state, actions, clock), packages.group, machineGroup(status, due, actions)],
    notes: packages.notes,
  };
}
