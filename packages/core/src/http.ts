import { storedValue } from "./structural.js";
import type { ApiAccessor, HttpClient, HttpMethod, HttpRequestInit, RawStore } from "./types.js";
import type { Operations } from "./operations.js";

interface SendParams<K> {
  key?: K;
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  target?: string;
  onSuccess?: (data: unknown) => void;
  onError?: (error: Error) => void;
}

const defaultHttpClient: HttpClient = {
  async request(url, init) {
    const fetchInit: RequestInit = { method: init?.method ?? "GET" };
    const merged = mergeHeaders(init?.headers);
    if (merged) { fetchInit.headers = merged; }
    if (init?.body !== undefined) {
      fetchInit.body = JSON.stringify(init.body);
      if (!merged || !Object.keys(merged).some(key => key.toLowerCase() === "content-type")) {
        fetchInit.headers = { "Content-Type": "application/json", ...merged };
      }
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

export function getHttpClient(): HttpClient { return httpClient; }

export function setHttpClient(client: HttpClient): void {
  httpClient = client;
}

/** Set default headers merged into every HTTP request. Per-request headers override defaults. */
export function setDefaultHeaders(headers: Record<string, string>): void {
  defaultHeaders = headers;
}

// Header names are case insensitive. Retain the winning spelling for custom clients.
function mergeHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  const entries = new Map<string, [string, string]>();
  for (const source of [defaultHeaders, headers]) {
    if (!source) continue;
    for (const pair of Object.entries(source)) entries.set(pair[0].toLowerCase(), pair);
  }
  return entries.size ? Object.fromEntries(entries.values()) : undefined;
}

// Wrap only failures whose handler completed successfully. A value thrown by
// user code, including a primitive, must propagate unchanged.
class HandledFailure extends Error {}

function fail(error: unknown, onError?: (error: Error) => void, fallback = false): never {
  if (!onError && !fallback) throw error;
  const cause = error instanceof Error ? error : new Error("Unknown error");
  onError?.(cause);
  throw new HandledFailure(cause.message, { cause });
}

export function createApi<T extends object, K extends string>(
  store: RawStore<T>,
  operations: Operations<K>,
  client: () => HttpClient,
): ApiAccessor<K, T> {
  function send(url: string, init: HttpRequestInit) {
    const http = client();
    // The default client also supports direct this.http.request() calls.
    if (http !== defaultHttpClient) init.headers = mergeHeaders(init.headers);
    return http.request(url, init);
  }

  type Commit = (write: () => void) => void;

  async function track(key: K | undefined, task: (stale: () => boolean, commit: Commit) => Promise<void>) {
    let notificationError: { cause: unknown } | undefined;
    const commit: Commit = write => {
      // batch flushes subscribers after the write. A failure in the flush
      // must never run a request fallback or roll back a successful write.
      let committed = false;
      try {
        store.batch(() => {
          write();
          committed = true;
        });
      } catch (error) {
        if (!committed) throw error;
        notificationError = { cause: error };
      }
    };
    try {
      await operations.run(key, stale => task(stale, commit));
    } catch (error) {
      if (!(error instanceof HandledFailure)) throw error;
    }
    if (notificationError) throw notificationError.cause;
  }

  function request(method: HttpMethod, params: SendParams<K> & { fallback?: unknown }) {
    return track(params.key, async (stale, commit) => {
      const read = method === "GET";
      try {
        const data = await send(params.url, {
          method,
          ...(!read && { body: params.body }),
          headers: params.headers,
        });
        if (typeof params.target === "string") {
          if (!stale()) commit(() => store.set(params.target as never, storedValue(data) as never));
        } else if (!read || !stale()) {
          // Completed mutations still need acknowledgement when superseded.
          params.onSuccess?.(data);
        }
      } catch (error) {
        if (read && stale()) return;
        if (read && "fallback" in params && typeof params.target === "string") {
          commit(() => store.set(params.target as never, storedValue(params.fallback) as never));
          fail(error, params.onError, true);
        }
        fail(error, params.onError);
      }
    });
  }

  const skipped = Symbol("skipped");
  return {
    fetch: <R>(params: { key?: K; fn: (isStale: () => boolean) => Promise<R> }) =>
      operations.run(params.key, params.fn),
    all: ({ key, requests, onError }) => track(key, async (stale, commit) => {
      let failed = false;
      try {
        const results = await Promise.all(requests.map(async req => {
          try {
            return await send(req.url, {
              method: req.method ?? "GET",
              body: req.body,
              headers: req.headers,
            });
          } catch (error) {
            if (!req.onError) throw error;
            if (!failed && !stale()) req.onError(error instanceof Error ? error : new Error("Unknown error"));
            return skipped;
          }
        }));
        if (stale()) return;
        commit(() => {
          requests.forEach((req, i) => {
            if (results[i] !== skipped) {
              store.set(req.target as never, storedValue(results[i]) as never);
            }
          });
        });
      } catch (error) {
        failed = true;
        if (!stale()) fail(error, onError);
      }
    }),
    get: (params: SendParams<K>) => request("GET", params),
    post: (params: SendParams<K>) => request("POST", params),
    put: (params: SendParams<K>) => request("PUT", params),
    patch: (params: SendParams<K>) => request("PATCH", params),
    delete: (params: SendParams<K>) => request("DELETE", params),
  };
}
