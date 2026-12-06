import { describe, expect, it } from "vitest";
import { initialAppState } from "../appState";
import { SessionController } from "./sessionController";
import { defaultApi, EmitSocket, oldSession, status, workspace, type AppState, type MessagePage } from "./sessionController.testSupport";

/**
 * A closed session's tail is read from its file, without the runtime its extensions run in, so the
 * custom entries they show are missing from it. The status read opens the runtime; the page then
 * reads the tail once more, and the rows the extensions show appear without a reload.
 */

const user = { role: "user", content: "show me", timestamp: 1, entryId: "e1" };
const preview = { role: "custom", source: "entry", customType: "file-preview", details: { files: [] }, entryId: "e2" };

function opening(tails: MessagePage[], statusFails = false) {
  const asked = { tail: 0, status: 0 };
  const calls: string[] = [];
  const api: typeof defaultApi = {
    ...defaultApi,
    transcriptTail: () => {
      const page = tails[Math.min(asked.tail, tails.length - 1)];
      asked.tail += 1;
      calls.push("tail");
      if (page === undefined) throw new Error("no tail to answer");
      return Promise.resolve({ kind: "answered", value: { page, stream: { seq: 5, partial: null, epoch: "e1" } } });
    },
    status: () => { asked.status += 1; calls.push("status"); if (statusFails) return Promise.reject(new Error("the runtime did not open")); return Promise.resolve({ ...status(oldSession.id), streamPosition: { seq: 5, epoch: "e1" } }); },
    thinkingLevels: () => Promise.resolve({ levels: [] }),
  };
  let state: AppState = { ...initialAppState(), selectedWorkspace: workspace, sessions: [oldSession] };
  const controller = new SessionController(() => state, (patch) => { state = { ...state, ...patch }; }, () => undefined, undefined, { api, socket: new EmitSocket() });
  return { controller, asked, calls, state: () => state };
}

const turns = async (count: number) => { for (let index = 0; index < count; index += 1) await new Promise((resolve) => { setTimeout(resolve, 0); }); };
const roles = (state: AppState) => state.messages.map((message) => message.role);

describe("a tail read without the runtime", () => {
  it("is read once more after the status read opened the runtime, so an extension's entry shows", async () => {
    const run = opening([{ messages: [user], start: 0, total: 1, undrawn: true }, { messages: [user, preview], start: 0, total: 2 }]);
    await run.controller.selectSession(oldSession, { updateUrl: false });
    await turns(10);

    expect(run.calls).toEqual(["tail", "status", "tail", "status"]);
    expect(roles(run.state())).toEqual(["user", "system"]);
  });

  it("is read again only once, even when the runtime still draws nothing", async () => {
    const run = opening([{ messages: [user], start: 0, total: 1, undrawn: true }]);
    await run.controller.selectSession(oldSession, { updateUrl: false });
    await turns(10);

    expect(run.asked.tail).toBe(2);
    expect(roles(run.state())).toEqual(["user"]);
  });

  it("is not read again when the status read failed, as the runtime did not open", async () => {
    const run = opening([{ messages: [user], start: 0, total: 1, undrawn: true }], true);
    await run.controller.selectSession(oldSession, { updateUrl: false });
    await turns(10);

    expect(run.calls).toEqual(["tail", "status"]);
    expect(roles(run.state())).toEqual(["user"]);
  });

  it("is not read again when the runtime drew it", async () => {
    const run = opening([{ messages: [user, preview], start: 0, total: 2 }]);
    await run.controller.selectSession(oldSession, { updateUrl: false });
    await turns(10);

    expect({ tail: run.asked.tail, status: run.asked.status }).toEqual({ tail: 1, status: 1 });
  });
});
