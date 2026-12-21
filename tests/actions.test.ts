// @vitest-environment node
import { expect, it, vi } from "vitest";
import { SnapStore, type OperationOptions, type OperationContext } from "@snapstore/core";
import { HttpStore, createHttpClient } from "@snapstore/http";
import { FormStore } from "@snapstore/form/plain";
import { z } from "zod";

type Key = "save" | "read";
class Actions extends SnapStore<{ value: number }, Key> {
  call(options: OperationOptions<Key>, work: (ctx: OperationContext) => Promise<number> | number) {
    return this.api.run(options, work);
  }
  set(value: number) { this.state.set("value", value); }
}

it("counts failed and pending calls separately and releases only the retried item", async () => {
  const store = new Actions({ value: 0 });
  const pending = new Promise<number>(() => {});
  const calls = [1, 2, 3, 4, 5].map(itemId => store.call({ key: "save", itemId },
    ctx => itemId > 3 ? pending : itemId === 3 ? ctx.fail("offline") : itemId));
  await Promise.all(calls.slice(0, 3));
  expect(store.getStatus("save")).toMatchObject({ pendingCount: 2, errorCount: 1, isLoading: true, hasErrors: true });
  const fourth = store.getStatus("save", 4);
  expect(store.getStatus("save", 3).error).toBe("offline");
  await store.call({ key: "save", itemId: 3 }, () => 3);
  expect(store.getStatus("save").hasErrors).toBe(false);
  store.resetStatus("save", 5);
  expect(store.getStatus("save", 4)).toBe(fourth);
  expect(store.getStatus("save").pendingCount).toBe(1);
  store.destroy();
  for (const call of calls.slice(3)) expect(await call).toEqual({ ok: false, reason: "cancelled" });
});

it("isolates keys and instances, guards async commits and aborts unkeyed work", async () => {
  const a = new Actions({ value: 0 });
  const b = new Actions({ value: 0 });
  const work = async (ctx: OperationContext) => {
    await Promise.resolve();
    ctx.commit(() => a.set(9));
    return 9;
  };
  const first = a.call({ key: "read" }, work);
  const newer = a.call({ key: "read" }, () => 1);
  const other = b.call({ key: "read" }, () => 2);
  const different = a.call({ key: "save" }, () => 3);
  expect(await first).toEqual({ ok: false, reason: "superseded" });
  expect(await Promise.all([newer, other, different])).toEqual([1, 2, 3].map(data => ({ ok: true, data })));
  expect(a.getSnapshot().value).toBe(0);
  const abort = vi.fn(() => a.set(10));
  const late = a.call({}, ctx => { ctx.signal.addEventListener("abort", abort); return work(ctx); });
  a.destroy();
  expect(await late).toEqual({ ok: false, reason: "cancelled" });
  expect(abort).toHaveBeenCalledOnce();
  expect(a.getSnapshot().value).toBe(0);
});

it("a programming failure releases queued work without a visible error", async () => {
  const store = new Actions({ value: 0 });
  const options = { key: "save", strategy: "queue" } as const;
  const bug = Error("programming");
  const failed = store.call(options, async () => { throw bug; });
  const next = store.call(options, () => 8);
  await expect(failed).rejects.toBe(bug);
  expect(await next).toEqual({ ok: true, data: 8 });
  expect(store.getStatus("save").error).toBeNull();
});

it("an item reset cancels queued and active work before it can start again", async () => {
  const store = new Actions({ value: 0 });
  const options = { key: "save", itemId: 2, strategy: "queue" } as const;
  const next = vi.fn(() => 2);
  const calls = [store.call(options, () => 1), store.call(options, next)];
  store.resetStatus("save", 2);
  for (const call of calls) expect(await call).toEqual({ ok: false, reason: "cancelled" });
  expect(next).not.toHaveBeenCalled();
  expect(store.getStatus("save").status.isIdle).toBe(true);
});

it("parallel mutations each return their own result and use application-local headers", async () => {
  const request = vi.fn().mockRejectedValueOnce(Error("lost")).mockResolvedValueOnce(42).mockResolvedValueOnce(43);
  const scoped = (name: string) => createHttpClient({ httpClient: { request }, headers: () => ({ name }) });
  class Client extends HttpStore<object, "write"> {
    save() { return this.request<number>({ key: "write", method: "POST", url: "/" }); }
  }
  const a = new Client({}, { httpClient: scoped("A") });
  const b = new Client({}, { httpClient: scoped("B") });
  const calls = [a.save(), b.save(), a.save()];
  expect(a.getStatus("write").pendingCount).toBe(2);
  expect(await Promise.all(calls)).toEqual([
    { ok: false, error: Error("lost") }, { ok: true, data: 42 }, { ok: true, data: 43 },
  ]);
  expect(request.mock.calls.map(([, init]) => init.headers.name)).toEqual(["A", "B", "A"]);
  expect(a.getStatus("write").errorCount).toBe(1);
  expect(b.getStatus("write").errorCount).toBe(0);
});

it("handles validation, expected failure, duplicate, retry and reset in a plain form", async () => {
  const form = new FormStore(z.object({ n: z.string().min(1).transform(Number) }), { n: "" }, { autoBatch: false });
  const send = vi.fn((values: { n: number }) => values.n);
  expect((await form.submitResult("save", send)).ok).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(form.errors.n).toBeDefined();
  expect(form.getStatus("save").hasErrors).toBe(false);
  form.setValue("n", "42");
  const failed = form.submitResult("save", async (_, ctx) => ctx.fail("offline"));
  expect(await form.submitResult("save", send)).toEqual({ ok: false, reason: "ignored" });
  expect(await failed).toEqual({ ok: false, error: Error("offline") });
  expect(form.getStatus("save").error).toBe("offline");
  await expect(form.submitResult("save", () => { throw Error("bug"); })).rejects.toThrow("bug");
  expect(form.getStatus("save").hasErrors).toBe(false);
  expect(await form.submitResult("save", send)).toEqual({ ok: true, data: 42 });
  const pending = form.submitResult("save", async (_, ctx) => {
    await Promise.resolve();
    ctx.commit(() => form.setValue("n", "bad"));
  });
  form.reset();
  expect(await pending).toEqual({ ok: false, reason: "cancelled" });
  expect(form.isDirty).toBe(false);
  expect(form.values.n).toBe("");
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
});

class Job extends SnapStore<object> {
  // None of these application actions should be called by core.
  watch(id: string) { return id; }
  onStatusChange = vi.fn((id: string) => id);
  run() { return this.api.fetch({ key: "job", fn: async () => 123 }); }
  load(fn: () => Promise<string>, keyed: boolean): Promise<string | undefined> {
    return keyed ? this.api.fetch({ key: "job", fn }) : this.api.fetch({ fn });
  }
}

it("keeps run, watch and onStatusChange available to existing subclasses", async () => {
  const store = new Job({}, { autoBatch: false });
  const listener = vi.fn();
  store.subscribe(listener);
  expect(store.watch("123")).toBe("123");
  await expect(store.run()).resolves.toBe(123);
  expect(store.onStatusChange).not.toHaveBeenCalled();
  expect(listener).toHaveBeenCalledTimes(2);
});

it.each(["reset", "destroy"] as const)("rejects cancelled unkeyed fetch on %s", async action => {
  const store = new Job({});
  const unkeyed = store.load(() => new Promise(() => {}), false);
  const keyed = store.load(() => new Promise(() => {}), true);
  if (action === "reset") store.resetStatus();
  else store.destroy();
  await expect(unkeyed).rejects.toMatchObject({ name: "AbortError" });
  await expect(keyed).resolves.toBeUndefined();
});

it.each([true, false])("preserves non-Error fetch rejections (keyed %s)", async keyed => {
  const cause = { code: "declined" };
  const store = new Job({});
  await expect(store.load(async () => { throw cause; }, keyed)).rejects.toBe(cause);
  if (keyed) expect(store.getStatus("job").hasErrors).toBe(true);
});

it.each([true, false])("keeps invalid replacement feedback independent of the old save (success %s)", async ok => {
  vi.resetModules();
  const model = await import("../verification/submission.tla");
  const form = new FormStore(z.object({ name: z.string().min(1) }), { name: "Ada" });
  const compare = () => {
    expect(form.getSnapshot().submitStatus.status.value).toBe(model.feedback);
    expect(form.isValid).toBe(!model.invalid);
    expect(form.getStatus("save").isLoading).toBe(Boolean(model.pending));
  };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const save = form.submitResult("save", async (_, ctx) => {
    await gate;
    if (!ok) ctx.fail("offline");
  });
  model.submit(true);
  compare();
  form.setValue("name", "");
  const send = vi.fn();
  expect((await form.submitResult("save", send, "latest")).ok).toBe(false);
  expect(send).not.toHaveBeenCalled();
  model.submit(false);
  compare();
  release();
  expect((await save).ok).toBe(ok);
  model.reply(1, ok);
  compare();
  expect(form.getStatus("save").hasErrors).toBe(!ok);
  form.reset();
  model.reset();
  compare();
});

it("preserves the protected status binding for prevalidated form subclasses", async () => {
  class Existing extends FormStore<{ name: string }> {
    send() {
      this.syncSubmitStatus("send");
      return this.api.fetch({ key: "send", fn: async () => 42 });
    }
  }
  const form = new Existing(z.object({ name: z.string() }), { name: "Ada" });
  const call = form.send();
  expect(form.getSnapshot().submitStatus.status.isLoading).toBe(true);
  expect(await call).toBe(42);
  expect(form.getSnapshot().submitStatus.status.isReady).toBe(true);
  form.resetStatus("send");
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
});
