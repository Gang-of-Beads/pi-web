/**
 * The oldest session daemon build this web build works with.
 *
 * Most releases change only the web process and the page, and a daemon one build behind serves them
 * as well: restarting it ends running sessions, so nobody is asked to (owner, 2026-11-29). Raise
 * this to the releasing version in the change that makes the web process, or the page, depend on
 * something the daemon gained; the reader is then told a restart is needed.
 */
export const SESSIOND_REQUIRED_VERSION = "2.202611.12";
