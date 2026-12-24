/** A machine’s session board. The application owns navigation, filtering policies and acknowledgements. */
import type { FleetSession, PiWebClient } from "../core.js";

export interface SessionList extends HTMLElement {
  client: PiWebClient | undefined;
  machineId: string | undefined;
  /** Called only for an actionable live row, never for one restored from browser memory. */
  onSelect?: (row: FleetSession) => void;
}
export declare const SessionList: new () => SessionList;
