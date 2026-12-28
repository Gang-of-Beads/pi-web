import { PersistentValueMap, parseStoredString, type KeyValueStorage } from "../controllers/sessionStorageMemory";

/**
 * Which plugin draws a place only one may draw (docs/design/frontend-plugin-host.md, "Conflicting
 * contributions"): a message tag, a tool's rows, a fenced code language, or a page address two
 * pages answer to.
 *
 * Plugins are installed, so both stay loaded; the place is what gets decided, per machine, in this
 * browser. The reader's choice wins and is kept while its plugin is away. With no choice, a place
 * one plugin claims is that plugin's, and a place several claim shows the host's own content until
 * the reader chooses: load order never decides, and a chosen plugin that went away is never
 * replaced by another one.
 *
 * A provider is named by its package's plugin id and its own contribution id, which a machine's
 * copy and the gateway's copy of one package share: the choice is for the plugin, whichever copy
 * serves the machine today.
 */
export type ProviderPosition = "Message" | "Tool" | "Code" | "Workspace route" | "Global route" | "Page route";

/** The stored choice for "the host's own content, whoever claims this". Never a provider's id: those are `plugin:local`. */
export const BASIC_DISPLAY = "basic";

const STORAGE_KEY = "pi-web:default-frontend:providers:v1";

export type ProviderVerdict =
  | { readonly kind: "provider"; readonly id: string; readonly why: "chosen" | "only" }
  | { readonly kind: "fallback"; readonly why: "basic" | "undecided" | "away" };

/** `preferred` is "" for no choice, `BASIC_DISPLAY`, or a provider's id; `ids` are the providers loaded for the place now. */
export function providerVerdict(preferred: string, ids: readonly string[]): ProviderVerdict {
  if (preferred === BASIC_DISPLAY) return { kind: "fallback", why: "basic" };
  if (preferred !== "") return ids.includes(preferred) ? { kind: "provider", id: preferred, why: "chosen" } : { kind: "fallback", why: "away" };
  const [only, ...others] = ids;
  return only !== undefined && others.length === 0 ? { kind: "provider", id: only, why: "only" } : { kind: "fallback", why: "undecided" };
}

export interface ProviderOption {
  readonly id: string;
  /** The plugin's declared name with the provider's id, so two plugins of one name stay apart. */
  readonly label: string;
}

/** One place and who may draw it, for the reader to decide (Settings, PI WEB Plugins). */
export interface ProviderChoice {
  readonly position: ProviderPosition;
  readonly name: string;
  readonly providers: readonly ProviderOption[];
  readonly preferred: string;
  readonly verdict: ProviderVerdict;
  /** A page address has no basic content to fall back to. */
  readonly basicOffered: boolean;
  choose(preferred: string): void;
}

const BASIC_OFFERED: Readonly<Record<ProviderPosition, boolean>> = {
  Message: true,
  Tool: true,
  Code: true,
  "Workspace route": false,
  "Global route": false,
  "Page route": false,
};

function placeKey(machineId: string, position: ProviderPosition, name: string): string {
  return JSON.stringify([machineId, position, name]);
}

export class ProviderChoices {
  private preferences: PersistentValueMap<string>;

  constructor(private readonly storage?: KeyValueStorage) {
    this.preferences = this.read();
  }

  private read(): PersistentValueMap<string> {
    return new PersistentValueMap(STORAGE_KEY, parseStoredString, this.storage);
  }

  /** The provider that draws the place, or undefined for the host's own content. */
  pick<T>(machineId: string, position: ProviderPosition, name: string, providers: readonly T[], idOf: (provider: T) => string): T | undefined {
    if (providers.length === 0) return undefined;
    const verdict = providerVerdict(this.preferences.get(placeKey(machineId, position, name)) ?? "", providers.map(idOf));
    return verdict.kind === "provider" ? providers.find((provider) => idOf(provider) === verdict.id) : undefined;
  }

  describe(machineId: string, position: ProviderPosition, name: string, providers: readonly ProviderOption[]): ProviderChoice {
    const key = placeKey(machineId, position, name);
    const preferred = this.preferences.get(key) ?? "";
    const sorted = [...providers].sort((left, right) => left.id.localeCompare(right.id));
    const basicOffered = BASIC_OFFERED[position];
    return {
      position,
      name,
      providers: sorted,
      preferred,
      verdict: providerVerdict(preferred, sorted.map((provider) => provider.id)),
      basicOffered,
      choose: (next) => {
        if (next !== "" && !(next === BASIC_DISPLAY && basicOffered) && !sorted.some((provider) => provider.id === next)) return;
        /** Another tab may have chosen since this one read: write over what is stored now, not over this tab's memory of it. Without storage this tab's memory is all there is. */
        if (this.storage !== undefined) this.preferences = this.read();
        if (next === "") this.preferences.delete(key);
        else this.preferences.set(key, next);
      },
    };
  }
}
