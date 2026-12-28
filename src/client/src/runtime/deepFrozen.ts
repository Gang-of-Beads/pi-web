/**
 * Freeze plain data all the way down, in place, and hand it back: what the host gives plugins is
 * shared by every plugin that reads it, so no plugin may change what another, or the host, reads.
 */
export function deepFrozen<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const member of Object.values(value)) deepFrozen(member);
  Object.freeze(value);
  return value;
}
