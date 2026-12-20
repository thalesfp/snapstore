import { createElement as h, useLayoutEffect } from "react";
import { renderToString } from "react-dom/server";
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SnapStore } from "@snapstore/react";

// Exercise the minimum published core allowed by @snapstore/react's dependencies.
vi.mock("@snapstore/core", () => import("@snapstore/core-legacy"));

class Counter extends SnapStore<{ n: number }> {
  constructor() { super({ n: 0 }); }
  bump() { this.state.merge({ n: this.getSnapshot().n + 1 }); }
  load() { return this.api.fetch({ key: "load", fn: async () => {} }); }
}

it("server-renders connected views with core 0.11.0", () => {
  const store = new Counter();
  expect(store).not.toHaveProperty("getRevision");
  const View = store.connect(({ n }: { n: number }) => h("b", null, n), { select: ["n"] });
  expect(renderToString(h(View))).toBe("<b>0</b>");
});

it("rechecks updates before subscribing and keeps listening on legacy core", () => {
  const store = new Counter();
  const View = store.connect(({ n }: { n: number }) => {
    useLayoutEffect(() => store.bump(), []);
    return h("span", null, n);
  }, { select: ["n"] });
  const page = render(h(View));
  expect(page.container.textContent).toBe("1");
  act(() => store.bump());
  expect(page.container.textContent).toBe("2");
});

it("rechecks status-only updates on legacy core", async () => {
  const store = new Counter();
  const View = store.connect(({ status }: { status: string }) => {
    useLayoutEffect(() => { void store.load(); }, []);
    return h("span", null, status);
  }, s => ({ status: s.getStatus("load").status.value }));
  const page = render(h(View));
  expect(page.container.textContent).toBe("loading");
  await act(async () => {});
  expect(page.container.textContent).toBe("ready");
});
