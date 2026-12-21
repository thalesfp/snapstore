import { createElement as h, useLayoutEffect } from "react";
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createStore } from "@snapstore/core";
import { SnapStore, type PickFn } from "@snapstore/react";

class Counter extends SnapStore<{ n: number }> {
  constructor() { super({ n: 0 }); }
  bump() { this.state.merge({ n: 1 }); }
  load() { return this.api.fetch({ key: "load", fn: () => new Promise<void>(() => {}) }); }
}

it.each(["props", "select", "scoped"])("rechecks writes before %s subscriptions attach", mode => {
  const store = new Counter();
  function View({ n }: { n: number }) {
    useLayoutEffect(() => store.bump(), []);
    return h("span", null, n);
  }

  const props = (s: Counter) => s.getSnapshot();
  const Connected = mode === "scoped" ? SnapStore.scoped(View, { factory: () => store, props })
    : mode === "select" ? store.connect(View, { select: ["n"] })
    : store.connect(View, props);

  const screen = render(h(Connected));
  expect(store.getSnapshot().n).toBe(1);
  expect(screen.container.textContent).toBe("1");
});

it("rechecks status-only changes made by a layout effect", () => {
  const store = new Counter();
  function View({ status }: { status: string }) {
    useLayoutEffect(() => { void store.load(); }, []);
    return h("span", null, status);
  }
  const Connected = store.connect(View, s => ({ status: s.getStatus("load").status.value }));
  expect(render(h(Connected)).container.textContent).toBe("loading");
});

it("skips queued setup when unmounted in the same turn", async () => {
  const setup = vi.fn();
  const Connected = new Counter().connect(() => null, { select: ["n"], setup });
  render(h(Connected)).unmount();
  await Promise.resolve();
  expect(setup).not.toHaveBeenCalled();
});

it("runs scoped cleanup before destroying the store", async () => {
  const events: string[] = [];
  const store = new Counter();
  vi.spyOn(store, "destroy").mockImplementation(() => { events.push("destroy"); });
  const Connected = SnapStore.scoped(() => null, {
    factory: () => store, props: () => ({}),
    setup: () => events.push("setup"),
    cleanup: () => events.push("cleanup"),
  });
  const view = render(h(Connected));
  await act(async () => {});
  view.unmount();
  expect(events).toEqual(["setup", "cleanup", "destroy"]);
});

it.each(["shared", "scoped"])("binds %s lifecycle callbacks to the current props and URL snapshot", async mode => {
  const store = new Counter();
  const urlParams = createStore({ filter: "all" }, { autoBatch: false });
  const events: string[] = [];
  type Own = { id: string };
  type Params = { filter: string };
  const View = (_props: Own & { n: number }) => null;
  const config = {
    urlParams,
    props: (s: Counter) => s.getSnapshot(),
    deps: ({ id }: Own, { filter }: Params) => [id, filter],
    setup: (_: Counter, { id }: Own, { filter }: Params) => events.push(`setup ${id} ${filter}`),
    fetch: async (_: Counter, { id }: Own, { filter }: Params) => { events.push(`fetch ${id} ${filter}`); },
    cleanup: (_: Counter, { id }: Own) => events.push(`cleanup ${id}`),
  };
  const Connected = mode === "scoped" ? SnapStore.scoped(View, { ...config, factory: () => store })
    : store.connect(View, config);
  const page = render(h(Connected, { id: "a" }));
  await act(async () => {});
  await act(async () => { urlParams.set("filter", "active"); });
  page.rerender(h(Connected, { id: "b" }));
  await act(async () => {});
  page.unmount();
  urlParams.set("filter", "all");
  expect(events).toEqual([
    "setup a all", "fetch a all", "cleanup a",
    "setup a active", "fetch a active", "cleanup a",
    "setup b active", "fetch b active", "cleanup b",
  ]);
});

it.each(["shared", "scoped"])("keeps each %s connection's original lifecycle when a config is reused", async mode => {
  const events: string[] = [];
  const callbacks = (name: string) => ({
    setup: () => { events.push(`setup ${name}`); },
    fetch: async () => { events.push(`fetch ${name}`); },
    cleanup: () => { events.push(`cleanup ${name}`); },
  });
  const View = (_props: { n: number }) => null;
  const config = { factory: () => new Counter(), props: (s: Counter) => s.getSnapshot(), ...callbacks("a") };
  const store = new Counter();
  const connect = () => mode === "scoped" ? SnapStore.scoped(View, config) : store.connect(View, config);
  const First = connect();
  Object.assign(config, callbacks("b"));
  const Second = connect();
  for (const Page of [First, Second]) {
    const page = render(h(Page));
    await act(async () => {});
    page.unmount();
  }
  expect(events).toEqual(["setup a", "fetch a", "cleanup a", "setup b", "fetch b", "cleanup b"]);
});

it("runs a selector once per batch even when paths overlap or repeat", () => {
  const store = new Counter();
  const select = vi.fn((pick: PickFn<{ n: number }>) => ({ n: pick("n"), again: pick("n") }));
  const Connected = store.connect(() => null, { select });
  render(h(Connected));
  select.mockClear();
  act(() => store.bump());
  expect(select).toHaveBeenCalledTimes(1);
});

it("applies the loading guard before rendering a previous result under a new id", async () => {
  const store = new Counter();
  const snapshots: string[] = [];
  const Connected = store.connect(({ id, n }: { id: string; n: number }) => {
    snapshots.push(id + ":" + n);
    return null;
  }, {
    select: ["n"],
    deps: ({ id }) => [id],
    loading: () => null,
    fetch: async (counter, { id }) => {
      if (id === "a") counter.bump();
      else await new Promise<void>(() => {});
    },
  });
  const screen = render(h(Connected, { id: "a" }));
  await act(async () => {});
  screen.rerender(h(Connected, { id: "b" }));
  expect(snapshots).toContain("a:1");
  expect(snapshots).not.toContain("b:1");
});
