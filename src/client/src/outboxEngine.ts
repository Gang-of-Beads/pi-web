import type { DeviceOperation, OperationAppliedOutcome, OperationBatch, OperationBatchAnswer, OperationResult } from "../../shared/apiTypes";
import { HttpError } from "./api/http";
import { sendRefusedForGood } from "./messageLifecycle";
import { ackedThrough, confirmThrough, deviceId, storedDeviceId } from "./operationLog";
import { BrowserStorageWriteError } from "./browserStoragePressure";
import { delayAfter, driverMove, type DriverEffect, type DriverEvent, type DriverState } from "./outboxDriver";
import { classifyReadError, type ReadMiss } from "./sync/readPhase";
import { findOperation, loadPendingPrompts, lostAttachmentsTakeBack, OUTBOX_CHANGED_EVENT, outboxSessionKeyOf, outboxSessionKeys, prepareOutboxAttachments, referencedOutboxAttachments, savesFilesFirst, updateOperation, type OperationKind, type OperationScope, type PayloadLoad, type PendingPrompt, type RewriteOutcome } from "./pendingOutbox";
import { sweepOutboxAttachments } from "./outboxAttachmentStore";
import { takeoverWaitMs } from "./outboxPage";

/**
 * Sends every outbox of this browser, wherever the reader is (docs/design/message-states.md,
 * "Operations"). Each session's outbox has its own driver (outboxDriver.ts): its unanswered
 * operations go as one ordered batch, numbered from where the machine last said this device
 * stands, and the next batch goes only once the machine has answered. A batch nobody answered is
 * sent again, numbered the same; what the machine already ran it answers by identity.
 *
 * Every page of the browser runs an engine over the same outbox. A record is sent, and its answer
 * settled, by the page that wrote it; another page takes it over when its writer cannot
 * (outboxPage.ts, `takeoverWaitMs`). A page that hears the machine's word on an operation it does
 * not settle is told so (`overheard`), for what it shows of that operation itself.
 *
 * The engine owns sending and the outbox's records; what an answer means for the page - a row, a
 * composer, a command's result - is the effects' business, so the engine works the same for the
 * session on screen and for one the reader left.
 */

export interface OutboxEffects {
  /** An operation the machine applied, by its HTTP answer or its stream frame; called once per record. */
  applied(sessionKey: string, record: PendingPrompt, outcome: OperationAppliedOutcome): void;
  /** An operation the machine refused for good: it is cancelled, its words go back. */
  refused(sessionKey: string, record: PendingPrompt, reason: string): void;
  /**
   * The machine's word on an operation this page does not settle: another page of the browser
   * settled its record already, or is the one to. Nothing of the outbox changes; what this page
   * shows for the operation follows the word. Told on every path that hears it, so more than once.
   */
  overheard(sessionKey: string, word: OperationWord): void;
}

/** The machine's word on one operation, by its identity. */
export type OperationWord =
  | { readonly clientMessageId: string; readonly status: "applied"; readonly outcome: OperationAppliedOutcome }
  | { readonly clientMessageId: string; readonly status: "refused"; readonly reason: string };

/** The word a batch's result carries for a page that does not settle it; none for an operation the machine did not answer. */
const WORD_OF: Readonly<Record<OperationResult["status"], (result: OperationResult) => OperationWord | undefined>> = {
  applied: (result) => (result.status === "applied" ? { clientMessageId: result.clientMessageId, status: "applied", outcome: result.outcome } : undefined),
  refused: (result) => (result.status === "refused" ? { clientMessageId: result.clientMessageId, status: "refused", reason: result.error } : undefined),
  stopped: () => undefined,
  notAttempted: () => undefined,
};

export interface OutboxEngineDeps extends OutboxEffects {
  apply(scope: OperationScope, batch: OperationBatch): Promise<OperationBatchAnswer>;
  /** Create the session a scope still being created stands for and move its outbox to the session's id; false for a session the machine has. Throws when the start went unanswered. */
  startPending(scope: OperationScope): Promise<boolean>;
  /** Ready a record to travel - a message whose files go to the workspace is rewritten with their paths - and return it; the engine stores it. */
  prepare(record: PendingPrompt): Promise<PendingPrompt>;
  /** Something about the outboxes changed that the page shows: which sessions are sending, which machines are unanswered. */
  changed(): void;
  now?: () => number;
}

interface OutboxRun {
  state: DriverState;
  delay: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** When the requests now unanswered began - the creation, the files, the batch; undefined once anything was heard for this outbox. */
  unansweredSince: number | undefined;
  /** Why it is unanswered, as the app row words it: the machine not answering until a failure says more. */
  miss: ReadMiss;
  machineId: string;
  /** Batches carry one operation at a time after a batch was too large for the way to the machine. */
  oneAtATime: boolean;
  /** When the last batch went. */
  sentAt: number;
  /** How long the first operation was still its writer's to send when the outbox was last held; 0 when it is not held. */
  heldFor: number;
}

const MAX_BATCH_OPERATIONS = 32;
const HEARD_KICK_MS = 2000;
/** Above this many bytes of inline files a batch stops growing, so one large photo does not drag every message with it. */
const MAX_BATCH_FILE_BYTES = 4 * 1024 * 1024;
/** How often stored attachments nothing references any more are swept. */
const ATTACHMENT_SWEEP_MS = 60 * 60 * 1000;

export class OutboxEngine {
  private readonly runs = new Map<string, OutboxRun>();
  private readonly now: () => number;
  private started = false;
  /** Periodic cleanup of stored attachments nothing references, for a page left open for days. */
  private sweepTimer: number | undefined;

  constructor(private readonly deps: OutboxEngineDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Begin sending everything this browser holds, and keep listening for writes here and in other tabs. */
  start(): void {
    if (this.started) return;
    this.started = true;
    window.addEventListener(OUTBOX_CHANGED_EVENT, this.onChanged);
    window.addEventListener("storage", this.onStorage);
    window.addEventListener("online", this.kickAll);
    sweepAttachments();
    // Surface backed up: the browser's attachment store, which nothing else cleans while the page stays open (ATTACHMENT_SWEEP_MS).
    this.sweepTimer = window.setInterval(sweepAttachments, ATTACHMENT_SWEEP_MS);
    this.kickAll();
  }

  stop(): void {
    this.started = false;
    window.removeEventListener(OUTBOX_CHANGED_EVENT, this.onChanged);
    window.removeEventListener("storage", this.onStorage);
    window.removeEventListener("online", this.kickAll);
    window.clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
    for (const run of this.runs.values()) clearTimeout(run.timer);
    this.runs.clear();
  }

  /** The link may be back, or the page came into view: every outbox sends now. */
  readonly kickAll = (): void => {
    for (const sessionKey of outboxSessionKeys()) this.drive(sessionKey, "kick");
  };

  kick(sessionKey: string): void {
    this.drive(sessionKey, "kick");
  }

  /**
   * Something came from this machine, so the link to it works: an outbox waiting out its resend
   * wait sends now (owner, 2026-10-14: the probe "can be triggered by events"). At most once per
   * `HEARD_KICK_MS`, so a stream that keeps talking while one request path stays broken does not
   * turn into a send per frame.
   */
  heardFrom(machineId: string): void {
    const now = this.now();
    for (const [sessionKey, run] of this.runs) {
      if (run.machineId === machineId && run.state === "waiting" && run.heldFor === 0 && now - run.sentAt >= HEARD_KICK_MS) this.drive(sessionKey, "kick");
    }
  }

  /**
   * Each outbox with a batch nobody has answered yet: since the batch was first sent, however many
   * times it was sent again (the row's "Trying to sync", owner 2026-10-14).
   */
  unanswered(): readonly { machineId: string; since: number; miss: ReadMiss }[] {
    return [...this.runs.values()].flatMap((run) => (run.unansweredSince === undefined ? [] : [{ machineId: run.machineId, since: run.unansweredSince, miss: run.miss }]));
  }

  /**
   * The stream confirmed one of this device's operations: the second path of the
   * acknowledgement, so a lost HTTP answer costs nothing. Only an operation still waiting under
   * that number is settled, and only by a page that sends it; the HTTP answer that may follow
   * finds it gone. A page that does not settle it - the record is gone, or is another page's -
   * still hears the word.
   */
  streamApplied(sessionKey: string, frame: { deviceId: string; seq: number; operationSeq?: number; clientMessageId?: string; outcome: OperationAppliedOutcome; appliedThrough: number }): void {
    if (frame.deviceId !== storedDeviceId() || frame.clientMessageId === undefined) return;
    confirmThrough(sessionKey, frame.appliedThrough);
    this.heard(sessionKey);
    const record = findOperation(sessionKey, frame.clientMessageId);
    if (record === undefined || takeoverWaitMs(record.writer, this.now()) > 0) {
      this.deps.overheard(sessionKey, { clientMessageId: frame.clientMessageId, status: "applied", outcome: frame.outcome });
      return;
    }
    if (record.seq !== (frame.operationSeq ?? frame.seq)) return;
    this.deps.applied(sessionKey, record, frame.outcome);
    this.deps.changed();
  }

  private readonly onChanged = (event: Event): void => {
    const sessionKey: unknown = event instanceof CustomEvent ? event.detail : undefined;
    if (typeof sessionKey === "string") this.drive(sessionKey, "kick");
    this.deps.changed();
  };

  private readonly onStorage = (event: StorageEvent): void => {
    const sessionKey = event.key === null ? undefined : outboxSessionKeyOf(event.key);
    if (sessionKey !== undefined) this.drive(sessionKey, "kick");
    if (sessionKey !== undefined || event.key === null) this.deps.changed();
  };

  private runOf(sessionKey: string): OutboxRun {
    const existing = this.runs.get(sessionKey);
    if (existing !== undefined) return existing;
    const machineId = sessionKey.split(":")[0] ?? "local";
    const created: OutboxRun = { state: "idle", delay: 0, timer: undefined, unansweredSince: undefined, miss: { kind: "machine-unanswering", machineId }, machineId, oneAtATime: false, sentAt: 0, heldFor: 0 };
    this.runs.set(sessionKey, created);
    return created;
  }

  private drive(sessionKey: string, event: DriverEvent): void {
    if (!this.started) return;
    const run = this.runOf(sessionKey);
    const move = driverMove(run.state, event);
    run.state = move.to;
    run.delay = delayAfter(move.delay, run.delay);
    this.effects[move.effect](sessionKey, run);
  }

  private readonly effects: Readonly<Record<DriverEffect, (sessionKey: string, run: OutboxRun) => void>> = {
    sendBatch: (sessionKey) => { void this.sendBatch(sessionKey); },
    wait: (sessionKey, run) => {
      clearTimeout(run.timer);
      run.timer = setTimeout(() => { this.drive(sessionKey, "elapsed"); }, run.delay);
    },
    hold: (sessionKey, run) => {
      clearTimeout(run.timer);
      run.timer = setTimeout(() => { this.drive(sessionKey, "elapsed"); }, run.heldFor);
    },
    none: (sessionKey, run) => {
      clearTimeout(run.timer);
      if (run.state === "idle") this.forget(sessionKey, run);
    },
  };

  private forget(sessionKey: string, run: OutboxRun): void {
    const hadClaim = run.unansweredSince !== undefined;
    this.runs.delete(sessionKey);
    if (hadClaim) this.deps.changed();
  }

  /** Nothing of this outbox stands unanswered: the machine was heard on it, or it is held for the page that wrote its first operation. */
  private heard(sessionKey: string): void {
    const run = this.runs.get(sessionKey);
    if (run?.unansweredSince === undefined) return;
    run.unansweredSince = undefined;
    this.deps.changed();
  }

  /** One batch of a session's outbox; what it came to is the driver's next event. */
  private async sendBatch(sessionKey: string): Promise<void> {
    const records = loadPendingPrompts(sessionKey);
    const head = records[0];
    if (head === undefined) {
      this.drive(sessionKey, "drained");
      return;
    }
    const run = this.runOf(sessionKey);
    run.heldFor = takeoverWaitMs(head.writer, this.now());
    if (run.heldFor > 0) {
      this.heard(sessionKey);
      this.drive(sessionKey, "held");
      return;
    }
    const claimedNow = run.unansweredSince === undefined;
    if (claimedNow) {
      run.unansweredSince = this.now();
      run.machineId = head.scope.machineId;
      run.miss = { kind: "machine-unanswering", machineId: head.scope.machineId };
    }
    const unclaim = (): void => { if (claimedNow) run.unansweredSince = undefined; };
    let sentHead = head;
    try {
      if (await this.deps.startPending(head.scope)) {
        this.heard(sessionKey);
        this.drive(sessionKey, "drained");
        this.kickAll();
        return;
      }
      const batch = await this.batchOf(sessionKey, records);
      if (batch === undefined) {
        unclaim();
        this.drive(sessionKey, "answered");
        return;
      }
      sentHead = batch.records[0] ?? head;
      if (run.miss.kind === "attachments-unreadable") run.miss = { kind: "machine-unanswering", machineId: head.scope.machineId };
      run.sentAt = this.now();
      const answer = await this.deps.apply(head.scope, batch.request);
      this.heard(sessionKey);
      this.settle(sessionKey, batch.records, answer);
      this.drive(sessionKey, "answered");
    } catch (error) {
      const failure = batchFailure(error, run.oneAtATime);
      if (RELEASES_CLAIM[failure]) unclaim();
      this.drive(sessionKey, this.afterFailure[failure](sessionKey, run, sentHead, error));
    }
    this.deps.changed();
  }

  /**
   * The next batch: numbered from where the machine last said this device stands, each record
   * stored with its number before it goes. Only the head is prepared, so a failure to save files is
   * always the head's; a later record that saves files first ends the batch before it, and so does
   * one that is still another page's to send: that page carries it once what is before it is
   * answered. The batch
   * ends, too, at a record that changed while it was read - a message withdrawn into its take-back -
   * and is undefined when even the head did, so the next round reads it again. Storage that refuses
   * the number fails the batch, which waits and tries again, rather than going round at once. A
   * message whose attachments are gone from this browser goes as the take-back that asks the
   * machine about it (lostAttachmentsTakeBack). One whose attachments are unreadable for now ends
   * the batch before it; at the head it waits, and the run stays claimed, so the app row says why
   * nothing moves.
   */
  private async batchOf(sessionKey: string, records: readonly PendingPrompt[]): Promise<{ records: PendingPrompt[]; request: OperationBatch } | undefined> {
    const acked = ackedThrough(sessionKey);
    const limit = this.runOf(sessionKey).oneAtATime ? 1 : MAX_BATCH_OPERATIONS;
    const numbered: PendingPrompt[] = [];
    const now = this.now();
    let bytes = 0;
    for (const record of records) {
      const size = fileBytes(record);
      if (numbered.length >= limit || (numbered.length > 0 && (bytes + size > MAX_BATCH_FILE_BYTES || savesFilesFirst(record) || takeoverWaitMs(record.writer, now) > 0))) break;
      const loaded: PayloadLoad = CARRIES_FILES[record.kind] ? await prepareOutboxAttachments(record) : { kind: "ready", record };
      const outgoing = SENDS_AS[loaded.kind](loaded.record);
      if (outgoing === undefined) {
        if (numbered.length > 0) break;
        throw new OutboxPayloadUnreadableError();
      }
      const prepared = numbered.length === 0 ? await this.deps.prepare(outgoing) : outgoing;
      const seq = acked + 1 + numbered.length;
      const stamped = prepared.seq === seq ? prepared : { ...prepared, seq };
      if (stamped !== record && REWRITE_ENDS_BATCH[updateOperation(sessionKey, stamped, undefined, record)]()) break;
      numbered.push(stamped);
      bytes += size;
    }
    if (numbered.length === 0) return undefined;
    return { records: numbered, request: { deviceId: deviceId(), ackedThrough: acked, operations: numbered.map(deviceOperation) } };
  }

  /**
   * Apply the machine's answer to the records it names; anything not applied stays for the next
   * batch. A record that is gone was settled on another path - this page's stream, or another page
   * that took the batch over - and the answer is then only its word, for what this page shows.
   */
  private settle(sessionKey: string, records: readonly PendingPrompt[], answer: OperationBatchAnswer): void {
    confirmThrough(sessionKey, answer.standing.appliedThrough);
    this.runOf(sessionKey).oneAtATime = false;
    for (const result of answer.results) {
      const sent = records.find((record) => record.clientMessageId === result.clientMessageId);
      if (sent === undefined) continue;
      const record = findOperation(sessionKey, sent.clientMessageId);
      if (record === undefined) {
        const word = WORD_OF[result.status](result);
        if (word !== undefined) this.deps.overheard(sessionKey, word);
        continue;
      }
      if (record.seq !== result.seq) continue;
      this.resultEffects[result.status](sessionKey, record, result);
    }
  }

  private readonly resultEffects: Readonly<Record<OperationResult["status"], (sessionKey: string, record: PendingPrompt, result: OperationResult) => void>> = {
    applied: (sessionKey, record, result) => { if (result.status === "applied") this.deps.applied(sessionKey, record, result.outcome); },
    refused: (sessionKey, record, result) => { if (result.status === "refused") this.deps.refused(sessionKey, record, result.error); },
    stopped: (sessionKey, _record, result) => { if (result.status === "stopped") confirmThrough(sessionKey, result.appliedThrough); },
    notAttempted: () => undefined,
  };

  /**
   * A batch that got no answer goes again after the wait. One the way to the machine refused as too
   * large goes again at once, one operation at a time: a 413 is an answer - something on the way
   * read the request and said no - so it does not wait. A single operation it still refuses, or a
   * batch the machine could not read, cancels its head, so one bad record can never hold the outbox
   * forever. A head whose attachments this browser cannot read now waits like an unanswered batch,
   * and its claim names the cause.
   */
  private readonly afterFailure: Readonly<Record<BatchFailure, (sessionKey: string, run: OutboxRun, head: PendingPrompt, error: unknown) => DriverEvent>> = {
    tooLarge: (_sessionKey, run) => {
      run.oneAtATime = true;
      return "answered";
    },
    storage: () => "unanswered",
    payloadUnreadable: (_sessionKey, run, head) => {
      run.miss = { kind: "attachments-unreadable", machineId: head.scope.machineId };
      return "unanswered";
    },
    unanswered: (_sessionKey, run, _head, error) => {
      const outcome = classifyReadError(error);
      if (outcome.kind === "miss") run.miss = outcome.miss;
      return "unanswered";
    },
    refused: (sessionKey, _run, head, error) => {
      this.heard(sessionKey);
      this.deps.refused(sessionKey, head, error instanceof Error ? error.message : String(error));
      return "answered";
    },
  };
}

function sweepAttachments(): void {
  void sweepOutboxAttachments(() => referencedOutboxAttachments()).catch(() => { console.warn("PI WEB attachment cleanup deferred"); });
}

/** What a failed batch came to; see afterFailure. */
type BatchFailure = "tooLarge" | "storage" | "payloadUnreadable" | "unanswered" | "refused";

function batchFailure(error: unknown, oneAtATime: boolean): BatchFailure {
  if (error instanceof HttpError && error.status === 413 && !oneAtATime) return "tooLarge";
  if (error instanceof OutboxStorageError || error instanceof BrowserStorageWriteError) return "storage";
  if (error instanceof OutboxPayloadUnreadableError) return "payloadUnreadable";
  return sendRefusedForGood(error) ? "refused" : "unanswered";
}

/** Nothing went to the machine when storage refused, so the row claims no machine; every other failure keeps its claim. */
const RELEASES_CLAIM: Readonly<Record<BatchFailure, boolean>> = {
  tooLarge: false,
  storage: true,
  payloadUnreadable: false,
  unanswered: false,
  refused: false,
};

/** Which operations carry attachment bytes to the machine; a take-back keeps its words' copy here, for when they come back. */
const CARRIES_FILES: Readonly<Record<OperationKind, boolean>> = {
  message: true,
  takeBack: false,
  command: false,
  shell: false,
};

/** What a record goes to the machine as, by what reading its attachments came to: itself, the take-back that asks about it when they are gone, or nothing yet while they are unreadable. */
const SENDS_AS: Readonly<Record<PayloadLoad["kind"], (record: PendingPrompt) => PendingPrompt | undefined>> = {
  ready: (record) => record,
  absent: lostAttachmentsTakeBack,
  unreadable: () => undefined,
};

/** The head's attachments are in IndexedDB, which cannot be read now; nothing is sent. */
class OutboxPayloadUnreadableError extends Error {
  constructor() {
    super("This browser cannot read the message's attachments now.");
    this.name = "OutboxPayloadUnreadableError";
  }
}

/**
 * Storage refused to record a batch's numbers: the batch is not sent and waits like one
 * unanswered. Nothing went to the machine, so it claims no machine on the row.
 */
class OutboxStorageError extends Error {
  constructor() {
    super("This browser could not store the batch's numbers (its storage is full or unavailable).");
    this.name = "OutboxStorageError";
  }
}

/** Whether a rewrite's outcome ends the batch before that record: only a record that became another operation does. */
const REWRITE_ENDS_BATCH: Readonly<Record<RewriteOutcome, () => boolean>> = {
  written: () => false,
  changed: () => true,
  failed: () => { throw new OutboxStorageError(); },
};

function fileBytes(record: PendingPrompt): number {
  if (!CARRIES_FILES[record.kind]) return 0;
  if (record.attachmentRef !== undefined) return record.attachmentRef.dataCharacters;
  return (record.attachments ?? []).reduce((total, attachment) => total + ("data" in attachment && typeof attachment.data === "string" ? attachment.data.length : 0), 0);
}

const OPERATION_OF: Readonly<Record<PendingPrompt["kind"], (record: PendingPrompt, seq: number) => DeviceOperation>> = {
  message: (record, seq) => ({
    kind: "message",
    seq,
    clientMessageId: record.clientMessageId,
    text: record.text,
    ...(record.behavior === undefined ? {} : { streamingBehavior: record.behavior }),
    ...(record.attachments === undefined || record.attachments.length === 0 ? {} : { attachments: record.attachments }),
    sentAt: record.at,
    ...(record.via === undefined ? {} : { via: record.via }),
  }),
  takeBack: (record, seq) => ({ kind: "takeBack", seq, clientMessageId: record.clientMessageId, target: record.takeBackOf ?? "", text: record.text, ...(record.behavior === undefined ? {} : { lane: record.behavior }) }),
  command: (record, seq) => ({ kind: "command", seq, clientMessageId: record.clientMessageId, text: record.text.trim(), ...(record.extensionOnly === undefined ? {} : { extensionOnly: record.extensionOnly }) }),
  shell: (record, seq) => ({ kind: "shell", seq, clientMessageId: record.clientMessageId, text: record.text }),
};

function deviceOperation(record: PendingPrompt): DeviceOperation {
  return OPERATION_OF[record.kind](record, record.seq ?? 0);
}
