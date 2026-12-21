import { track, tracking, watch, type WatchOptions } from "./reactivity.js";
import type {
  Snapshot,
  StoreOptions,
  Listener,
  Unsubscribe,
  FetchAccessor,
  StateAccessor,
  Subscribable,
  DotPaths,
  WriteByPath,
} from "./types.js";
import { createVersionedStore, type VersionedStore } from "./store.js";
import { storedValue } from "./structural.js";
import { Operations } from "./operations.js";
import type { OperationOptions, OperationContext, Result, ItemId, Status } from "./operations.js";

export class SnapStore<T extends object, K extends string = string> {
  private _watchers = new Set<Unsubscribe>();
  private _destroyed = false;
  private _store: VersionedStore<T>;
  private _operations: Operations<K>;
  private _derived: { path: string; sync: () => void; unsubscribe: Unsubscribe }[] = [];

  protected readonly state: StateAccessor<T>;
  protected readonly api: FetchAccessor<K>;

  constructor(initialState: T, options?: StoreOptions) {
    this._store = createVersionedStore(initialState, options);

    const store = this._store;
    this._operations = new Operations<K>(() => {
      if (!this.onStatusChange()) store.notify();
    });
    this.api = {
      fetch: async <R>({ key, fn }: { key?: K; fn: (stale: () => boolean) => Promise<R> }) => {
        const result = await this.run({ key }, async context => {
          try { return await fn(context.isStale); } catch (error) { return context.fail(error); }
        });
        if (result.ok) return result.data;
        if ("error" in result) throw result.error;
      },
    };

    this.state = {
      get: store.get,
      set: store.set,
      batch: (fn) => store.batch(fn),
      merge: (updates) => {
        store.batch(() => {
          for (const key of Object.keys(updates)) {
            const value = (updates as Record<string, unknown>)[key];
            store.set(key as never, storedValue(value) as never);
          }
        });
      },
      computed: (deps, fn) => store.computed(deps, fn),
      append: (path, ...items) => {
        store.set(path as any, ((prev: any) => [...(prev as any[]), ...items]) as any);
      },
      prepend: (path, ...items) => {
        store.set(path as any, ((prev: any) => [...items, ...(prev as any[])]) as any);
      },
      insertAt: (path, index, ...items) => {
        store.set(path as any, ((prev: any) => {
          const arr = prev as any[];
          return [...arr.slice(0, index), ...items, ...arr.slice(index)];
        }) as any);
      },
      patch: (path, predicate, updates) => {
        store.set(path as any, ((prev: any) => {
          const arr = prev as any[];
          let changed = false;
          const result = arr.map((item: any) => {
            if (item == null) { return item; }
            if (predicate(item)) {
              changed = true;
              return Object.assign(Object.create(Object.getPrototypeOf(item)), item, updates);
            }
            return item;
          });
          return changed ? result : arr;
        }) as any);
      },
      remove: (path, predicate) => {
        store.set(path as any, ((prev: any) => {
          const arr = prev as any[];
          const result = arr.filter((item: any) => !predicate(item));
          return result.length === arr.length ? arr : result;
        }) as any);
      },
      removeAt: (path, index) => {
        store.set(path as any, ((prev: any) => {
          const arr = prev as any[];
          const i = index < 0 ? arr.length + index : index;
          if (i < 0 || i >= arr.length) {
            throw new RangeError(`Index ${index} out of bounds for array of length ${arr.length}`);
          }
          return [...arr.slice(0, i), ...arr.slice(i + 1)];
        }) as any);
      },
      at: (path, index) => {
        return (store.get(path as any) as any[]).at(index);
      },
      filter: (path: string, predicate: (item: never) => boolean) => {
        return (store.get(path as any) as never[]).filter(predicate);
      },
      find: (path: string, predicate: (item: never) => boolean) => {
        return (store.get(path as any) as never[]).find(predicate);
      },
      findIndexOf: (path, predicate) => {
        return (store.get(path as any) as any[]).findIndex(predicate);
      },
      count: (path, predicate) => {
        return (store.get(path as any) as any[]).filter(predicate).length;
      },
      reset: (...paths) => store.batch(() => {
        store.reset(...paths);
        // A reset restores derived fields from their live source, including
        // fields nested below a reset parent.
        for (const { path, sync } of this._derived) {
          if (!paths.length || paths.some((p: string) => p === path || path.startsWith(p + ".") || p.startsWith(path + "."))) {
            sync();
          }
        }
      }),
    };
  }

  /** Subscribe to all state changes. Returns an unsubscribe function. */
  subscribe(callback: Listener): Unsubscribe;
  /** Subscribe to changes at a specific dot-separated path. */
  subscribe(path: string, callback: Listener): Unsubscribe;
  subscribe(pathOrCallback: string | Listener, callback?: Listener): Unsubscribe {
    if (typeof pathOrCallback === "function") {
      return this._store.subscribe(pathOrCallback);
    }
    return this._store.subscribe(pathOrCallback, callback!);
  }

  /** Return a snapshot of the current state. Compatible with React's `useSyncExternalStore`. */
  getSnapshot = (): Snapshot<T> => {
    return this._store.getSnapshot();
  };

  /** Includes status changes even when the state snapshot is unchanged. */
  getRevision = (): number => this._store.getRevision();

  /** Return true if a derived state write already notified subscribers. */
  protected onStatusChange(): boolean { return false; }

  /** Run an owned action. Use context.fail for expected errors. */
  protected run<R>(options: OperationOptions<K>, work: (context: OperationContext) => R | Promise<R>): Promise<Result<R>> {
    return this._operations.run(options, work);
  }

  /** Get the async status of an operation by key. Returns `idle` if never started.
   *  The returned object is frozen and keeps a stable identity until the status
   *  changes, so it is safe to use in `connect()` prop mappings. */
  getStatus(key: K, itemId?: ItemId): Status {
    const value = this._operations.get(key, itemId);
    if (tracking()) track(this._store.subscribe, () => this._operations.get(key, itemId), value);
    return value;
  }

  /** Reset operation status to `idle`. With a key, resets that operation; without, resets all. */
  resetStatus(key?: K, itemId?: ItemId): void {
    this._operations.reset(key, itemId);
  }

  protected watch<V>(selector: () => V, callback: (value: V, previous: V | undefined) => void, options?: WatchOptions): Unsubscribe {
    if (this._destroyed) return () => {};
    const stop = watch(selector, callback, options);
    if (this._destroyed) stop();
    else this._watchers.add(stop);
    return () => {
      this._watchers.delete(stop);
      stop();
    };
  }

  /** Keep a local state key in sync with a value selected from an external store. Cleaned up on `destroy()`. */
  protected derive<S extends object, P extends DotPaths<T> & string>(
    localKey: P,
    source: Subscribable<S>,
    selector: (state: Snapshot<S>) => WriteByPath<T, P>,
  ): void {
    let previous: WriteByPath<T, P>;
    const sync = (force: boolean) => {
      const value = selector(source.getSnapshot());
      // Preserve local edits when an unrelated source field changes. An
      // explicit reset always restores the selection, even if unchanged.
      if (!force && Object.is(previous, value)) return;
      previous = value;
      if (!Object.is(value, this.state.get(localKey))) {
        this.state.set(localKey, storedValue(value));
      }
    };
    sync(true);
    this._derived.push({
      path: localKey,
      sync: () => sync(true),
      unsubscribe: source.subscribe(() => sync(false)),
    });
  }

  /** Tear down subscriptions and cleanup. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._store.destroy();
    for (const stop of this._watchers) stop();
    this._watchers.clear();
    this._operations.destroy();
    for (const { unsubscribe } of this._derived) unsubscribe();
    this._derived.length = 0;
  }
}
