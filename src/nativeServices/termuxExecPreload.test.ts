import { describe, expect, it } from "vitest";
import { termuxExecPreload } from "./termuxServices.js";

const termux = { TERMUX_VERSION: "0.119", PREFIX: "/data/data/com.termux/files/usr" };
const preferred = "/data/data/com.termux/files/usr/lib/libtermux-exec-ld-preload.so";
const older = "/data/data/com.termux/files/usr/lib/libtermux-exec.so";
const all = (): boolean => true;

/** A phone's services run without the preload a Termux shell has, so `/usr/bin/env` scripts such as `pi-web` could not start from them. */
describe("the termux-exec preload PI WEB gives its children on Termux", () => {
  it("is the first library present that a shell starts under, as Termux's login picks it", () => {
    expect([
      termuxExecPreload(termux, all, all),
      termuxExecPreload(termux, (path) => path === older, all),
      termuxExecPreload(termux, all, (library) => library === older),
    ]).toEqual([preferred, older, older]);
  });

  it("is nothing where one is set already, none is installed, none works, or the host is not Termux", () => {
    expect([
      termuxExecPreload({ ...termux, LD_PRELOAD: "/some/lib.so" }, all, all),
      termuxExecPreload(termux, () => false, all),
      termuxExecPreload(termux, all, () => false),
      termuxExecPreload({ PREFIX: "/usr" }, all, all),
    ]).toEqual([undefined, undefined, undefined, undefined]);
  });
});
