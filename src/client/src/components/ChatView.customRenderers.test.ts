// @vitest-environment happy-dom

import { html } from "lit";
import { describe, expect, it, vi } from "vitest";
import { ChatView } from "./ChatView";
import type { ChatLine, ToolExecutionPart } from "./shared";
import type { QualifiedMessageRendererContribution, QualifiedToolRendererContribution } from "../plugins/types";
import type { PluginPanelSession } from "../../../shared/pluginApiTypes";

function customLine(tag: string, payload: unknown = { question: "Ship it?" }): ChatLine {
  return { role: "assistant", parts: [{ type: "custom", tag, payload, kind: "message" }] };
}

function renderer(patch: Partial<QualifiedMessageRendererContribution> = {}): QualifiedMessageRendererContribution {
  return {
    id: "polls:poll",
    pluginId: "polls",
    localId: "poll",
    tag: "poll",
    render: () => html`<div class="poll-body">Ship it?</div>`,
    ...patch,
  };
}

async function viewWith(lines: ChatLine[], find?: (tag: string) => QualifiedMessageRendererContribution | undefined): Promise<ChatView> {
  const view = new ChatView();
  view.sessionId = "session-1";
  view.messages = lines;
  if (find !== undefined) view.findMessageRenderer = find;
  document.body.append(view);
  await view.updateComplete;
  await view.updateComplete;
  return view;
}

describe("plugin message renderers in the transcript", () => {
  it("renders the claiming plugin's body inside the card chrome", async () => {
    const view = await viewWith([customLine("poll")], () => renderer());

    const card = view.shadowRoot?.querySelector(".custom-card");

    expect(card?.querySelector(".poll-body")?.textContent).toBe("Ship it?");
    expect(card?.classList.contains("custom-card-default")).toBe(false);
  });

  it("draws pi's default, the type, when nobody claims the tag", async () => {
    const view = await viewWith([customLine("chart")], () => undefined);

    const card = view.shadowRoot?.querySelector(".custom-card-default");

    expect(card?.textContent).toContain("[chart]");
  });

  it("draws the default when no registry is wired at all", async () => {
    const view = await viewWith([customLine("poll")]);

    expect(view.shadowRoot?.querySelector(".custom-card-default")).not.toBeNull();
  });

  it("tells the renderer what the reader said after the card, and only after it", async () => {
    const render = vi.fn<QualifiedMessageRendererContribution["render"]>(() => html`<div class="poll-body">Ship it?</div>`);
    const said = (text: string): ChatLine => ({ role: "user", parts: [{ type: "text", text }] });

    await viewWith([said("before the card"), customLine("poll"), said("yes"), { role: "assistant", parts: [{ type: "text", text: "noted" }] }, said("and ship")], () => renderer({ render }));

    const lastView: unknown = render.mock.lastCall?.[0];
    expect(lastView).toMatchObject({ followingUserTexts: ["yes", "and ship"] });
  });

  it("gives each of several cards only what was said after it", async () => {
    const seen: { payload: unknown; following: readonly string[] | undefined }[] = [];
    const render = vi.fn<QualifiedMessageRendererContribution["render"]>((view) => { seen.push({ payload: view.payload, following: view.followingUserTexts }); return html`<div></div>`; });
    const said = (text: string): ChatLine => ({ role: "user", parts: [{ type: "text", text }] });

    await viewWith([customLine("poll", "first"), said("one"), customLine("poll", "second"), said("two")], () => renderer({ render }));

    const last = (payload: string) => seen.filter((entry) => entry.payload === payload).at(-1)?.following;
    expect({ first: last("first"), second: last("second") }).toEqual({ first: ["one", "two"], second: ["two"] });
  });

  it("hands the renderer the tag and payload it was given", async () => {
    const seen: unknown[] = [];
    const render = (view: unknown) => { seen.push(view); return html`<div></div>`; };
    await viewWith([customLine("poll", { choice: 2 })], () => renderer({ render }));

    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toMatchObject({ tag: "poll", payload: { choice: 2 }, sessionId: "session-1" });
  });

  it("survives a renderer that throws and says so in place", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const view = await viewWith([customLine("poll")], () => renderer({ render: () => { throw new Error("boom"); } }));

      expect(view.shadowRoot?.querySelector(".custom-card")?.textContent).toContain("could not be rendered");
    } finally {
      errors.mockRestore();
    }
  });

  it("keeps the plugin body inside chrome the plugin does not control", async () => {
    const view = await viewWith([customLine("poll")], () => renderer());

    const body = view.shadowRoot?.querySelector(".poll-body");

    expect(body?.closest(".custom-card")).not.toBeNull();
  });
});

describe("the session a transcript renderer is handed", () => {
  // The URL says which plugin's bus built it and from what, so a test can tell the handle was the right one.
  const session = (pluginId: string): PluginPanelSession => ({ id: "session-1", cwd: "/repo", bus: { state: () => ({ known: false }), onState: () => () => undefined, on: () => () => undefined, request: () => Promise.resolve(pluginId), resourceUrl: (channel, input) => `${pluginId}:${channel}:${JSON.stringify(input)}` } });

  it("hands a message renderer the session's bus read as its package's plugin", async () => {
    const render = vi.fn<QualifiedMessageRendererContribution["render"]>(() => html`<div class="poll-body">Ship it?</div>`);
    const asked: string[] = [];
    const view = new ChatView();
    view.sessionId = "session-1";
    view.messages = [customLine("poll")];
    view.findMessageRenderer = () => renderer({ pluginId: "polls@remote", sourcePluginId: "polls", render });
    view.rendererSession = (pluginId) => { asked.push(pluginId); return session(pluginId); };
    document.body.append(view);
    await view.updateComplete;

    expect(asked).toContain("polls");
    expect(render).toHaveBeenCalled();
    expect(render.mock.calls[0]?.[0].session?.bus?.resourceUrl?.("files:show", { id: "a1" })).toBe("polls:files:show:{\"id\":\"a1\"}");
  });

  it("hands a tool renderer the session, and nothing where the host offers none", () => {
    const render = vi.fn<QualifiedToolRendererContribution["render"]>(() => html`<div class="shown">file</div>`);
    const tool: QualifiedToolRendererContribution = { id: "files:show", pluginId: "files", localId: "show", toolName: "show_file", render };
    const part: ToolExecutionPart = { type: "toolExecution", toolName: "show_file", summary: "clip.mp4", status: "success", args: { path: "clip.mp4" }, details: { id: "a1" } };
    // Tool rows live in event groups that draw their bodies when opened; the row itself is what is under test.
    const draw = (view: ChatView): unknown => {
      const method: unknown = Reflect.get(view, "renderToolExecution");
      if (typeof method !== "function") throw new Error("ChatView.renderToolExecution is not callable");
      return Reflect.apply(method, view, [part, "row", 0]);
    };

    const bare = new ChatView();
    bare.findToolRenderer = () => tool;
    draw(bare);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0]).not.toHaveProperty("session");

    const wired = new ChatView();
    wired.findToolRenderer = () => tool;
    wired.rendererSession = session;
    draw(wired);
    expect(render).toHaveBeenCalledTimes(2);
    expect(render.mock.calls[1]?.[0].session?.cwd).toBe("/repo");
    expect(render.mock.calls[1]?.[0].session?.bus?.resourceUrl?.("files:show", { id: "a1" })).toBe("files:files:show:{\"id\":\"a1\"}");
  });
});
