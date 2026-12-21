import { expect, it, vi } from "vitest";
import { createStore } from "@snapstore/core";
import { createUrlParams, syncToUrl } from "@snapstore/url";

it("shares the history patch and restores originals after the last reader", () => {
  const push = history.pushState;
  const replace = history.replaceState;
  const a = createUrlParams();
  const b = createUrlParams();
  const first = vi.fn(), second = vi.fn();
  a.subscribe(first);
  b.subscribe(second);
  a.destroy();
  a.destroy();
  expect(history.pushState).not.toBe(push);
  history.pushState({ idx: 4 }, "", "/?q=1#top");
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
  b.destroy();
  expect(history.pushState).toBe(push);
  expect(history.replaceState).toBe(replace);
  history.replaceState(null, "", "/");
});

it("reads and writes through injected navigation without changing browser state", () => {
  const before = location.href;
  let query = "?x=1";
  const stop = vi.fn();
  let change!: () => void;
  const navigation = {
    pathname: () => "/",
    search: () => query,
    write: vi.fn((search: string) => { query = search; change(); }),
    subscribe(listener: () => void) { change = listener; return stop; },
  };
  const source = createUrlParams({ navigation });
  const store = createStore({ page: 1 }, { autoBatch: false });
  const off = syncToUrl(store, { navigation, history: "push", params: { page: s => s.page } });
  store.set("page", 2);
  expect(navigation.write).toHaveBeenCalledWith("?x=1&page=2", "push");
  expect(source.getSnapshot()).toEqual({ x: "1", page: "2" });
  expect(location.href).toBe(before);
  off();
  source.destroy();
  expect(stop).toHaveBeenCalledOnce();
});
