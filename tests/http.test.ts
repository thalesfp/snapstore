// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HttpStore as SnapStore } from "@snapstore/http";
import type { ApiAccessor, HttpClient } from "@snapstore/http";
import type { StateAccessor } from "@snapstore/core";

const mockFetch = vi.fn();

// `state` and `api` are protected on SnapStore, but these tests drive them directly.
// A derived class may widen visibility, and `declare` keeps the redeclaration type-only
// so the base constructor still owns the actual assignment.
class OpenStore<T extends object, K extends string = string> extends SnapStore<T, K> {
  declare readonly state: StateAccessor<T>;
  declare readonly api: ApiAccessor<K, T>;

  snapshot() {
    return this.getSnapshot();
  }
}

// Returns an HttpClient alongside the mock backing it, so tests can stub responses and
// assert on calls without casting the mock into the HttpClient shape.
const createMockClient = () => {
  const request = vi.fn();
  const client: HttpClient = { request: (url, init) => request(url, init) };

  return { client, request };
};

class TestStore extends SnapStore<{ data: string }, "op"> {
  doGet(url: string) {
    return this.api.get<string>({ key: "op", url, onSuccess: (d) => this.state.set("data", d) });
  }
  doPost(url: string, body: unknown, headers?: Record<string, string>) {
    return this.api.post({ key: "op", url, body, headers });
  }
}

class HttpClientStore extends TestStore {
  doFetchWithHttp(url: string) {
    return this.api.fetch({ key: "op", fn: async () => {
      const data = await this.http.request<string>(url);
      this.state.set("data", data);
    }});
  }
}

describe("live header provider", () => {
  let headers: Record<string, string>;
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({ ok: true, text: () => Promise.resolve('"ok"') });
    vi.stubGlobal("fetch", mockFetch);
    headers = {};
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends default headers on GET requests", async () => {
    headers = { Authorization: "Bearer tok" };
    const store = new TestStore({ data: "" }, { headers: () => headers });
    await store.doGet("/api");

    const [, init] = mockFetch.mock.calls[0];
    expect(init.headers).toEqual({ Authorization: "Bearer tok" });
  });

  it("sends default headers on POST requests alongside Content-Type", async () => {
    headers = { Authorization: "Bearer tok" };
    const store = new TestStore({ data: "" }, { headers: () => headers });
    await store.doPost("/api", { x: 1 });

    const [, init] = mockFetch.mock.calls[0];
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer tok",
    });
  });

  it("per-request headers override defaults", async () => {
    headers = { Authorization: "Bearer default", "X-Custom": "keep" };
    const store = new TestStore({ data: "" }, { headers: () => headers });
    await store.doPost("/api", { x: 1 }, { Authorization: "Bearer override" });

    const [, init] = mockFetch.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer override");
    expect(init.headers["X-Custom"]).toBe("keep");
  });

  it("allows case-insensitive overrides, including the JSON content type", async () => {
    headers = { "X-Flavor": "lime" };
    const store = new TestStore({ data: "" }, { headers: () => headers });
    await store.doPost("/api", {}, { "x-flavor": "vanilla", "content-type": "application/custom" });
    const sent = new Headers(mockFetch.mock.calls[0][1].headers);
    expect(sent.get("x-flavor")).toBe("vanilla");
    expect(sent.get("content-type")).toBe("application/custom");
  });

  it("clearing default headers removes them", async () => {
    headers = { Authorization: "Bearer tok" };
    headers = {};
    const store = new TestStore({ data: "" }, { headers: () => headers });
    await store.doGet("/api");

    const [, init] = mockFetch.mock.calls[0];
    expect(init.headers).toBeUndefined();
  });
});

describe("error responses", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts error field from JSON body", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      text: () => Promise.resolve(JSON.stringify({ error: "Invalid credentials" })),
    });
    const store = new TestStore({ data: "" });
    await expect(store.doGet("/api")).rejects.toThrow("Invalid credentials");
  });

  it("extracts message field from JSON body", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 422,
      text: () => Promise.resolve(JSON.stringify({ message: "Something went wrong" })),
    });
    const store = new TestStore({ data: "" });
    await expect(store.doGet("/api")).rejects.toThrow("Something went wrong");
  });

  it("falls back to HTTP status on plain text body", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 422,
      text: () => Promise.resolve("Not processable"),
    });
    const store = new TestStore({ data: "" });
    await expect(store.doGet("/api")).rejects.toThrow("HTTP 422");
  });

  it("falls back to HTTP status on empty body", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve(""),
    });
    const store = new TestStore({ data: "" });
    await expect(store.doGet("/api")).rejects.toThrow("HTTP 500");
  });
});

describe("per-store httpClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the provided httpClient instead of the global one", async () => {
    const mockClient: HttpClient = { request: vi.fn().mockResolvedValue("custom") };
    const store = new HttpClientStore({ data: "" }, { httpClient: mockClient });
    await store.doGet("/api");

    expect(mockClient.request).toHaveBeenCalledWith("/api", expect.objectContaining({ method: "GET" }));
    expect(store.getSnapshot().data).toBe("custom");
  });

  it("does not call global fetch when per-store client is set", async () => {
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);

    const mockClient: HttpClient = { request: vi.fn().mockResolvedValue("local") };
    const store = new HttpClientStore({ data: "" }, { httpClient: mockClient });
    await store.doGet("/api");

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("exposes http for use inside api.fetch", async () => {
    const mockClient: HttpClient = { request: vi.fn().mockResolvedValue("via-http") };
    const store = new HttpClientStore({ data: "" }, { httpClient: mockClient });
    await store.doFetchWithHttp("/api/data");

    expect(mockClient.request).toHaveBeenCalledWith("/api/data");
    expect(store.getSnapshot().data).toBe("via-http");
  });

  it("falls back to global client when no per-store client is set", async () => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({ ok: true, text: () => Promise.resolve('"global"') });
    vi.stubGlobal("fetch", mockFetch);

    const store = new HttpClientStore({ data: "" });
    await store.doGet("/api");

    expect(mockFetch).toHaveBeenCalled();
    expect(store.getSnapshot().data).toBe("global");
  });

  it("a live client provider changes only stores using that provider", async () => {
    let client: HttpClient = { request: vi.fn().mockResolvedValue("original") };
    const other = new HttpClientStore({ data: "" }, { httpClient: client });
    const store = new HttpClientStore({ data: "" }, { httpClient: () => client });
    const laterClient: HttpClient = { request: vi.fn().mockResolvedValue("later") };

    client = laterClient;
    await other.doGet("/api");
    expect(other.getSnapshot().data).toBe("original");
    await store.doGet("/api");

    expect(laterClient.request).toHaveBeenCalledWith("/api", expect.objectContaining({ method: "GET" }));
    expect(store.getSnapshot().data).toBe("later");
  });
});

describe("named params", () => {
  interface TargetState {
    name: string;
    items: string[];
  }

  class TargetStore extends OpenStore<TargetState, "op"> {}

  let mockClient: ReturnType<typeof createMockClient>;
  let store: TargetStore;

  beforeEach(() => {
    mockClient = createMockClient();
    mockClient.request.mockResolvedValue("hello");

    store = new TargetStore({ name: "", items: [] }, { httpClient: mockClient.client });
  });

  it("api.get with target sets state at the given path", async () => {
    await store.api.get({ key: "op", url: "/api/name", target: "name" });

    expect(store.snapshot().name).toBe("hello");
  });

  it("api.get with callback works", async () => {
    await store.api.get<string>({ key: "op", url: "/api/name", onSuccess: (d) => {
      store.state.set("name", d);
    }});

    expect(store.snapshot().name).toBe("hello");
  });

  it("api.post with target sets state", async () => {
    mockClient.request.mockResolvedValue(["a", "b"]);
    await store.api.post({ key: "op", url: "/api/items", body: { x: 1 }, target: "items" });

    expect(store.snapshot().items).toEqual(["a", "b"]);
  });

  it("api.post with onSuccess callback works", async () => {
    mockClient.request.mockResolvedValue(["c"]);
    await store.api.post<string[]>({ key: "op", url: "/api/items", body: { x: 1 }, onSuccess: (d) => {
      store.state.set("items", d);
    }});

    expect(store.snapshot().items).toEqual(["c"]);
  });

  it("api.get without key skips status tracking", async () => {
    await store.api.get({ url: "/api/name", target: "name" });

    expect(store.snapshot().name).toBe("hello");
    expect(store.getStatus("op").status.isIdle).toBe(true);
  });

  it("api.fetch without key skips status tracking", async () => {
    await store.api.fetch({ fn: async () => {
      store.state.set("name", "manual");
    }});

    expect(store.snapshot().name).toBe("manual");
    expect(store.getStatus("op").status.isIdle).toBe(true);
  });

  it("api.get with key tracks status", async () => {
    await store.api.get({ key: "op", url: "/api/name", target: "name" });

    expect(store.getStatus("op").status.isReady).toBe(true);
  });
});

describe("api.all", () => {
  interface DashboardState {
    users: string[];
    stats: { count: number };
  }

  class DashboardStore extends OpenStore<DashboardState, "fetch"> {}

  let mockClient: ReturnType<typeof createMockClient>;
  let store: DashboardStore;

  beforeEach(() => {
    mockClient = createMockClient();

    store = new DashboardStore(
      { users: [], stats: { count: 0 } },
      { httpClient: mockClient.client },
    );
  });

  it("stores results at their target paths", async () => {
    mockClient.request
      .mockResolvedValueOnce(["alice", "bob"])
      .mockResolvedValueOnce({ count: 42 });

    await store.api.all({ key: "fetch", requests: [
      { url: "/api/users", target: "users" },
      { url: "/api/stats", target: "stats" },
    ]});

    expect(store.snapshot().users).toEqual(["alice", "bob"]);
    expect(store.snapshot().stats).toEqual({ count: 42 });
  });

  it("sets status to ready on success", async () => {
    mockClient.request.mockResolvedValue([]);

    await store.api.all({ key: "fetch", requests: [
      { url: "/api/users", target: "users" },
    ]});

    expect(store.getStatus("fetch").status.isReady).toBe(true);
  });

  it("skips status tracking when key is omitted", async () => {
    mockClient.request.mockResolvedValue([]);

    await store.api.all({ requests: [
      { url: "/api/users", target: "users" },
    ]});

    expect(store.getStatus("fetch").status.isIdle).toBe(true);
  });

  it("sets status to error when a request fails", async () => {
    mockClient.request
      .mockResolvedValueOnce(["alice"])
      .mockRejectedValueOnce(new Error("Server error"));

    await expect(store.api.all({ key: "fetch", requests: [
      { url: "/api/users", target: "users" },
      { url: "/api/stats", target: "stats" },
    ]})).rejects.toThrow("Server error");

    expect(store.getStatus("fetch").status.isError).toBe(true);
    expect(store.getStatus("fetch").error).toBe("Server error");
  });

  it("calls onError when a request fails and does not rethrow", async () => {
    const onError = vi.fn();
    mockClient.request.mockRejectedValue(new Error("fail"));

    await store.api.all({ key: "fetch", requests: [
      { url: "/api/users", target: "users" },
    ], onError });

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "fail" }));
    expect(store.getStatus("fetch").status.isError).toBe(true);
  });

  it("sends GET requests with correct URLs", async () => {
    mockClient.request.mockResolvedValue([]);

    await store.api.all({ requests: [
      { url: "/api/users", target: "users" },
      { url: "/api/stats", target: "stats" },
    ]});

    expect(mockClient.request).toHaveBeenCalledWith("/api/users", { signal: expect.any(AbortSignal), method: "GET", headers: undefined });
    expect(mockClient.request).toHaveBeenCalledWith("/api/stats", { signal: expect.any(AbortSignal), method: "GET", headers: undefined });
  });

  it("forwards per-request headers", async () => {
    mockClient.request.mockResolvedValue([]);

    await store.api.all({ requests: [
      { url: "/api/users", target: "users", headers: { "X-Custom": "value" } },
    ]});

    expect(mockClient.request).toHaveBeenCalledWith("/api/users", { signal: expect.any(AbortSignal), method: "GET", headers: { "X-Custom": "value" } });
  });

  it("calls per-request onError and continues when individual request fails", async () => {
    const perReqError = vi.fn();
    mockClient.request
      .mockRejectedValueOnce(new Error("fail"))
      .mockResolvedValueOnce({ count: 42 });

    await store.api.all({ key: "fetch", requests: [
      { url: "/api/users", target: "users", onError: perReqError },
      { url: "/api/stats", target: "stats" },
    ]});

    expect(perReqError).toHaveBeenCalledWith(expect.objectContaining({ message: "fail" }));
    expect(store.snapshot().stats).toEqual({ count: 42 });
    expect(store.snapshot().users).toEqual([]);
    expect(store.getStatus("fetch").status.isReady).toBe(true);
  });

  it("supports non-GET methods in requests", async () => {
    mockClient.request.mockResolvedValue({ count: 1 });

    await store.api.all({ requests: [
      { url: "/api/stats", target: "stats", method: "POST", body: { query: "active" } },
    ]});

    expect(mockClient.request).toHaveBeenCalledWith("/api/stats", {
      signal: expect.any(AbortSignal),
      method: "POST",
      body: { query: "active" },
      headers: undefined,
    });
    expect(store.snapshot().stats).toEqual({ count: 1 });
  });
});

describe("api.get fallback", () => {
  interface State {
    items: string[];
    name: string;
  }

  let mockClient: ReturnType<typeof createMockClient>;
  let store: OpenStore<State, "op">;

  beforeEach(() => {
    mockClient = createMockClient();

    store = new OpenStore<State, "op">(
      { items: [], name: "" },
      { httpClient: mockClient.client },
    );
  });

  it("sets target to fallback value on error and does not rethrow", async () => {
    mockClient.request.mockRejectedValue(new Error("fail"));

    await store.api.get({ key: "op", url: "/api/items", target: "items", fallback: ["default"] });

    expect(store.getSnapshot().items).toEqual(["default"]);
    expect(store.getStatus("op").status.isError).toBe(true);
  });

  it("uses response data when request succeeds (ignores fallback)", async () => {
    mockClient.request.mockResolvedValue(["real"]);

    await store.api.get({ key: "op", url: "/api/items", target: "items", fallback: ["default"] });

    expect(store.getSnapshot().items).toEqual(["real"]);
  });

  it("calls onError alongside fallback", async () => {
    const onError = vi.fn();
    mockClient.request.mockRejectedValue(new Error("fail"));

    await store.api.get({ key: "op", url: "/api/items", target: "items", fallback: [], onError });

    expect(store.getSnapshot().items).toEqual([]);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "fail" }));
  });
});

describe("api.fetch returns value", () => {
  let mockClient: ReturnType<typeof createMockClient>;
  let store: OpenStore<{ data: string }, "op">;

  beforeEach(() => {
    mockClient = createMockClient();

    store = new OpenStore<{ data: string }, "op">(
      { data: "" },
      { httpClient: mockClient.client },
    );
  });

  it("returns the value from fn", async () => {
    const result = await store.api.fetch({ key: "op", fn: async () => 42 });

    expect(result).toBe(42);
    expect(store.getStatus("op").status.isReady).toBe(true);
  });

  it("returns value without key", async () => {
    const result = await store.api.fetch({ fn: async () => "hello" });

    expect(result).toBe("hello");
  });
});

describe("onError rethrowing", () => {
  let mockClient: ReturnType<typeof createMockClient>;
  let store: OpenStore<{ data: string }, "op">;

  beforeEach(() => {
    mockClient = createMockClient();

    store = new OpenStore<{ data: string }, "op">(
      { data: "" },
      { httpClient: mockClient.client },
    );
  });

  it("propagates error when onError throws (api.get)", async () => {
    mockClient.request.mockRejectedValue(new Error("network"));

    await expect(store.api.get({
      key: "op",
      url: "/api/data",
      target: "data",
      onError: () => { throw new Error("rethrown"); },
    })).rejects.toThrow("rethrown");
  });

  it("propagates error when onError throws (api.post)", async () => {
    mockClient.request.mockRejectedValue(new Error("network"));

    await expect(store.api.post({
      key: "op",
      url: "/api/data",
      onError: () => { throw new Error("rethrown"); },
    })).rejects.toThrow("rethrown");
  });

  it("still swallows when onError does not throw", async () => {
    const onError = vi.fn();
    mockClient.request.mockRejectedValue(new Error("network"));

    await store.api.get({ key: "op", url: "/api/data", target: "data", onError });

    expect(onError).toHaveBeenCalled();
  });
});

describe("header provider with custom client", () => {

  it("merges default headers into custom client requests", async () => {
    const customClient: HttpClient = { request: vi.fn().mockResolvedValue("ok") };
    const headers = () => ({ Authorization: "Bearer token" });

    const store = new OpenStore<{ data: string }, "op">(
      { data: "" },
      { httpClient: customClient, headers },
    );
    await store.api.get({ url: "/api/data", target: "data" });

    expect(customClient.request).toHaveBeenCalledWith("/api/data", {
      signal: expect.any(AbortSignal),
      method: "GET",
      headers: { Authorization: "Bearer token" },
    });
  });

  it("per-request headers override default headers with custom client", async () => {
    const customClient: HttpClient = { request: vi.fn().mockResolvedValue("ok") };
    const headers = () => ({ Authorization: "Bearer default" });

    const store = new OpenStore<{ data: string }, "op">(
      { data: "" },
      { httpClient: customClient, headers },
    );
    await store.api.get({ url: "/api/data", target: "data", headers: { Authorization: "Bearer override" } });

    expect(customClient.request).toHaveBeenCalledWith("/api/data", {
      signal: expect.any(AbortSignal),
      method: "GET",
      headers: { Authorization: "Bearer override" },
    });
  });
});

describe("take-latest guards state mutations", () => {
  interface State {
    name: string;
    items: string[];
  }

  class RaceStore extends OpenStore<State, "op"> {}

  it("stale api.get with target does not overwrite state", async () => {
    let resolveOld!: (v: unknown) => void;
    let resolveNew!: (v: unknown) => void;

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveNew = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const oldCall = store.api.get({ key: "op", url: "/api/name", target: "name" });
    const newCall = store.api.get({ key: "op", url: "/api/name", target: "name" });

    resolveNew("new-value");
    await newCall;
    expect(store.snapshot().name).toBe("new-value");

    resolveOld("old-value");
    await oldCall;
    expect(store.snapshot().name).toBe("new-value");
  });

  it("stale api.get with onSuccess does not call callback", async () => {
    let resolveOld!: (v: unknown) => void;
    let resolveNew!: (v: unknown) => void;
    const onSuccessOld = vi.fn();

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveNew = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const oldCall = store.api.get<string>({ key: "op", url: "/api/name", onSuccess: onSuccessOld });
    const newCall = store.api.get<string>({ key: "op", url: "/api/name", onSuccess: () => {} });

    resolveNew("new");
    await newCall;

    resolveOld("old");
    await oldCall;
    expect(onSuccessOld).not.toHaveBeenCalled();
  });

  it("stale api.get error does not call onError", async () => {
    let rejectOld!: (e: Error) => void;
    let resolveNew!: (v: unknown) => void;
    const onErrorOld = vi.fn();

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((_, r) => { rejectOld = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveNew = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const oldCall = store.api.get<string>({ key: "op", url: "/api/name", onError: onErrorOld });
    const newCall = store.api.get<string>({ key: "op", url: "/api/name" });

    resolveNew("new");
    await newCall;

    rejectOld(new Error("stale error"));
    await oldCall;
    expect(onErrorOld).not.toHaveBeenCalled();
  });

  it("stale api.all does not store results", async () => {
    let resolveOld!: (v: unknown) => void;
    let resolveNew!: (v: unknown) => void;

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveNew = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const oldCall = store.api.all({ key: "op", requests: [
      { url: "/api/name", target: "name" },
    ]});
    const newCall = store.api.all({ key: "op", requests: [
      { url: "/api/name", target: "name" },
    ]});

    resolveNew("new-value");
    await newCall;
    expect(store.snapshot().name).toBe("new-value");

    resolveOld("old-value");
    await oldCall;
    expect(store.snapshot().name).toBe("new-value");
  });

  it("stale api.post with target does not overwrite state", async () => {
    let resolveOld: (v: unknown) => void = () => {};
    let resolveNew: (v: unknown) => void = () => {};

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveNew = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const oldCall = store.api.post({ key: "op", strategy: "latest", url: "/api/name", body: {}, target: "name" });
    const newCall = store.api.post({ key: "op", strategy: "latest", url: "/api/name", body: {}, target: "name" });

    resolveNew("new-value");
    await newCall;
    expect(store.snapshot().name).toBe("new-value");

    resolveOld("old-value");
    await oldCall;
    expect(store.snapshot().name).toBe("new-value");
  });

  it("overlapping api.post with same key both call onSuccess", async () => {
    let resolveFirst!: (v: unknown) => void;
    let resolveSecond!: (v: unknown) => void;
    const onSuccessFirst = vi.fn();
    const onSuccessSecond = vi.fn();

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveSecond = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const first = store.api.post<string>({ key: "op", url: "/api/name", body: {}, onSuccess: onSuccessFirst });
    const second = store.api.post<string>({ key: "op", url: "/api/name", body: {}, onSuccess: onSuccessSecond });

    resolveSecond("second");
    await second;
    expect(onSuccessSecond).toHaveBeenCalledWith("second");

    resolveFirst("first");
    await first;
    expect(onSuccessFirst).toHaveBeenCalledWith("first");
  });

  it("failed mutation onError still fires when another mutation with same key is in flight", async () => {
    let rejectFirst!: (e: Error) => void;
    let resolveSecond!: (v: unknown) => void;
    const onErrorFirst = vi.fn();

    const mockClient: HttpClient = {
      request: vi.fn()
        .mockReturnValueOnce(new Promise((_, r) => { rejectFirst = r; }))
        .mockReturnValueOnce(new Promise((r) => { resolveSecond = r; })),
    };
    const store = new RaceStore({ name: "", items: [] }, { httpClient: mockClient });

    const first = store.api.patch<string>({ key: "op", url: "/api/name", body: {}, onError: onErrorFirst });
    const second = store.api.patch<string>({ key: "op", url: "/api/name", body: {} });

    resolveSecond("second");
    await second;

    rejectFirst(new Error("network error"));
    await first;
    expect(onErrorFirst).toHaveBeenCalledWith(expect.objectContaining({ message: "network error" }));
  });
});

describe("request and notification failures", () => {
  it.each(["loading", "ready"])("keeps the request outcome when a %s listener throws", async phase => {
    const { request, client } = createMockClient();
    request.mockResolvedValue(7);
    const store = new OpenStore({ value: 0 }, { httpClient: client });
    let previous = store.getStatus("read");
    store.subscribe(() => {
      const status = store.getStatus("read");
      if (previous === status) return;
      previous = status;
      if (status.status.value === phase) throw Error("observer failed");
    });
    await expect(store.api.get({ key: "read", url: "/n", target: "value" })).rejects.toThrow("observer failed");
    expect(store.getStatus("read").status.isReady).toBe(true);
    expect(store.getSnapshot().value).toBe(7);
  });

  it("preserves a transport error alongside subscriber failures", async () => {
    const { request, client } = createMockClient();
    request.mockRejectedValue(Error("offline"));
    const store = new OpenStore({ value: 0 }, { httpClient: client });
    store.subscribe(() => { throw Error("observer failed"); });
    await expect(store.api.get({ key: "read", url: "/n", target: "value" })).rejects.toThrow(AggregateError);
    expect(store.getStatus("read").error).toBe("offline");
  });

  it("propagates a primitive thrown by onError even with fallback", async () => {
    const { request, client } = createMockClient();
    request.mockRejectedValue(Error("offline"));
    const store = new OpenStore({ value: 1 }, { httpClient: client });
    await expect(store.api.get({
      url: "/n", target: "value", fallback: 0, onError: () => { throw "handler failure"; },
    })).rejects.toBe("handler failure");
    expect(store.getSnapshot().value).toBe(0);
  });

  it("skips late optional callbacks after a required batch request fails", async () => {
    const { request, client } = createMockClient();
    const onError = vi.fn();
    let fail!: (e: Error) => void;
    request.mockRejectedValueOnce(Error("required")).mockReturnValueOnce(
      new Promise((_, reject) => { fail = reject; }),
    );
    const store = new OpenStore({ value: 1 }, { httpClient: client });
    await expect(store.api.all({ requests: [
      { url: "/required", target: "value" },
      { url: "/optional", target: "value", onError },
    ] })).rejects.toThrow("required");
    fail(Error("late"));
    await Promise.resolve();
    expect(onError).not.toHaveBeenCalled();
  });

  it("lets custom fetch callbacks guard side effects against late completions", async () => {
    const store = new OpenStore({ value: 0 });
    const run = (task: Promise<number>) => store.api.fetch({
      key: "read",
      fn: async isStale => {
        const value = await task;
        if (!isStale()) store.state.set("value", value);
      },
    });
    let finish!: (n: number) => void;
    const first = run(new Promise(resolve => { finish = resolve; }));
    await run(Promise.resolve(2));
    finish(1);
    await first;
    expect(store.getSnapshot().value).toBe(2);
  });

  it("merges header names case-insensitively for custom clients", async () => {
    const { request, client } = createMockClient();
    const headers = () => ({ "X-Flavor": "lime" });
    const store = new OpenStore({ value: 1 }, { httpClient: client, headers });
    await store.api.get({ url: "/n", headers: { "x-flavor": "vanilla" } });
    expect(request.mock.calls[0][1].headers).toEqual({ "x-flavor": "vanilla" });
  });
});

it.each([true, false])("keeps target data on a subscriber error with autoBatch=%s", async autoBatch => {
  const { request, client } = createMockClient();
  request.mockResolvedValue(7);
  const store = new OpenStore({ value: 0 }, { httpClient: client, autoBatch });
  const onError = vi.fn();
  store.subscribe("value", () => {
    if (store.getSnapshot().value && store.getStatus("read").status.isLoading) {
      throw Error("subscriber failed");
    }
  });
  await expect(store.api.get({
    key: "read", url: "/n", target: "value", fallback: -1, onError,
  })).rejects.toThrow("subscriber failed");
  expect(store.getStatus("read").status.isReady).toBe(true);
  expect(store.getSnapshot().value).toBe(7);
  expect(onError).not.toHaveBeenCalled();
});
