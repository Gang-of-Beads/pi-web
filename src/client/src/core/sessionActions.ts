import type { SessionChange, SessionCopy, SessionTarget, Sessions } from "../../../core.js";
import { getString } from "../../../shared/unknownValues";
import type { SessionInfo } from "../api";
import { sessionPinsApi } from "../api/clients";
import { selectedMachineId } from "../controllers/types";
import { failedAnswer, type InstantAnswer } from "../instantActions";
import { describeError } from "../notice";
import { isPendingStartSessionInfo } from "../sessionPersistence";
import { sessionLocationVerdict } from "../sessionLocationVerdict";
import type { ClientRuntime } from "../runtime/clientRuntime";

type Action = "archive" | "restore" | "deleteArchived";
type Client = Pick<ClientRuntime, "state" | "directory" | "sessionBoards" | "sessions" | "sessionUnread" | "pins">;
interface Target { machineId: string; session: SessionInfo }

/** A remembered board is for drawing only. Check the directory as well as the session id before accepting a change. */
function resolve(client: Client, target: unknown): Target | undefined {
  const machineId = getString(target, "machineId") ?? "";
  const sessionId = getString(target, "sessionId") ?? "";
  const cwd = getString(target, "cwd") ?? "";
  if (machineId === "" || sessionId === "" || cwd === "" || client.directory.membership(machineId) !== "listed") return undefined;
  const selected = selectedMachineId(client.state) === machineId ? client.state.selectedSession : undefined;
  const live = client.sessionBoards.answer(machineId) !== "none" && client.sessionBoards.readState(machineId).fact === "none";
  const session = selected?.id === sessionId ? selected : live ? client.directory.knownSession(machineId, sessionId) : undefined;
  if (session?.cwd !== cwd || isPendingStartSessionInfo(session)) return undefined;
  return { machineId, session };
}

const unavailable = { kind: "unavailable" } as const;
const done = { kind: "done" } as const;

function outcome(answer: InstantAnswer, id: string): SessionChange {
  if (answer.doneIds.includes(id)) return done;
  const refusal = answer.refused.find(row => row.id === id);
  return refusal === undefined ? { kind: "unconfirmed", reason: "The machine did not confirm this change." } : { kind: "refused", reason: refusal.reason };
}

/** Keep the official UI's optimistic moves and Undo window out of the machine operations. */
export function sessionActions(client: Client, signal: AbortSignal): Omit<Sessions, "marks" | "refreshMarks" | "onDidChangeMarks"> {
  const { sessions, sessionBoards, sessionUnread, pins } = client;
  const refresh = (machineId: string) => {
    if (!signal.aborted && client.directory.membership(machineId) === "listed") void sessionBoards.read(machineId, { force: true }).catch(() => undefined);
  };
  async function onSession<T extends SessionChange | SessionCopy>(target: SessionTarget, action: (target: Target) => Promise<T>): Promise<T | Exclude<SessionChange, { kind: "done" }>> {
    if (signal.aborted) return { kind: "left" };
    const known = resolve(client, target);
    if (known === undefined) return unavailable;
    try {
      return await action(known);
    } catch (error) {
      return { kind: "unconfirmed", reason: describeError(error) };
    }
  }

  const change = (target: SessionTarget, action: Action) => onSession(target, async ({ session, machineId }) => {
    if ((session.archived === true) === (action === "archive")) return unavailable;
    const send = {
      archive: () => sessions.archiveSessions([session], machineId),
      restore: () => sessions.restoreSessions([session], machineId),
      deleteArchived: () => sessions.deleteArchivedSessions([session], machineId),
    };
    const answer = await send[action]().catch((error: unknown) => failedAnswer([session.id], error, describeError(error)));
    const result = outcome(answer, session.id);
    if (!signal.aborted && result.kind === "done") {
      if (action === "archive") await sessions.applyArchivedSessions([session.id], machineId, new Date().toISOString());
      if (action === "restore") await sessions.applyRestoredSessions([session.id], machineId);
      if (action === "deleteArchived") {
        if (selectedMachineId(client.state) === machineId && client.state.selectedSession?.id === session.id) sessions.clearActiveSession();
        await sessions.applyDeletedSessions([session.id], machineId);
      }
    }
    refresh(machineId);
    return result;
  });

  const copy = (target: SessionTarget, cwd?: string): Promise<SessionCopy> => onSession(target, async ({ session, machineId }): Promise<SessionCopy> => {
    if (cwd !== undefined && !cwd.trim()) return unavailable;
    try {
      const result = await sessions.copySession(session, machineId, cwd);
      if (result.cancelled) return { kind: "cancelled" };
      refresh(machineId);
      return { kind: "done", sessionId: result.session.id };
    } catch (error) {
      const reason = describeError(error);
      const failure = failedAnswer([session.id], error, reason);
      return failure.refused.length > 0 ? { kind: "refused", reason } : { kind: "unconfirmed", reason };
    }
  });

  return {
    markRead: target => onSession(target, async ({ session, machineId }) => {
      const before = sessionUnread.projection(machineId);
      if (before?.status !== "fresh") return unavailable;
      await sessionUnread.acknowledge(machineId, session);
      const after = sessionUnread.projection(machineId);
      return after?.status === "fresh" && after.catalogId === before.catalogId && !sessionUnread.isUnread(machineId, session)
        ? done : { kind: "unconfirmed", reason: "The unread mark could not be confirmed as cleared." } as const;
    }),
    setPinned: (target, pinned, projectId) => onSession(target, async ({ session, machineId }) => {
      if (typeof pinned !== "boolean") return unavailable;
      if (projectId !== undefined) {
        if (!pins.fresh(machineId)) return unavailable;
        if (pins.known(machineId)?.projects === undefined) return { kind: "unsupported" } as const;
        const folders = client.sessionBoards.known(machineId)?.workspaces ?? [];
        const selected = selectedMachineId(client.state) === machineId ? client.state.selectedWorkspace : undefined;
        if (![...folders, selected].some(folder => folder?.projectId === projectId && sessionLocationVerdict(session.cwd, folder.path) === "described")) return unavailable;
      }
      const answer = await pins.write(machineId, () => projectId === undefined
        ? sessionPinsApi.setPinned(session.id, pinned, machineId)
        : sessionPinsApi.setProjectPinned(session.id, projectId, pinned, machineId));
      if (projectId !== undefined && answer.projects === undefined) return { kind: "unconfirmed", reason: "The machine did not return project pins." } as const;
      const present = projectId === undefined ? answer.global.includes(session.id) : answer.projects?.get(projectId)?.has(session.id) ?? false;
      return present === pinned ? done : { kind: "unconfirmed", reason: "The pin list did not confirm the requested change." } as const;
    }),
    rename: (target, name) => onSession(target, async ({ session, machineId }) => {
      if (session.archived === true || !name.trim()) return unavailable;
      const changed = await sessions.renameSession(session, name, machineId);
      refresh(machineId);
      return changed ? done : { kind: "unconfirmed", reason: "The session name was not confirmed." } as const;
    }),
    archive: target => change(target, "archive"),
    restore: target => change(target, "restore"),
    deleteArchived: target => change(target, "deleteArchived"),
    continueInNewSession: target => copy(target),
    continueInFolder: (target, cwd) => copy(target, cwd),
  };
}
