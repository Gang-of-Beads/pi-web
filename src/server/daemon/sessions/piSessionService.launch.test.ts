import { describe, expect, it } from "vitest";
import { PiSessionService } from "./piSessionService.js";
import { CapturingSessionEventHub, emptyArchiveStore, fakeRuntime, fakeSessionManager, sessionGateway, testModelRuntime } from "./piSessionService.testSupport.js";
import { SESSION_LAUNCH_CUSTOM_TYPE } from "./sessionLaunch.js";

/** A service whose new sessions record what is appended to them, or cannot be appended to at all. */
function launchService(recordsEntries = true) {
  const appended: { customType: string; data: unknown }[] = [];
  const appendedWhenBuilt: number[] = [];
  const service = new PiSessionService(new CapturingSessionEventHub(), {
    agentDir: "/tmp/pi-web-test-agent",
    modelRuntime: testModelRuntime,
    archiveStore: emptyArchiveStore(),
    createAgentRuntime: () => { appendedWhenBuilt.push(appended.length); return Promise.resolve(fakeRuntime().runtime); },
    sessionManager: {
      ...sessionGateway([]),
      create: (cwd) => fakeSessionManager(cwd, recordsEntries ? { appendCustomEntry: (customType, data) => { appended.push({ customType, data }); return "entry-1"; } } : {}),
    },
    heartbeatIntervalMs: 60_000,
  });
  return { service, appended, appendedWhenBuilt };
}

/** The launch reaches the runtime only through the session's own first entry, so it has to be written before the runtime is built. */
describe("PiSessionService start with a launch", () => {
  const launch = { extensions: [], tools: ["read"] };

  it("writes the launch into the new session once, with and without a startup token", async () => {
    const plain = launchService();
    const tokened = launchService();
    await plain.service.start("/workspace", { launch });
    await tokened.service.start("/workspace", { launch, startupToken: "pending-session-1-a1b2" });
    expect([plain.appended, tokened.appended]).toEqual([
      [{ customType: SESSION_LAUNCH_CUSTOM_TYPE, data: launch }],
      [{ customType: SESSION_LAUNCH_CUSTOM_TYPE, data: launch }],
    ]);
    expect([plain.appendedWhenBuilt, tokened.appendedWhenBuilt]).toEqual([[1], [1]]);
  });

  it("writes nothing for a session started without one", async () => {
    const { service, appended } = launchService();
    await service.start("/workspace");
    expect(appended).toEqual([]);
  });

  it("refuses to start a launched session it cannot record, rather than start it with everything", async () => {
    const { service, appendedWhenBuilt } = launchService(false);
    await expect(service.start("/workspace", { launch })).rejects.toThrow(/cannot record how a session is launched/u);
    expect(appendedWhenBuilt).toEqual([]);
  });
});
