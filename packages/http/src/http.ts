import { SnapStore, storedValue } from "@snapstore/core";
import type { DeepReadonly, WriteByPath, DotPaths, OperationContext, OperationOptions, Result } from "@snapstore/core";
import type { ApiAccessor, HttpClient, HttpMethod, HttpOptions, HttpRequestInit } from "./types.js";

export interface RequestOptions<K extends string, R> extends OperationOptions<K> {
  url: string;
  method?: HttpMethod;
  body?: unknown;
  headers?: Record<string, string>;
  onSuccess?: (data: R) => void;
  onError?: (error: Error) => void;
}

export const defaultHttpClient: HttpClient = {
  async request(url, init) {
    const fetchInit: RequestInit = { method: init?.method ?? "GET" };
    if (init?.signal) fetchInit.signal = init.signal;
    const merged = init?.headers;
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

// Header names are case insensitive. Retain the winning spelling for custom clients.
function mergeHeaders(defaultHeaders: Record<string, string>, headers?: Record<string, string>): Record<string, string> | undefined {
  const entries = new Map<string, [string, string]>();
  for (const source of [defaultHeaders, headers]) {
    if (!source) continue;
    for (const pair of Object.entries(source)) entries.set(pair[0].toLowerCase(), pair);
  }
  return entries.size ? Object.fromEntries(entries.values()) : undefined;
}

/** Resolve live settings at dispatch time. Providers never change another client. */
export function createHttpClient(options: HttpOptions = {}): HttpClient {
  return {
    request<R>(url: string, init?: HttpRequestInit) {
      const source = options.httpClient ?? defaultHttpClient;
      const client = typeof source === "function" ? source() : source;
      const headers = mergeHeaders(options.headers?.() ?? {}, init?.headers);
      if (!init && !headers) return client.request<R>(url);
      return client.request<R>(url, { ...init, headers });
    },
  };
}

function asError(value: unknown) {
  return value instanceof Error ? value : new Error(String(value));
}

type TargetOptions<K extends string> = Omit<RequestOptions<K, unknown>, "onSuccess"> & { onSuccess?: never };
// For explicit response types (request<User>(...)), restrict the target to
// paths that accept the whole response, not just one member of a union.
type TargetFor<T, R> = {
  [P in DotPaths<T>]: [R] extends [WriteByPath<T, P>] ? P : never;
}[DotPaths<T>];

type LegacyRequest<K extends string, T extends object> = RequestOptions<K, unknown> & { target?: DotPaths<T>; fallback?: unknown };

export class HttpStore<T extends object, K extends string = string> extends SnapStore<T, K> {
  protected readonly http: HttpClient;
  declare protected readonly api: ApiAccessor<K, T>;

  constructor(initial: T, options?: HttpOptions) {
    super(initial, options);
    this.http = createHttpClient(options);
    const send = async (method: HttpMethod, params: LegacyRequest<K, T>) => {
      const result = await this.dispatch({ ...params, method }, false);
      if (!result.ok && "error" in result && !params.onError && !(method === "GET" && "fallback" in params)) {
        throw result.error;
      }
    };
    this.api = {
      ...this.api,
      get: (p: LegacyRequest<K, T>) => send("GET", p),
      post: (p: LegacyRequest<K, T>) => send("POST", p),
      patch: (p: LegacyRequest<K, T>) => send("PATCH", p),
      put: (p: LegacyRequest<K, T>) => send("PUT", p),
      delete: (p: LegacyRequest<K, T>) => send("DELETE", p),
      all: async params => {
        const result = await this.requestAll(params);
        if (!result.ok && "error" in result && !params.onError) throw result.error;
      },
    };
  }

  // A throwing subscriber must not turn a completed write into a request failure.
  private async track<R>(options: OperationOptions<K>, task: (
    context: OperationContext, commit: (write: () => void) => void,
  ) => Promise<R>): Promise<Result<R>> {
    const errors: unknown[] = [];
    const result = await this.api.run(options, context => task(context, write => {
      if (context.isStale()) return;
      let committed = false;
      try {
        this.state.batch(() => {
          write();
          committed = true;
        });
      } catch (error) {
        if (!committed) throw error;
        errors.push(error);
      }
    }));
    if (errors.length) throw errors[0];
    return result;
  }

  protected request<P extends DotPaths<T>>(params: TargetOptions<K> & {
    target: P; fallback?: NoInfer<WriteByPath<T, P>>;
  }): Promise<Result<DeepReadonly<WriteByPath<T, P>>>>;
  protected request<R>(params: TargetOptions<K> & {
    target: TargetFor<T, R>; fallback?: R;
  }): Promise<Result<DeepReadonly<R>>>;
  protected request<R = unknown>(params: RequestOptions<K, R> & {
    target?: never; fallback?: never;
  }): Promise<Result<R>>;
  protected request(params: LegacyRequest<K, T>): Promise<Result<unknown>> {
    return this.dispatch(params, true);
  }

  private dispatch<R>(params: RequestOptions<K, R> & { target?: DotPaths<T>; fallback?: R }, returnData: boolean): Promise<Result<R>> {
    const { method = "GET", key, itemId, target } = params;
    const strategy = params.strategy ?? (method === "GET" ? undefined : "parallel");
    return this.track({ key, itemId, strategy }, async (context, commit) => {
      // Providers run synchronously. Only a rejected transport promise
      // should trigger a fallback or an expected error.
      const response = this.http.request<R>(params.url, {
        method, signal: context.signal, headers: params.headers,
        ...(method !== "GET" && { body: params.body }),
      });
      let data: R;
      try {
        data = await response;
      } catch (error) {
        if (!context.isStale()) {
          if (method === "GET" && "fallback" in params && target !== undefined) {
            commit(() => this.state.set(target as never, storedValue(params.fallback) as never));
          }
          if (!context.isStale() && params.onError) await params.onError(asError(error));
        }
        return context.fail(error);
      }
      if (context.isStale()) return data;
      if (target !== undefined) {
        // The store takes ownership of the response. Only typed callers
        // receive a second copy. Legacy verbs return void.
        const output = returnData && data !== null && typeof data === "object" ? structuredClone(data) : data;
        commit(() => this.state.set(target as never, storedValue(data) as never));
        return output;
      }
      if (params.onSuccess) await params.onSuccess(data);
      return data;
    });
  }

  protected requestAll(params: Parameters<ApiAccessor<K, T>["all"]>[0]): Promise<Result<void>> {
    return this.track(params, async (context, commit) => {
      // Only rejected transport calls enter the fallback path. Never catch
      // callback errors as if they were network failures.
      const required = Symbol("required");
      const skipped = Symbol("skipped");
      let failed = false;
      const handlers: Promise<void>[] = [];
      const invoke = (handler: (error: Error) => void, error: Error) => {
        const task = (async () => { await handler(error); })();
        handlers.push(task);
        return task;
      };
      const requests = params.requests.map(async req => {
        const response = this.http.request(req.url, {
          method: req.method ?? "GET", headers: req.headers, body: req.body, signal: context.signal,
        });
        try {
          return await response;
        } catch (error) {
          if (!req.onError) throw { [required]: asError(error) };
          if (!failed && !context.isStale()) await invoke(req.onError, asError(error));
          return skipped;
        }
      });
      const results = await Promise.all(requests).catch(async error => {
        failed = true;
        const cause = error?.[required];
        if (cause && !context.isStale() && params.onError) invoke(params.onError, cause);
        // A required failure must not hide exceptions from callbacks already
        // running. Do not wait for pending transports or start late handlers.
        const failures = (await Promise.allSettled(handlers)).flatMap(outcome =>
          outcome.status === "rejected" ? [outcome.reason] : []);
        if (!cause && !failures.includes(error)) failures.unshift(error);
        if (failures.length > 1) throw new AggregateError(failures, "Batch handlers failed");
        if (failures.length) throw failures[0];
        return context.fail(cause);
      });
      commit(() => results.forEach((value, i) => {
        if (value !== skipped) this.state.set(params.requests[i].target as never, storedValue(value) as never);
      }));
    });
  }
}
