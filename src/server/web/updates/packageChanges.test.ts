import { describe, expect, it } from "vitest";
import type { PiPackageMutationResponse } from "../../../shared/apiTypes.js";
import type { PiPackageService } from "../piPackageService.js";
import { trackPackageChanges } from "./packageChanges.js";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const ANSWER: PiPackageMutationResponse = { action: "update", packages: [] };

describe("whether a pi package change is under way", () => {
  it("is busy from the start of any change to its end, answered or refused, and not while listing", async () => {
    const pending = [deferred<PiPackageMutationResponse>(), deferred<PiPackageMutationResponse>()];
    let call = 0;
    const next = () => pending[call++]?.promise ?? Promise.resolve(ANSWER);
    const service: PiPackageService = {
      list: () => Promise.resolve({ packages: [] }),
      install: next,
      remove: next,
      update: next,
      installAt: next,
    };
    const tracked = trackPackageChanges(service);
    await tracked.service.list();
    expect(tracked.busy()).toBe(false);

    const update = tracked.service.update();
    const install = tracked.service.installAt("npm:@acme/tool", "1.0.0");
    expect(tracked.busy()).toBe(true);
    pending[0]?.resolve(ANSWER);
    await update;
    expect(tracked.busy()).toBe(true);
    pending[1]?.reject(new Error("npm failed"));
    await expect(install).rejects.toThrow("npm failed");
    expect(tracked.busy()).toBe(false);
  });
});
