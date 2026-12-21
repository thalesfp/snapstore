import type { DotPaths, WriteByPath, FetchAccessor, OperationOptions, StoreOptions } from "@snapstore/core";

export interface HttpOptions extends StoreOptions {
  httpClient?: HttpClient | (() => HttpClient);
  headers?: () => Record<string, string>;
}

/** Options for an HTTP request (method, body, headers). */
export interface HttpRequestInit {
  signal?: AbortSignal;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Interface for the HTTP layer used by `api.get` and `api.post/put/patch/delete`. */
export interface HttpClient {
  request<R = unknown>(url: string, init?: HttpRequestInit): Promise<R>;
}

/** Options for HTTP verb methods (`api.post`, `api.put`, etc.). */
export interface ApiRequestOptions<R = unknown> {
  body?: unknown;
  headers?: Record<string, string>;
  onSuccess?: (data: R) => void;
  onError?: (error: Error) => void;
}

/** Base params shared by all HTTP verb methods. */
export interface ApiBaseParams<K extends string> extends OperationOptions<K> {
  key?: K;
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
  onError?: (error: Error) => void;
}

/** Verb params that store the response at a state path. */
export type ApiTargetParams<K extends string, P extends string> = ApiBaseParams<K> & { target: P };

/** Verb params with an optional success callback. */
export type ApiCallbackParams<K extends string, R = unknown> = ApiBaseParams<K> & { onSuccess?: (data: R) => void };

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** A single request entry for `api.all`. Each target is independently validated as a valid state path. */
export type AllRequest<T extends object> = {
  [P in DotPaths<T>]: { url: string; target: P; method?: HttpMethod; body?: unknown; headers?: Record<string, string>; onError?: (error: Error) => void };
}[DotPaths<T>];

/** Methods for async operations with automatic status tracking. Accessed via `this.api` inside a `SnapStore` subclass. */
export interface ApiAccessor<K extends string, T extends object = object> extends FetchAccessor<K> {
  /**
   * Run multiple requests in parallel under a single tracked operation.
   * Each request stores its result at the specified `target` path.
   * Individual requests can have their own `onError` for per-request fallbacks.
   * @example await this.api.all({ key: "dashboard", requests: [
   *   { url: "/api/todos", target: "todos" },
   *   { url: "/api/stats", target: "stats" },
   * ]})
   */
  all(params: OperationOptions<K> & { requests: AllRequest<T>[]; onError?: (error: Error) => void }): Promise<void>;
  /**
   * Perform a GET request and store the result at a state path.
   * Pass `fallback` to set the target to a default value on error (suppresses the error).
   * @example await this.api.get({ url: "/api/todos", target: "todos", fallback: [] })
   */
  get<P extends DotPaths<T>>(params: OperationOptions<K> & { url: string; target: P; fallback?: WriteByPath<T, P>; headers?: Record<string, string>; onError?: (error: Error) => void }): Promise<void>;
  /**
   * Perform a GET request with a callback.
   * @example await this.api.get({ key: "fetch", url: "/api/todos", onSuccess: (data) => ... })
   */
  get<R = unknown>(params: OperationOptions<K> & { url: string; onSuccess?: (data: R) => void; headers?: Record<string, string>; onError?: (error: Error) => void }): Promise<void>;
  /** @example await this.api.post({ url: "/api/todos", body: { title: "New" }, target: "currentTodo" }) */
  post<P extends DotPaths<T>>(params: ApiTargetParams<K, P>): Promise<void>;
  /** @example await this.api.post({ key: "create", url: "/api/todos", body: { title: "New" } }) */
  post<R = unknown>(params: ApiCallbackParams<K, R>): Promise<void>;
  /** @example await this.api.put({ url: "/api/todos/1", body: updated, target: "currentTodo" }) */
  put<P extends DotPaths<T>>(params: ApiTargetParams<K, P>): Promise<void>;
  /** @example await this.api.put({ key: "update", url: "/api/todos/1", body: updated }) */
  put<R = unknown>(params: ApiCallbackParams<K, R>): Promise<void>;
  /** @example await this.api.patch({ url: "/api/todos/1", body: { done: true }, target: "currentTodo" }) */
  patch<P extends DotPaths<T>>(params: ApiTargetParams<K, P>): Promise<void>;
  /** @example await this.api.patch({ key: "toggle", url: "/api/todos/1", body: { done: true } }) */
  patch<R = unknown>(params: ApiCallbackParams<K, R>): Promise<void>;
  /** @example await this.api.delete({ url: "/api/todos/1", target: "lastDeleted" }) */
  delete<P extends DotPaths<T>>(params: ApiTargetParams<K, P>): Promise<void>;
  /** @example await this.api.delete({ key: "remove", url: "/api/todos/1" }) */
  delete<R = unknown>(params: ApiCallbackParams<K, R>): Promise<void>;
}
