import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { BUS_RESOURCE_NAME_HEADER } from "../../shared/federatedRoutes";
import { registerBusResourceRoutes } from "./busResourceRoutes";
import type { SessionProxyDaemon } from "./sessionProxyRoutes";

interface Asked { readonly method: string; readonly path: string; readonly body: unknown }

/** A daemon whose extension answers the resolve with `answer`, recording what was asked. */
function daemonAnswering(answer: () => { statusCode: number; body: unknown }): SessionProxyDaemon & { asked: Asked[] } {
  const asked: Asked[] = [];
  return {
    asked,
    request: (method, path, body) => {
      asked.push({ method, path, body });
      const { statusCode, body: answered } = answer();
      return Promise.resolve({ statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(answered) });
    },
    connectWebSocket: (): WebSocket => { throw new Error("not used"); },
  };
}

let app: FastifyInstance;
let folder: string;
let answer: { statusCode: number; body: unknown };
let daemon: ReturnType<typeof daemonAnswering>;

const url = (query: Record<string, string>): string => `/api/machines/local/sessions/s1/bus/resource?${new URLSearchParams({ cwd: "/repo", channel: "files:show", pluginId: "files", ...query }).toString()}`;
const names = (path: string): void => { answer = { statusCode: 200, body: { result: { path } } }; };

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "bus-resource-"));
  app = Fastify({ logger: false });
  daemon = daemonAnswering(() => answer);
  registerBusResourceRoutes(app, daemon, "/api/machines/local");
});

afterEach(async () => {
  await app.close();
  await rm(folder, { recursive: true, force: true });
});

describe("the file a session's extension names on a resource channel", () => {
  it("asks the daemon with the page's input and serves the file it names, outside any workspace, under its type's sandbox", async () => {
    const photo = join(folder, "shot.png");
    await writeFile(photo, "png-bytes");
    names(photo);
    const response = await app.inject({ method: "GET", url: url({ input: JSON.stringify({ id: "a1" }) }) });

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe("png-bytes");
    expect(response.headers["content-type"]).toBe("image/png");
    expect(response.headers["content-security-policy"]).toContain("sandbox");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["cache-control"]).toBe("private, no-cache");
    expect(response.headers[BUS_RESOURCE_NAME_HEADER]).toBe("shot.png");
    expect(daemon.asked).toEqual([{ method: "POST", path: "/sessions/s1/bus/resolve", body: { cwd: "/repo", channel: "files:show", input: { id: "a1" }, pluginId: "files" } }]);
  });

  it("answers the one byte range a seeking video asks for", async () => {
    const clip = join(folder, "clip.mp4");
    await writeFile(clip, "0123456789");
    names(clip);
    const response = await app.inject({ method: "GET", url: url({}), headers: { range: "bytes=2-5" } });

    expect(response.statusCode).toBe(206);
    expect(response.body).toBe("2345");
    expect(response.headers["content-range"]).toBe("bytes 2-5/10");
    expect(response.headers["accept-ranges"]).toBe("bytes");
    expect(response.headers["content-type"]).toBe("video/mp4");
  });

  it("serves a type the browser may not draw only as a download", async () => {
    const archive = join(folder, "build output.zip");
    await writeFile(archive, "zip-bytes");
    names(archive);
    const inline = await app.inject({ method: "GET", url: url({}) });
    expect(inline.statusCode).toBe(415);
    expect(inline.json()).toMatchObject({ code: "download-only" });

    const download = await app.inject({ method: "GET", url: url({ download: "1" }) });
    expect(download.statusCode).toBe(200);
    expect(download.body).toBe("zip-bytes");
    expect(download.headers["content-type"]).toBe("application/octet-stream");
    expect(download.headers["content-disposition"]).toContain("attachment");
    expect(download.headers["content-disposition"]).toContain("build%20output.zip");
  });

  it("says why there is nothing to serve, in the status a loader can act on", async () => {
    const cases: [unknown, number][] = [
      [{ error: { code: "not-declared", message: "no" } }, 404],
      [{ error: { code: "not-allowed", message: "no" } }, 403],
      [{ error: { code: "no-runtime", message: "closed" } }, 503],
      [{ error: { code: "timeout", message: "slow" } }, 504],
      [{ error: { code: "extension-error", message: "unknown id" } }, 422],
    ];
    for (const [body, status] of cases) {
      answer = { statusCode: 200, body };
      const response = await app.inject({ method: "GET", url: url({}) });
      expect(response.statusCode).toBe(status);
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
    }
  });

  it("refuses a missing file, a folder, a malformed query and an input that is not JSON before serving anything", async () => {
    names(join(folder, "gone.png"));
    expect((await app.inject({ method: "GET", url: url({}) })).statusCode).toBe(404);

    await mkdir(join(folder, "dir.png"));
    names(join(folder, "dir.png"));
    expect((await app.inject({ method: "GET", url: url({}) })).statusCode).toBe(422);

    const asked = daemon.asked.length;
    expect((await app.inject({ method: "GET", url: "/api/machines/local/sessions/s1/bus/resource?channel=files:show" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: url({ input: "{not json" }) })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: url({ input: JSON.stringify("x".repeat(9000)) }) })).statusCode).toBe(413);
    expect(daemon.asked.length).toBe(asked);
  });

  it("passes on the daemon's own refusal, such as a session it does not know", async () => {
    answer = { statusCode: 404, body: { error: "Session not found" } };
    const response = await app.inject({ method: "GET", url: url({}) });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "Session not found" });
  });

  it("opens nothing for a relative or nameless path, nor for an answer that is not JSON", async () => {
    names("shot.png");
    const relative = await app.inject({ method: "GET", url: url({}) });
    expect(relative.statusCode).toBe(502);
    expect(relative.json()).toMatchObject({ error: "The session daemon answered without an absolute path" });

    names(`${folder}/`);
    const nameless = await app.inject({ method: "GET", url: url({ download: "1" }) });
    expect(nameless.statusCode).toBe(422);
    expect(nameless.json()).toMatchObject({ code: "not-a-file" });

    const garbled = daemonAnswering(() => answer);
    garbled.request = () => Promise.resolve({ statusCode: 500, headers: { "content-type": "text/html" }, body: "<html>proxy error</html>" });
    const other = Fastify({ logger: false });
    registerBusResourceRoutes(other, garbled, "/api/machines/local");
    const page = await other.inject({ method: "GET", url: url({}) });
    await other.close();
    expect(page.statusCode).toBe(502);
    expect(page.json()).toMatchObject({ error: "The session daemon answered 500 with something other than JSON" });
  });
});
