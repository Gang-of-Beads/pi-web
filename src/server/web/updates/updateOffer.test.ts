import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPluginScopedStorage } from "../../shared/plugins/pluginScopedStorage.js";
import { createUpdateOffer, parseUpdateOfferAnswer, registerUpdateOfferRoutes, updateOfferStorage, withAnsweredPairs, withAnsweredVersion } from "./updateOffer.js";

describe("what the machine remembers about its update pop-up", () => {
  let dataDir = "";
  beforeEach(async () => { dataDir = await mkdtemp(join(tmpdir(), "pi-web-update-offer-")); });
  afterEach(async () => { await rm(dataDir, { recursive: true, force: true }); });

  it("reads the answers the Updates plugin's server half kept, so none is asked again", async () => {
    const pluginStorage = createPluginScopedStorage(dataDir, "updates");
    await pluginStorage.write("answeredVersions", ["2.202611.16"]);
    await pluginStorage.write("answeredPackages", ["npm:pi-tool@1.3.0"]);
    await pluginStorage.write("packagesEnabled", false);
    await pluginStorage.write("remindAfter", "2026-12-02T10:00:00.000Z");

    expect(await createUpdateOffer(updateOfferStorage(dataDir)).read()).toEqual({
      answeredVersions: ["2.202611.16"],
      answeredPackages: ["npm:pi-tool@1.3.0"],
      packagesEnabled: false,
      remindAfter: "2026-12-02T10:00:00.000Z",
    });
  });

  it("starts with nothing answered and package lines offered", async () => {
    expect(await createUpdateOffer(updateOfferStorage(dataDir)).read()).toEqual({ answeredVersions: [], answeredPackages: [], packagesEnabled: true });
  });

  it("writes one answer at once and keeps the ones given before", async () => {
    const offer = createUpdateOffer(updateOfferStorage(dataDir));
    await offer.answer({ answeredVersion: "2.202612.0", answeredPackages: ["npm:a@1.0.0"] });
    const after = await offer.answer({ answeredVersion: "2.202612.1", answeredPackages: ["npm:a@1.0.0", "npm:b@2.0.0"], remindAfter: "2026-12-02T10:00:00.000Z", packagesEnabled: false });

    expect(after).toEqual({
      answeredVersions: ["2.202612.0", "2.202612.1"],
      answeredPackages: ["npm:a@1.0.0", "npm:b@2.0.0"],
      packagesEnabled: false,
      remindAfter: "2026-12-02T10:00:00.000Z",
    });
  });

  it("drops neither of two answers given at the same moment", async () => {
    const offer = createUpdateOffer(updateOfferStorage(dataDir));
    await Promise.all([offer.answer({ answeredVersion: "2.202612.0" }), offer.answer({ answeredVersion: "2.202612.1" })]);

    expect((await offer.read()).answeredVersions).toEqual(["2.202612.0", "2.202612.1"]);
  });

  it("keeps one entry per answer, newest last, and bounds what it remembers", () => {
    expect([
      withAnsweredVersion(["a", "b"], "a"),
      withAnsweredVersion(Array.from({ length: 20 }, (_, index) => `v${String(index)}`), "next").length,
      withAnsweredPairs(["x@1", "y@1"], ["x@1", "z@1", "z@1"]),
      withAnsweredPairs(Array.from({ length: 70 }, (_, index) => `p@${String(index)}`), ["q@1"]).length,
    ]).toEqual([["b", "a"], 16, ["y@1", "x@1", "z@1"], 64]);
  });

  it("refuses an answer it cannot read, naming the field", () => {
    expect([
      parseUpdateOfferAnswer(null),
      parseUpdateOfferAnswer({}),
      parseUpdateOfferAnswer({ answeredVersion: "" }),
      parseUpdateOfferAnswer({ answeredPackages: [] }),
      parseUpdateOfferAnswer({ answeredPackages: ["npm:a@1", 3] }),
      parseUpdateOfferAnswer({ remindAfter: "tomorrow-ish" }),
      parseUpdateOfferAnswer({ packagesEnabled: "no" }),
      parseUpdateOfferAnswer({ answeredVersion: "2.202612.1", remindAfter: "2026-12-02T10:00:00.000Z" }),
    ]).toEqual([
      { refused: "The answer must be a JSON object." },
      { refused: "The answer is empty." },
      { refused: "answeredVersion must be a version." },
      { refused: "answeredPackages must list source@version pairs." },
      { refused: "answeredPackages must list source@version pairs." },
      { refused: "remindAfter must be a time." },
      { refused: "packagesEnabled must be true or false." },
      { answeredVersion: "2.202612.1", remindAfter: "2026-12-02T10:00:00.000Z" },
    ]);
  });

  it("answers on the machine's own path and refuses what it cannot read", async () => {
    const app = Fastify();
    registerUpdateOfferRoutes(app, createUpdateOffer(updateOfferStorage(dataDir)), "/api/machines/local");
    try {
      const written = await app.inject({ method: "POST", url: "/api/machines/local/pi-web/update/offer", payload: { answeredVersion: "2.202612.1" } });
      const read = await app.inject({ method: "GET", url: "/api/machines/local/pi-web/update/offer" });
      const refused = await app.inject({ method: "POST", url: "/api/machines/local/pi-web/update/offer", payload: { packagesEnabled: "maybe" } });

      expect([written.statusCode, read.statusCode, read.json(), refused.statusCode, refused.json()]).toEqual([
        200,
        200,
        { answeredVersions: ["2.202612.1"], answeredPackages: [], packagesEnabled: true },
        400,
        { error: "packagesEnabled must be true or false." },
      ]);
    } finally {
      await app.close();
    }
  });
});
