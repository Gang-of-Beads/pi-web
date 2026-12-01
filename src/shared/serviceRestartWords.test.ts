import { describe, expect, it } from "vitest";
import { daemonRestartEnding, daemonRestartStops, pluginsWait } from "./serviceRestart.js";

describe("plugin wait words", () => {
  it("name every plugin that waits", () => {
    expect([pluginsWait([]), pluginsWait(["Goal"]), pluginsWait(["Goal", "Git"]), pluginsWait(["Goal", "Git", "Voice"])])
      .toEqual(["A plugin waits", "Goal waits", "Goal and Git wait", "Goal, Git and Voice wait"]);
  });

  it("end a restart sentence with what it stops, and say nothing where the daemon did not say", () => {
    expect([daemonRestartEnding(undefined), daemonRestartEnding([]), daemonRestartEnding(["a"]), daemonRestartEnding(["a", "b"])])
      .toEqual([".", ": nothing is running right now.", ", which stops 1 running session.", ", which stops 2 running sessions."]);
  });

  it("name the sessions a daemon restart stops, at most three", () => {
    expect([
      daemonRestartStops(undefined),
      daemonRestartStops([]),
      daemonRestartStops(["pi web"]),
      daemonRestartStops(["pi web", "nix-config"]),
      daemonRestartStops(["a", "b", "c"]),
      daemonRestartStops(["a", "b", "c", "d", "e"]),
    ]).toEqual([
      "Sessions running on this machine stop while the session daemon restarts.",
      "Nothing is running right now.",
      "Restarting stops 1 running session: “pi web”.",
      "Restarting stops 2 running sessions: “pi web” and “nix-config”.",
      "Restarting stops 3 running sessions: “a”, “b” and “c”.",
      "Restarting stops 5 running sessions: “a”, “b”, “c” and 2 more.",
    ]);
  });
});
