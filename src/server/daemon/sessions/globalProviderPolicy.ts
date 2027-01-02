import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  createAgentSessionServices,
  type AgentSessionRuntimeDiagnostic,
  type AgentSessionServices,
  type ModelRuntime,
} from "@earendil-works/pi-coding-agent";
import type { RevisionDirectories } from "../../shared/plugins/revisionDirectories.js";
import { extensionsNotLoaded } from "./resourceVersions.js";

/** Structured logging boundary supplied by the session daemon. */
export interface GlobalProviderBootstrapLogger {
  error(details: Record<string, unknown>, message: string): void;
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
}

type ProviderMutationOperation = "registerNativeProvider" | "registerProvider" | "unregisterProvider";
type ProviderMutationMethods = Pick<ModelRuntime, ProviderMutationOperation>;
/** Pi's `ProviderConfigInput`, read from the runtime contract instead of a deep package import. */
type RegisteredProviderConfig = NonNullable<ReturnType<ModelRuntime["getRegisteredProviderConfig"]>>;

const LOG_CONTEXT = "global-provider-bootstrap";
const MODELS_FIELD = "models";

/**
 * Snapshot the merged config Pi holds for every config-registered provider.
 * Pi merges defined values over the previous registration, so the runtime's
 * own record — not the extension's last argument — is the accurate baseline.
 * Native providers have no comparable config and are deliberately absent.
 */
function captureProviderConfigBaseline(runtime: ModelRuntime): Map<string, RegisteredProviderConfig> {
  const baseline = new Map<string, RegisteredProviderConfig>();
  for (const providerId of runtime.getRegisteredProviderIds()) {
    const config = runtime.getRegisteredProviderConfig(providerId);
    if (config) baseline.set(providerId, config);
  }
  return baseline;
}

/**
 * True when `incoming` would change the model catalog of `baseline` and nothing
 * else.
 *
 * Extensions that refresh their catalog re-send a complete provider config, so
 * the test is "equal to the baseline except for models", not "contains only
 * models". Omitted fields are not changes: Pi's merge keeps the previous value,
 * which also makes an unchanged catalog a plain replay rather than an update.
 * Function-valued fields (`streamSimple`, `refreshModels`, `oauth` methods)
 * compare by reference under deep strict equality, so a freshly created closure
 * reads as a mismatch. That conservative direction is intentional: an unclear
 * comparison must fall back to the frozen no-op.
 */
function isModelsOnlyProviderUpdate(baseline: RegisteredProviderConfig, incoming: RegisteredProviderConfig): boolean {
  const baselineFields = new Map(Object.entries(baseline));
  const otherFieldsMatch = Object.entries(incoming).every(([field, value]) => {
    if (field === MODELS_FIELD || value === undefined) return true;
    return isDeepStrictEqual(value, baselineFields.get(field));
  });
  if (!otherFieldsMatch) return false;
  return incoming.models !== undefined && !isDeepStrictEqual(incoming.models, baseline.models);
}

async function loadGlobalExtensionServices(runtime: ModelRuntime, agentDir: string, extensionPaths: readonly string[]): Promise<AgentSessionServices> {
  const scratchCwd = await mkdtemp(join(tmpdir(), "pi-web-global-ext-"));
  try {
    return await createAgentSessionServices({
      cwd: scratchCwd,
      agentDir,
      modelRuntime: runtime,
      ...(extensionPaths.length === 0 ? {} : { resourceLoaderOptions: { additionalExtensionPaths: [...extensionPaths] } }),
    });
  } finally {
    await rm(scratchCwd, { recursive: true, force: true });
  }
}

function logBootstrapDiagnostic(
  logger: GlobalProviderBootstrapLogger,
  diagnostic: AgentSessionRuntimeDiagnostic,
): void {
  const details = {
    context: LOG_CONTEXT,
    diagnosticType: diagnostic.type,
    diagnostic: diagnostic.message,
  };
  if (diagnostic.type === "error") {
    logger.error(details, "global extension provider bootstrap diagnostic");
  } else if (diagnostic.type === "warning") {
    logger.warn(details, "global extension provider bootstrap diagnostic");
  } else {
    logger.info(details, "global extension provider bootstrap diagnostic");
  }
}

function freezeProviderMutations(
  runtime: ModelRuntime,
  logger: GlobalProviderBootstrapLogger,
  configBaseline: Map<string, RegisteredProviderConfig>,
): void {
  /**
   * Every id the runtime answers for stays frozen, unless it was first added here: the ids at the
   * freeze, and any the runtime gains on its own afterward (a provider written into `models.json`
   * while the daemon runs). An id outside that is in no workspace's catalog, so a provider
   * registered under it adds to what every workspace has and changes nothing a workspace had
   * (#179). Replacing a built-in is not such an addition.
   *
   * `lateIds` never shrinks: an id first added here stays its extensions' to register and
   * unregister for the daemon's life. Otherwise an account removed and added again would read as
   * frozen whenever something else still answered for its id, such as virtual models under it.
   */
  const idsAtTheFreeze: ReadonlySet<string> = new Set([
    ...runtime.getProviders().map((provider) => provider.id),
    ...runtime.getRegisteredProviderIds(),
    ...configBaseline.keys(),
  ]);
  const lateIds = new Set<string>();
  const isFrozen = (providerId: string): boolean => {
    if (lateIds.has(providerId)) return false;
    return idsAtTheFreeze.has(providerId) || runtime.getProviders().some((provider) => provider.id === providerId);
  };
  const originalMethods: ProviderMutationMethods = {
    registerNativeProvider: runtime.registerNativeProvider.bind(runtime),
    registerProvider: runtime.registerProvider.bind(runtime),
    unregisterProvider: runtime.unregisterProvider.bind(runtime),
  };
  const loggedOnce = new Set<string>();
  // Logging must never turn a provider mutation into an extension failure.
  const logQuietly = (details: Record<string, unknown>, message: string): void => {
    try {
      logger.info(details, message);
    } catch {
      // Intentionally ignored; the mutation decision already stands.
    }
  };
  /** One line per decision, operation and provider for the daemon's life: an extension that repeats itself cannot flood the log. */
  const logOnce = (operation: ProviderMutationOperation, providerId: string, message: string): void => {
    const key = JSON.stringify([message, operation, providerId]);
    if (loggedOnce.has(key)) return;
    loggedOnce.add(key);
    logQuietly({ context: LOG_CONTEXT, operation, providerId }, message);
  };
  const logIgnoredMutation = (operation: ProviderMutationOperation, providerId: string): void => {
    logOnce(operation, providerId, "ignored provider mutation after global bootstrap");
  };
  const frozenMethods: ProviderMutationMethods = {
    registerProvider(providerId, config) {
      const baseline = configBaseline.get(providerId);
      if (!baseline || !isModelsOnlyProviderUpdate(baseline, config)) {
        logIgnoredMutation("registerProvider", providerId);
        return;
      }
      // Pi validates the registration and ends in a fire-and-forget local
      // refresh, so this stays synchronous and never reaches the network.
      originalMethods.registerProvider(providerId, config);
      const accepted = runtime.getRegisteredProviderConfig(providerId);
      // Re-read the merged record so the next comparison uses what Pi stored.
      if (accepted) configBaseline.set(providerId, accepted);
      logQuietly(
        {
          context: LOG_CONTEXT,
          operation: "registerProvider",
          providerId,
          modelCount: accepted?.models?.length ?? 0,
        },
        "applied models-only provider update after global bootstrap",
      );
    },
    registerNativeProvider(provider) {
      if (isFrozen(provider.id)) {
        logIgnoredMutation("registerNativeProvider", provider.id);
        return;
      }
      /**
       * An added provider is an extension's to replace: an account's provider is registered again
       * whenever its credentials or models change. Tracked and logged before pi takes it, because
       * pi can throw after it has stored a provider, and what is stored must stay replaceable and
       * removable.
       */
      lateIds.add(provider.id);
      logOnce("registerNativeProvider", provider.id, "registered a provider first seen after global bootstrap");
      originalMethods.registerNativeProvider(provider);
    },
    unregisterProvider(providerId) {
      if (!lateIds.has(providerId)) {
        logIgnoredMutation("unregisterProvider", providerId);
        return;
      }
      originalMethods.unregisterProvider(providerId);
      logOnce("unregisterProvider", providerId, "unregistered a provider added after global bootstrap");
    },
  };

  try {
    Object.assign(runtime, frozenMethods);
  } catch (error: unknown) {
    Object.assign(runtime, originalMethods);
    throw error;
  }
}

/**
 * Load global extensions once against the shared model runtime, then make its
 * extension-provider baseline immutable for the rest of the daemon lifetime.
 * All sessions share this runtime, so accepting project-dependent mutations
 * would leak provider configuration across workspaces. This is an accidental
 * contamination guard, not a sandbox for otherwise trusted extensions.
 *
 * The temporary cwd is guaranteed to be empty, so Pi discovers agent-dir
 * extensions without loading project resources. Documented initialization-time
 * config and native registrations therefore reach the runtime through Pi's
 * public service factory. Pi exposes no provider-freeze hook, so the daemon
 * deliberately shadows the three public instance mutation methods afterward;
 * every registration replay or later call is then a logged no-op.
 *
 * Two things still change afterward. A known config provider may refresh its
 * own model catalog: a `registerProvider` call whose config matches the
 * recorded baseline in every field except `models` is applied, because a
 * catalog is a property of the provider rather than of the project. And a
 * native provider registered under an id the runtime does not answer for is
 * added, since an account added while the daemon runs must not wait for a
 * restart (#179); that provider may be registered again and unregistered, by
 * any extension. It is visible to every session of the machine, whichever
 * extension registered it, because the runtime is shared. For every other id
 * the runtime answers for, built-ins included, native registration and
 * unregistration stay frozen, as does a config registration for an id with no
 * baseline.
 *
 * `extensionPaths` are the host's extra extension files (a test stack's fixtures,
 * `HostContributions.extensionPaths`): sessions load them too, so the providers
 * they register must be in the baseline before it freezes.
 *
 * Prepare session copies only after Pi discovers, deduplicates and initializes its extensions in place.
 * An independent retry of just one failed import could reverse the order of provider registrations.
 */
export async function bootstrapAndFreezeGlobalExtensionProviders(
  runtime: ModelRuntime,
  agentDir: string,
  logger: GlobalProviderBootstrapLogger,
  extensionPaths: readonly string[] = [],
  revisions?: RevisionDirectories,
): Promise<void> {
  const services = await loadGlobalExtensionServices(runtime, agentDir, extensionPaths);
  const providerIds = Object.freeze([...runtime.getRegisteredProviderIds()].sort());

  freezeProviderMutations(runtime, logger, captureProviderConfigBaseline(runtime));

  for (const diagnostic of services.diagnostics) logBootstrapDiagnostic(logger, diagnostic);
  const listed = services.resourceLoader.getExtensions();
  const missing = extensionsNotLoaded(listed);
  for (const item of listed.errors) {
    const details = { context: LOG_CONTEXT, path: item.path, error: item.error };
    if (missing.includes(item)) logger.error(details, "global extension failed during provider bootstrap");
    else logger.warn(details, "global extension conflict during provider bootstrap");
  }
  if (revisions) {
    const roots = new Set(listed.extensions.flatMap(({ sourceInfo }) =>
      sourceInfo.origin === "package" && sourceInfo.scope === "user" && sourceInfo.baseDir !== undefined ? [sourceInfo.baseDir] : []));
    for (const root of roots) {
      try {
        (await revisions.acquire(root)).release();
      } catch (error) {
        logger.warn({ context: LOG_CONTEXT, root, err: error }, "could not prepare a package for sessions");
      }
    }
  }
  logger.info(
    { context: LOG_CONTEXT, providerIds },
    "global extension provider baseline bootstrapped and frozen",
  );
}
