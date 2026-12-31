import type { QualifiedContributionId } from "./types";

/**
 * The pages a frontend opens by a name of its own (a page claims one through `routeAliases`), so the
 * frontend never names the plugin that draws it.
 */
export const WORKSPACE_FILES_SLOT: QualifiedContributionId = "core:workspace.files";
export const WORKSPACE_TERMINAL_SLOT = "core:workspace.terminal";
export const GLOBAL_TERMINAL_SLOT = "core:global.terminal";
