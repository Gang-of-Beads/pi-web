import type { AppearanceSnapshot, AppearanceTheme, PluginAppearance } from "../../../plugin-api";
import { configApi, type PiWebConfigValues } from "../api";
import { describeError } from "../notice";
import { notifyAll } from "../runtime/notifyAll";
import { CORE_MATERIAL_DARK_THEME_ID, CORE_MATERIAL_LIGHT_THEME_ID, DEFAULT_THEME_PREFERENCE, NATIVE_THEME_CHOICES, applyNativeMaterialDarkTheme, applyNativeMaterialLightTheme, applyPiWebTheme, findThemePairForTheme, isNativeThemeId, readStoredThemePreference, resolveThemePreference, resolvedThemePreferenceId, selectableThemeContributions, serializedThemePreference, writeStoredThemePreference, type ThemePreference, type ThemePreferenceResolution } from "../theme";
import type { QualifiedContributionId, QualifiedThemeContribution, QualifiedThemePairContribution } from "./types";

/** What the page's look is made of, and who hears that it was painted. */
export interface AppearanceSources {
  themes(): readonly QualifiedThemeContribution[];
  themePairs(): readonly QualifiedThemePairContribution[];
  /** A look was painted: plugins hear `theme-applied`. */
  painted(themeId: QualifiedContributionId): void;
  /** Read this PI WEB's config again: a write of the shared theme failed, so what the config holds decides. */
  rereadConfig?(): Promise<void>;
}

type Chosen = Pick<QualifiedThemeContribution, "id" | "name" | "colorScheme" | "tokens"> & { readonly description?: string };

/**
 * The look of one page: the theme the reader chose, whether it follows the system's light and dark,
 * whether this PI WEB keeps one choice for all its browsers, and what is painted. It is the only
 * thing that paints the page's theme tokens.
 *
 * The application and its browser plugins use the same choice through the plugin host,
 * which owns the theme registry and exposes `PluginActivationContext.appearance`.
 */
export class Appearance {
  private phase: "idle" | "chosen" | "active" | "closed" = "idle";
  private themePreference: ThemePreference = readStoredThemePreference() ?? DEFAULT_THEME_PREFERENCE;
  private activeThemeId: QualifiedContributionId | undefined;
  /** The stored spelling of the preference the applied look was painted for; see themePaint. */
  private paintedPreference: string | undefined;
  /**
   * Whether the gateway's plugins have had their first load. Until then a plugin theme that is not
   * registered yet keeps the look index.html painted from the last visit instead of falling back to
   * Material for a moment (#76); after it, a theme that is still missing falls back to the side of
   * Material the system prefers.
   */
  private themePluginsSettled = false;
  /** Whether this PI WEB shares one theme across its browsers (config `theme`); undefined until the config is read. */
  private sharedTheme: boolean | undefined;
  private sharedThemeError = "";
  private sharedThemeWrites: Promise<void> = Promise.resolve();
  private sharedThemeWritesPending = 0;
  private sharedThemeWritesStarted = 0;
  private readonly systemLightThemeMedia = typeof window !== "undefined" && "matchMedia" in window ? window.matchMedia("(prefers-color-scheme: light)") : undefined;
  private readonly listeners = new Set<() => void>();
  private snapshot: { readonly value: AppearanceSnapshot; readonly offered: readonly Chosen[]; readonly pairs: readonly QualifiedThemePairContribution[] } | undefined;

  constructor(private readonly sources: AppearanceSources) {}

  readonly api: PluginAppearance = Object.freeze({
    read: () => this.read(),
    chooseTheme: (themeId: QualifiedContributionId) => this.selectTheme(themeId),
    followSystem: (follow: boolean) => { this.setFollowSystemTheme(follow); },
    onDidChange: (listener: () => void) => this.subscribe(() => { listener(); }),
  });

  /** Paint the reader's choice and follow the system's light and dark from now on. */
  start(): void {
    if (this.phase === "active" || this.phase === "closed") return;
    const persist = this.phase === "chosen";
    this.phase = "active";
    this.systemLightThemeMedia?.addEventListener("change", this.onSystemLightThemeChange);
    this.applyPreferredTheme(persist);
  }

  stop(): void {
    this.phase = "closed";
    this.listeners.clear();
    this.systemLightThemeMedia?.removeEventListener("change", this.onSystemLightThemeChange);
  }

  /** Told after anything a picker shows changed. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** A registration pass ended: the themes on offer may have changed. */
  pluginsChanged(): void {
    this.applyPreferredTheme(false);
    this.changed();
  }

  /** The gateway's plugins have had their first load: a chosen theme that is still missing falls back now. */
  pluginsSettled(): void {
    this.themePluginsSettled = true;
    this.applyPreferredTheme(false);
  }

  get preference(): ThemePreference {
    return this.themePreference;
  }

  /** The theme painted now; undefined until the first paint. */
  get appliedThemeId(): QualifiedContributionId | undefined {
    return this.activeThemeId;
  }

  /** Whether this PI WEB keeps one choice for all its browsers; undefined until its config is read. */
  get shared(): boolean | undefined {
    return this.sharedTheme;
  }

  get sharedError(): string {
    return this.sharedThemeError;
  }

  systemPrefersLight(): boolean {
    return this.systemLightThemeMedia?.matches ?? false;
  }

  resolution(themes = this.sources.themes()): ThemePreferenceResolution {
    return resolveThemePreference({
      themes,
      themePairs: this.sources.themePairs(),
      preference: this.themePreference,
      prefersLight: this.systemPrefersLight(),
    });
  }

  /** The chosen theme as a picker marks it; none while a chosen plugin theme is not loaded. */
  selectedThemeId(): QualifiedContributionId | undefined {
    const themes = this.sources.themes();
    const id = resolvedThemePreferenceId(this.themePreference.themeId, themes);
    return isNativeThemeId(id) || themes.some((theme) => theme.id === id) ? id : undefined;
  }

  pairFor(themeId: QualifiedContributionId): QualifiedThemePairContribution | undefined {
    return findThemePairForTheme(this.sources.themePairs(), themeId);
  }

  /**
   * Apply a theme the reader chose and remember it. An explicit pick wins outright: the owner chose
   * Clay Paper, saw "chosen, but following your system" render dark, and reported the light theme
   * as broken - a choice that something else can override is not a choice. Following a pair is its
   * own switch, re-armed deliberately. False for a theme that is not on offer.
   */
  selectTheme(themeId: QualifiedContributionId): boolean {
    if (this.phase === "closed") return false;
    const resolvedId = resolvedThemePreferenceId(themeId, this.sources.themes());
    if (!isNativeThemeId(resolvedId) && !this.sources.themes().some((candidate) => candidate.id === resolvedId)) return false;
    this.themePreference = { themeId: resolvedId, auto: false };
    this.applyPreferredTheme(true);
    this.shareThemePreference();
    this.changed();
    return true;
  }

  /**
   * Follow the system's light/dark preference, using the pair the chosen theme belongs to. Without
   * a pair there is nothing to switch between, so the chosen theme stays painted.
   */
  setFollowSystemTheme(follow: boolean): void {
    if (this.phase === "closed") return;
    this.themePreference = { themeId: this.themePreference.themeId, auto: follow };
    this.applyPreferredTheme(true);
    this.shareThemePreference();
    this.changed();
  }

  setSharedTheme(share: boolean): void {
    if (this.phase !== "active") return;
    this.sharedTheme = share;
    this.writeSharedTheme(share ? this.themePreference : null);
    this.changed();
  }

  /**
   * A read of this PI WEB's config starts; call what this returns with the theme it answered. The
   * shared theme is adopted only from a read no write of this browser's overlaps: a read issued
   * while a theme write is queued, or overlapping one that starts later, may predate that write and
   * would undo the pick it carries.
   */
  configRead(): (theme: PiWebConfigValues["theme"]) => void {
    const writesStarted = this.sharedThemeWritesStarted;
    const quiet = this.sharedThemeWritesPending === 0;
    return (theme) => {
      if (this.phase === "active" && quiet && this.sharedThemeWritesPending === 0 && writesStarted === this.sharedThemeWritesStarted) this.adoptSharedTheme(theme);
    };
  }

  /** A browser that opens this PI WEB takes its shared theme; a matching choice changes nothing. */
  private adoptSharedTheme(theme: PiWebConfigValues["theme"]): void {
    this.sharedTheme = theme !== undefined;
    if (theme !== undefined && (theme.themeId !== this.themePreference.themeId || theme.auto !== this.themePreference.auto)) {
      this.themePreference = { themeId: theme.themeId, auto: theme.auto };
      this.applyPreferredTheme(true);
    }
    this.changed();
  }

  private shareThemePreference(): void {
    if (this.sharedTheme === true) this.writeSharedTheme(this.themePreference);
  }

  /**
   * Writes run one at a time, so the last choice made is the one the config keeps. The page already
   * shows that choice, so only the last pending write may settle the switch; when it fails, the
   * gateway's config is read again so the switch and theme show what it actually holds.
   */
  private writeSharedTheme(theme: ThemePreference | null): void {
    const value = theme === null ? null : { themeId: theme.themeId, auto: theme.auto };
    this.sharedThemeWritesPending += 1;
    this.sharedThemeWritesStarted += 1;
    this.sharedThemeWrites = this.sharedThemeWrites.then(async () => {
      try {
        const response = await configApi.saveSharedTheme(value);
        this.sharedThemeError = "";
        if (this.sharedThemeWritesPending === 1) this.sharedTheme = response.config.theme !== undefined;
        this.sharedThemeWritesPending -= 1;
      } catch (error) {
        this.sharedThemeError = `${value === null ? "Sharing the theme could not be turned off" : "The shared theme was not saved"}: ${describeError(error)}`;
        this.sharedThemeWritesPending -= 1;
        this.changed();
        if (this.phase === "active" && this.sharedThemeWritesPending === 0) await this.sources.rereadConfig?.();
      }
      this.changed();
    });
  }

  private readonly onSystemLightThemeChange = (): void => {
    if (this.themePreference.auto) this.applyPreferredTheme(false);
  };

  private applyPreferredTheme(persist: boolean): void {
    if (persist && this.phase === "idle") this.phase = "chosen";
    if (this.phase !== "active") return;
    const resolvedId = resolvedThemePreferenceId(this.themePreference.themeId, this.sources.themes());
    if (resolvedId !== this.themePreference.themeId) {
      this.themePreference = { ...this.themePreference, themeId: resolvedId };
      persist = true;
    }
    const resolution = this.resolution();
    const theme = resolution.activeTheme;
    if (persist) writeStoredThemePreference(this.themePreference);
    const preference = serializedThemePreference(this.themePreference);
    if (theme === undefined) {
      const native = isNativeThemeId(this.themePreference.themeId);
      if (!native && !this.themePluginsSettled) return;
      const followsSystem = this.themePreference.auto || !native;
      const nativeId = followsSystem
        ? (this.systemPrefersLight() ? CORE_MATERIAL_LIGHT_THEME_ID : CORE_MATERIAL_DARK_THEME_ID)
        : (this.themePreference.themeId === CORE_MATERIAL_LIGHT_THEME_ID ? CORE_MATERIAL_LIGHT_THEME_ID : CORE_MATERIAL_DARK_THEME_ID);
      if (this.activeThemeId === nativeId && this.paintedPreference === preference) return;
      this.activeThemeId = nativeId;
      this.paintedPreference = preference;
      if (nativeId === CORE_MATERIAL_LIGHT_THEME_ID) applyNativeMaterialLightTheme({ preference, followsSystem });
      else applyNativeMaterialDarkTheme({ preference, followsSystem });
      this.sources.painted(nativeId);
      this.changed();
      return;
    }
    if (theme.id === this.activeThemeId && this.paintedPreference === preference) return;
    this.activeThemeId = theme.id;
    this.paintedPreference = preference;
    applyPiWebTheme(theme, { preference, followsSystem: this.themePreference.auto && resolution.selectedThemePair !== undefined });
    this.sources.painted(theme.id);
    this.changed();
  }

  private changed(): void {
    if (this.phase !== "active") return;
    notifyAll(this.listeners, undefined, "page look");
  }

  /** What a plugin reads: the same object until something it reports changed. */
  private read(): AppearanceSnapshot {
    const offered: readonly Chosen[] = [...NATIVE_THEME_CHOICES, ...selectableThemeContributions(this.sources.themes())];
    const pairs = this.sources.themePairs();
    const chosenThemeId = resolvedThemePreferenceId(this.themePreference.themeId, this.sources.themes());
    const known = this.snapshot;
    if (known?.value.chosenThemeId === chosenThemeId
      && known.value.appliedThemeId === this.activeThemeId
      && known.value.followsSystem === this.themePreference.auto
      && known.value.sharedAcrossBrowsers === this.sharedTheme
      && sameItems(known.offered, offered)
      && sameItems(known.pairs, pairs)) return known.value;
    const value: AppearanceSnapshot = Object.freeze({
      themes: Object.freeze(offered.map((theme) => describeTheme(theme, pairs))),
      chosenThemeId,
      appliedThemeId: this.activeThemeId,
      followsSystem: this.themePreference.auto,
      sharedAcrossBrowsers: this.sharedTheme,
    });
    this.snapshot = { value, offered, pairs };
    return value;
  }
}

function sameItems(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function describeTheme(theme: Chosen, pairs: readonly QualifiedThemePairContribution[]): AppearanceTheme {
  const pair = findThemePairForTheme(pairs, theme.id);
  return Object.freeze({
    id: theme.id,
    name: theme.name,
    ...(theme.description === undefined ? {} : { description: theme.description }),
    colorScheme: theme.colorScheme,
    ...(pair === undefined ? {} : { partnerThemeId: pair.light === theme.id ? pair.dark : pair.light }),
    tokens: Object.freeze({ ...theme.tokens }),
  });
}
