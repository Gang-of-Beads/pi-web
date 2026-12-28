const RELOAD_MARKER = "__reload";

/** The address that loads this page again past any copy the browser keeps of it: the same address with a marker no earlier load carried. */
export function reloadAddress(href: string, now: number): string {
  const url = new URL(href);
  url.searchParams.set(RELOAD_MARKER, String(now));
  return url.toString();
}

/**
 * The reload's own marker is spent once the page is up, so a bookmark or a shared address does not
 * carry it. Whoever owns the page calls this once at its start: an address loaded through
 * `reloadAddress` keeps the marker until then.
 */
export function dropReloadMarker(): void {
  const address = new URL(window.location.href);
  if (!address.searchParams.has(RELOAD_MARKER)) return;
  address.searchParams.delete(RELOAD_MARKER);
  window.history.replaceState(window.history.state, "", address.toString());
}
