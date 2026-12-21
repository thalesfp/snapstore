// @vitest-environment node
import { expect, it, vi } from "vitest";
import { computed, createStore, SnapStore, watch, type ComputedRef } from "@snapstore/core";

class Permissions extends SnapStore<{ admin: boolean; id: boolean }> {
  get admin() { return this.state.get("admin"); }
  get id() { return this.state.get("id"); }
  flip(key: "admin" | "id") { this.state.set(key, previous => !previous); }
  observe(selector: () => boolean, cb: (value: boolean) => void) {
    return this.state.watch(selector, cb, { immediate: true });
  }
}

it("switches both ID dependencies, ignores callback reads and disposes owner watchers", () => {
  const auth = new Permissions({ admin: false, id: false }, { autoBatch: false });
  const todo = createStore({ owner: false, unrelated: 0 }, { autoBatch: false });
  const calculate = vi.fn(() => auth.admin || auth.id === todo.get("owner"));
  const canEdit = computed(calculate);
  const nested = computed(() => !canEdit.get());
  const callback = vi.fn((_value: boolean) => { todo.get("unrelated"); });
  auth.observe(() => nested.get(), callback);
  expect(callback).toHaveBeenCalledWith(false, undefined);
  auth.flip("admin");
  auth.flip("id");
  todo.set("owner", true);
  todo.set("unrelated", 1);
  expect(calculate).toHaveBeenCalledTimes(2);
  expect(callback).toHaveBeenCalledOnce();
  auth.flip("admin");
  auth.flip("id");
  expect(callback).toHaveBeenLastCalledWith(true, false);
  todo.set("owner", false);
  expect(callback).toHaveBeenLastCalledWith(false, true);
  auth.destroy();
  todo.set("owner", true);
  expect(callback).toHaveBeenCalledTimes(3);
  expect(calculate).toHaveBeenCalledTimes(5);
});

it("sees intermediate reads inside batches and publishes once, including reentrant updates", () => {
  const raw = createStore({ a: 0, b: 0 }, { autoBatch: false });
  const sum = computed(() => raw.get("a") + raw.get("b"));
  const cb = vi.fn((n: number) => { if (n === 3) raw.set("b", 3); });
  const stop = watch(() => sum.get(), cb);
  expect(cb).not.toHaveBeenCalled();
  raw.batch(() => {
    raw.set("a", 1);
    expect(sum.get()).toBe(1);
    raw.set("b", 2);
    expect(sum.get()).toBe(3);
  });
  expect(cb.mock.calls).toEqual([[3, 0], [4, 3]]);
  stop();
  raw.set("a", 2);
  expect(cb).toHaveBeenCalledTimes(2);
});

it("retries after exceptions, restores tracking after cycles and stops explicit computations", () => {
  const raw = createStore({ fail: true, value: 1 }, { autoBatch: false });
  let self: ComputedRef<number>;
  self = computed(() => raw.get("fail") ? self.get() : raw.get("value"));
  expect(() => self.get()).toThrow(/cyclic/i);
  raw.set("fail", false);
  expect(self.get()).toBe(1);
  const cb = vi.fn();
  const stop = watch(() => self.get(), cb);
  expect(() => raw.set("fail", true)).toThrow(/cyclic/i);
  raw.set("fail", false);
  raw.set("value", 2);
  expect(cb).toHaveBeenCalledExactlyOnceWith(2, 1);
  stop();
  self.destroy();
  raw.set("value", 3);
  expect(self.get()).toBe(2);
});
