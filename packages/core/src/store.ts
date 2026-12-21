import { track, tracking } from "./reactivity.js";
import type {
  RawStore,
  StoreOptions,
  Listener,
  Unsubscribe,
  Updater,
  ComputedRef,
  GetByPath,
} from "./types.js";
import { SubscriptionTrie } from "./trie.js";
import { applyUpdate, getAtPath, storedValue } from "./structural.js";
import { createComputed } from "./computed.js";

// The store takes ownership of plain data. Skip host objects (File, Date,
// class instances) and remember shared branches across immutable updates.
declare const process: { env: { NODE_ENV?: string } };
// Bundlers replace the complete expression, even when the browser has no
// process global. Native ESM with no build mode skips development checks.
const protect = (() => {
  try {
    return process.env.NODE_ENV === "production" ? undefined : createProtection();
  } catch {
    return undefined;
  }
})();

function createProtection() {
  const protectedObjects = new WeakSet<object>();
  return function freeze(value: unknown): void {
    if (!value || typeof value !== "object") return;
    const proto = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return;
    if (protectedObjects.has(value)) return;
    protectedObjects.add(value);
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) freeze(descriptor.value);
    }
    Object.freeze(value);
  };
}

// Keep revision tracking internal so existing RawStore implementations still work.
export interface VersionedStore<T extends object> extends RawStore<T> {
  getRevision(): number;
}

/**
 * Create a standalone reactive store (no class required).
 * @example
 * const store = createStore({ count: 0 })
 * store.subscribe("count", () => console.log(store.get("count")))
 * store.set("count", 1)
 */
export function createStore<T extends object>(
  initialState: T,
  options?: StoreOptions,
): RawStore<T> {
  return createVersionedStore(initialState, options);
}

export function createVersionedStore<T extends object>(
  initialState: T,
  options: StoreOptions = {},
): VersionedStore<T> {
  const { autoBatch = true } = options;

  let destroyed = false;
  let state: T = initialState;
  protect?.(state);
  let revision = 0;
  const trie = new SubscriptionTrie();

  // Batching
  let batchDepth = 0;
  let pendingPaths = new Set<string>();
  let microtaskScheduled = false;

  function flushNotifications(): void {
    const paths = pendingPaths;
    pendingPaths = new Set();
    microtaskScheduled = false;

    if (paths.size === 0) { return; }

    // Deduplicate: if a parent path is present, skip its children
    const sorted = [...paths].sort();
    const deduped: string[] = [];
    for (const p of sorted) {
      const last = deduped[deduped.length - 1];
      if (last !== undefined && p.startsWith(last + ".")) { continue; }
      deduped.push(p);
    }

    // One collection across all paths so each listener fires once per flush
    trie.notifyPaths(deduped);
  }

  function scheduleFlush(): void {
    if (batchDepth > 0) { return; }
    if (autoBatch && !microtaskScheduled) {
      microtaskScheduled = true;
      queueMicrotask(flushNotifications);
    } else if (!autoBatch) {
      flushNotifications();
    }
  }

  function get(): T;
  function get<P extends string>(path: P): GetByPath<T, P>;
  function get(path?: string): unknown {
    if (!path) return getSnapshot();
    const value = getAtPath(state, path);
    if (tracking()) track(subscribe, () => getAtPath(state, path), value);
    return value;
  }

  function set<P extends string>(
    path: P,
    value: Updater<GetByPath<T, P>>,
  ): void {
    if (destroyed) return;
    if (path === "") {
      throw new Error("Cannot set with an empty path. Use a specific path to update state.");
    }
    const prev = state;
    // Resizing also changes length or removes subscribed descendants.
    state = applyUpdate(state, path, value, parent => pendingPaths.add(parent));
    if (state !== prev) {
      protect?.(state);
      revision++;
      pendingPaths.add(path);
      scheduleFlush();
    }
  }

  function batch(fn: () => void): void {
    batchDepth++;
    try {
      fn();
    } finally {
      batchDepth--;
      if (batchDepth === 0) {
        flushNotifications();
      }
    }
  }

  function subscribe(callback: Listener): Unsubscribe;
  function subscribe(path: string, callback: Listener): Unsubscribe;
  function subscribe(
    pathOrCallback: string | Listener,
    callback?: Listener,
  ): Unsubscribe {
    if (typeof pathOrCallback === "function") {
      return trie.addGlobal(pathOrCallback);
    }
    return trie.add(pathOrCallback, callback!);
  }

  function getSnapshot(): T {
    if (tracking()) track(subscribe, () => state, state);
    return state;
  }

  function computed<V>(deps: (keyof T & string)[], fn: (state: T) => V): ComputedRef<V> {
    return createComputed<T, V>({ getSnapshot }, deps, fn);
  }

  function notify(): void {
    if (destroyed) return;
    revision++;
    trie.notifyAll();
  }

  function reset(...paths: string[]): void {
    const keys = paths.length === 0
      ? new Set([...Object.keys(initialState), ...Object.keys(state)])
      : paths;
    batch(() => {
      for (const p of keys) {
        set(p as any, storedValue(getAtPath(initialState, p)) as any);
      }
    });
  }

  function destroy(): void {
    destroyed = true;
    trie.clear();
    pendingPaths.clear();
  }

  return {
    get,
    set,
    batch,
    subscribe,
    getSnapshot,
    getRevision: () => revision,
    computed,
    notify,
    destroy,
    reset,
  } as VersionedStore<T>;
}
