import type { PiWebDockerMode, PiWebInstallationInfo, PiWebStatusMessage, PiWebStatusResponse, PiWebUpdateModes, PluginRuntimeState } from "@gang-of-beads/pi-web/plugin-api";

export interface UpdatesRuntimeHint {
  dockerMode?: PiWebDockerMode;
}

export function messagesFor(state: PluginRuntimeState | undefined): PiWebStatusMessage[] {
  return state?.piWebStatus?.messages ?? [];
}

export function statusFor(state: PluginRuntimeState | undefined): PiWebStatusResponse | undefined {
  return state?.piWebStatus;
}

export function messageCount(state: PluginRuntimeState | undefined): number {
  return messagesFor(state).length;
}

const ASK_FIRST: PiWebUpdateModes = { piWeb: "ask", extensions: "ask" };

/**
 * The number on Updates in Go to: what should remind the reader (owner, 2026-12-01). A failure, a
 * daemon that does not answer and a restart that is due always count; a new version counts only
 * where its subject's mode asks, so Quiet keeps it away and Auto leaves out what it installs by
 * itself. A PI WEB older than the update state still counts its messages.
 */
export function badgeCount(state: PluginRuntimeState | undefined): number {
  const status = statusFor(state);
  if (status === undefined) return 0;
  const update = status.update;
  if (update === undefined) return status.messages.length;
  const modes = status.updateModes ?? ASK_FIRST;
  const said = new Set(status.messages.map((message) => message.id));
  const failures = [update.kind === "failed", said.has("pi-packages-update-failed"), said.has("sessiond-unavailable")].filter(Boolean).length;
  /** Auto cannot finish on a daemon that does not say what runs (one from before the report): its restart is the reader's, once. */
  const autoNeedsReader = modes.piWeb === "auto" && (status.commands.autoUpdate ?? "") !== "" && (status.commands.restartSessiond ?? "") !== "" && status.components.web.platform !== "win32" && (status.runningSessions === undefined || status.openTerminals === undefined);
  const restartDue = update.kind === "restart-web" || (update.kind === "restart-daemon" && (update.required || update.overdue === true || autoNeedsReader)) || (status.waitingForDaemonRestart?.length ?? 0) > 0;
  const piWebNew = modes.piWeb !== "quiet" && (update.kind === "available" || update.kind === "manual");
  const extensionsNew = modes.extensions !== "quiet" && (status.piPackages?.packages ?? []).some((entry) => entry.state === "newer" && entry.background !== true);
  return failures + [restartDue, piWebNew, extensionsNew].filter(Boolean).length;
}

export function isSelfManagedInstallation(installation: PiWebInstallationInfo | undefined): boolean {
  return installation === undefined || installation.kind === "local" || installation.kind === "docker" || installation.kind === "unknown";
}

export function shouldShowUpdatesPanel(state: PluginRuntimeState | undefined, hint: UpdatesRuntimeHint = {}): boolean {
  const status = statusFor(state);
  if (hint.dockerMode !== undefined) return true;
  if (messageCount(state) > 0) return true;
  if (status === undefined) return false;
  if ((status.piPackages?.packages.length ?? 0) > 0) return true;
  return isSelfManagedInstallation(status.components.web.installation)
    || isSelfManagedInstallation(status.components.sessiond.installation);
}

export function fallbackDockerStatus(hint: UpdatesRuntimeHint, generatedAt = "federated status unavailable"): PiWebStatusResponse | undefined {
  if (hint.dockerMode === undefined) return undefined;
  const commandPrefix = hint.dockerMode === "dev" ? "pi-web-docker --dev" : "pi-web-docker";
  const installation: PiWebInstallationInfo = { kind: "docker", dockerMode: hint.dockerMode };
  return {
    packageName: "@gang-of-beads/pi-web",
    generatedAt,
    components: {
      web: { component: "web", label: "Web/UI", stale: false, available: true, installation },
      sessiond: { component: "sessiond", label: "Session daemon", stale: false, available: true, installation },
    },
    release: { packageName: "@gang-of-beads/pi-web", updateAvailable: false, skipped: true },
    commands: {
      update: `${commandPrefix} update`,
      restart: `${commandPrefix} restart`,
      restartWeb: `${commandPrefix} restart-web`,
      restartSessiond: `${commandPrefix} restart-sessiond`,
      status: `${commandPrefix} status`,
    },
    messages: [{
      id: "docker-status-compatibility",
      severity: "info",
      title: "Docker update commands available",
      body: "This Updates plugin was loaded from a Docker PI WEB runtime, but the gateway has not provided Docker-aware status details yet. The Docker maintenance commands below are still available.",
    }],
  };
}

export function formatVersion(version: string | undefined): string {
  return version === undefined || version === "" ? "unknown" : version;
}

export function installationLabel(installation: PiWebInstallationInfo | undefined): string {
  if (installation === undefined) return "installation unknown";
  if (installation.manager !== undefined) return installation.manager;
  if (installation.kind === "pi-package") {
    const scope = installation.scope === undefined ? "" : ` · ${installation.scope}`;
    const source = installation.source ?? "Pi package";
    return `${source}${scope}`;
  }
  if (installation.kind === "npm-global") return "global npm package";
  if (installation.kind === "local") return "local checkout";
  if (installation.kind === "docker") return installation.dockerMode === "dev" ? "Docker development runtime" : "Docker runtime";
  return "installation unknown";
}
