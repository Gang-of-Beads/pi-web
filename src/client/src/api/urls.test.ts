import { afterEach, describe, expect, it, vi } from "vitest";
import { busResourcePath, workspaceFilePreviewPath, workspaceFilePreviewUrl } from "./urls";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("workspace file preview URLs", () => {
  it("builds an application-relative path with every dynamic value encoded once", () => {
    const path = workspaceFilePreviewPath(
      "project /?#%",
      "workspace /?#%",
      "reports/a b?#%/résumé.pdf",
      {
        machineId: "remote /?#%",
        modifiedAt: "2026-06-25T00:00:00.000Z +?",
        download: true,
      },
    );

    expect(path).toBe("api/machines/remote%20%2F%3F%23%25/projects/project%20%2F%3F%23%25/workspaces/workspace%20%2F%3F%23%25/file/preview?path=reports%2Fa+b%3F%23%25%2Fr%C3%A9sum%C3%A9.pdf&v=2026-06-25T00%3A00%3A00.000Z+%2B%3F&download=1");
  });

  it("resolves the preview path exactly once under a canonical nested deployment", () => {
    vi.stubEnv("BASE_URL", "./");
    vi.stubGlobal("document", { baseURI: "https://pi.example.test/nested/pi-web/" });

    const url = workspaceFilePreviewUrl("project /?", "workspace /?", "docs/report #1.html", {
      machineId: "remote /?",
      download: true,
    });

    expect(url).toBe("https://pi.example.test/nested/pi-web/api/machines/remote%20%2F%3F/projects/project%20%2F%3F/workspaces/workspace%20%2F%3F/file/preview?path=docs%2Freport+%231.html&download=1");
  });
});

describe("extension resource URLs", () => {
  it("carries the session, the channel, the plugin and the input as JSON, each encoded once", () => {
    expect(busResourcePath({ id: "s /1", cwd: "/repo a" }, "files:show", { id: "a&1" }, "files", "remote /m", { download: true }))
      .toBe("api/machines/remote%20%2Fm/sessions/s%20%2F1/bus/resource?cwd=%2Frepo+a&channel=files%3Ashow&pluginId=files&input=%7B%22id%22%3A%22a%261%22%7D&download=1");
    expect(busResourcePath({ id: "s1", cwd: "/repo" }, "files:show", undefined, "files", "local")).toBe("api/machines/local/sessions/s1/bus/resource?cwd=%2Frepo&channel=files%3Ashow&pluginId=files");
  });
});
