// @vitest-environment node
import { it, expect, vi } from "vitest";
import { HttpStore as SnapStore, type ApiAccessor } from "@snapstore/http";
import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";

class Probe extends SnapStore<{ value: number }> {
  declare readonly api: ApiAccessor<string, { value: number }>;
}

for (const key of [undefined, "save"]) {
  it.each([true, false])(`destroy blocks all late effects for key ${key}, success %s`, async ok => {
    const calls: Promise<unknown>[] = [];
    const callbacks = vi.fn();
    const request = vi.fn();
    const store = new Probe({ value: 0 }, { httpClient: { request } });
    for (const kind of ["get", "post", "batch", "target"] as const) {
      const label = key && key + kind;
      request.mockReturnValueOnce(new Promise((resolve, reject) => {
        queueMicrotask(() => ok ? resolve(1) : reject(Error("late")));
      }));
      const params = { key: label, url: "/", onError: callbacks, onSuccess: callbacks };
      calls.push(kind === "batch" ? store.api.all({ key: label, requests: [
        { url: "/", target: "value", onError: callbacks },
      ] }) : kind === "target" ? store.api.get({ ...params, target: "value", fallback: 2 })
        : kind === "get" ? store.api.get(params) : store.api.post(params));
    }
    const revision = store.getRevision();
    store.destroy();
    store.destroy();
    await Promise.all(calls);
    expect(store.getRevision()).toBe(revision);
    expect(store.getSnapshot().value).toBe(0);
    expect(callbacks).not.toHaveBeenCalled();
    expect(request.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true);
  });
}

it("handles destruction during the initial notification", async () => {
  const request = vi.fn();
  const store = new Probe({ value: 0 }, { httpClient: { request } });
  store.subscribe(() => store.destroy());
  await store.api.get({ key: "load", url: "/" });
  expect(request).not.toHaveBeenCalled();
});

it("propagates user errors without calling the transport error handler", async () => {
  const onError = vi.fn();
  const bug = new TypeError("bug");
  const request = vi.fn().mockResolvedValueOnce(1).mockRejectedValueOnce(Error("offline"));
  const store = new Probe({ value: 0 }, { httpClient: { request } });
  await expect(store.api.post({ key: "x", url: "/", onSuccess: () => { throw bug; }, onError })).rejects.toBe(bug);
  expect(store.getStatus("x").error).toBeNull();
  await expect(store.api.all({ requests: [
    { url: "/", target: "value", onError: () => { throw bug; } },
  ], onError })).rejects.toBe(bug);
  expect(onError).not.toHaveBeenCalled();
});

it("ignores duplicate submissions and clears old success on invalid input", async () => {
  const form = new SnapFormStore(z.object({ name: z.string().min(1) }), { name: "Ada" });
  const send = vi.fn().mockResolvedValue(undefined);
  await Promise.all([form.submit("save", send), form.submit("save", send)]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(form.getSnapshot().submitStatus.status.isReady).toBe(true);
  form.setValue("name", "");
  expect(form.submit("save", send)).toBeUndefined();
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
  form.setValue("name", "Grace");
  await form.submit("save", send);
  expect(send).toHaveBeenCalledTimes(2);
});

it("protects nested snapshots, retained aliases and form baselines", () => {
  const input = { rows: [{ text: "one" }] };
  const store = new SnapStore(input);
  const form = new SnapFormStore(z.object({ rows: z.array(z.object({ text: z.string() })) }), input);
  expect(() => { (store.getSnapshot().rows as unknown[]).push(2); }).toThrow();
  expect(() => { (form.values.rows[0] as { text: string }).text = "lost"; }).toThrow();
  expect(form.isDirty).toBe(false);
  expect(form.getSnapshot().initial.rows[0].text).toBe("one");
});

it("propagates an asynchronous callback failure exactly once", async () => {
  const onError = vi.fn();
  const request = vi.fn().mockResolvedValue(1);
  const bug = Error("async callback");
  const store = new Probe({ value: 0 }, { httpClient: { request } });
  await expect(store.api.get({
    key: "load", url: "/", onError,
    onSuccess: async () => { await Promise.resolve(); throw bug; },
  })).rejects.toBe(bug);
  expect(onError).not.toHaveBeenCalled();
  expect(store.getStatus("load").error).toBeNull();
});

it("a new mutation after disposal does not dispatch", async () => {
  const store = new Probe({ value: 0 });
  store.destroy();
  await expect(store.api.post({ url: "/", target: "value" })).resolves.toBeUndefined();
  expect(store.getSnapshot().value).toBe(0);
});

it("protects aliases on entry and keeps untouched branches and the reset baseline", () => {
  const rows = [{ text: "A" }];
  const form = new SnapFormStore(z.object({
    rows: z.array(z.object({ text: z.string() })), tags: z.array(z.string()),
  }), { rows, tags: ["tag"] }, { autoBatch: false });
  const before = form.values;
  const subscriber = vi.fn();
  form.subscribe("values", subscriber);
  expect(() => rows.push({ text: "B" })).toThrow();
  expect(subscriber).not.toHaveBeenCalled();
  form.setValue("rows", [{ text: "B" }]);
  expect(subscriber).toHaveBeenCalledOnce();
  expect(form.isDirty).toBe(true);
  expect(form.values.tags).toBe(before.tags);
  expect(() => { (form.getValue("rows")[0] as { text: string }).text = "bad"; }).toThrow();
  form.reset();
  expect(form.values.rows).toBe(before.rows);
  expect(form.isDirty).toBe(false);
});
