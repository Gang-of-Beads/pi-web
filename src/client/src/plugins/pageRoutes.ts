import type { QualifiedContributionId, QualifiedGlobalPanelContribution, QualifiedWorkspacePanelContribution } from "./types";
import { providerVerdict, type ProviderChoice, type ProviderChoices, type ProviderOption } from "./providerChoices";

type Panel = QualifiedGlobalPanelContribution | QualifiedWorkspacePanelContribution;

interface Candidate extends ProviderOption {
  readonly panel: Panel;
  readonly global: boolean;
}

export type PageRoute =
  | { readonly kind: "exact"; readonly id: QualifiedContributionId; readonly global: boolean }
  | { readonly kind: "alias"; readonly id: QualifiedContributionId | undefined; readonly global: boolean; readonly choice: ProviderChoice; readonly candidates: readonly Candidate[] };

/** A link shared across both scopes still has one owner. Reuse the two existing preference keys so Settings and scoped callers agree. */
function combinedChoice(project: ProviderChoice, global: ProviderChoice): ProviderChoice {
  if (project.providers.length === 0 && project.preferred === "") return global;
  if (global.providers.length === 0 && global.preferred === "") return project;
  const providers = [...project.providers, ...global.providers].sort((a, b) => a.id.localeCompare(b.id));
  const preferred = project.preferred === "" || (project.verdict.why === "away" && global.verdict.why === "chosen")
    ? global.preferred : project.preferred;
  return {
    position: "Page route", name: project.name, preferred, providers, basicOffered: false,
    verdict: providerVerdict(preferred, providers.map(provider => provider.id)),
    choose: id => {
      const places = [project, global];
      const owner = places.find(place => place.providers.some(provider => provider.id === id));
      if (id !== "" && owner === undefined) return;
      for (const place of places) if (place !== owner && place.preferred !== "") place.choose("");
      owner?.choose(id);
    },
  };
}

/** An exact id in either scope wins before looking at aliases. An undecided alias never selects a page by registration order. */
export function pageRoute(
  name: string,
  machineId: string,
  workspace: readonly QualifiedWorkspacePanelContribution[],
  global: readonly QualifiedGlobalPanelContribution[],
  choices: ProviderChoices,
  describe: (panel: Panel) => ProviderOption,
): PageRoute | undefined {
  const exact = workspace.find(panel => panel.id === name) ?? global.find(panel => panel.id === name);
  if (exact !== undefined) return { kind: "exact", id: exact.id, global: global.some(panel => panel === exact) };
  const candidates: Candidate[] = [];
  function claims(panels: readonly Panel[], isGlobal: boolean): ProviderChoice {
    const providers = panels.filter(panel => panel.routeAliases?.includes(name) === true).map(panel => ({ ...describe(panel), panel, global: isGlobal }));
    candidates.push(...providers);
    return choices.describe(machineId, isGlobal ? "Global route" : "Workspace route", name, providers);
  }
  const choice = combinedChoice(claims(workspace, false), claims(global, true));
  if (candidates.length === 0 && choice.preferred === "") return undefined;
  const verdict = choice.verdict;
  const selected = verdict.kind === "provider" ? candidates.find(item => item.id === verdict.id) : undefined;
  return { kind: "alias", id: selected?.panel.id, global: selected?.global ?? candidates.some(item => item.global), choice, candidates };
}
