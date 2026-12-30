import { join, resolve } from "node:path";
import { DefaultPackageManager } from "@earendil-works/pi-coding-agent";
import type { PiPackageInfo, PiPackageMutationAction, PiPackageMutationResponse, PiPackageScope, PiPackagesResponse } from "../../shared/apiTypes.js";
import { requireActiveAgentProfile, type ActiveAgentProfileProvider } from "./activeAgentProfileProvider.js";
import { packageSettings } from "./packageSettings.js";
import { packageIdentity, piPackageSourceFacts } from "../shared/piPackageSource.js";

/**
 * A source at one exact version: an npm package at a version, or a git checkout at a full commit,
 * which pi fetches into the same checkout (its install path does not depend on the ref).
 */
export function sourceAt(source: string, version: string): string | undefined {
  if (/^[0-9a-f]{40}$/u.test(version) && piPackageSourceFacts(source).kind === "git" && !piPackageSourceFacts(source).pinned) return `${source.trim()}@${version}`;
  return npmSourceAt(source, version);
}

/** `npm:name` (with or without a version or range) at one exact version, as pi installs it; undefined for any other kind of source. */
export function npmSourceAt(source: string, version: string): string | undefined {
  if (!source.startsWith("npm:")) return undefined;
  const spec = source.slice("npm:".length);
  const versionAt = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
  return `npm:${versionAt === -1 ? spec : spec.slice(0, versionAt)}@${version}`;
}

export interface PiPackageManagerPort {
  listConfiguredPackages(): PiPackageInfo[];
  /** Installs without adding the source to the settings: pi's own way to put one version in place. */
  install(source: string): Promise<void>;
  installAndPersist(source: string, options?: { local?: boolean }): Promise<void>;
  removeAndPersist(source: string, options?: { local?: boolean }): Promise<boolean>;
  update(source?: string): Promise<void>;
  flush?(): Promise<void>;
}

export interface PiPackageService {
  list(): Promise<PiPackagesResponse>;
  install(source: string): Promise<PiPackageMutationResponse>;
  remove(source: string, scope?: PiPackageScope): Promise<PiPackageMutationResponse>;
  update(source?: string): Promise<PiPackageMutationResponse>;
  /** Installs one exact version of a configured npm source and leaves the settings as they are. */
  installAt(source: string, version: string): Promise<PiPackageMutationResponse>;
}

export type PiPackageServiceForAgentDir = (agentDir: string) => PiPackageService;

export class ActiveProfilePiPackageService implements PiPackageService {
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly activeAgentProfile: ActiveAgentProfileProvider,
    private readonly serviceForAgentDir: PiPackageServiceForAgentDir,
  ) {}

  async list(): Promise<PiPackagesResponse> {
    return await this.withActiveService((service) => service.list());
  }

  install(source: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation((service) => service.install(source));
  }

  remove(source: string, scope?: PiPackageScope): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation((service) => service.remove(source, scope));
  }

  update(source?: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation((service) => service.update(source));
  }

  installAt(source: string, version: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation((service) => service.installAt(source, version));
  }

  private enqueueMutation(operation: (service: PiPackageService) => Promise<PiPackageMutationResponse>): Promise<PiPackageMutationResponse> {
    const queuedMutation = this.mutationQueue.then(() => this.withActiveService(operation));
    this.mutationQueue = queuedMutation.then(
      () => undefined,
      () => undefined,
    );
    return queuedMutation;
  }

  private async withActiveService<T>(operation: (service: PiPackageService) => Promise<T>): Promise<T> {
    const profile = await requireActiveAgentProfile(this.activeAgentProfile);
    return await operation(this.serviceForAgentDir(profile.dir));
  }
}

export class DefaultPiPackageService implements PiPackageService {
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly manager: PiPackageManagerPort) {}

  list(): Promise<PiPackagesResponse> {
    return Promise.resolve({ packages: this.listPackages() });
  }

  install(source: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation(async () => {
      await this.manager.installAndPersist(source);
      await this.flushSettings();
      return this.mutationResponse("install", { source });
    });
  }

  remove(source: string, scope: PiPackageScope = "user"): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation(async () => {
      const removed = scope === "project"
        ? await this.manager.removeAndPersist(source, { local: true })
        : await this.manager.removeAndPersist(source);
      await this.flushSettings();
      return this.mutationResponse("remove", { source, scope, removed });
    });
  }

  update(source?: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation(async () => {
      if (source === undefined) {
        await this.manager.update();
        await this.flushSettings();
        return this.mutationResponse("update", {});
      }

      await this.manager.update(source);
      await this.flushSettings();
      return this.mutationResponse("update", { source });
    });
  }

  installAt(source: string, version: string): Promise<PiPackageMutationResponse> {
    return this.enqueueMutation(async () => {
      const exact = sourceAt(source, version);
      if (exact === undefined) throw new Error(`Only an npm package or a git checkout can be put at one version: ${source}`);
      await this.manager.install(exact);
      return this.mutationResponse("install", { source: exact });
    });
  }

  private enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
    const queuedMutation = this.mutationQueue.then(operation);
    this.mutationQueue = queuedMutation.then(
      () => undefined,
      () => undefined,
    );
    return queuedMutation;
  }

  private mutationResponse(action: PiPackageMutationAction, metadata: Omit<PiPackageMutationResponse, "action" | "packages">): PiPackageMutationResponse {
    return { action, ...metadata, packages: this.listPackages() };
  }

  private async flushSettings(): Promise<void> {
    await this.manager.flush?.();
  }

  private listPackages(): PiPackageInfo[] {
    return this.manager.listConfiguredPackages().map((configuredPackage) => ({
      source: configuredPackage.source,
      scope: configuredPackage.scope,
      filtered: configuredPackage.filtered,
      ...(configuredPackage.installedPath === undefined ? {} : { installedPath: configuredPackage.installedPath }),
    }));
  }
}

export function createActiveProfilePiPackageService(activeAgentProfile: ActiveAgentProfileProvider, cwd = process.cwd()): PiPackageService {
  return new ActiveProfilePiPackageService(activeAgentProfile, (agentDir) => createDefaultPiPackageService(cwd, agentDir));
}

export function createDefaultPiPackageService(cwd: string, agentDir: string, scope: PiPackageScope = "user"): PiPackageService {
  const local = scope === "project";
  const settingsManager = packageSettings(cwd, agentDir, local);
  const users = settingsManager.getGlobalSettings.bind(settingsManager);
  const projectDir = join(cwd, ".pi");
  const delta = (source: string): boolean => {
    if (!local) return false;
    const key = packageIdentity(source, projectDir);
    return settingsManager.getProjectSettings().packages?.some((pkg) => typeof pkg === "object" && pkg.autoload === false && packageIdentity(pkg.source, projectDir) === key) === true
      && users().packages?.some((pkg) => packageIdentity(typeof pkg === "string" ? pkg : pkg.source, agentDir) === key) === true;
  };
  if (local) settingsManager.getGlobalSettings = () => ({ ...users(), packages: [] });
  const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager });
  return new DefaultPiPackageService({
    listConfiguredPackages: () => manager.listConfiguredPackages(),
    install: (source) => manager.install(source, { local }),
    installAndPersist: (source) => {
      if (delta(source)) throw new Error("This workspace filters a user package. Change the user installation instead.");
      return manager.installAndPersist(source, { local });
    },
    removeAndPersist: (source, options) => {
      if ((options?.local === true) !== local) throw new Error("Open the workspace that owns this package before removing it.");
      if (delta(source)) return Promise.resolve(manager.removeSourceFromSettings(source, { local }));
      const selected = piPackageSourceFacts(source).kind === "local"
        ? manager.getInstalledPath(source, scope) ?? resolve(local ? join(cwd, ".pi") : agentDir, source)
        : source;
      return manager.removeAndPersist(selected, { local });
    },
    update: (source) => {
      if (local && (source === undefined || delta(source))) throw new Error("Choose an independently installed workspace package.");
      return manager.update(source);
    },
    flush: async () => {
      await settingsManager.flush();
      const [failure] = settingsManager.drainErrors();
      if (failure) throw failure.error;
    },
  });
}
