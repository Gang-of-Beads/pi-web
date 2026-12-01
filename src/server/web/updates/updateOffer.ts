import type { FastifyInstance } from "fastify";
import type { JsonValue } from "../../../shared/pluginApiTypes.js";
import { createPluginScopedStorage, type PluginScopedStorage } from "../../shared/plugins/pluginScopedStorage.js";
import { isRecord } from "../../../shared/unknownValues.js";

/**
 * What this machine remembers about its "Updates on <machine>" pop-up: the PI WEB versions and the
 * pi package `source@version` pairs already answered, whether package lines are offered (absent
 * means on), and when a "remind me later" is due.
 *
 * This was the Updates plugin's server half, which the session daemon ran. A daemon left on an
 * older build then held the plugin back, so the Updates page went missing exactly when a restart
 * was due (owner, 2026-12-01). The web process answers now, from the files the plugin kept, so the
 * answers given before carry over.
 */
const OFFER_STORAGE_ID = "updates";
const ANSWERED_KEY = "answeredVersions";
const ANSWERED_PACKAGES_KEY = "answeredPackages";
const PACKAGES_ENABLED_KEY = "packagesEnabled";
const REMIND_AFTER_KEY = "remindAfter";
const ANSWERED_VERSIONS_KEPT = 16;
const ANSWERED_PACKAGES_KEPT = 64;

export interface UpdateOfferMemory {
  readonly answeredVersions: readonly string[];
  readonly answeredPackages: readonly string[];
  readonly packagesEnabled: boolean;
  readonly remindAfter?: string;
}

/** One answer: each field present is written, the others are left as they are. */
export interface UpdateOfferAnswer {
  readonly answeredVersion?: string;
  readonly answeredPackages?: readonly string[];
  readonly remindAfter?: string;
  readonly packagesEnabled?: boolean;
}

export interface UpdateOffer {
  read(): Promise<UpdateOfferMemory>;
  answer(answer: UpdateOfferAnswer): Promise<UpdateOfferMemory>;
}

/** The files the Updates plugin's server half kept, under the machine's data directory. */
export function updateOfferStorage(dataDir: string): PluginScopedStorage {
  return createPluginScopedStorage(dataDir, OFFER_STORAGE_ID);
}

export function createUpdateOffer(storage: Pick<PluginScopedStorage, "read" | "write">): UpdateOffer {
  const read = async (): Promise<UpdateOfferMemory> => {
    const [answeredVersions, answeredPackages, packagesEnabled, remindAfter] = await Promise.all([
      storage.read(ANSWERED_KEY),
      storage.read(ANSWERED_PACKAGES_KEY),
      storage.read(PACKAGES_ENABLED_KEY),
      storage.read(REMIND_AFTER_KEY),
    ]);
    return {
      answeredVersions: stringsFrom(answeredVersions),
      answeredPackages: stringsFrom(answeredPackages),
      packagesEnabled: packagesEnabled !== false,
      ...(typeof remindAfter === "string" ? { remindAfter } : {}),
    };
  };
  /** Answers arrive one at a time, so two pop-ups answering at once cannot drop each other's versions. */
  let writes: Promise<unknown> = Promise.resolve();
  const answer = (given: UpdateOfferAnswer): Promise<UpdateOfferMemory> => {
    const next = writes.then(async () => {
      const memory = await read();
      if (given.answeredVersion !== undefined) await storage.write(ANSWERED_KEY, withAnsweredVersion(memory.answeredVersions, given.answeredVersion));
      if (given.answeredPackages !== undefined) await storage.write(ANSWERED_PACKAGES_KEY, withAnsweredPairs(memory.answeredPackages, given.answeredPackages));
      if (given.remindAfter !== undefined) await storage.write(REMIND_AFTER_KEY, given.remindAfter);
      if (given.packagesEnabled !== undefined) await storage.write(PACKAGES_ENABLED_KEY, given.packagesEnabled);
      return await read();
    });
    writes = next.catch(() => undefined);
    return next;
  };
  return { read, answer };
}

/** The answered versions after one more, newest last, bounded so the record cannot grow without end. */
export function withAnsweredVersion(answered: readonly string[], version: string): string[] {
  return [...answered.filter((entry) => entry !== version), version].slice(-ANSWERED_VERSIONS_KEPT);
}

/** The answered pairs after some more, newest last, bounded so the record cannot grow without end. */
export function withAnsweredPairs(answered: readonly string[], pairs: readonly string[]): string[] {
  const settled = new Set(pairs);
  return [...answered.filter((entry) => !settled.has(entry)), ...settled].slice(-ANSWERED_PACKAGES_KEPT);
}

/** The answer a request carries, or why it carries none: every field is checked, an empty answer is refused. */
export function parseUpdateOfferAnswer(body: unknown): UpdateOfferAnswer | { readonly refused: string } {
  if (!isRecord(body)) return { refused: "The answer must be a JSON object." };
  const version = body["answeredVersion"];
  const pairs = body["answeredPackages"];
  const until = body["remindAfter"];
  const enabled = body["packagesEnabled"];
  if (version !== undefined && (typeof version !== "string" || version === "")) return { refused: "answeredVersion must be a version." };
  if (pairs !== undefined && (!Array.isArray(pairs) || pairs.length === 0 || !pairs.every((pair) => typeof pair === "string" && pair !== ""))) return { refused: "answeredPackages must list source@version pairs." };
  if (until !== undefined && (typeof until !== "string" || Number.isNaN(Date.parse(until)))) return { refused: "remindAfter must be a time." };
  if (enabled !== undefined && typeof enabled !== "boolean") return { refused: "packagesEnabled must be true or false." };
  const answer: UpdateOfferAnswer = {
    ...(typeof version === "string" ? { answeredVersion: version } : {}),
    ...(Array.isArray(pairs) ? { answeredPackages: pairs.filter((pair): pair is string => typeof pair === "string") } : {}),
    ...(typeof until === "string" ? { remindAfter: until } : {}),
    ...(typeof enabled === "boolean" ? { packagesEnabled: enabled } : {}),
  };
  return Object.keys(answer).length === 0 ? { refused: "The answer is empty." } : answer;
}

export function registerUpdateOfferRoutes(app: FastifyInstance, offer: UpdateOffer, prefix = "/api"): void {
  app.get(`${prefix}/pi-web/update/offer`, async () => memoryJson(await offer.read()));
  app.post(`${prefix}/pi-web/update/offer`, async (request, reply) => {
    const answer = parseUpdateOfferAnswer(request.body);
    if ("refused" in answer) return reply.code(400).send({ error: answer.refused });
    return memoryJson(await offer.answer(answer));
  });
}

function memoryJson(memory: UpdateOfferMemory): JsonValue {
  return {
    answeredVersions: [...memory.answeredVersions],
    answeredPackages: [...memory.answeredPackages],
    packagesEnabled: memory.packagesEnabled,
    ...(memory.remindAfter === undefined ? {} : { remindAfter: memory.remindAfter }),
  };
}

function stringsFrom(stored: unknown): string[] {
  return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === "string") : [];
}
