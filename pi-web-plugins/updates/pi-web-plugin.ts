import type { TemplateResult } from "lit";
import { piWebOfferFacts, piWebUpdateOffer } from "./piWebUpdateOffer.js";
import { createPiPackageUpdater, type PiPackageUpdater } from "./piPackageUpdater.js";
import { showPiWebUpdateNotice, showUpdatesOffer, type PiWebLineAction } from "./updateOfferDialog.js";
import { extensionsModeOf, piPackagesFrom, updatesOffer, updatesOfferMemoryFrom, type PiPackageUpdateFact, type UpdatesOfferMemory, type UpdatesOfferLines } from "./updatesOffer.js";
import { packageNaming } from "./piPackageRows.js";
import type { GlobalPanelContext, HtmlTemplateTag, PiWebPlugin, PiWebUpdateModes, PluginActivationContext, PluginHostUi } from "@gang-of-beads/pi-web/plugin-api";
import { badgeCount, fallbackDockerStatus, shouldShowUpdatesPanel, statusFor, type UpdatesRuntimeHint } from "./updatesLogic.js";
import { restartConfirmation, servicesRestartNote, updatesPageModel, type ClockTime, type InfoLine, type RestartProcess, type UpdatesPageActions } from "./updatesPage.js";
import type { UpdateSubject } from "./updateModesRow.js";

/** A package update's failure in words a reader can act on: the link, the machine's refusal, or the command's own line. */
function packageFailureWords(describeError: (error: unknown) => string): (error: unknown) => string {
  return (error) => {
    const said = describeError(error).trim();
    if (/Failed to fetch|NetworkError|load failed/i.test(said)) return "Could not reach the machine; try again.";
    return said === "" ? "The update failed." : said;
  };
}

function updatesRuntimeHintFromModuleUrl(moduleUrl: string): UpdatesRuntimeHint {
  try {
    const dockerMode = new URL(moduleUrl).searchParams.get("dockerMode");
    return dockerMode === "runtime" || dockerMode === "dev" ? { dockerMode } : {};
  } catch {
    return {};
  }
}

const runtimeHint = updatesRuntimeHintFromModuleUrl(import.meta.url);

const dayNumber = (date: Date): number => date.getFullYear() * 10_000 + date.getMonth() * 100 + date.getDate();

/** A time of day when it is today, else the date with it: a release check is cached for hours and a run may be yesterday's. */
const localClockTime: ClockTime = (iso) => {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return undefined;
  const at = new Date(time);
  return dayNumber(at) === dayNumber(new Date())
    ? at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

/**
 * The machine an activation belongs to. The context carries no machine, but the host names a
 * remote machine's copy of a plugin `machine.<hex of the machine id>.<plugin id>` in
 * `runtimePluginId` (`src/shared/machinePluginIds.ts`) and the gateway's own copy by its plain id.
 * This depends on that naming, the same way the Docker hint depends on the module URL's query.
 */
function machineIdFromRuntimePluginId(runtimePluginId: string): string {
  const hex = /^machine\.([0-9a-f]+)\./u.exec(runtimePluginId)?.[1];
  if (hex === undefined || hex.length % 2 !== 0) return "local";
  const bytes = Uint8Array.from(hex.match(/../gu) ?? [], (pair) => Number.parseInt(pair, 16));
  return new TextDecoder().decode(bytes);
}

const PI_WEB_UPDATE_WARNING = "The update restarts PI WEB when it finishes; sessions running on this machine stop while it restarts.";
/** Windows stops PI WEB for the whole install, and starts it only while no session runs (`windowsSelfUpdate.ts`). */
const PI_WEB_UPDATE_WARNING_WINDOWS = "PI WEB on this machine stops while the update installs, for a minute or two, and then starts again.";
/** Said before a download on a machine that is a phone on mobile data (owner, 2026-12-01: the machine's network, not the browser's). */
const MOBILE_DATA_WARNING = "This machine is on mobile data, so the download uses its data allowance.";

/** What updating a git checkout with changes of its own does to them (pi's update resets the checkout). */
const LOCAL_CHANGES_WARNING = "The update resets the checkout to the new commit: its uncommitted changes, untracked and ignored files, and commits that are not on its remote are lost.";

function localChangesTitle(targets: readonly PiPackageUpdateFact[]): string {
  const only = targets.length === 1 ? targets[0] : undefined;
  return only === undefined ? `Update ${String(targets.length)} checkouts and lose their local changes?` : `Update ${packageNaming(only).name} and lose its local changes?`;
}

/** One activation's state: one machine, since the plugin is machine-specific. */
interface UpdatesPluginState {
  readonly checking: Set<string>;
  /** Why the last update started from a machine's page could not start, by machine. */
  readonly updateFailures: Map<string, { readonly words: string; readonly version: string }>;
  readonly updaters: Map<string, PiPackageUpdater>;
  /** A mode being saved, by machine: the modes it asks for stand on the page until it answers. */
  readonly modesSaving: Map<string, { readonly subject: UpdateSubject; readonly modes: PiWebUpdateModes }>;
  /** What was last saved for a machine; the status follows within a read. */
  readonly modesSaved: Map<string, { readonly modes: PiWebUpdateModes; readonly at: number }>;
  readonly modesFailed: Map<string, UpdateSubject>;
  readonly restarting: Set<string>;
  /** Machines whose restart is being asked about: no second question opens, and nothing says "Restarting" before the answer. */
  readonly restartAsking: Set<string>;
  /** Machines whose PI WEB update the reader confirmed, until the machine's status has been read again. */
  readonly updateStarting: Set<string>;
  /** Machines whose update run row is open on its log. */
  readonly logOpen: Set<string>;
  readonly restartFailures: Map<string, RestartFailure>;
  /** Machines whose "About this machine" row and whose settled extensions are open. */
  readonly aboutOpen: Set<string>;
  readonly restOpen: Set<string>;
  readonly folded: Set<string>;
  readonly onlyNew: Set<string>;
  readonly refresh: Map<string, number>;
  /** The last status each machine's page or pop-up read, of any shape: what an update or a restart asks first. */
  readonly lastStatus: Map<string, unknown>;
  rerenderPage: (() => void) | undefined;
  /** Hands the pop-up a status the page was drawn with; set once the activation can offer. */
  considerOffer: ((status: unknown) => void) | undefined;
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** What the Update confirm says, for the machine's own status: how its PI WEB restarts, and its mobile data. */
function updateConfirmMessage(status: unknown): string {
  const windows = fieldOf(fieldOf(fieldOf(status, "components"), "web"), "platform") === "win32";
  return [windows ? PI_WEB_UPDATE_WARNING_WINDOWS : PI_WEB_UPDATE_WARNING, fieldOf(status, "onMobileData") === true ? MOBILE_DATA_WARNING : undefined].filter((part) => part !== undefined).join("\n\n");
}

function onMobileData(state: UpdatesPluginState, machineId: string): boolean {
  return fieldOf(state.lastStatus.get(machineId), "onMobileData") === true;
}

function updaterFor(state: UpdatesPluginState, context: PluginActivationContext, machineId: string): PiPackageUpdater | undefined {
  const { fetchJson, ui } = context;
  if (fetchJson === undefined || ui === undefined) return undefined;
  const existing = state.updaters.get(machineId);
  if (existing !== undefined) return existing;
  const confirm = ui.confirm;
  const created = createPiPackageUpdater({
    machineId,
    adopt: () => !state.onlyNew.has(machineId),
    adoptBatch: async (sources) => {
      await fetchJson(`api/machines/${encodeURIComponent(machineId)}/session-resources`, { method: "POST", body: { action: "adopt", sources } });
    },
    installed: () => { state.refresh.set(machineId, (state.refresh.get(machineId) ?? 0) + 1); },
    fetchJson,
    describeError: packageFailureWords(ui.describeError),
    askFirst: async () => !onMobileData(state, machineId) || confirm === undefined || await confirm({ title: "Update on mobile data?", message: MOBILE_DATA_WARNING, confirmLabel: "Update" }),
    /** A host that cannot ask never resets a checkout with changes: the key then does nothing, the safer failure. */
    askLocalChanges: (targets: readonly PiPackageUpdateFact[]) => confirm === undefined ? Promise.resolve(false) : confirm({ title: localChangesTitle(targets), message: LOCAL_CHANGES_WARNING, confirmLabel: "Update", tone: "danger" }),
  });
  created.onChange(() => { state.rerenderPage?.(); });
  state.updaters.set(machineId, created);
  return created;
}

/** The host refreshes a machine's status at least this often, so a saved choice stands in for it no longer than that. */
const SAVED_STANDS_MS = 15 * 60_000;

/**
 * The modes to draw: a choice being saved, else a saved one until the machine's status says the
 * same (the page's status is refreshed after a save, but the host may keep an older read for its
 * whole refresh interval).
 */
function shownModes(state: UpdatesPluginState, machineId: string, now: number, stored: PiWebUpdateModes | undefined): PiWebUpdateModes | undefined {
  const saving = state.modesSaving.get(machineId);
  if (saving !== undefined) return saving.modes;
  const saved = state.modesSaved.get(machineId);
  if (saved === undefined) return undefined;
  const agreed = stored?.piWeb === saved.modes.piWeb && stored.extensions === saved.modes.extensions;
  if (!agreed && now - saved.at <= SAVED_STANDS_MS) return saved.modes;
  state.modesSaved.delete(machineId);
  return undefined;
}

/**
 * Save a machine's modes from the page or the pop-up; the page draws the choice until the machine
 * answers. Only the subjects that changed are sent, so a page read minutes ago never rewrites a
 * mode another device set since.
 */
function saveModes(state: UpdatesPluginState, activation: PluginActivationContext, machineId: string, subject: UpdateSubject, modes: PiWebUpdateModes, changed: Partial<PiWebUpdateModes>): Promise<void> {
  const save = activation.savePiWebUpdateModes;
  if (save === undefined) return Promise.reject(new Error("This PI WEB cannot save update modes."));
  state.modesSaving.set(machineId, { subject, modes });
  state.modesFailed.delete(machineId);
  state.rerenderPage?.();
  return save(changed)
    .then(() => { state.modesSaved.set(machineId, { modes, at: Date.now() }); })
    .catch((error: unknown) => {
      console.error("Updates plugin could not save the update modes", error);
      state.modesFailed.set(machineId, subject);
      throw error;
    })
    .finally(() => {
      state.modesSaving.delete(machineId);
      state.rerenderPage?.();
    });
}

function restartPath(machineId: string): string {
  return `api/machines/${encodeURIComponent(machineId)}/pi-web/restart`;
}

const RESTART_TITLE: Readonly<Record<RestartProcess, string>> = { web: "Restart the web server?", sessiond: "Restart the session daemon?", all: "Restart both?" };

/** When each process of a machine started, as far as its status says. */
export type ProcessStarts = Readonly<Partial<Record<"web" | "sessiond", number>>>;

export function processStarts(status: unknown): ProcessStarts {
  const components = fieldOf(status, "components");
  const web: unknown = fieldOf(fieldOf(components, "web"), "startedAt");
  const sessiond: unknown = fieldOf(fieldOf(components, "sessiond"), "startedAt");
  return { ...(typeof web === "number" ? { web } : {}), ...(typeof sessiond === "number" ? { sessiond } : {}) };
}

/** What the page says of a restart that went wrong: one the machine refused did not start, one that was taken and not seen back did not finish. */
export interface RestartFailure {
  readonly title: string;
  readonly detail: string;
}

/**
 * How long a started restart is followed before it is said not to have landed, and how often the
 * status is read meanwhile. Two minutes: a daemon with a turn running takes up to one to stop, and a
 * minute's follow called that restart unfinished while it was finishing (review r50-r52).
 */
const RESTART_HOLD_MS = 120_000;
const RESTART_READ_MS = 5_000;

/**
 * Whether a status of any shape says the process restarted is back and current: the web process no
 * longer behind (another restart may be due next: the daemon's, which the page then offers), the
 * daemon answering on the installed version with nothing waiting for it, or both. A web restart is
 * judged by the web process alone: asked for while the daemon did not answer, it came back and was
 * still called not back after a minute (review r47-r49).
 *
 * A restart nothing was due for leaves the status as it was, so a process the machine reports a
 * start time for is back only once that time is another one than before the restart: the first
 * status that answered counted, which could be the process that had not restarted yet, or one the
 * request never reached (review r47, r49, bob).
 */
export function restartLanded(status: unknown, process: RestartProcess, before: ProcessStarts = {}): boolean {
  const update = fieldOf(status, "update");
  const kind = fieldOf(update, "kind");
  const waiting = fieldOf(status, "waitingForDaemonRestart");
  const daemonAnswers = fieldOf(fieldOf(fieldOf(status, "components"), "sessiond"), "available") === true;
  const anew = (component: "web" | "sessiond"): boolean => before[component] === undefined || processStarts(status)[component] !== before[component];
  const web = kind !== "restart-web" && anew("web");
  /** A daemon still behind has not restarted yet (it may be draining a turn): the key stays held rather than offer a second restart. */
  const daemon = daemonAnswers && kind !== "restart-daemon" && !(Array.isArray(waiting) && waiting.length > 0) && anew("sessiond");
  if (status === undefined) return false;
  return process === "web" ? web : process === "sessiond" ? daemon : web && daemon;
}

/**
 * A restart the machine took is followed until its status no longer asks for one, then the page's
 * status is read again; one that has not landed in time says so, as the strip's does.
 */
function followRestart(state: UpdatesPluginState, activation: PluginActivationContext, machineId: string, process: RestartProcess, before: ProcessStarts, landedThen: () => void): void {
  const started = Date.now();
  /** A shell that cannot read the status has nothing to follow with: the restart was taken, and the keys are let go. */
  if (activation.readPiWebStatus === undefined) {
    state.restarting.delete(machineId);
    state.rerenderPage?.();
    return;
  }
  const look = (): void => {
    setTimeout(() => {
      void (activation.readPiWebStatus?.({ fresh: true }) ?? Promise.resolve(undefined)).catch(() => undefined).then((status) => {
        const landed = restartLanded(status, process, before);
        if (!landed && Date.now() - started < RESTART_HOLD_MS) {
          look();
          return;
        }
        state.restarting.delete(machineId);
        if (!landed) state.restartFailures.set(machineId, { title: "The restart did not finish", detail: "PI WEB did not come back restarted within two minutes. Check its service, then try again." });
        else landedThen();
        state.rerenderPage?.();
      });
    }, RESTART_READ_MS);
  };
  look();
}


/** The statuses a gateway answers with when the machine behind it went away mid-request. */
const GONE_MID_REQUEST: ReadonlySet<number> = new Set([502, 504]);

/**
 * Whether a restart's request failed because the restart took the web server down before its own
 * reply arrived: only a refusal the server did answer is a failure (the strip's rule,
 * `PiWebApp.restartFromStrip`). The page said "The restart did not start" for a web server that
 * had restarted, and never read its status again (review r48).
 */
export function replyLostToRestart(process: RestartProcess, error: unknown): boolean {
  if (process === "sessiond") return false;
  const status: unknown = typeof error === "object" && error !== null ? Reflect.get(error, "status") : undefined;
  return typeof status !== "number" || GONE_MID_REQUEST.has(status);
}

/**
 * Restart what has to restart through the machine's own restart route. A restart that stops
 * sessions asks first, naming them from a status read now; a web restart alone stops none.
 */
function restartMachine(state: UpdatesPluginState, activation: PluginActivationContext, machineId: string, process: RestartProcess, landedThen: () => void): void {
  const { fetchJson, ui } = activation;
  const confirm = ui?.confirm;
  if (fetchJson === undefined || ui === undefined || confirm === undefined || state.restarting.has(machineId) || state.restartAsking.has(machineId)) return;
  /** Held from the first press: two taps cannot stack two questions or start two restarts. */
  state.restartAsking.add(machineId);
  state.restartFailures.delete(machineId);
  state.rerenderPage?.();
  const release = (): void => {
    state.restartAsking.delete(machineId);
    state.restarting.delete(machineId);
    state.rerenderPage?.();
  };
  const go = (before: ProcessStarts): void => {
    state.restartAsking.delete(machineId);
    state.restarting.add(machineId);
    state.rerenderPage?.();
    void fetchJson(restartPath(machineId), { method: "POST", body: { process } }).then(() => { followRestart(state, activation, machineId, process, before, landedThen); }, (error: unknown) => {
      if (replyLostToRestart(process, error)) {
        followRestart(state, activation, machineId, process, before, landedThen);
        return;
      }
      state.restartFailures.set(machineId, { title: "The restart did not start", detail: ui.describeError(error) });
      release();
    });
  };
  /** Read now, not taken from the page: a process restarted since the page was drawn would count as this restart (review r50, r52). */
  void (activation.readPiWebStatus?.({ fresh: true }) ?? Promise.resolve(undefined))
    .catch(() => undefined)
    .then(async (status) => ({ before: processStarts(status), confirmed: process === "web" || await confirm({ title: RESTART_TITLE[process], message: restartConfirmation(status, Date.now()), confirmLabel: "Restart", tone: "danger" }) }))
    .then(({ before, confirmed }) => { if (confirmed) go(before); else release(); }, release);
}

/** The host's clipboard, which also works on a plain-http page; a copy that failed says so in the console. */
function copyText(ui: PluginHostUi | undefined): ((text: string) => void) | undefined {
  if (ui === undefined) return undefined;
  return (text) => {
    void ui.copyText(text).then((copied) => { if (!copied) console.error("Updates plugin could not copy the command"); });
  };
}

/** An update run's last lines in the host's output view; a host without one draws no opening rows either. */
function drawLog(ui: PluginHostUi | undefined, text: string): unknown {
  return ui?.renderOutput?.({ label: "The update's last lines", read: "ready", text, words: { empty: "The update wrote nothing.", reading: "Reading…", failed: "Could not read the update's output.", stale: "Could not refresh - showing the last read." } }) ?? null;
}

/** An opened row's lines in the list row's anatomy: title and its value, status or key on one line, the detail below. */
function drawLines(html: HtmlTemplateTag, ui: PluginHostUi, lines: readonly InfoLine[]): TemplateResult {
  return html`
    <style>
      .lines { display: grid; gap: var(--pi-space-4); min-width: 0; }
      .line { display: grid; grid-template-columns: minmax(40%, 1fr) minmax(0, max-content); align-items: center; gap: var(--pi-space-1) var(--pi-space-5); min-width: 0; }
      .line > .title { font-weight: var(--pi-weight-semibold); overflow-wrap: anywhere; }
      .line > .side { justify-self: end; min-width: 0; color: var(--pi-muted); font-size: var(--pi-text-xs); text-align: end; overflow-wrap: anywhere; }
      .line > .side.status { display: inline-flex; align-items: center; gap: var(--pi-space-3); }
      .line > .side.status::before { content: ""; width: var(--pi-dot-sm); height: var(--pi-dot-sm); border-radius: 50%; background: currentColor; }
      .line > .side.good { color: var(--pi-success); }
      .line > .side.attention { color: var(--pi-warning); }
      .line > .side.problem { color: var(--pi-danger); }
      .line > .detail { grid-column: 1 / -1; color: var(--pi-dim); font-size: var(--pi-text-xs); overflow-wrap: anywhere; white-space: pre-line; }
    </style>
    <div class="lines">${lines.map((line) => html`
      <div class="line">
        <span class="title">${line.title}</span>
        ${line.action !== undefined && ui.renderButton !== undefined ? html`<span class="side">${ui.renderButton(line.action)}</span>`
          : line.status !== undefined ? html`<span class=${`side status ${line.status.tone}`}>${line.status.label}</span>`
          : line.value !== undefined ? html`<span class="side">${line.value}</span>` : null}
        ${line.detail === undefined ? null : html`<span class="detail">${line.detail}</span>`}
      </div>`)}
    </div>
  `;
}

function toggleIn(set: Set<string>, key: string, rerender: () => void): () => void {
  return () => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    rerender();
  };
}

/**
 * The page's buttons. A check marks its machine as checking until the host answers; an update asks
 * on the app's own dialog first, then runs on the machine, which the status read again at once
 * follows, and a refusal shows on the page. A host without a dialog gets no update or restart key
 * rather than one that skips the question.
 */
function pageActions(context: GlobalPanelContext, activation: PluginActivationContext, ui: PluginHostUi | undefined, state: UpdatesPluginState): UpdatesPageActions {
  const machineId = context.machine.id;
  const check = context.checkForPiWebUpdates;
  const confirm = ui?.confirm;
  const apply = activation.applyPiWebUpdate;
  const rerender = (): void => { context.host.requestRender(); };
  const status = statusFor(context.state);
  return {
    checking: state.checking.has(machineId),
    check: check === undefined ? undefined : () => {
      state.checking.add(machineId);
      state.refresh.set(machineId, (state.refresh.get(machineId) ?? 0) + 1);
      rerender();
      void check().catch(() => undefined).finally(() => {
        state.checking.delete(machineId);
        rerender();
      });
    },
    update: confirm === undefined || apply === undefined ? undefined : (version) => {
      const message = updateConfirmMessage(status);
      void confirm({ title: `Update PI WEB to ${version}?`, message, confirmLabel: "Update" }).then((confirmed) => {
        if (!confirmed) return;
        state.updateFailures.delete(machineId);
        state.updateStarting.add(machineId);
        state.rerenderPage?.();
        void apply()
          .catch((error: unknown) => {
            state.updateFailures.set(machineId, { words: ui?.describeError(error) ?? String(error), version });
            state.updateStarting.delete(machineId);
            state.rerenderPage?.();
          })
          .then(() => check?.())
          .catch(() => undefined)
          .finally(() => {
            state.updateStarting.delete(machineId);
            state.rerenderPage?.();
          });
      });
    },
    updateFailure: state.updateFailures.get(machineId),
    updateStarting: state.updateStarting.has(machineId),
    log: { open: state.logOpen.has(machineId), toggle: toggleIn(state.logOpen, machineId, rerender) },
    drawLog: (text) => drawLog(ui, text),
    restart: activation.fetchJson === undefined || confirm === undefined ? undefined : (process) => { restartMachine(state, activation, machineId, process, () => { void check?.().catch(() => undefined); }); },
    restarting: state.restarting.has(machineId),
    restartFailure: state.restartFailures.get(machineId),
    setUpdateCommand: context.openUpdateCommandSetting,
    copy: copyText(ui),
    modes: {
      shown: shownModes(state, machineId, Date.now(), status?.updateModes),
      saving: state.modesSaving.get(machineId)?.subject,
      failed: state.modesFailed.get(machineId),
      set: activation.savePiWebUpdateModes === undefined ? undefined : (subject, mode) => {
        const base = shownModes(state, machineId, Date.now(), status?.updateModes) ?? status?.updateModes;
        if (base === undefined || state.modesSaving.has(machineId)) return;
        void saveModes(state, activation, machineId, subject, { ...base, [subject]: mode }, { [subject]: mode }).then(() => check?.()).catch(() => undefined);
      },
    },
    piPackages: {
      updater: updaterFor(state, activation, machineId),
      rowControls: ui?.renderToggle !== undefined,
      rest: { open: state.restOpen.has(machineId), toggle: toggleIn(state.restOpen, machineId, rerender) },
    },
    about: { open: state.aboutOpen.has(machineId), toggle: toggleIn(state.aboutOpen, machineId, rerender) },
    drawLines: (lines) => (ui === undefined ? null : drawLines(activation.html, ui, lines)),
  };
}

function renderUpdatesPanel(html: HtmlTemplateTag, activation: PluginActivationContext, context: GlobalPanelContext, state: UpdatesPluginState): TemplateResult {
  const ui = activation.ui;
  if (ui?.renderList === undefined) return html`<p class="muted">This page needs a newer PI WEB on this device.</p>`;
  state.rerenderPage = () => { context.host.requestRender(); };
  const machineStatus = statusFor(context.state);
  if (machineStatus !== undefined) {
    state.lastStatus.set(context.machine.id, machineStatus);
    /** A refusal is about one press: once the machine runs that version's update, it is over. */
    if (machineStatus.update?.kind === "updating" && state.updateFailures.get(context.machine.id)?.version === machineStatus.update.version) state.updateFailures.delete(context.machine.id);
    state.considerOffer?.(machineStatus);
  }
  const status = machineStatus ?? fallbackDockerStatus(runtimeHint);
  const model = updatesPageModel(status, pageActions(context, activation, ui, state), localClockTime);
  if (typeof customElements === "undefined" || !customElements.get("pi-session-resources")) return ui.renderList(model);
  const machine = context.machine.id;
  const current = context.state?.selectedSession?.id ?? "";
  const workspace = context.state?.selectedWorkspace;
  const refresh = state.refresh.get(machine) ?? 0;
  const resourceGroup = (project: boolean) => {
    const key = project ? JSON.stringify([machine, workspace?.projectId, workspace?.id, workspace?.path]) : machine;
    return {
      id: project ? "workspace-extensions" : "user-sessions",
      heading: project ? "Workspace extensions" : "Session resources",
      rows: [{
        id: "resources",
        title: project ? workspace?.label ?? "Workspace" : "User packages · sessions",
        expansion: {
          expanded: !state.folded.has(key),
          onToggle: toggleIn(state.folded, key, () => { context.host.requestRender(); }),
          body: () => html`<pi-session-resources .machineId=${machine} .workspace=${project ? workspace : undefined}
            .currentSession=${current} .refreshKey=${refresh} .onlyNew=${state.onlyNew.has(key)}
            .onAdopt=${(value: boolean) => { if (value) state.onlyNew.delete(key); else state.onlyNew.add(key); }}></pi-session-resources>`,
        },
      }],
    };
  };
  const groups = model.groups.flatMap((group) => group.id === "pi-packages"
    ? [group, resourceGroup(false), ...(workspace === undefined ? [] : [resourceGroup(true)])]
    : [group]);
  return ui.renderList({ ...model, groups });
}

function machineName(context: PluginActivationContext, machineId: string): string {
  return context.fleet?.machines().machines.find((machine) => machine.id === machineId)?.name ?? "this machine";
}

type FetchJson = NonNullable<PluginActivationContext["fetchJson"]>;

/** What the machine remembers about its pop-up, which its web process keeps (`src/server/web/updates/updateOffer.ts`). */
function offerPath(machineId: string): string {
  return `api/machines/${encodeURIComponent(machineId)}/pi-web/update/offer`;
}

/**
 * A machine whose memory cannot be read gets no pop-up: one that cannot record an answer would ask
 * again on every page. A gateway older than the machine is the lasting cause, since it does not
 * forward the route; the Updates page still lists what is new there.
 */
async function readOfferMemory(fetchJson: FetchJson, machineId: string): Promise<UpdatesOfferMemory> {
  try {
    return updatesOfferMemoryFrom(await fetchJson(offerPath(machineId)));
  } catch (error) {
    console.warn(`Updates: what ${machineId} remembers about its pop-up could not be read, so no pop-up opens for it`, error);
    throw error;
  }
}

/** One answer, written at once: the versions and pairs it settles, or a reminder. */
function answerOffer(fetchJson: FetchJson, machineId: string, answer: { answeredVersion?: string; answeredPackages?: readonly string[]; remindAfter?: string }): Promise<unknown> {
  return fetchJson(offerPath(machineId), { method: "POST", body: answer });
}

const OFFER_REREADS = 3;
const OFFER_REREAD_MS = 31_000;

/**
 * The machine's "Updates on <machine>" pop-up, at most once per activation.
 *
 * PI WEB carries the pi agent its sessions run - not the pi on the machine's PATH - so its own
 * update is one line; the machine's pi packages with a newer version are the others. The decision,
 * the machine-owned memory of answers and the popup all live here, and the shell only lends its
 * modal layer. The plugin is machine-specific, so one activation is one machine.
 *
 * Until a dialog has shown, every new status is decided again: the one read at activation may
 * predate the machine's package check (a web process just started) or Check now. While a status
 * says the check runs, it is read again a few times, once each read can carry the answer.
 *
 * A package update runs inline through the machine's core route. The PI WEB update restarts the web
 * process, so it is confirmed here and then started on the machine, which follows it to its end;
 * the Updates page shows how it goes.
 */
function offerUpdates(context: PluginActivationContext, state: UpdatesPluginState): () => void {
  const { fetchJson, ui } = context;
  const apply = context.applyPiWebUpdate;
  if (fetchJson === undefined || ui === undefined) return () => undefined;
  const machineId = machineIdFromRuntimePluginId(context.runtimePluginId);
  /** An older host without `readPiWebStatus` is asked for this activation's machine, as the client's own read does. */
  const readStatus = (fresh = false): Promise<unknown> => context.readPiWebStatus?.({ fresh }) ?? fetchJson(machineId === "local" ? "api/pi-web/status" : `api/machines/${encodeURIComponent(machineId)}/pi-web/status`);
  let shown = false;
  let disposed = false;
  let considered: unknown;
  let rereads = 0;
  let rereadTimer: ReturnType<typeof setTimeout> | undefined;
  let decisions: Promise<void> = Promise.resolve();
  const settled = (): boolean => shown || disposed;

  let consideredStatus: unknown;
  const decideFresh = async (status: unknown): Promise<void> => { await decide(status, true); };
  const decide = async (status: unknown, passive = false): Promise<void> => {
    consideredStatus = status;
    /** The re-read's answer is the one that counts, even if an earlier one already showed. */
    if (passive) shown = false;
    if (settled()) return;
    const memory = await readOfferMemory(fetchJson, machineId);
    if (settled()) return;
    state.lastStatus.set(machineId, status);
    const facts = piWebOfferFacts(status);
    const modes = shownModes(state, machineId, Date.now(), facts.modes) ?? facts.modes;
    const piWeb = piWebUpdateOffer({ state: facts.updateState, running: facts.running, answeredVersions: memory.answeredVersions, mode: modes?.piWeb, command: facts.command });
    const piPackages = piPackagesFrom(status);
    const verdict = updatesOffer({ piWeb, piPackages, memory, extensionsMode: extensionsModeOf(modes, memory), now: Date.now() });
    if (verdict.kind !== "offer") {
      if (piPackages?.checking === true && rereads < OFFER_REREADS && rereadTimer === undefined) {
        rereads += 1;
        rereadTimer = setTimeout(() => {
          rereadTimer = undefined;
          void readStatus().then(consider).catch(() => undefined);
        }, OFFER_REREAD_MS);
      }
      return;
    }
    /**
     * The read may be minutes old (the status is cached): read once more before showing, so a pop-up
     * never asks for an update the strip already reports as under way (owner, 2026-11-29).
     */
    if (!passive && rereads < OFFER_REREADS) {
      rereads += 1;
      const fresh = await readStatus(true).catch(() => undefined);
      if (disposed) return;
      /** Another status arrived meanwhile and may have shown already; this answer is the one that counts. */
      if (fresh !== undefined && fresh !== consideredStatus) return decideFresh(fresh);
    }
    shown = true;
    showUpdatesOffer(verdict, {
      ui,
      machineName: machineName(context, machineId),
      updater: updaterFor(state, context, machineId),
      piWebAction: verdict.piWeb === undefined ? undefined : piWebLineAction(context, ui, verdict.piWeb, apply, updateConfirmMessage(state.lastStatus.get(machineId)), (message) => { showPiWebUpdateNotice(context.html, ui, message, "error"); }),
      restartNote: servicesRestartNote(status),
      stopsPiWeb: fieldOf(fieldOf(fieldOf(status, "components"), "web"), "platform") === "win32",
      record: async (writes) => {
        const answer = {
          ...(writes.remindAfter === undefined ? {} : { remindAfter: new Date(writes.remindAfter).toISOString() }),
          ...(writes.piWebVersion === undefined ? {} : { answeredVersion: writes.piWebVersion }),
          ...(writes.packagePairs.length === 0 ? {} : { answeredPackages: writes.packagePairs }),
        };
        if (Object.keys(answer).length > 0) await answerOffer(fetchJson, machineId, answer);
      },
      notify: (message, kind) => { showPiWebUpdateNotice(context.html, ui, message, kind); },
      now: Date.now,
      installAutomatically: automaticFor(verdict, status, modes, context.savePiWebUpdateModes !== undefined, (next, changed) => saveModes(state, context, machineId, changed.piWeb === undefined ? "extensions" : "piWeb", next, changed)),
    });
  };

  /** A machine that cannot be asked is not a machine without updates: no offer is shown, and the next status asks again. */
  const consider = (status: unknown): void => {
    if (settled() || status === considered) return;
    considered = status;
    decisions = decisions.then(() => decide(status)).catch(() => undefined);
  };

  state.considerOffer = consider;
  void readStatus().then(consider).catch(() => undefined);
  return () => {
    disposed = true;
    state.considerOffer = undefined;
    clearTimeout(rereadTimer);
  };
}

/**
 * "Install new versions automatically" turns the listed subjects to Auto: PI WEB where its line is
 * an Update and the machine can install it by itself, the extensions where one the background
 * takes is listed (npm, or a git checkout without changes of its own). Left out when none can, or the machine cannot save modes.
 */
function automaticFor(lines: UpdatesOfferLines, status: unknown, modes: PiWebUpdateModes | undefined, canSave: boolean, save: (modes: PiWebUpdateModes, changed: Partial<PiWebUpdateModes>) => Promise<void>): (() => Promise<void>) | undefined {
  if (!canSave || modes === undefined) return undefined;
  const command = fieldOf(fieldOf(status, "commands"), "autoUpdate");
  const piWeb = lines.piWeb?.by.kind === "update" && typeof command === "string" && command !== "" && modes.piWeb !== "auto";
  const extensions = lines.packages.some((update) => update.kind === "npm" || (update.kind === "git" && update.localChanges !== true)) && modes.extensions !== "auto";
  if (!piWeb && !extensions) return undefined;
  return () => save({ piWeb: piWeb ? "auto" : modes.piWeb, extensions: extensions ? "auto" : modes.extensions }, { ...(piWeb ? { piWeb: "auto" } : {}), ...(extensions ? { extensions: "auto" } : {}) });
}

function piWebLineAction(context: PluginActivationContext, ui: PluginHostUi, line: NonNullable<UpdatesOfferLines["piWeb"]>, apply: (() => Promise<void>) | undefined, message: string, refused: (message: string) => void): PiWebLineAction | undefined {
  const version = line.latest;
  const copy = copyText(ui);
  if (line.by.kind === "hand" && line.by.command !== undefined && copy !== undefined) {
    const command = line.by.command;
    return { kind: "copy", command, run: () => { copy(command); } };
  }
  const openPage = context.openPage;
  if (openPage === undefined) return undefined;
  const open = (): void => { openPage(`${context.runtimePluginId}:global.updates`); };
  const confirm = ui.confirm;
  const start = async (): Promise<void> => {
    await apply?.().catch((error: unknown) => { refused(`The PI WEB update did not start: ${ui.describeError(error)}`); });
  };
  if (line.by.kind === "hand" || apply === undefined || confirm === undefined) return { kind: "open-updates", run: (closeDialog) => { closeDialog(); open(); } };
  return {
    kind: "update",
    run: async (closeDialog) => {
      if (!(await confirm({ title: `Update PI WEB to ${version}?`, message, confirmLabel: "Update" }))) return;
      await start();
      closeDialog();
    },
  };
}

const plugin: PiWebPlugin = {
  apiVersion: 2,
  name: "Updates",
  activate: (context) => {
    const { html, svg } = context;
    const state: UpdatesPluginState = { checking: new Set(), updateFailures: new Map(), updaters: new Map(), modesSaving: new Map(), modesSaved: new Map(), modesFailed: new Map(), restarting: new Set(), restartAsking: new Set(), updateStarting: new Set(), logOpen: new Set(), restartFailures: new Map(), aboutOpen: new Set(), restOpen: new Set(), folded: new Set(), onlyNew: new Set(), refresh: new Map(), lastStatus: new Map(), rerenderPage: undefined, considerOffer: undefined };
    const stopOffering = offerUpdates(context, state);
    return {
    dispose: stopOffering,
    contributions: {
      actions: [
        {
          id: "check",
          title: "Check for PI WEB Updates",
          description: "Bypass cached release data and check the selected machine now",
          group: "Updates",
          enabled: (context) => context.checkForPiWebUpdates !== undefined,
          disabledReason: () => "Update checks require a newer PI WEB gateway",
          run: (context) => context.checkForPiWebUpdates?.(),
        },
      ],
      globalPanels: [
        {
          id: "global.updates",
          title: "Updates",
          routeAliases: ["updates:workspace.updates"],
          icon: svg`
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M20 6v5h-5"></path>
              <path d="M4 18v-5h5"></path>
              <path d="M18.4 9A7 7 0 0 0 6.1 6.7L4 8.8"></path>
              <path d="M5.6 15A7 7 0 0 0 17.9 17.3L20 15.2"></path>
            </svg>
          `,
          order: 100,
          visible: (context) => shouldShowUpdatesPanel(context.state, runtimeHint),
          badge: (context) => {
            const count = badgeCount(context.state);
            return count > 0 ? count : undefined;
          },
          render: (panelContext) => renderUpdatesPanel(html, context, panelContext, state),
        },
      ],
    },
    };
  },
};

export default plugin;
