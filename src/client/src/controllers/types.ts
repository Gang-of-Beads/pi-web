import type { AppState } from "../appState";
import { LOCAL_MACHINE_ID } from "../machineKeys";

export function selectedMachineId(state: Pick<AppState, "selectedMachine">): string {
  return state.selectedMachine?.id ?? LOCAL_MACHINE_ID;
}

export type GetState = () => AppState;
export type SetState = (patch: Partial<AppState>) => void;
export type UpdateUrl = (options?: { replace?: boolean | undefined }) => void;

export interface RouteTarget {
  workspaceId?: string | undefined;
  sessionId?: string | undefined;
  updateUrl?: boolean | undefined;
  /**
   * False when the caller opens a session of its own next (a new one): the workspace's preferred
   * session is then not opened first. Opened first, it was on screen with a live composer until
   * its status answered, and a message typed then went to that older session.
   */
  preferredSession?: false | undefined;
}
