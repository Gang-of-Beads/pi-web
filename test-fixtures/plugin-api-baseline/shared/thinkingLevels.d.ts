export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
/**
 * Known levels in increasing intensity, kept in sync with pi's `ThinkingLevel`
 * union by thinkingLevels.test.ts's two-direction type assertions. When they
 * break, update this list and give the new level a label/description where
 * thinking levels are presented.
 */
export declare const KNOWN_THINKING_LEVELS: readonly ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
export declare function isKnownThinkingLevel(value: string): value is ThinkingLevel;
export declare function thinkingLevelLabel(level: string | undefined): string;
export interface ThinkingGauge {
    /** Number of bars to render (the non-"off" levels). */
    total: number;
    /** Number of filled bars for the current level. */
    filled: number;
}
/**
 * Describe a thinking-level gauge from the available set rather than a hardcoded
 * table, so it stays correct even if pi changes the available levels at runtime.
 *
 * `off` is "no thinking" and draws no bar; every other offered level is one bar, filled up to
 * the current level's rank. A model that cannot turn thinking off (GPT-6.3 Astra, pi 1.10) offers
 * no `off`, so its lowest level fills one bar instead of reading as off. An unknown current level
 * fills 0 bars instead of throwing.
 */
export declare function thinkingGauge(level: string | undefined, available: readonly string[]): ThinkingGauge;
