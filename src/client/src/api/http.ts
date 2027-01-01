import { isRecord } from "../../../shared/unknownValues";
import { resolveAppUrl } from "../appUrl";
import { machineIdFromUrl, reportTransportReachable } from "./transportHealth";
import { deadlineSignal, fetchNamingLinkFailure, MACHINE_READ_DEADLINE_MS, NetworkError, REQUEST_TIMEOUT_MS, RequestTimeoutError, timeoutForBody } from "./requestDeadline";
import { directMachines, directMachineUrl } from "../directMachineUrl";
import { machineRoutes, PAGE_NOT_APPROVED_CODE } from "../machineRoutes";
import type { TransportClaim } from "./transportClaim";
import { dedupeKey, shareInFlight } from "./inFlight";
import { watchedFetch } from "./ackWatch";
import { ACCESS_REQUIRED_CODE, ROUTE_MISSING_CODE, TRANSPORT_FAILURES, type TransportFailure } from "../../../shared/apiTypes";
import { signInPageUrl } from "./urls";
import { launch, machineReadGate, type GatedRead, type MachineReadKind } from "./machineReadGate";

/**
 * Who answered with the error, when it is known. Only PI WEB's gateway names
 * the machine it failed for in its body; a proxy in front of PI WEB answering
 * for a remote machine's URL says nothing about that machine. A machine this
 * browser reaches itself has no gateway: this browser saw it not answer.
 */
export type HttpErrorOrigin = "gateway" | "this-browser";

export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly machineId?: string, readonly answeredBy?: HttpErrorOrigin, readonly code?: string, readonly transport?: TransportClaim) {
    super(message);
    this.name = "HttpError";
  }
}

export type TransportObservation = "application" | "isolated";

/** Who waits on a read: the reader, on the ordinary budget, or nobody, when the page reads about a machine on its own. */
export type ReadAsker = "reader" | "background";

export function request<T>(url: string, parse: (value: unknown) => T, init?: RequestInit, observation: TransportObservation = "application", onWire?: () => void): Promise<T> {
  return requestWithin(timeoutForBody(init?.body), url, parse, init, observation, onWire, WIRE_FOR.reader);
}

/**
 * A read the page makes on its own about a machine (r156): it gives up at the machine read deadline,
 * so a machine that does not answer holds one of the browser's few connections to the server no
 * longer than the Machines list's check waits. It goes on the wire through the machine read gate
 * (machineReadGate.ts), and its deadline counts from there. What it gave up on stays unknown to its caller.
 */
export function machineRead<T>(url: string, parse: (value: unknown) => T, init?: RequestInit, observation: TransportObservation = "application", onWire?: () => void): Promise<T> {
  return requestWithin(MACHINE_READ_DEADLINE_MS, url, parse, init, observation, onWire, WIRE_FOR.background);
}

/** A request the machine may take minutes to answer (a project rename rewrites every session file of the project), on the reader's wire with its own deadline. */
export function requestAllowing<T>(timeoutMs: number, url: string, parse: (value: unknown) => T, init?: RequestInit): Promise<T> {
  return requestWithin(timeoutMs, url, parse, init, "application", undefined, WIRE_FOR.reader);
}

/**
 * The read for each asker. Reads share a flight only with reads on the same budget, so a read the
 * reader starts never inherits a background read's deadline, or the other way round.
 */
export const READ_FOR: Readonly<Record<ReadAsker, typeof request>> = { reader: request, background: machineRead };

/** Each asker's deadline, for the few reads that read the response themselves instead of through READ_FOR. */
export const READ_DEADLINE_FOR: Readonly<Record<ReadAsker, number>> = { reader: REQUEST_TIMEOUT_MS, background: MACHINE_READ_DEADLINE_MS };

/** How a request goes on the wire for each asker: the reader's at once, the page's own through the machine read gate. */
type ReadWire = <T>(read: GatedRead, start: () => Promise<T>) => Promise<T>;

/** Each asker's way to the wire, for the reads that read the response themselves and for request/machineRead. */
export const WIRE_FOR: Readonly<Record<ReadAsker, ReadWire>> = {
  reader: launch,
  background: (read, start) => machineReadGate.send(read, start),
};

/**
 * A read in isolation goes first: the Machines list check and the session socket's access probe
 * (sessionSocket.ts) both read `runtime` that way. Every other gated read is the page's own.
 */
const READ_KIND_OF: Readonly<Record<TransportObservation, MachineReadKind>> = { application: "read", isolated: "check" };

async function requestWithin<T>(timeoutMs: number, url: string, parse: (value: unknown) => T, init: RequestInit | undefined, observation: TransportObservation, onWire: (() => void) | undefined, wire: ReadWire): Promise<T> {
  // Reads for the same url share one round trip while it is unsettled; each
  // caller then parses the same body with its own parser. Writes never share:
  // two sends that look identical are two messages, and what makes a repeat
  // safe lives in the daemon's operation ledger, not in a client-side map. A
  // caller that brought its own abort signal keeps its own request, because
  // sharing would let one caller's cancellation settle another's read, and an
  // isolated read (a machine probe) never shares, so a probe never adopts an
  // application read's result or the other way round. The budget is part of
  // the key: a read only joins a flight that gives up when it would, and so is
  // the way the read goes: one waiting on a machine's own address does not hold
  // up the same read once this PI WEB forwards it. A caller
  // waiting to hear when its read goes on the wire keeps its own request too.
  const readKey = observation === "application" && (init?.signal === undefined || init.signal === null) && onWire === undefined ? dedupeKey(url, init?.method) : undefined;
  const shareKey = readKey === undefined ? undefined : `${readKey} by ${routingOf(url)} within ${String(timeoutMs)}`;
  const body = await shareInFlight(shareKey, () => fetchBody(url, init, observation, timeoutMs, onWire, wire));
  return parse(body);
}

/**
 * One request through its way to the wire. A machine this browser reaches itself that did not
 * answer is named as such outside the gate, so the gate sees the deadline the read ended on.
 */
async function fetchBody(url: string, init: RequestInit | undefined, observation: TransportObservation, timeoutMs: number, onWire: (() => void) | undefined, wire: ReadWire): Promise<unknown> {
  const sent = { to: routingOf(url) };
  try {
    return await wire({ url, kind: READ_KIND_OF[observation], signal: init?.signal, onWire }, () => {
      sent.to = routingOf(url);
      return fetchAnswer(url, init, observation, timeoutMs, sent.to);
    });
  } catch (error) {
    throw (await UNANSWERED_BY[sent.to](url, init, error)) ?? error;
  }
}

/**
 * One request, bounded end to end: the deadline covers the body as well as the headers.
 * Headers can arrive at once while the body stalls, and a deadline that ended at the headers
 * left a panel "Reading…" for as long as the body took - measured at 47 s on a 30 s deadline.
 */
async function fetchAnswer(url: string, init: RequestInit | undefined, observation: TransportObservation, timeoutMs: number, routedTo: RequestRouting): Promise<unknown> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  // Every request settles. Without a deadline a hung fetch never resolves and
  // never rejects, so a caller's `finally` never runs and whatever it set while
  // waiting - a loading flag, a spinner, a disabled button - stays set for the
  // life of the page. Those were fixed one at a time as ownership bugs; the
  // flags were owned correctly and the thing meant to clear them never came
  // back.
  const deadline = deadlineSignal(timeoutMs, init?.signal);
  try {
    const fetchResponse = () => fetchNamingLinkFailure(resolveAppUrl(url), { ...init, headers, signal: deadline.signal });
    const response = await (observation === "isolated" ? fetchResponse() : watchedFetch(fetchResponse, { upload: init?.body instanceof FormData, callerAborted: () => init?.signal?.aborted === true }));
    return await readResponse(url, response, observation, routedTo);
  } catch (error) {
    // An abort that was ours is a deadline, and says so. An abort the caller
    // asked for is theirs and is passed through unchanged, and so is a status
    // the server did answer with.
    if (error instanceof HttpError) throw error;
    throw deadline.signal.aborted && init?.signal?.aborted !== true ? new RequestTimeoutError(url, timeoutMs) : error;
  } finally {
    deadline.done();
  }
}

const READ_METHODS = new Set(["GET", "HEAD"]);

/**
 * A request that a machine this browser reaches itself did not answer: that machine is out of reach
 * from this device, not this page's own link (browser-direct-machines.md, "Reachability"). The
 * machine is asked why, since a browser reports one that has not approved this page's address like
 * one that is gone, and from then on this PI WEB forwards for an Auto machine; one forwarded since
 * the request was sent is not asked again. A read is shaped as the gateway's machine-unreachable
 * claim (504, machineId, transport), so the app row names that machine, or as a stated refusal the
 * row shows in words. A write keeps its own failure, whose outcome is unknown and which the send
 * ledger judges by its type.
 */
async function directMachineSilence(url: string, init: RequestInit | undefined, error: unknown): Promise<HttpError | undefined> {
  if (!(error instanceof NetworkError) && !(error instanceof RequestTimeoutError)) return undefined;
  const machineId = machineIdFromUrl(url);
  if (machineId === undefined) return undefined;
  const asked = machineRoutes.isForwarded(machineId) ? undefined : machineRoutes.ask(machineId);
  if (!READ_METHODS.has((init?.method ?? "GET").toUpperCase())) return undefined;
  if (await asked === "not-approved" && !machineRoutes.isForwarded(machineId)) return new HttpError(`This machine has not approved this page's address, ${location.origin}. Choose Connection… in its menu to request access, or to switch it to Auto.`, 502, machineId, "this-browser", PAGE_NOT_APPROVED_CODE);
  return new HttpError("This browser cannot reach the machine.", 504, machineId, "this-browser", undefined, "machine-unreachable");
}

/** This PI WEB did not reach the machine it forwards to; the failure stands, and an Auto machine is asked whether this browser does. */
function forwardedMachineSilence(url: string, _init: RequestInit | undefined, error: unknown): Promise<undefined> {
  const machineId = machineIdFromUrl(url);
  if (machineId !== undefined && error instanceof HttpError && error.transport === "machine-unreachable") machineRoutes.connectionLost(machineId);
  return Promise.resolve(undefined);
}

const UNANSWERED_BY: Readonly<Record<RequestRouting, (url: string, init: RequestInit | undefined, error: unknown) => Promise<HttpError | undefined>>> = {
  "this-server": forwardedMachineSilence,
  "direct-machine": directMachineSilence,
};

async function readResponse(url: string, response: Response, observation: TransportObservation, routedTo: RequestRouting): Promise<unknown> {
  // The server answered - a 500 from it disproves "the link is down" just as
  // much as a 200 does - so an application read reports the link reachable
  // before the status is judged; an isolated probe read does not, so a probe
  // answer cannot mark the app-wide link reachable.
  if (observation === "application") reportTransportReachable(url);
  if (!response.ok) {
    const body: unknown = await response.json().catch((): unknown => ({}));
    // The gateway answers with its own label plus the evidence (detail) and
    // the machine it failed for - a transport claim that names its machine.
    const fields = isRecord(body) ? body : {};
    const label = typeof fields["error"] === "string" ? fields["error"] : response.statusText;
    const detail = typeof fields["detail"] === "string" ? fields["detail"] : undefined;
    // A body without a machineId is still a claim about the machine the URL
    // names: the local proxy's 502 speaks about that machine's daemon, and
    // without the fallback it lands as a page claim that any other machine's
    // success would erase.
    const namedMachineId = typeof fields["machineId"] === "string" ? fields["machineId"] : undefined;
    const machineId = namedMachineId ?? machineIdFromUrl(url);
    const text = detail === undefined || detail === "" ? label : `${label} (${detail})`;
    const missing = routeMissingCode(response.status, body);
    if (missing !== undefined) throw new HttpError(ROUTE_MISSING_WORDS, response.status, machineId, undefined, missing);
    const accessRequired = response.status === 401 && errorCode(body) === ACCESS_REQUIRED_CODE ? routedTo : undefined;
    if (accessRequired !== undefined) throw ACCESS_REQUIRED_ANSWER[accessRequired](response, machineId);
    throw new HttpError(apiErrorMessage({ error: text }) ?? text, response.status, machineId, namedMachineId === undefined ? undefined : "gateway", errorCode(body), transportFailureOf(body));
  }
  if (answeredWithPage(response)) throw new HttpError(PAGE_ANSWERED_WORDS, 404, machineIdFromUrl(url), undefined, ROUTE_MISSING_CODE);
  const body: unknown = await response.json();
  return body;
}

/**
 * Where a request was routed, which decides who asked for an access token when it is refused with
 * `access-required` (docs/install.md, "Require an access token"), rather than the answer's origin: a machine this browser reaches itself may share
 * this page's origin under another prefix, and its sign-in page is not this server's. Only a request
 * this server answered means "sign in here": a gateway never passes a remote's refusal through, and
 * a page cannot sign in to a machine it reaches directly.
 */
type RequestRouting = "this-server" | "direct-machine";

/**
 * Where a request went, decided when it is sent: the roster can change before the answer arrives
 * (removing a machine this browser reaches itself drops it from the roster while a last request to it
 * is in flight), and a late answer must still be read as that machine's.
 */
function routingOf(url: string): RequestRouting {
  return directMachineUrl(url, directMachines()) === undefined ? "this-server" : "direct-machine";
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

let signInRequested = false;

/** Drafts and outboxes are already in IndexedDB, so leaving for the sign-in page loses nothing. */
const ACCESS_REQUIRED_ANSWER: Readonly<Record<RequestRouting, (response: Response, machineId: string | undefined) => HttpError>> = {
  "this-server": (response, machineId) => {
    if (!signInRequested) {
      signInRequested = true;
      location.assign(signInPageUrl(location.search));
    }
    return new HttpError("PI WEB asks you to sign in.", response.status, machineId, undefined, ACCESS_REQUIRED_CODE);
  },
  "direct-machine": (response, machineId) => new HttpError(
    `${originOf(response.url) ?? "This machine"} requires an access token that this page does not have or that is no longer the machine's. Choose Connection… in the machine's menu and paste its current token.`,
    response.status,
    machineId,
    undefined,
    ACCESS_REQUIRED_CODE,
  ),
};

/** What a page says when the machine it asked is older than the page and has no such route. */
export const ROUTE_MISSING_WORDS = "This machine runs an older PI WEB that cannot do this yet. Update PI WEB there and restart its session daemon.";

/** The same when a web page came back: an older PI WEB's answer to a route it lacks, a proxy's sign-in page, and any answer of an address that is not PI WEB's. */
const PAGE_ANSWERED_WORDS = "This machine answered with a web page instead of data. Reload the page if you have to sign in again. Otherwise its address is not PI WEB's, or its PI WEB is too old for this: check the address, or update PI WEB there and restart its session daemon.";

/**
 * A machine whose web process predates a route answers its path with the app's own page, at 200: the
 * document, not data. Read as JSON it threw a parse error that the page showed as it was.
 */
function answeredWithPage(response: Response): boolean {
  return (response.headers.get("content-type") ?? "").includes("text/html");
}

/** Old Fastify hosts lack the typed code. Accept only the framework's exact missing-route envelope, never an ordinary resource 404. */
function routeMissingCode(status: number, body: unknown): typeof ROUTE_MISSING_CODE | undefined {
  if (status !== 404 || !isRecord(body)) return undefined;
  if (body["code"] !== undefined) return body["code"] === ROUTE_MISSING_CODE ? ROUTE_MISSING_CODE : undefined;
  const message = body["message"];
  return body["statusCode"] === 404 && body["error"] === "Not Found" && typeof message === "string" && /^Route (?:GET|POST|PUT|DELETE|PATCH):\/\S+ not found$/u.test(message) ? ROUTE_MISSING_CODE : undefined;
}

/** The typed code an error body names, such as the daemon's missing session (object model §1.6). */
export function errorCode(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const code = value["code"];
  return typeof code === "string" ? code : undefined;
}

/** The `transport` field of an error body (B16), when it names one this page knows. */
export function transportFailureOf(value: unknown): TransportFailure | undefined {
  if (!isRecord(value)) return undefined;
  const transport = value["transport"];
  return TRANSPORT_FAILURES.find((failure) => failure === transport);
}

/** The `error` text of an API failure body, when it carries one. */
export function apiErrorMessage(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  return typeof value["error"] === "string" ? value["error"] : undefined;
}

