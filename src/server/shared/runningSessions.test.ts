import { describe, expect, it } from "vitest";
import { activityNames, readDaemonActivity } from "./runningSessions.js";

const answering = (statusCode: number, body: string) => ({ request: () => Promise.resolve({ statusCode, body }) });

describe("what the daemon says a restart would cut off", () => {
  it("reads the running sessions and open terminals, and says nothing for a daemon that is silent, failing, or older than the report", async () => {
    expect(await Promise.all([
      readDaemonActivity(answering(200, JSON.stringify({ runningSessions: ["api · fix", 3], openTerminals: 2 }))),
      readDaemonActivity(answering(200, JSON.stringify({ runningSessions: [], openTerminals: 0 }))),
      readDaemonActivity(answering(200, JSON.stringify({ runningSessions: [], openTerminals: -1 }))),
      readDaemonActivity(answering(200, JSON.stringify({ version: "2.202612.0" }))),
      readDaemonActivity(answering(503, "")),
      readDaemonActivity(answering(200, "not json")),
      readDaemonActivity({ request: () => Promise.reject(new Error("ECONNREFUSED")) }),
    ])).toEqual([{ runningSessions: ["api · fix"], openTerminals: 2 }, { runningSessions: [], openTerminals: 0 }, { runningSessions: [] }, {}, {}, {}, {}]);
  });

  it("names what would stop, and nothing when either part is unknown", () => {
    expect([
      activityNames({ runningSessions: ["api · fix"], openTerminals: 1 }),
      activityNames({ runningSessions: [], openTerminals: 2 }),
      activityNames({ runningSessions: [], openTerminals: 0 }),
      activityNames({ runningSessions: [] }),
      activityNames({ openTerminals: 0 }),
    ]).toEqual([["api · fix", "1 open terminal"], ["2 open terminals"], [], undefined, undefined]);
  });
});
