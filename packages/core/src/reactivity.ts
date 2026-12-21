import type { ComputedRef, Listener, Subscribable, Unsubscribe } from "./types.js";

type Subscribe = (listener: Listener) => Unsubscribe;
interface Dependency {
  subscribe: Subscribe;
  read: () => unknown;
  value: unknown;
}

// ESM and CommonJS can load different copies of core in one application.
// Share only the synchronous collection stack, never store instances.
const key = Symbol.for("@snapstore/core/collector/v1");
interface Collector { current?: Dependency[] }
const host = globalThis as typeof globalThis & { [key]?: Collector };
const collector = host[key] ??= {} as Collector;

export function tracking() { return collector.current !== undefined; }

export function track(subscribe: Subscribe, read: () => unknown, value: unknown) {
  collector.current?.push({ subscribe, read, value });
}

function collect<T>(dependencies: Dependency[] | undefined, fn: () => T): T {
  const parent = collector.current;
  collector.current = dependencies;
  try { return fn(); }
  finally { collector.current = parent; }
}

function changed(deps: Dependency[]) {
  return deps.some(dep => !Object.is(dep.read(), dep.value));
}

/** Pull through nested calculations so reads inside a batch are always current. */
export function computed<T>(
  calculate: () => T,
  sources?: readonly Subscribable<object>[],
): ComputedRef<T> {
  // Explicit external stores have no instrumented getters. Keep stable
  // subscription identities and recheck snapshots before every cached read.
  const external = sources?.map(source => ({
    read: () => source.getSnapshot(),
    subscribe: (listener: Listener) => source.subscribe(listener),
  }));
  let deps: Dependency[] | undefined;
  let value: T;
  let evaluating = false;
  let stopped = false;
  return {
    get() {
      if (stopped) return value;
      if (evaluating) throw Error("Cyclic computed dependency");
      if (!deps || changed(deps)) {
        evaluating = true;
        try {
          const next: Dependency[] = [];
          if (external) {
            for (const source of external) next.push({ ...source, value: source.read() });
          }
          value = collect(next, calculate);
          deps = next;
        } finally {
          evaluating = false;
        }
      }
      if (collector.current) for (const dep of deps) collector.current.push(dep);
      return value;
    },
    destroy() {
      if (!deps) this.get();
      deps = undefined;
      stopped = true;
    },
  };
}

export interface WatchOptions { immediate?: boolean }

/** Observe only selector reads. Keep one subscription per source as branches switch. */
export function watch<T>(
  selector: () => T, callback: (value: T, previous: T | undefined) => void, options?: WatchOptions,
): Unsubscribe {
  let deps: Dependency[] = [];
  const subscriptions = new Map<Subscribe, Unsubscribe>();
  let running = false;
  let stopped = false;
  let initialized = false;
  let value: T;
  const stop = () => {
    stopped = true;
    for (const unsubscribe of subscriptions.values()) unsubscribe();
    subscriptions.clear();
    deps = [];
  };
  const refresh = () => {
    if (running || stopped) return;
    running = true;
    try {
      while (!stopped && (!initialized || changed(deps))) {
        const next: Dependency[] = [];
        const selected = collect(next, selector);
        if (stopped) return;
        const sources = new Set(next.map(dep => dep.subscribe));
        for (const [source, unsubscribe] of subscriptions) {
          if (!sources.has(source)) {
            unsubscribe();
            subscriptions.delete(source);
          }
        }
        for (const source of sources) {
          if (!subscriptions.has(source)) subscriptions.set(source, source(refresh));
        }
        deps = next;
        const previous = value;
        const notify = initialized ? !Object.is(value, selected) : options?.immediate;
        initialized = true;
        value = selected;
        if (notify) collect(undefined, () => callback(selected, previous));
      }
    } finally {
      running = false;
    }
  };
  try { refresh(); }
  catch (error) { stop(); throw error; }
  return stop;
}
