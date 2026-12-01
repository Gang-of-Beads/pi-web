import type { TemplateResult } from "lit";
import { piWebOfferFacts, piWebUpdateOffer } from "./piWebUpdateOffer.js";
import { autoUpdateOffered } from "./autoUpdate.js";
import { createPiPackageUpdater, type PiPackageUpdater } from "./piPackageUpdater.js";
import { showPiWebUpdateNotice, showUpdatesOffer, type PiWebLineAction } from "./updateOfferDialog.js";
import { piPackagesFrom, updatesOffer, updatesOfferMemoryFrom, type UpdatesOfferMemory } from "./updatesOffer.js";
import type { GlobalPanelContext, GlobalPanelTerminal, HtmlTemplateTag, PiWebPlugin, PluginActivationContext, PluginHostUi } from "@gang-of-beads/pi-web/plugin-api";
import { fallbackDockerStatus, messageCount, shouldShowUpdatesPanel, statusFor, type UpdatesRuntimeHint } from "./updatesLogic.js";
import { isMeteredConnection, readMobileDataChoice, writeMobileDataChoice, type ChoiceStorage, type ConnectionLike, type MobileDataChoice } from "./mobileData.js";
import { servicesRestartNote, updatesPageModel, type ClockTime, type RestartTarget, type UpdatesPageActions } from "./updatesPage.js";

/** A package update's failure in words a reader can act on: the link, the machine's refusal, or the command's own line. */
function packageFailureWords(describeError: (error: unknown) => string): (error: unknown) => string {
  return (error) => {
    const said = describeError(error).trim();
    if (/Failed to fetch|NetworkError|load failed/i.test(said)) return "Could not reach the machine; try again.";
    return said === "" ? "The update failed." : said;
  };
}

/** Run a command in a new shell in the machine's home folder, shown on the global Terminal page. */
function runCommandInTerminal(terminal: GlobalPanelTerminal, label: string, command: string): void {
  void terminal.runInNewTerminal({ title: label, command }).catch((error: unknown) => {
    console.error(`Updates plugin failed to run "${label}"`, error);
  });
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

/** What each restart asks before it runs: both take the page's connection down for a moment, and the daemon's stops running sessions. */
const RESTART_CONFIRM: Readonly<Record<RestartTarget, { readonly title: string; readonly message: string; readonly terminalTitle: string }>> = {
  web: { title: "Restart the web server?", message: "This page loses its connection for a moment and reconnects when the server is back.", terminalTitle: "Restart web" },
  sessiond: { title: "Restart the session daemon?", message: "Sessions running on this machine stop while the daemon restarts.", terminalTitle: "Restart session daemon" },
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
/** Added to the question only on a metered connection: the download is the reader's traffic. */
const MOBILE_DATA_TRAFFIC_WARNING = "This device is on mobile data, so the download uses your data allowance.";

type PopupSave = { readonly kind: "settled" } | { readonly kind: "saving"; readonly enabled: boolean } | { readonly kind: "failed" };

/** One activation's state: one machine, since the plugin is machine-specific. */
interface UpdatesPluginState {
  readonly checking: Set<string>;
  /** Machines whose automatic-update switch is being saved. */
  readonly autoUpdateSaving: Set<string>;
  /** What was last saved for a machine's switch from this page or the pop-up; its status follows within a read. */
  readonly autoUpdateSaved: Map<string, { enabled: boolean; at: number }>;
  readonly autoUpdateFailed: Set<string>;
  /** Why the last update started from a machine's page could not start, by machine. */
  readonly updateFailures: Map<string, { readonly words: string; readonly version: string }>;
  readonly updaters: Map<string, PiPackageUpdater>;
  /** The machine's pop-up switch for package lines as stored; undefined until its offer memory answered. */
  packagesEnabled: boolean | undefined;
  /** The switch's last change: the choice being written, or the machine's refusal of it. */
  popupSave: PopupSave;
  /**
   * Counts the switch's writes as each starts and as each ends. A read of the offer memory that
   * overlapped a write may carry the state from before it, so its switch value is not drawn.
   */
  popupWrites: number;
  rerenderPage: (() => void) | undefined;
  /** Hands the pop-up a status the page was drawn with; set once the activation can offer. */
  considerOffer: ((status: unknown) => void) | undefined;
  /** This device's mobile-data choice; read from its storage once, then kept here. */
  mobileData: MobileDataChoice | undefined;
}

function updaterFor(state: UpdatesPluginState, context: PluginActivationContext, machineId: string): PiPackageUpdater | undefined {
  const { fetchJson, ui } = context;
  if (fetchJson === undefined || ui === undefined) return undefined;
  const existing = state.updaters.get(machineId);
  if (existing !== undefined) return existing;
  const created = createPiPackageUpdater({ machineId, fetchJson, describeError: packageFailureWords(ui.describeError) });
  created.onChange(() => { state.rerenderPage?.(); });
  state.updaters.set(machineId, created);
  return created;
}

/** This device's storage, or undefined where there is none or touching it throws. */
function browserStorage(): ChoiceStorage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** `navigator.connection` where the browser has it; undefined elsewhere. */
function connection(): ConnectionLike | undefined {
  const value: unknown = Reflect.get(navigator, "connection");
  return typeof value === "object" && value !== null ? value : undefined;
}

/** The page's cached status is at most this old, so a saved switch stands in for it no longer than that. */
const AUTO_UPDATE_SAVED_STANDS_MS = 60_000;

function savedAutoUpdate(state: UpdatesPluginState, machineId: string, now: number): boolean | undefined {
  const saved = state.autoUpdateSaved.get(machineId);
  if (saved === undefined) return undefined;
  if (now - saved.at <= AUTO_UPDATE_SAVED_STANDS_MS) return saved.enabled;
  state.autoUpdateSaved.delete(machineId);
  return undefined;
}

/**
 * The page's buttons. A check marks its machine as checking until the host answers; an update or
 * restart asks on the app's own dialog first. An update then runs on the machine, which the status
 * read again at once follows, and a refusal shows on the page; a restart runs in a terminal the
 * reader can follow. A host without a dialog gets no restart or update buttons rather than ones
 * that skip the question.
 */
function pageActions(context: GlobalPanelContext, activation: PluginActivationContext, ui: PluginHostUi | undefined, state: UpdatesPluginState): UpdatesPageActions {
  const machineId = context.machine.id;
  const check = context.checkForPiWebUpdates;
  const confirm = ui?.confirm;
  const apply = activation.applyPiWebUpdate;
  const fetchJson = activation.fetchJson;
  const ask = (title: string, message: string, confirmLabel: string, then: () => void): void => {
    if (confirm === undefined) return;
    void confirm({ title, message, confirmLabel }).then((confirmed) => { if (confirmed) then(); });
  };
  return {
    checking: state.checking.has(machineId),
    check: check === undefined ? undefined : () => {
      state.checking.add(machineId);
      context.host.requestRender();
      void check().catch(() => undefined).finally(() => {
        state.checking.delete(machineId);
        context.host.requestRender();
      });
    },
    update: confirm === undefined ? undefined : (_command, version) => {
      // On mobile data the question says what the download costs; "ask" is the default, "only on Wi-Fi" reaches here only by tapping.
      const traffic = !isMeteredConnection(connection()) ? undefined : MOBILE_DATA_TRAFFIC_WARNING;
      ask(`Update PI WEB to ${version}?`, [PI_WEB_UPDATE_WARNING, traffic].filter((part) => part !== undefined).join("\n\n"), "Update", () => {
        if (apply === undefined) return;
        state.updateFailures.delete(machineId);
        void apply()
          .catch((error: unknown) => { state.updateFailures.set(machineId, { words: ui?.describeError(error) ?? String(error), version }); })
          .finally(() => {
            void check?.().catch(() => undefined);
            state.rerenderPage?.();
          });
      });
    },
    updateFailure: state.updateFailures.get(machineId),
    setUpdateCommand: context.openUpdateCommandSetting,
    autoUpdateSaving: state.autoUpdateSaving.has(machineId),
    autoUpdateSaved: savedAutoUpdate(state, machineId, Date.now()),
    autoUpdateFailed: state.autoUpdateFailed.has(machineId),
    setAutoUpdate: activation.savePiWebAutoUpdate === undefined ? undefined : (enabled) => {
      const save = activation.savePiWebAutoUpdate;
      if (save === undefined || state.autoUpdateSaving.has(machineId)) return;
      state.autoUpdateSaving.add(machineId);
      state.autoUpdateFailed.delete(machineId);
      context.host.requestRender();
      void save(enabled)
        .then(() => { state.autoUpdateSaved.set(machineId, { enabled, at: Date.now() }); })
        .catch((error: unknown) => {
          console.error("Updates plugin could not save the background update switch", error);
          state.autoUpdateFailed.add(machineId);
        })
        .finally(() => {
          state.autoUpdateSaving.delete(machineId);
          context.host.requestRender();
        });
    },
    get mobileData(): MobileDataChoice {
      state.mobileData ??= readMobileDataChoice(browserStorage());
      return state.mobileData;
    },
    setMobileData: (choice) => {
      state.mobileData = choice;
      writeMobileDataChoice(browserStorage(), choice);
      state.rerenderPage?.();
    },
    metered: isMeteredConnection(connection()),
    restart: confirm === undefined ? undefined : (target, command) => {
      const words = RESTART_CONFIRM[target];
      ask(words.title, words.message, "Restart", () => { runCommandInTerminal(context.terminal, words.terminalTitle, command); });
    },
    piPackages: {
      updater: updaterFor(state, activation, machineId),
      rowControls: ui?.renderToggle !== undefined,
      popupEnabled: state.popupSave.kind === "saving" ? state.popupSave.enabled : state.packagesEnabled,
      popupSave: state.popupSave.kind,
      togglePopup: fetchJson === undefined || state.packagesEnabled === undefined ? undefined : (enabled) => {
        if (state.popupSave.kind === "saving") return;
        state.popupSave = { kind: "saving", enabled };
        state.popupWrites += 1;
        context.host.requestRender();
        void answerOffer(fetchJson, machineId, { packagesEnabled: enabled }).then(() => {
          state.packagesEnabled = enabled;
          state.popupSave = { kind: "settled" };
        }, (error: unknown) => {
          console.error("Updates plugin could not change the pop-up switch", error);
          state.popupSave = { kind: "failed" };
        }).finally(() => {
          state.popupWrites += 1;
          state.rerenderPage?.();
        });
      },
    },
  };
}

function renderUpdatesPanel(html: HtmlTemplateTag, activation: PluginActivationContext, context: GlobalPanelContext, state: UpdatesPluginState): TemplateResult {
  const ui = activation.ui;
  if (ui?.renderList === undefined) return html`<p class="muted">This page needs a newer PI WEB on this device.</p>`;
  state.rerenderPage = () => { context.host.requestRender(); };
  const machineStatus = statusFor(context.state);
  if (machineStatus !== undefined) state.considerOffer?.(machineStatus);
  const status = machineStatus ?? fallbackDockerStatus(runtimeHint);
  return ui.renderList(updatesPageModel(status, pageActions(context, activation, ui, state), localClockTime));
}

function machineName(context: PluginActivationContext, machineId: string): string {
  return context.fleet?.machines().machines.find((machine) => machine.id === machineId)?.name ?? "this machine";
}

/** The machine's offer memory, and its pop-up switch when known. */
interface OfferMemoryRead {
  readonly memory: UpdatesOfferMemory;
  readonly packagesEnabled: boolean | undefined;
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
async function readOfferMemory(fetchJson: FetchJson, machineId: string): Promise<OfferMemoryRead> {
  try {
    const memory = updatesOfferMemoryFrom(await fetchJson(offerPath(machineId)));
    return { memory, packagesEnabled: memory.packagesEnabled };
  } catch (error) {
    console.warn(`Updates: what ${machineId} remembers about its pop-up could not be read, so no pop-up opens for it`, error);
    throw error;
  }
}

/** One answer, written at once: the versions and pairs it settles, a reminder, or the package switch. */
function answerOffer(fetchJson: FetchJson, machineId: string, answer: { answeredVersion?: string; answeredPackages?: readonly string[]; remindAfter?: string; packagesEnabled?: boolean }): Promise<unknown> {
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
 * process and the session daemon, so it is confirmed here and handed to the Updates page, which
 * runs it in a terminal the reader can follow instead of from the page that would die running it.
 */
function offerUpdates(context: PluginActivationContext, state: UpdatesPluginState): () => void {
  const { fetchJson, ui } = context;
  const save = context.savePiWebAutoUpdate;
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
    const writes = state.popupWrites;
    const read = await readOfferMemory(fetchJson, machineId);
    const current = state.popupWrites === writes && state.popupSave.kind !== "saving";
    if (current) {
      state.packagesEnabled = read.packagesEnabled;
      state.rerenderPage?.();
    }
    if (settled()) return;
    const memory = current || state.packagesEnabled === undefined ? read.memory : { ...read.memory, packagesEnabled: state.packagesEnabled };
    const facts = piWebOfferFacts(status);
    const piWeb = piWebUpdateOffer({ state: facts.updateState, running: facts.running, answeredVersions: memory.answeredVersions });
    const piPackages = piPackagesFrom(status);
    const verdict = updatesOffer({ piWeb, piPackages, memory, now: Date.now() });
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
      piWebAction: verdict.piWeb === undefined ? undefined : piWebLineAction(context, ui, verdict.piWeb.latest, apply, (message) => { showPiWebUpdateNotice(context.html, ui, message, "error"); }),
      restartNote: servicesRestartNote(status),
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
      setAutoUpdate: autoUpdateOffered(status) && save !== undefined ? (enabled) => save(enabled).then(() => {
        state.autoUpdateSaved.set(machineId, { enabled, at: Date.now() });
        state.rerenderPage?.();
      }) : undefined,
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

function piWebLineAction(context: PluginActivationContext, ui: PluginHostUi, version: string, apply: (() => Promise<void>) | undefined, refused: (message: string) => void): PiWebLineAction | undefined {
  const openPage = context.openPage;
  if (openPage === undefined) return undefined;
  const open = (): void => { openPage(`${context.runtimePluginId}:global.updates`); };
  const confirm = ui.confirm;
  const start = async (): Promise<void> => {
    await apply?.().catch((error: unknown) => { refused(`The PI WEB update did not start: ${ui.describeError(error)}`); });
  };
  if (apply === undefined || confirm === undefined) return { kind: "open-updates", run: (closeDialog) => { closeDialog(); open(); } };
  return {
    kind: "update",
    run: async (closeDialog) => {
      if (!(await confirm({ title: `Update PI WEB to ${version}?`, message: PI_WEB_UPDATE_WARNING, confirmLabel: "Update" }))) return;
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
    const state: UpdatesPluginState = { checking: new Set(), autoUpdateSaving: new Set(), autoUpdateSaved: new Map(), autoUpdateFailed: new Set(), updateFailures: new Map(), updaters: new Map(), packagesEnabled: undefined, popupSave: { kind: "settled" }, popupWrites: 0, rerenderPage: undefined, considerOffer: undefined, mobileData: undefined };
    const stopOffering = offerUpdates(context, state);
    const openPage = context.openPage;
    return {
    dispose: stopOffering,
    contributions: {
      actions: [
        {
          id: "restart-pi-web",
          title: "Open Updates",
          description: "Open the Updates page, where PI WEB restarts to finish an installed update",
          group: "Updates",
          enabled: () => openPage !== undefined,
          run: () => { openPage?.(`${context.runtimePluginId}:global.updates`); },
        },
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
            const count = messageCount(context.state);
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
