import { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { PiAgentSession } from "./piSessionService.js";
import { applyEnabledModelToggle, catalogWithEnabledFirst, liveScopedModelIds, modelScopeId, persistedEnabledModelPatterns, refreshScopedModelsFromSettings, resolveEnabledModelIds } from "./sessionModelScope.js";

type Model = NonNullable<PiAgentSession["model"]>;
type Guard = () => void;
type ScopeSource = Pick<PiAgentSession["settingsManager"], "getEnabledModels" | "getGlobalSettings">;
const MAX_SCOPE_ATTEMPTS = 8;
type Edit = { choice: number } & (
  | { kind: "toggle"; id: string; enabled: boolean }
  | { kind: "remember"; model: Model }
);

function checkedPatterns(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item: unknown) => typeof item === "string")) throw new Error("Invalid enabledModels: expected a list of model patterns.");
  return value.slice();
}

async function confirmWrite(settings: PiAgentSession["settingsManager"]): Promise<void> {
  try {
    await settings.flush();
    const [failure] = settings.drainErrors();
    if (failure !== undefined) throw failure.error;
  } catch (error: unknown) {
    await settings.reload().catch(() => undefined);
    throw error;
  }
}

/** Only the read/merge/flush of shared preferences is exclusive. Auth and model_select can wait on a user. */
export class ModelPreferences {
  private writes: Promise<unknown> = Promise.resolve();
  private issued = 0;
  private remembered = 0;
  private readonly membership = new Map<string, number>();

  constructor(private readonly agentDir: string) {}

  /** Picker and spawn reads must not reload unrelated settings or install a stale scope over a switch. */
  private snapshot(session: PiAgentSession): ScopeSource {
    const trusted = session.settingsManager.isProjectTrusted?.();
    if (trusted === undefined) return session.settingsManager;
    const settings = SettingsManager.create(session.sessionManager.getCwd(), this.agentDir, { projectTrusted: trusted });
    const [failure] = settings.drainErrors();
    if (failure !== undefined) throw failure.error;
    return settings;
  }

  async catalog(session: PiAgentSession) {
    await session.modelRuntime.refresh({ allowNetwork: false });
    const patterns = checkedPatterns(this.snapshot(session).getEnabledModels());
    const ids = await resolveEnabledModelIds({ modelRuntime: session.modelRuntime, settingsManager: { getEnabledModels: () => patterns }, scopedModels: [] });
    return catalogWithEnabledFirst(session.modelRuntime.getAvailableSnapshot(), ids);
  }

  async candidates(session: PiAgentSession): Promise<readonly Model[]> {
    const enabled = (await this.catalog(session)).filter((entry) => entry.enabled);
    return enabled.length === 0 ? session.modelRuntime.getAvailableSnapshot() : enabled.map((entry) => entry.model);
  }

  async refreshCycle(session: PiAgentSession, check: Guard): Promise<void> {
    const patterns = checkedPatterns(session.settingsManager.getEnabledModels());
    await refreshScopedModelsFromSettings({
      settingsManager: { getEnabledModels: () => patterns },
      modelRuntime: session.modelRuntime,
      scopedModels: session.scopedModels,
      setScopedModels: (models) => { check(); session.setScopedModels(models); },
    });
  }

  serialize<T>(change: () => Promise<T>): Promise<T> {
    const save = this.writes.then(change);
    this.writes = save.catch(() => undefined);
    return save;
  }

  /** A later completed choice wins even when a previous switch is still in an extension dialog. */
  nextChoice(): number {
    return ++this.issued;
  }

  prepare(session: PiAgentSession, check: Guard): Promise<void> {
    return this.serialize(async () => {
      check();
      session.settingsManager.drainErrors();
      await session.settingsManager.reload();
      session.settingsManager.drainErrors();
      check();
    });
  }

  /** Pattern resolution may authenticate providers. Only commit if it still describes the file we reloaded. */
  async update(session: PiAgentSession, check: Guard, edit: Edit): Promise<void> {
    const { settingsManager, modelRuntime } = session;
    const read = (source: ScopeSource): string[] | undefined => checkedPatterns(edit.kind === "remember"
      ? source.getGlobalSettings().enabledModels : source.getEnabledModels());
    for (let attempt = 0; attempt < MAX_SCOPE_ATTEMPTS; attempt += 1) {
      check();
      const patterns = read(this.snapshot(session));
      const ids = await resolveEnabledModelIds({ settingsManager: { getEnabledModels: () => patterns }, modelRuntime, scopedModels: [] });
      const saved = await this.serialize(async () => {
        check();
        settingsManager.drainErrors();
        await settingsManager.reload();
        check();
        const [failure] = settingsManager.drainErrors();
        if (failure !== undefined) throw failure.error;
        if (JSON.stringify(read(settingsManager)) !== JSON.stringify(patterns)) return false;
        await this.apply(session, check, edit, patterns, ids);
        return true;
      });
      if (saved) return;
    }
    throw new Error("The enabled model list kept changing. Please retry the selection.");
  }

  /** The default and the checkbox are independent writes. Only successful writes supersede older choices. */
  private async apply(session: PiAgentSession, check: Guard, edit: Edit, patterns: string[] | undefined, current: readonly string[] | null): Promise<void> {
    const id = edit.kind === "remember" ? modelScopeId(edit.model) : edit.id;
    if (edit.choice > (this.membership.get(id) ?? 0)) {
      await this.updateMembership(session, check, edit, id, patterns, current);
    }
    if (edit.kind === "remember" && edit.choice > this.remembered) {
      check();
      session.settingsManager.setDefaultModelAndProvider(edit.model.provider, edit.model.id);
      await confirmWrite(session.settingsManager);
      this.remembered = edit.choice;
    }
  }

  private async updateMembership(session: PiAgentSession, check: Guard, edit: Edit, id: string, patterns: string[] | undefined, current: readonly string[] | null): Promise<void> {
    const { settingsManager, modelRuntime } = session;
    const available = modelRuntime.getAvailableSnapshot();
    const availableIds = available.map(modelScopeId);
    if (edit.kind === "toggle" && !availableIds.includes(id)) throw new Error(`Model not found: ${id}`);
    const next = applyEnabledModelToggle(current, availableIds, id, edit.kind === "remember" || edit.enabled);
    if (next === current) {
      this.membership.set(id, edit.choice);
      return;
    }
    const persisted = edit.kind === "remember" ? [...(patterns ?? []), id] : persistedEnabledModelPatterns(next, availableIds);
    settingsManager.setEnabledModels(persisted);
    await confirmWrite(settingsManager);
    this.membership.set(id, edit.choice);
    check();
    if (JSON.stringify(settingsManager.getEnabledModels()) !== JSON.stringify(persisted)) return;
    const scope = liveScopedModelIds(next, availableIds);
    const catalog = new Map(available.map((model) => [modelScopeId(model), model]));
    session.setScopedModels((scope ?? []).flatMap((key) => {
      const model = catalog.get(key);
      return model === undefined ? [] : [{ model }];
    }));
  }
}
