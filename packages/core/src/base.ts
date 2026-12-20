import type {
  RawStore,
  StoreOptions,
  Listener,
  Unsubscribe,
  OperationState,
  HttpClient,
  StateAccessor,
  ApiAccessor,
  Subscribable,
  DotPaths,
  GetByPath,
  HttpMethod,
  AsyncStatusValue,
} from "./types.js";
import { asyncStatus } from "./types.js";
import { createStore } from "./store.js";
import { storedValue } from "./structural.js";

interface SendParams<K> {
  key?: K;
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  target?: string;
  onSuccess?: (data: unknown) => void;
  onError?: (error: Error) => void;
}

// Frozen so getStatus can hand out the stored object directly (stable identity,
// no defensive copy) without callers being able to corrupt internal state.
function operationState(status: AsyncStatusValue, error: string | null = null): OperationState {
  return Object.freeze({ status: asyncStatus(status), error });
}

const IDLE_STATE: OperationState = operationState("idle");
const HANDLED = Symbol("handled");

const defaultHttpClient: HttpClient = {
  async request(url, init) {
    const fetchInit: RequestInit = { method: init?.method ?? "GET" };
    const merged = { ...defaultHeaders, ...init?.headers };
    if (Object.keys(merged).length) { fetchInit.headers = merged; }
    if (init?.body !== undefined) {
      fetchInit.body = JSON.stringify(init.body);
      fetchInit.headers = { "Content-Type": "application/json", ...merged };
    }
    const res = await fetch(url, fetchInit);
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const text = await res.text();
        if (text) {
          const json = JSON.parse(text);
          message = json.error ?? json.message ?? message;
        }
      } catch {}
      throw new Error(message);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : undefined;
  },
};

let httpClient: HttpClient = defaultHttpClient;
let defaultHeaders: Record<string, string> = {};

/** Replace the global HTTP client used by `api.get` and `api.post/put/patch/delete`. */
export function setHttpClient(client: HttpClient): void {
  httpClient = client;
}

/** Set default headers merged into every HTTP request. Per-request headers override defaults. */
export function setDefaultHeaders(headers: Record<string, string>): void {
  defaultHeaders = headers;
}

export class SnapStore<T extends object, K extends string = string> {
  private _store: RawStore<T>;
  private _operations = new Map<K, OperationState>();
  private _generations = new Map<K, number>();
  private _derived: { path: string; sync: () => void; unsubscribe: Unsubscribe }[] = [];

  private _httpClient: HttpClient | null;

  protected get http(): HttpClient {
    return this._httpClient ?? httpClient;
  }

  protected readonly state: StateAccessor<T>;
  protected readonly api: ApiAccessor<K, T>;

  constructor(initialState: T, options?: StoreOptions) {
    this._store = createStore(initialState, options);
    this._httpClient = options?.httpClient ?? null;

    const store = this._store;
    const operations = this._operations;
    const generations = this._generations;
    const resolveClient = (): HttpClient => this.http;

    // takeLatest semantic: if a newer call starts for the same key, the older
    // call's promise resolves silently (no reject, no state update). The `stale`
    // predicate passed to `fn` reports whether this call has been superseded, so
    // every tracked operation guards its state writes the same way.
    const doTracked = async <R>(key: K, fn: (stale: () => boolean) => Promise<R>): Promise<R | undefined> => {
      const gen = (generations.get(key) ?? 0) + 1;
      generations.set(key, gen);
      const stale = (): boolean => generations.get(key) !== gen;
      operations.set(key, operationState("loading"));
      store.notify();
      try {
        const result = await fn(stale);
        if (stale()) { return undefined; }
        operations.set(key, operationState("ready"));
        store.notify();
        return result;
      } catch (e) {
        if (stale()) { return undefined; }
        operations.set(key, operationState("error", e instanceof Error ? e.message : "Unknown error"));
        store.notify();
        throw e;
      }
    };

    const runOrTrack = async <R>(key: K | undefined, fn: (stale: () => boolean) => Promise<R>): Promise<R | undefined> => {
      if (key !== undefined) {
        return doTracked(key, fn);
      }
      return fn(() => false);
    };

    const mergeHeaders = (headers?: Record<string, string>): Record<string, string> | undefined => {
      const merged = { ...defaultHeaders, ...headers };
      return Object.keys(merged).length ? merged : undefined;
    };

    const callOnError = (onError: ((error: Error) => void) | undefined, e: unknown, rethrown?: WeakSet<object>): void => {
      if (!onError) { return; }
      try {
        onError(e instanceof Error ? e : new Error("Unknown error"));
      } catch (userError) {
        if (rethrown && typeof userError === "object" && userError !== null) {
          rethrown.add(userError);
        }
        throw userError;
      }
    };

    const swallowIfHandled = async (params: { onError?: (error: Error) => void; suppress?: boolean }, fn: (rethrown: WeakSet<object>) => Promise<void>): Promise<void> => {
      const rethrown = new WeakSet<object>();
      try {
        await fn(rethrown);
      } catch (e) {
        if (typeof e === "object" && e !== null && rethrown.has(e)) { throw e; }
        if (!params.onError && !params.suppress) { throw e; }
      }
    };

    const doSend = async (method: string, params: SendParams<K>): Promise<void> => {
      await swallowIfHandled(params, (rethrown) => runOrTrack(params.key, async (stale) => {
        try {
          const data = await resolveClient().request(params.url, {
            method,
            body: params.body,
            headers: mergeHeaders(params.headers),
          });
          if (typeof params.target === "string") {
            // A superseded mutation must not clobber target state written by a
            // newer call with the same key; its callbacks still fire.
            if (!stale()) {
              store.set(params.target as never, storedValue(data) as never);
            }
          } else {
            params.onSuccess?.(data);
          }
        } catch (e) {
          callOnError(params.onError, e, rethrown);
          throw e;
        }
      }));
    };

    const doGet = async (params: SendParams<K> & { fallback?: unknown }): Promise<void> => {
      const hasFallback = "fallback" in params;
      await swallowIfHandled({ ...params, suppress: hasFallback }, (rethrown) => runOrTrack(params.key, async (stale) => {
        try {
          const data = await resolveClient().request(params.url, {
            method: "GET",
            headers: mergeHeaders(params.headers),
          });
          if (stale()) { return; }
          if (typeof params.target === "string") {
            store.set(params.target as never, storedValue(data) as never);
          } else {
            params.onSuccess?.(data);
          }
        } catch (e) {
          if (stale()) { return; }
          if ("fallback" in params && typeof params.target === "string") {
            store.set(params.target as never, storedValue(params.fallback) as never);
          }
          callOnError(params.onError, e, rethrown);
          throw e;
        }
      }));
    };

    this.state = {
      get: ((path?: string): unknown => {
        if (path === undefined) { return store.get(); }
        return (store.get as (p: string) => unknown)(path);
      }) as StateAccessor<T>["get"],

      set: (path, value) => store.set(path, value),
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

    this.api = {
      fetch: async <R>(params: { key?: K; fn: () => Promise<R> }): Promise<R | undefined> => {
        return runOrTrack(params.key, params.fn);
      },
      all: async (params: { key?: K; requests: Array<{ url: string; target: string; method?: HttpMethod; body?: unknown; headers?: Record<string, string>; onError?: (error: Error) => void }>; onError?: (error: Error) => void }) => {
        await swallowIfHandled(params, (rethrown) => runOrTrack(params.key, async (stale) => {
          let batchFailed = false;
          try {
            const results = await Promise.all(
              params.requests.map(async (req) => {
                try {
                  return await resolveClient().request(req.url, {
                    method: req.method ?? "GET",
                    body: req.body,
                    headers: mergeHeaders(req.headers),
                  });
                } catch (e) {
                  if (req.onError && !stale() && !batchFailed) {
                    callOnError(req.onError, e);
                    return HANDLED;
                  }
                  if (req.onError) { return HANDLED; }
                  throw e;
                }
              })
            );

            if (stale()) { return; }
            store.batch(() => {
              params.requests.forEach((req, i) => {
                if (results[i] !== HANDLED) {
                  store.set(req.target as never, storedValue(results[i]) as never);
                }
              });
            });
          } catch (e) {
            batchFailed = true;
            if (stale()) { return; }
            callOnError(params.onError, e, rethrown);
            throw e;
          }
        }));
      },
      get: (params: SendParams<K> & { fallback?: unknown }) => doGet(params),
      post: (params: SendParams<K>) => doSend("POST", params),
      put: (params: SendParams<K>) => doSend("PUT", params),
      patch: (params: SendParams<K>) => doSend("PATCH", params),
      delete: (params: SendParams<K>) => doSend("DELETE", params),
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
  getSnapshot = (): T => {
    return this._store.getSnapshot();
  };

  /** Get the async status of an operation by key. Returns `idle` if never started.
   *  The returned object is frozen and keeps a stable identity until the status
   *  changes, so it is safe to use in `connect()` prop mappings. */
  getStatus(key: K): OperationState {
    return this._operations.get(key) ?? IDLE_STATE;
  }

  /** Reset operation status to `idle`. With a key, resets that operation; without, resets all. */
  resetStatus(key?: K): void {
    if (key !== undefined) {
      if (!this._operations.has(key)) {
        return;
      }
      this._operations.delete(key);
      const gen = (this._generations.get(key) ?? 0) + 1;
      this._generations.set(key, gen);
    } else {
      if (this._operations.size === 0) {
        return;
      }
      this._operations.clear();
      for (const k of this._generations.keys()) {
        this._generations.set(k, (this._generations.get(k) ?? 0) + 1);
      }
    }
    this._store.notify();
  }

  /** Keep a local state key in sync with a value selected from an external store. Cleaned up on `destroy()`. */
  protected derive<S extends object, P extends DotPaths<T> & string>(
    localKey: P,
    source: Subscribable<S>,
    selector: (state: S) => GetByPath<T, P>,
  ): void {
    const sync = () => {
      const value = selector(source.getSnapshot());
      if (!Object.is(value, this.state.get(localKey))) {
        this.state.set(localKey, storedValue(value));
      }
    };
    sync();
    this._derived.push({ path: localKey, sync, unsubscribe: source.subscribe(sync) });
  }

  /** Tear down subscriptions and cleanup. */
  destroy(): void {
    for (const { unsubscribe } of this._derived) unsubscribe();
    this._derived.length = 0;
    this._store.destroy();
  }
}
