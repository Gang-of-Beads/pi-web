import type { MachineTerminalSessions } from "../../../plugin-api";

interface Size { cols: number; rows: number }

/** The v2 socket belongs to one reader. Detaching it never calls the daemon's PTY close route. */
export function visitSocket(visit: AbortSignal | undefined, connect: () => WebSocket): WebSocket {
  visit?.throwIfAborted();
  const socket = connect();
  if (visit !== undefined) {
    const detach = () => { socket.close(); };
    visit.addEventListener("abort", detach, { once: true });
    socket.addEventListener("close", () => { visit.removeEventListener("abort", detach); }, { once: true });
  }
  return socket;
}

interface TerminalReader {
  ready(): void;
  message(data: string): void;
  closed(): void;
}

/** Only the transport knows about WebSocket. Input is never replayed after a disconnect. */
export function terminalAttachment(connect: MachineTerminalSessions["connect"], visit?: AbortSignal) {
  return (id: string, reader: TerminalReader, initialSize?: Size) => {
    const socket = connect(id, initialSize);
    socket.binaryType = "arraybuffer";
    let detached = false;
    socket.addEventListener("open", () => { if (!detached && visit?.aborted !== true) reader.ready(); });
    socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (detached || visit?.aborted === true) return;
      if (typeof event.data === "string") reader.message(event.data);
      else if (event.data instanceof ArrayBuffer) reader.message(new TextDecoder().decode(event.data));
    });
    socket.addEventListener("close", () => {
      if (!detached && visit?.aborted !== true) reader.closed();
      detached = true;
    });
    const send = (message: { type: "input"; data: string } | { type: "resize" } & Size) => {
      if (detached || visit?.aborted === true || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    };
    return {
      input: (data: string) => send({ type: "input", data }),
      resize: ({ cols, rows }: Size) => send({ type: "resize", cols, rows }),
      detach: () => {
        if (detached) return;
        detached = true;
        socket.close();
      },
    };
  };
}
