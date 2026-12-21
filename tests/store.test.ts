// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { createStore, shallowEqual } from "@snapstore/core";
import { SnapStore } from "@snapstore/core";
import { createHttpClient } from "@snapstore/http";

describe("Store", () => {
  it("reads initial state", () => {
    const store = createStore({ count: 0, name: "test" });
    expect(store.get()).toEqual({ count: 0, name: "test" });
    expect(store.get("count")).toBe(0);
    expect(store.get("name")).toBe("test");
  });

  it("sets values by path", async () => {
    const store = createStore({ count: 0 });
    store.set("count", 5);
    expect(store.get("count")).toBe(5);
  });

  it("supports functional updaters", () => {
    const store = createStore({ count: 0 });
    store.set("count", ((prev: number) => prev + 1) as any);
    expect(store.get("count")).toBe(1);
  });

  it("returns immutable snapshots with structural sharing", () => {
    const store = createStore({ a: { x: 1 }, b: { y: 2 } });
    const snap1 = store.getSnapshot();
    store.set("a.x", 10);
    const snap2 = store.getSnapshot();

    expect(snap1).not.toBe(snap2);
    expect(snap1.b).toBe(snap2.b); // structural sharing
    expect(snap2.a.x).toBe(10);
  });

  describe("subscriptions with autoBatch (microtask)", () => {
    it("notifies path subscribers after microtask", async () => {
      const store = createStore({ count: 0 });
      const listener = vi.fn();
      store.subscribe("count", listener);

      store.set("count", 1);
      expect(listener).not.toHaveBeenCalled(); // not yet

      await Promise.resolve(); // flush microtask
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("coalesces multiple synchronous sets", async () => {
      const store = createStore({ a: 1, b: 2 });
      const listener = vi.fn();
      store.subscribe("a", listener);

      store.set("a", 10);
      store.set("a", 20);

      await Promise.resolve();
      // Deduplicated: same path "a" fires once
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.get("a")).toBe(20);
    });

    it("coalesces synchronous sets across different paths into one notification", async () => {
      const store = createStore({ a: 1, b: 2 });
      const listener = vi.fn();
      store.subscribe(listener);

      store.set("a", 10);
      store.set("b", 20);

      await Promise.resolve();
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("notifies global subscribers", async () => {
      const store = createStore({ x: 1 });
      const listener = vi.fn();
      store.subscribe(listener);

      store.set("x", 2);
      await Promise.resolve();
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe("subscriptions without autoBatch", () => {
    it("notifies synchronously", () => {
      const store = createStore({ count: 0 }, { autoBatch: false });
      const listener = vi.fn();
      store.subscribe("count", listener);

      store.set("count", 1);
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe("batch", () => {
    it("defers notifications until batch completes", () => {
      const store = createStore({ a: 1, b: 2 }, { autoBatch: false });
      const listenerA = vi.fn();
      const listenerB = vi.fn();
      store.subscribe("a", listenerA);
      store.subscribe("b", listenerB);

      store.batch(() => {
        store.set("a", 10);
        store.set("b", 20);
        expect(listenerA).not.toHaveBeenCalled();
        expect(listenerB).not.toHaveBeenCalled();
      });

      expect(listenerA).toHaveBeenCalledTimes(1);
      expect(listenerB).toHaveBeenCalledTimes(1);
    });

    it("deduplicates paths within batch", () => {
      const store = createStore({ count: 0 }, { autoBatch: false });
      const listener = vi.fn();
      store.subscribe("count", listener);

      store.batch(() => {
        store.set("count", 1);
        store.set("count", 2);
        store.set("count", 3);
      });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.get("count")).toBe(3);
    });

    it("deduplicates parent/child paths within batch", () => {
      const store = createStore(
        { user: { name: "a", age: 1 } },
        { autoBatch: false },
      );
      const listener = vi.fn();
      store.subscribe("user", listener);

      store.batch(() => {
        store.set("user.name", "b");
        store.set("user", { name: "c", age: 2 } as any);
      });

      // "user" subsumes "user.name", so only one notification
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("notifies a global listener once for a batch spanning multiple paths", () => {
      const store = createStore({ a: 1, b: 2, c: 3 }, { autoBatch: false });
      const listener = vi.fn();
      store.subscribe(listener);

      store.batch(() => {
        store.set("a", 10);
        store.set("b", 20);
        store.set("c", 30);
      });

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("notifies an ancestor listener once for a batch touching multiple children", () => {
      const store = createStore(
        { user: { name: "a", age: 1 } },
        { autoBatch: false },
      );
      const listener = vi.fn();
      store.subscribe("user", listener);

      store.batch(() => {
        store.set("user.name", "b");
        store.set("user.age", 2);
      });

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  it("unsubscribes correctly", async () => {
    const store = createStore({ x: 1 });
    const listener = vi.fn();
    const unsub = store.subscribe("x", listener);

    unsub();
    store.set("x", 2);
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
  });

  it("destroy clears all subscriptions", async () => {
    const store = createStore({ x: 1 });
    const listener = vi.fn();
    store.subscribe("x", listener);

    store.destroy();
    store.set("x", 2);
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
  });

  it("throws when setting with empty path", () => {
    const store = createStore({ x: 1 });
    expect(() => store.set("" as any, 2)).toThrow("Cannot set with an empty path");
  });

  it("skips notification when set produces no state change", async () => {
    const store = createStore({ x: 1 }, { autoBatch: false });
    const listener = vi.fn();
    store.subscribe("x", listener);

    store.set("x", 1);
    expect(listener).not.toHaveBeenCalled();
  });

  it("skips notification for no-op functional updater", async () => {
    const store = createStore({ x: 1 }, { autoBatch: false });
    const listener = vi.fn();
    store.subscribe("x", listener);

    store.set("x", ((prev: number) => prev) as any);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("reset", () => {
  it("full reset restores all fields to initial values", () => {
    const store = createStore({ count: 5, name: "hello", items: [1, 2] });
    store.set("count", 99);
    store.set("name", "changed");
    store.set("items", [3, 4, 5]);

    store.reset();

    expect(store.get("count")).toBe(5);
    expect(store.get("name")).toBe("hello");
    expect(store.get("items")).toEqual([1, 2]);
  });

  it("full reset notifies subscribers", () => {
    const store = createStore({ x: 0 }, { autoBatch: false });
    const listener = vi.fn();
    store.subscribe(listener);

    store.set("x", 1);
    listener.mockClear();

    store.reset();
    expect(listener).toHaveBeenCalledOnce();
  });

  it("partial reset restores only specified paths", () => {
    const store = createStore({ a: 1, b: 2, c: 3 }, { autoBatch: false });
    store.set("a", 10);
    store.set("b", 20);
    store.set("c", 30);

    store.reset("a", "c");

    expect(store.get("a")).toBe(1);
    expect(store.get("b")).toBe(20);
    expect(store.get("c")).toBe(3);
  });

  it("partial reset preserves reference identity on untouched paths", () => {
    const items = [1, 2, 3];
    const store = createStore({ items, name: "test" }, { autoBatch: false });
    store.set("name", "changed");

    const snap1 = store.getSnapshot();
    store.reset("name");
    const snap2 = store.getSnapshot();

    expect(snap2.name).toBe("test");
    expect(snap2.items).toBe(snap1.items);
  });

  it("full reset clears properties absent from initial state", () => {
    const store = createStore<{ items: number[]; selectedId?: string }>({ items: [] });
    store.set("selectedId" as any, "1");
    expect(store.get("selectedId" as any)).toBe("1");

    store.reset();

    expect(store.get("selectedId" as any)).toBeUndefined();
    expect(store.get("items")).toEqual([]);
  });

  it("works with nested paths", () => {
    const store = createStore({ user: { name: "Alice", age: 30 } });
    store.set("user.name", "Bob");
    store.set("user.age", 25);

    store.reset("user.name");

    expect(store.get("user.name")).toBe("Alice");
    expect(store.get("user.age")).toBe(25);
  });

  it("restores function-valued fields without invoking them", () => {
    const formatter = vi.fn((n: number) => String(n));
    const store = createStore<{ format: (n: number) => string }>(
      { format: formatter },
      { autoBatch: false },
    );

    store.set("format", () => (n: number) => n.toFixed(2));
    store.reset();

    expect(store.get("format")).toBe(formatter);
    expect(formatter).not.toHaveBeenCalled();
  });
});

describe("createHttpClient export", () => {
  it("is exported as a function from HTTP entrypoint", () => {
    expect(typeof createHttpClient).toBe("function");
  });
});

describe("resetStatus", () => {
  class TestStore extends SnapStore<{ value: string }, "load" | "save"> {
    doFetch(key: "load" | "save", fn: () => Promise<void>) {
      return this.api.fetch({ key, fn });
    }
  }

  it("resets a single operation back to idle", async () => {
    const store = new TestStore({ value: "" });
    await store.doFetch("load", async () => {});
    expect(store.getStatus("load").status.isReady).toBe(true);

    store.resetStatus("load");
    expect(store.getStatus("load").status.isIdle).toBe(true);
    expect(store.getStatus("load").error).toBeNull();
  });

  it("resets all operations when called without a key", async () => {
    const store = new TestStore({ value: "" });
    await store.doFetch("load", async () => {});
    await store.doFetch("save", async () => {});
    expect(store.getStatus("load").status.isReady).toBe(true);
    expect(store.getStatus("save").status.isReady).toBe(true);

    store.resetStatus();
    expect(store.getStatus("load").status.isIdle).toBe(true);
    expect(store.getStatus("save").status.isIdle).toBe(true);
  });

  it("notifies subscribers on reset", async () => {
    const store = new TestStore({ value: "" });
    await store.doFetch("load", async () => {});

    const listener = vi.fn();
    store.subscribe(listener);

    store.resetStatus("load");
    expect(listener).toHaveBeenCalled();
  });

  it("does not notify when resetting a key that was never used", () => {
    const store = new TestStore({ value: "" });
    const listener = vi.fn();
    store.subscribe(listener);

    store.resetStatus("load");
    expect(listener).not.toHaveBeenCalled();
  });

  it("does not notify when clearing already-empty operations", () => {
    const store = new TestStore({ value: "" });
    const listener = vi.fn();
    store.subscribe(listener);

    store.resetStatus();
    expect(listener).not.toHaveBeenCalled();
  });

  it("reset during in-flight fetch causes fetch to be silently ignored", async () => {
    const store = new TestStore({ value: "" });
    let resolve!: () => void;

    const fetchPromise = store.doFetch("load", () => new Promise<void>((r) => { resolve = r; }));
    expect(store.getStatus("load").status.isLoading).toBe(true);

    store.resetStatus("load");
    expect(store.getStatus("load").status.isIdle).toBe(true);

    resolve();
    await fetchPromise;
    expect(store.getStatus("load").status.isIdle).toBe(true);
  });

  it("stale request does not overwrite new request after reset", async () => {
    const store = new TestStore({ value: "" });
    let resolveOld!: () => void;
    let resolveNew!: () => void;

    const oldFetch = store.doFetch("load", () => new Promise<void>((r) => { resolveOld = r; }));
    store.resetStatus("load");
    const newFetch = store.doFetch("load", () => new Promise<void>((r) => { resolveNew = r; }));
    expect(store.getStatus("load").status.isLoading).toBe(true);

    resolveOld();
    await oldFetch;
    expect(store.getStatus("load").status.isLoading).toBe(true);

    resolveNew();
    await newFetch;
    expect(store.getStatus("load").status.isReady).toBe(true);
  });

  it("allows a fresh fetch cycle after reset", async () => {
    const store = new TestStore({ value: "" });
    await store.doFetch("load", async () => {});
    expect(store.getStatus("load").status.isReady).toBe(true);

    store.resetStatus("load");
    expect(store.getStatus("load").status.isIdle).toBe(true);

    const fetchPromise = store.doFetch("load", async () => {});
    expect(store.getStatus("load").status.isLoading).toBe(true);

    await fetchPromise;
    expect(store.getStatus("load").status.isReady).toBe(true);
  });
});

describe("getStatus identity", () => {
  class StatusStore extends SnapStore<{ value: string }, "load"> {
    doFetch(fn: () => Promise<void>) {
      return this.api.fetch({ key: "load", fn });
    }
  }

  it("returns the same object while the status is unchanged", async () => {
    const store = new StatusStore({ value: "" });
    // Stable identity is required for connect()'s shallowEqual prop caching:
    // a fresh object per call re-renders the component on every notification.
    expect(store.getStatus("load")).toBe(store.getStatus("load"));

    await store.doFetch(async () => {});
    expect(store.getStatus("load")).toBe(store.getStatus("load"));
  });
});

describe("SnapStore async race condition", () => {
  class TestStore extends SnapStore<{ value: string }, "op"> {
    doFetch(key: "op", fn: () => Promise<void>) {
      return this.api.fetch({ key, fn });
    }
  }

  it("newer fetch wins when older resolves after newer", async () => {
    const store = new TestStore({ value: "" });
    let resolveOld!: () => void;
    let resolveNew!: () => void;

    const oldFetch = store.doFetch("op", () => new Promise<void>((r) => { resolveOld = r; }));
    const newFetch = store.doFetch("op", () => new Promise<void>((r) => { resolveNew = r; }));

    resolveNew();
    await newFetch;
    expect(store.getStatus("op").status.isReady).toBe(true);

    resolveOld();
    await oldFetch;
    expect(store.getStatus("op").status.isReady).toBe(true);
  });

  it("newer fetch wins when older rejects after newer resolves", async () => {
    const store = new TestStore({ value: "" });
    let rejectOld!: (e: Error) => void;
    let resolveNew!: () => void;

    const oldFetch = store.doFetch("op", () => new Promise<void>((_, r) => { rejectOld = r; }));
    const newFetch = store.doFetch("op", () => new Promise<void>((r) => { resolveNew = r; }));

    resolveNew();
    await newFetch;
    expect(store.getStatus("op").status.isReady).toBe(true);

    rejectOld(new Error("stale"));
    await oldFetch;
    expect(store.getStatus("op").status.isReady).toBe(true);
  });
});

describe("state.merge", () => {
  class MergeStore extends SnapStore<{ a: number; b: string; c: boolean }, never> {
    constructor() {
      super({ a: 0, b: "", c: false });
    }

    doMerge(updates: Partial<{ a: number; b: string; c: boolean }>) {
      this.state.merge(updates);
    }

    snapshot() {
      return this.getSnapshot();
    }
  }

  it("sets multiple keys at once", () => {
    const store = new MergeStore();
    store.doMerge({ a: 1, b: "hello" });

    expect(store.snapshot()).toEqual({ a: 1, b: "hello", c: false });
  });

  it("batches notifications into a single flush", () => {
    const store = new MergeStore();
    const listener = vi.fn();
    store.subscribe("a", listener);

    store.doMerge({ a: 1, b: "hello", c: true });

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("does not affect keys not in the update", () => {
    const store = new MergeStore();
    store.doMerge({ a: 42 });

    expect(store.snapshot().b).toBe("");
    expect(store.snapshot().c).toBe(false);
  });
});

describe("array paths", () => {
  it("requires a parent before resizing an optional array and leaves state untouched on failure", () => {
    const store = createStore<{ items?: number[] }>({}, { autoBatch: false });
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    expect(() => store.set("items.length", 2)).toThrow(TypeError);
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    store.set("items", [1, 2]);
    store.set("items.length", 1);
    expect(store.get("items")?.map(n => n * 2)).toEqual([2]);
  });

  it("passes missing values to updaters and writes the resulting leaf", () => {
    const store = createStore<{ user?: { name: string }; items: { id: number }[] }>({ items: [] });
    store.set("user.name", name => name ?? "Ada");
    store.set("items.0.id", id => (id ?? 0) + 1);
    expect(store.get()).toEqual({ user: { name: "Ada" }, items: [{ id: 1 }] });
  });

  it("tracks length when adding elements and invalidates removed indices on resize", () => {
    const store = createStore({ items: [{ id: 1 }] }, { autoBatch: false });
    const length = vi.fn();
    const second = vi.fn();
    store.subscribe("items.length", length);
    store.subscribe("items.1.id", second);
    store.set("items.1.id", 42);
    expect(store.get("items.1.id")).toBe(42);
    store.set("items.length", n => n - 1);
    expect(store.get("items")).toEqual([{ id: 1 }]);
    expect(length).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid array indices from untyped callers", () => {
    const store = createStore({ xs: [1] });
    for (const key of ["map", "-1", "01", "4294967295"]) {
      expect(() => store.set(`xs.${key}` as "xs.0", 2)).toThrow(RangeError);
    }
    expect(store.get("xs")).toEqual([1]);
  });
});

it("compares own keys and values consistently when reusing mapped props", () => {
  expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false);
  expect(shallowEqual({ a: NaN }, { a: NaN })).toBe(true);
  expect(shallowEqual({ a: -0 }, { a: 0 })).toBe(false);
});
