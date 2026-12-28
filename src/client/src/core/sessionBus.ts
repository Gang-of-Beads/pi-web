import type { ConversationSnapshot, SessionBus } from "../../../core.js";
import { deepFrozen } from "../runtime/deepFrozen";
import type { SessionBusHost } from "../runtime/sessionBusHost";

/** Bus values are shared with live plugins. Detach them before giving a service an immutable view. */
function snapshot<T>(value: T): T {
  return deepFrozen(structuredClone(value));
}

export function publicSessionBus(host: SessionBusHost, view: ConversationSnapshot | undefined): SessionBus | undefined {
  if (view === undefined || view.pending || view.archived) return undefined;
  const { machineId, sessionId, cwd } = view;
  const bus = host.publicChannels({ machineId, sessionId, cwd });
  return Object.freeze<SessionBus>({
    ...bus,
    state: channel => snapshot(bus.state(channel)),
    onState: (channel, listener) => bus.onState(channel, state => { listener(snapshot(state)); }),
    on: (channel, listener) => bus.on(channel, (value, dropped) => { listener(snapshot(value), dropped); }),
  });
}
