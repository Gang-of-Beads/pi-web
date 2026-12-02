import { describe, expect, it } from "vitest";
import { readRunningSessions } from "./runningSessions.js";

const answering = (statusCode: number, body: string) => ({ request: () => Promise.resolve({ statusCode, body }) });

describe("the sessions the daemon says a restart would cut off", () => {
  it("reads the names, and says nothing for a daemon that is silent, failing, or older than the report", async () => {
    expect(await Promise.all([
      readRunningSessions(answering(200, JSON.stringify({ runningSessions: ["api · fix", 3] }))),
      readRunningSessions(answering(200, JSON.stringify({ runningSessions: [] }))),
      readRunningSessions(answering(200, JSON.stringify({ version: "2.202612.0" }))),
      readRunningSessions(answering(503, "")),
      readRunningSessions(answering(200, "not json")),
      readRunningSessions({ request: () => Promise.reject(new Error("ECONNREFUSED")) }),
    ])).toEqual([["api · fix"], [], undefined, undefined, undefined, undefined]);
  });
});
