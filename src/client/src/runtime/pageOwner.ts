/** A page has one outbox sender even if two bundles each include their own copy of Core. */
const OWNER = Symbol.for("@gang-of-beads/pi-web/client-owner");

export function claimClientPage(): () => void {
  const token = Symbol();
  if (Reflect.has(window, OWNER) || !Reflect.set(window, OWNER, token)) {
    throw new Error("Dispose the current PI WEB client before starting another on this page.");
  }
  return () => {
    if (Reflect.get(window, OWNER) === token) Reflect.deleteProperty(window, OWNER);
  };
}
