/**
 * What a live reconcile does to one server plugin (B19 slice A), decided in one place.
 *
 * Machine providers and registered HTTP routes have startup-bound ownership.
 * Operation-only revisions can change without rebuilding the machine.
 */
export type ReconcileStep = "keep" | "enable" | "disable" | "replace" | "awaits-restart";

export interface ReconcileFacts {
  /** The catalog wants this plugin running (enabled, allowed by safe start, still installed). */
  readonly wanted: boolean;
  /** Undefined when the plugin is not running in this process. */
  readonly active: { readonly hasFace: boolean; readonly revision: string } | undefined;
  /** The catalog's revision of the plugin's server module, when it is still installed. */
  readonly desiredRevision: string | undefined;
  readonly replaceable: boolean;
  readonly dependenciesChanged: boolean;
}

export function reconcileStep(facts: ReconcileFacts): ReconcileStep {
  const { wanted, active } = facts;
  if (active === undefined) return wanted ? "enable" : "keep";
  if (active.hasFace) return wanted && facts.desiredRevision === active.revision ? "keep" : "awaits-restart";
  if (!wanted) return "disable";
  if (facts.desiredRevision === active.revision && !facts.dependenciesChanged) return "keep";
  return facts.replaceable ? "replace" : "awaits-restart";
}
