// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { PiWebApp } from "./components/PiWebApp";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
  localStorage.clear();
  sessionStorage.clear();
});

it("starts the official application even when browser storage is blocked", async () => {
  vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
  for (const key of ["localStorage", "sessionStorage"] as const) {
    vi.spyOn(window, key, "get").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
  }
  await import("./main");
  const root = document.querySelector("pi-web-app");
  if (!(root instanceof PiWebApp)) throw new Error("Missing application root");
  await root.updateComplete;
  expect(root.isConnected).toBe(true);
  expect(document.querySelectorAll("pi-web-app")).toHaveLength(1);
});
