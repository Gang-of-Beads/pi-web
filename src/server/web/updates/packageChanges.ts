import type { PiPackageMutationResponse } from "../../../shared/apiTypes.js";
import type { PiPackageService } from "../piPackageService.js";

/**
 * Whether a package change is under way, whoever asked for it (the Updates page, another browser, the
 * background update): a PI WEB update restarts this process and would cut its npm off mid-install.
 */
export function trackPackageChanges(service: PiPackageService): { readonly service: PiPackageService; readonly busy: () => boolean } {
  let running = 0;
  const tracked = async (change: () => Promise<PiPackageMutationResponse>): Promise<PiPackageMutationResponse> => {
    running += 1;
    try {
      return await change();
    } finally {
      running -= 1;
    }
  };
  return {
    service: {
      list: () => service.list(),
      install: (source) => tracked(() => service.install(source)),
      remove: (source, scope) => tracked(() => service.remove(source, scope)),
      update: (source) => tracked(() => source === undefined ? service.update() : service.update(source)),
      installAt: (source, version) => tracked(() => service.installAt(source, version)),
    },
    busy: () => running > 0,
  };
}
