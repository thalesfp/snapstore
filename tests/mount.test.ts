import { createElement as h, useLayoutEffect } from "react";
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
