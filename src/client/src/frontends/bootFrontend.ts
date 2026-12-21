import { PiWebApp } from "../components/PiWebApp";
import type { QualifiedContributionId } from "../plugins/types";
import { dropReloadMarker } from "../reloadMarker";
import { fallbackWords, frontendAddress, frontendChoice, FRONTEND_START_TIMEOUT_MS, leaveFallbackNote, storedFrontend, storeFrontend, takeFallbackNote, type FrontendFallback } from "./frontendChoice";
import { FrontendPage, type FrontendStart } from "./frontendPage";

type StartOutcome = FrontendStart | { readonly kind: "slow" };

/**
 * Give the page to PI WEB's own frontend. `notice` is what it tells the reader first: why a
 * chosen frontend is not the one on screen.
 */
function mountDefaultFrontend(notice: string | undefined): void {
  const app = new PiWebApp();
  if (notice !== undefined) app.startNotice = notice;
  document.body.append(app);
}

/**
 * Load the page again with PI WEB's own frontend. The address decides that load, so it cannot come
 * back here even where nothing can be stored; the note says why and makes the fallback last one
 * load. A reload, not a swap in place: whatever a frontend left running when it failed goes with
 * the page.
 */
function fallBack(note: FrontendFallback): void {
  leaveFallbackNote(note);
  window.location.replace(frontendAddress(window.location.href, true));
}

/** What the next load is told when a frontend does not have the page; nothing when it has. */
function fallbackFor(id: string, outcome: StartOutcome, title: string | undefined): FrontendFallback | undefined {
  if (outcome.kind === "mounted") return undefined;
  if (outcome.kind === "missing") return { id, reason: "missing" };
  const named = title === undefined ? {} : { title };
  if (outcome.kind === "slow") return { id, reason: "slow", ...named };
  return { id, reason: "failed", detail: outcome.detail, ...named };
}

function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Hand the page to the chosen frontend, and take it back when it is not there, breaks while
 * starting, or has not mounted within the time a reader waits for a page.
 */
async function runPluginFrontend(frontendId: QualifiedContributionId): Promise<void> {
  dropReloadMarker();
  const container = document.createElement("div");
  container.style.height = "100%";
  document.body.append(container);
  const leave = (note: FrontendFallback): void => {
    page.end();
    fallBack(note);
  };
  const page: FrontendPage = new FrontendPage(container, {
    useDefaultFrontend: ({ forget }) => {
      const title = page.foundTitle();
      leave({ id: frontendId, reason: forget && storeFrontend(undefined) ? "forgotten" : "asked", ...(title === undefined ? {} : { title }) });
    },
    frontendGone: (title) => { leave({ id: frontendId, reason: "missing", title }); },
  });
  const outcome = await Promise.race([
    page.start(frontendId).catch((error: unknown): StartOutcome => ({ kind: "failed", detail: detailOf(error) })),
    new Promise<StartOutcome>((resolve) => { window.setTimeout(() => { resolve({ kind: "slow" }); }, FRONTEND_START_TIMEOUT_MS); }),
  ]);
  const note = fallbackFor(frontendId, outcome, page.foundTitle());
  if (note !== undefined) leave(note);
}

/**
 * What the load after a fallback tells the reader, with the address cleaned so the load after it
 * tries the chosen frontend again. A browser that refuses the address change keeps
 * `frontend=default` in it, which Settings says how to remove: PI WEB's own frontend mounts
 * whatever became of the note.
 */
function fallbackNotice(): string | undefined {
  const note = takeFallbackNote();
  if (note === undefined) return undefined;
  try {
    window.history.replaceState(window.history.state, "", frontendAddress(window.location.href, false));
  } catch (error) {
    console.warn("The address could not be cleaned after a frontend fallback", error);
  }
  return fallbackWords(note);
}

/**
 * Start the page: the frontend this browser chose, or PI WEB's own (frontendChoice.ts). A load
 * that follows a fallback shows PI WEB's own once and says why.
 */
export function bootFrontend(): void {
  const choice = frontendChoice(window.location.search, storedFrontend());
  if (choice.kind === "plugin") {
    const frontendId = choice.id;
    void runPluginFrontend(frontendId).catch((error: unknown) => { fallBack({ id: frontendId, reason: "failed", detail: detailOf(error) }); });
    return;
  }
  mountDefaultFrontend(choice.why === "forced" ? fallbackNotice() : undefined);
}
