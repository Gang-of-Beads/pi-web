import type { PiWebStatusResponse, PluginButton, PluginListAction, PluginListGroup, PluginListRow } from "@gang-of-beads/pi-web/plugin-api";
import type { InfoLine, Opening } from "./updatesPage.js";
import type { PackageUpdateOutcome, PiPackageUpdater } from "./piPackageUpdater.js";
import type { PiPackageUpdateFact } from "./updatesOffer.js";

/**
 * The Updates page's "Extensions" group for the machine on screen (owner, 2026-12-01, v3.1): the
 * extensions with something to say first, each with its own key, then one row for the rest, which
 * opens. The group's state and each row's state are named by one classifier each and drawn through
 * one table each. A status without a package block was not reported to this page, which an older
 * PI WEB on either end explains: that is said, never drawn as "no updates".
 */

type PiPackages = PiWebStatusResponse["piPackages"];
type RowBody = Omit<PluginListRow, "id" | "title">;

export interface PiPackageGroupActions {
  /** Runs the updates; absent when this host cannot call the machine. */
  readonly updater: PiPackageUpdater | undefined;
  /** The host draws a row's own key (they arrived with `ui.renderToggle`); an older host gets the group's buttons. */
  readonly rowControls: boolean;
  /** The row of the extensions with nothing new, which opens. */
  readonly rest: Opening;
}

type GroupState = "unreported" | "skipped" | "no-profile" | "listing-failed" | "none-installed" | "listed";

type Listing = NonNullable<PiPackages>["listing"];

const LISTING_GROUP_STATE: Readonly<Record<Exclude<Listing, "listed">, GroupState>> = { skipped: "skipped", "no-profile": "no-profile", failed: "listing-failed" };

/** Every configured package is a row, one still waiting for its answer or unreadable here included, so an empty list means none is configured. */
function groupState(piPackages: PiPackages): GroupState {
  if (piPackages === undefined) return "unreported";
  if (piPackages.listing !== "listed") return LISTING_GROUP_STATE[piPackages.listing];
  return piPackages.packages.length > 0 || (piPackages.unreadable?.length ?? 0) > 0 ? "listed" : "none-installed";
}

const GROUP_ROW: Readonly<Record<Exclude<GroupState, "listed">, (piPackages: PiPackages) => PluginListRow>> = {
  unreported: () => ({ id: "unreported", title: "Extension updates were not reported to this page.", detail: "A different PI WEB version, on this machine or on the one serving this page, reports them in a way this page cannot read." }),
  skipped: () => ({ id: "skipped", title: "This machine skips update checks." }),
  "no-profile": () => ({ id: "no-profile", title: "No active agent profile." }),
  "listing-failed": (piPackages) => ({ id: "listing-failed", title: "This machine could not list its extensions.", ...(piPackages?.listingError === undefined ? {} : { detail: piPackages.listingError }) }),
  "none-installed": () => ({ id: "none-installed", title: "No extensions installed for this machine's user." }),
};

type RowState = PiPackageUpdateFact["state"] | "updating" | "updated" | "update-failed";

const OUTCOME_ROW_STATE: Readonly<Record<PackageUpdateOutcome["kind"], RowState>> = { updating: "updating", updated: "updated", failed: "update-failed" };

/** An update's result outlasts the check that answers the new version as current, as long as the restart notes it brought are shown. */
function rowState(update: PiPackageUpdateFact, outcome: PackageUpdateOutcome | undefined): RowState {
  if (outcome?.kind === "updated") return "updated";
  return update.state === "newer" && outcome !== undefined ? OUTCOME_ROW_STATE[outcome.kind] : update.state;
}

/** A package as the reader names it: the short name, and where it comes from in place of the user scope every row shares. */
export interface PackageNaming {
  readonly name: string;
  readonly origin: string;
}

const lastSegment = (path: string): { readonly head: string; readonly tail: string } => {
  const trimmed = path.replace(/\/+$/u, "");
  const slash = trimmed.lastIndexOf("/");
  return slash < 0 ? { head: "", tail: trimmed } : { head: trimmed.slice(0, slash), tail: trimmed.slice(slash + 1) };
};

const PACKAGE_NAMING: Readonly<Record<PiPackageUpdateFact["kind"], (displayName: string) => PackageNaming>> = {
  npm: (displayName) => ({ name: displayName, origin: "npm" }),
  git: (displayName) => {
    const { head, tail } = lastSegment(displayName);
    return head === "" || tail === "" ? { name: displayName, origin: "git" } : { name: tail, origin: head };
  },
  local: (displayName) => {
    const { tail } = lastSegment(displayName);
    return { name: tail === "" ? displayName : tail, origin: displayName };
  },
};

export function packageNaming(update: PiPackageUpdateFact): PackageNaming {
  return PACKAGE_NAMING[update.kind](update.displayName);
}

export const packageVersions = (update: PiPackageUpdateFact): string => `${update.installed ?? "unknown"} → ${update.available ?? "unknown"}`;

const joined = (...parts: readonly (string | undefined)[]): string => parts.filter((part) => part !== undefined && part !== "").join(" · ");

/** Settled states read as muted values with no dot; a newer version is the attention dot and its versions; a failure is the problem dot, its reason in the detail. */
const ROW_BODY: Readonly<Record<RowState, (update: PiPackageUpdateFact, origin: string, outcome: PackageUpdateOutcome | undefined) => RowBody>> = {
  newer: (update, origin) => ({ status: { label: packageVersions(update), tone: "attention" }, detail: origin }),
  current: (update, origin) => ({ value: joined("up to date", update.installed), detail: origin }),
  checking: (update, origin) => ({ value: "checking…", detail: joined(origin, `installed ${update.installed ?? "unknown"}`) }),
  pinned: (update, origin) => ({ value: joined("pinned", update.installed), detail: origin }),
  local: (_update, origin) => ({ value: "local path", detail: joined(origin, "no version to compare") }),
  missing: (_update, origin) => ({ value: "not installed yet", detail: joined(origin, "pi installs it when a session starts") }),
  failed: (update, origin) => ({ status: { label: "check failed", tone: "problem" }, detail: joined(origin, update.error) }),
  updating: (update, origin) => ({ detail: joined(packageVersions(update), origin) }),
  updated: (update, origin, outcome) => ({ status: { label: "updated", tone: "good" }, detail: joined(outcome?.kind === "updated" ? `${outcome.from ?? "unknown"} → ${outcome.to ?? "unknown"}` : packageVersions(update), origin) }),
  "update-failed": (_update, origin, outcome) => ({ status: { label: "update failed", tone: "problem" }, detail: joined(origin, outcome?.kind === "failed" ? outcome.error : undefined) }),
};

/** The row's own key: Update on a newer version and after a failed update, the busy key while it runs; a result replaces it. */
const ROW_KEY: Readonly<Record<RowState, "update" | "updating" | "none">> = {
  newer: "update", "update-failed": "update", updating: "updating",
  current: "none", checking: "none", pinned: "none", local: "none", missing: "none", failed: "none", updated: "none",
};

/** A git checkout with changes of its own: the update resets it, so it asks first, and the background leaves it alone. */
export const LOCAL_CHANGES = "has local changes";

function rowAction(state: RowState, update: PiPackageUpdateFact, updater: PiPackageUpdater | undefined): PluginButton | undefined {
  const key = ROW_KEY[state];
  if (updater === undefined || key === "none") return undefined;
  if (key === "updating") return { label: "Updating…", busy: true, run: () => undefined };
  return { label: update.localChanges === true ? "Update…" : "Update", disabled: updater.busy(), run: () => { void updater.update(update); } };
}

function piPackageRow(update: PiPackageUpdateFact, actions: PiPackageGroupActions): PluginListRow {
  const outcome = actions.updater?.outcome(update);
  const state = rowState(update, outcome);
  const naming = packageNaming(update);
  const body = ROW_BODY[state](update, update.localChanges === true ? joined(naming.origin, LOCAL_CHANGES) : naming.origin, outcome);
  const row: PluginListRow = { id: `package:${update.source}`, title: naming.name, ...body };
  if (!actions.rowControls) return state === "updating" ? { ...row, status: { label: "updating…", tone: "neutral" } } : row;
  const action = rowAction(state, update, actions.updater);
  return action === undefined ? row : { ...row, action };
}

/** An entry this page could not read, such as a state a newer machine adds: still a package, never left out. */
function unreadableRow(name: string, index: number): PluginListRow {
  return { id: `unreadable:${String(index)}`, title: name, value: "unknown", detail: "This page cannot read its state." };
}

/** The newer packages not yet updated here: what the Update keys and "Update all" act on. */
function pendingPackageUpdates(packages: readonly PiPackageUpdateFact[], updater: PiPackageUpdater | undefined): PiPackageUpdateFact[] {
  return packages.filter((update) => update.state === "newer" && updater?.outcome(update)?.kind !== "updated");
}

function updateAllAction(pending: readonly PiPackageUpdateFact[], updater: PiPackageUpdater | undefined): PluginListAction | undefined {
  if (updater === undefined || pending.length < 2) return undefined;
  return { id: "update-all", label: `Update all (${String(pending.length)})`, primary: true, disabled: updater.busy(), run: () => { void updater.updateAll(pending); } };
}

const UPDATE_ALL_FIRST_ABOVE = 4;

/** An older host draws no row keys: one "Update <name>" button per newer package in the group's last row, with "Update all". */
function fallbackUpdateActions(pending: readonly PiPackageUpdateFact[], updater: PiPackageUpdater | undefined): PluginListAction[] {
  if (updater === undefined) return [];
  const busy = updater.busy();
  const each = pending.map((update): PluginListAction => ({
    id: `update:${update.source}`,
    label: `Update ${packageNaming(update).name}${update.localChanges === true ? "…" : ""}`,
    busy: updater.outcome(update)?.kind === "updating",
    disabled: busy,
    run: () => { void updater.update(update); },
  }));
  const all = updateAllAction(pending, updater);
  if (all === undefined) return each;
  return pending.length > UPDATE_ALL_FIRST_ABOVE ? [all, ...each] : [...each, all];
}

type ServerProcess = PiPackageUpdateFact["serverPluginProcesses"][number];

const PROCESS_WORDS: Readonly<Record<ServerProcess, string>> = { web: "the web server", sessiond: "the session daemon" };

const RELOAD_NOTE = "Running sessions keep the old version until you type /reload in them; new sessions use the new one.";
const PROVIDER_NOTE = "If an updated package adds a model provider, restart the session daemon.";
const USER_SCOPE_NOTE = "Packages a project declares in .pi/settings.json are not checked here.";

/** What an update leaves to do: always a /reload in running sessions; a restart of each process that loads a server plugin it brings; a provider cannot be detected, so it is said. */
export function packageRestartNotes(packages: readonly PiPackageUpdateFact[], updater: PiPackageUpdater | undefined): string[] {
  const updated = packages.filter((update) => updater?.outcome(update)?.kind === "updated");
  if (updated.length === 0) return [];
  const serverPlugins = updated
    .filter((update) => update.serverPluginProcesses.length > 0)
    .map((update) => `${packageNaming(update).name} brings a PI WEB server plugin: restart ${update.serverPluginProcesses.map((name) => PROCESS_WORDS[name]).join(" and ")}, then reload the tab.`);
  return [RELOAD_NOTE, ...serverPlugins, PROVIDER_NOTE];
}

/** States with nothing to do or to tell: drawn in the row that opens, not one row each. */
const SETTLED: ReadonlySet<RowState> = new Set(["current", "pinned", "local"]);

const SHOWN_NAMES = 3;

function namesOf(packages: readonly PiPackageUpdateFact[]): string {
  const names = packages.map((update) => packageNaming(update).name);
  const shown = names.slice(0, SHOWN_NAMES).join(", ");
  return names.length > SHOWN_NAMES ? `${shown} and ${String(names.length - SHOWN_NAMES)} more` : shown;
}

/** The settled extensions as the lines of the row that opens. */
function settledLine(update: PiPackageUpdateFact): InfoLine {
  const naming = packageNaming(update);
  const body = ROW_BODY[rowState(update, undefined)](update, naming.origin, undefined);
  return { id: `package:${update.source}`, title: naming.name, ...(body.value === undefined ? {} : { value: body.value }), ...(body.detail === undefined ? {} : { detail: body.detail }) };
}

/** "12 more · up to date", or "14 extensions · up to date" when nothing above it: the rest in one row that opens. */
function settledRow(settled: readonly PiPackageUpdateFact[], others: number, actions: PiPackageGroupActions, drawLines: (lines: readonly InfoLine[]) => unknown): PluginListRow[] {
  if (settled.length === 0) return [];
  const count = String(settled.length);
  return [{
    id: "settled",
    title: others > 0 ? `${count} more` : `${count} ${settled.length === 1 ? "extension" : "extensions"}`,
    value: settled.every((update) => update.state === "current") ? "up to date" : "nothing to update",
    detail: namesOf(settled),
    expansion: { expanded: actions.rest.open, onToggle: actions.rest.toggle, body: () => drawLines(settled.map(settledLine)) },
  }];
}

function groupHeading(piPackages: PiPackages, checked: string | undefined): string {
  if (piPackages?.checking === true) return "Extensions · checking…";
  return checked === undefined ? "Extensions" : `Extensions · checked ${checked}`;
}

/** What the page puts in the group besides the packages: the "New versions" row and the check key. */
export interface ExtensionsGroupParts {
  readonly mode: PluginListRow | undefined;
  readonly check: PluginListAction | undefined;
  readonly drawLines: (lines: readonly InfoLine[]) => unknown;
}

export function piPackagesGroup(status: PiWebStatusResponse, actions: PiPackageGroupActions, checked: string | undefined, parts: ExtensionsGroupParts): { readonly group: PluginListGroup; readonly notes: readonly string[] } {
  const piPackages = status.piPackages;
  const state = groupState(piPackages);
  const mode = parts.mode === undefined ? [] : [parts.mode];
  const check = parts.check === undefined ? [] : [parts.check];
  /** What the background update said stands whatever the listing does: a failure the badge counts is always on the page. */
  const said = status.messages.filter((message) => message.id === "pi-packages-update-failed" || message.id === "pi-packages-update")
    .map((message): PluginListRow => ({ id: `message:${message.id}`, title: message.id === "pi-packages-update-failed" ? "A background update failed" : "Updated in the background", ...(message.id === "pi-packages-update-failed" ? { status: { label: "failed", tone: "problem" as const } } : {}), ...(message.body === "" ? {} : { detail: message.body }) }));
  if (state === "unreported") return { group: { id: "pi-packages", heading: "Extensions", rows: [...said, GROUP_ROW.unreported(piPackages), ...mode], actions: check }, notes: [] };
  const heading = groupHeading(piPackages, checked);
  if (state !== "listed") {
    return {
      group: { id: "pi-packages", heading, rows: [...said, GROUP_ROW[state](piPackages), ...mode], actions: check },
      notes: state === "none-installed" ? [USER_SCOPE_NOTE] : [],
    };
  }
  const packages = piPackages?.packages ?? [];
  const pending = pendingPackageUpdates(packages, actions.updater);
  const settled = packages.filter((update) => SETTLED.has(rowState(update, actions.updater?.outcome(update))));
  const shown = packages.filter((update) => !settled.includes(update));
  const unreadable = (piPackages?.unreadable ?? []).map(unreadableRow);
  const rows = [...said, ...shown.map((update) => piPackageRow(update, actions)), ...unreadable, ...settledRow(settled, shown.length + unreadable.length, actions, parts.drawLines), ...mode];
  const notes = [...packageRestartNotes(packages, actions.updater), USER_SCOPE_NOTE];
  const keys = actions.rowControls ? [updateAllAction(pending, actions.updater)].filter((action) => action !== undefined) : fallbackUpdateActions(pending, actions.updater);
  return { group: { id: "pi-packages", heading, rows, actions: [...keys, ...check] }, notes };
}
