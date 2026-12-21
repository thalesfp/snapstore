import { it, expect, vi } from "vitest";
import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";

const createForm = () => new SnapFormStore(z.object({ a: z.string() }), { a: "x" });

it("keeps editable inputs separate from parsed submit outputs", async () => {
  const form = new SnapFormStore(z.object({ name: z.string().transform(s => s.length) }), { name: "Sue" });
  await form.submit("save", async values => { expect(values.name.toFixed()).toBe("3"); });
  expect(form.values.name).toBe("Sue");
  const count = new SnapFormStore(z.object({ text: z.string() }).transform(v => v.text.length), { text: "" });
  const submit = vi.fn().mockResolvedValue(undefined);
  await count.submit("save", submit);
  expect(submit).toHaveBeenCalledWith(0);
});

it("drops files explicitly cleared after a selection and retains programmatic values", () => {
  const form = new SnapFormStore(z.object({ doc: z.file().nullable() }), { doc: null });
  const input = document.createElement("input");
  input.type = "file";
  const reg = form.register("doc");
  reg.ref(input);
  const file = new File(["x"], "test.txt");
  form.setValue("doc", file);
  expect(form.validate()?.doc).toBe(file);
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  reg.onChange();
  Object.defineProperty(input, "files", { configurable: true, value: [] });
  reg.onChange();
  expect(form.getValue("doc")).toBeNull();
  expect(form.validate()?.doc).toBeNull();
});

it("initializes named radios and never submits an unavailable or cleared choice", () => {
  const form = new SnapFormStore(z.object({ choice: z.string() }), { choice: "blue" });
  function option(value: string) {
    const reg = form.register("choice");
    const el = document.createElement("input");
    Object.assign(el, { type: "radio", name: reg.name, value });
    reg.ref(el);
    return { el, reg };
  }
  option("red");
  const blue = option("blue");
  expect(blue.el.checked).toBe(true);
  blue.reg.ref(null);
  expect(form.getValues().choice).toBeUndefined();
  expect(form.validate()).toBeNull();
  form.setValue("choice", "red");
  expect(form.validate()?.choice).toBe("red");
  form.setValue("choice", "missing");
  expect(form.submit("send", vi.fn())).toBeUndefined();
});

it("maps blank numbers according to optional and nullable schemas", () => {
  const form = new SnapFormStore(z.object({
    n: z.number().optional(), m: z.number().nullable(),
  }), { n: undefined, m: null });
  for (const field of ["n", "m"] as const) {
    const input = document.createElement("input");
    input.type = "number";
    form.register(field).ref(input);
  }
  expect(form.validate()).toStrictEqual({ n: undefined, m: null });
});

it("reports pathless refinements separately and clears them on success and reset", () => {
  const schema = z.object({ a: z.string() }).refine(v => v.a !== "x", "bad pair");
  const form = new SnapFormStore(schema, { a: "x" });
  expect(form.validate()).toBeNull();
  expect(form.errors).toEqual({});
  expect(form.formErrors).toEqual(["bad pair"]);
  expect(form.isValid).toBe(false);
  form.setValue("a", "y");
  form.validate();
  expect(form.isValid).toBe(true);
  form.setValue("a", "x");
  form.validate();
  form.reset();
  expect(form.formErrors).toEqual([]);
});

it("reset during submission prevents late completion from changing idle status", async () => {
  const form = createForm();
  const task = form.submit("send", async () => {});
  form.reset();
  await task;
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
  expect(form.getStatus("send").status.isIdle).toBe(true);
});

it("reflects explicit status reset after completion", async () => {
  const form = createForm();
  await form.submit("send", async () => {});
  form.resetStatus("send");
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
});

it("only the most recent submit owns the summary across keys", async () => {
  const form = createForm();
  let reject!: (error: Error) => void;
  const draft = form.submit("draft", () => new Promise<void>((_, fail) => { reject = fail; }));
  await form.submit("save", async () => {});
  expect(form.getSnapshot().submitStatus.status.isReady).toBe(true);
  reject(new Error("old draft"));
  await expect(draft).rejects.toThrow("old draft");
  expect(form.getSnapshot().submitStatus.status.isReady).toBe(true);
});

it("resets after a synchronous handler exception", async () => {
  const form = createForm();
  await expect(form.submit("send", () => { throw Error("bad"); })).rejects.toThrow("bad");
  form.reset();
  await Promise.resolve();
  expect(form.getSnapshot().submitStatus.status.isIdle).toBe(true);
});

it.each([
  ["plain", z.number()],
  ["coerced", z.coerce.number()],
] as const)("distinguishes required, optional and nullable blank %s numbers on submit", async (_, number) => {
  const schema = z.object({
    qty: number, optional: number.optional(), nullable: number.nullable(), count: number.default(5),
  });
  const form = new SnapFormStore(schema, { qty: 12, optional: 12, nullable: 12, count: 12 });
  const send = vi.fn().mockResolvedValue(undefined);
  for (const field of ["qty", "optional", "nullable", "count"] as const) {
    const input = document.createElement("input");
    input.type = "number";
    const reg = form.register(field);
    input.value = "12";
    reg.ref(input);
    input.value = "";
    reg.onChange();
  }
  expect(form.values.qty).toBeNaN();
  expect(form.submit("save", send)).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
  form.setValue("qty", 0);
  await form.submit("save", send);
  expect(send).toHaveBeenCalledExactlyOnceWith({ qty: 0, optional: undefined, nullable: null, count: 5 });
});

it("keeps the replacement input bound when an older ref detaches", () => {
  const form = createForm();
  const first = form.register("a");
  const second = form.register("a");
  first.ref(document.createElement("input"));
  const replacement = document.createElement("input");
  second.ref(replacement);
  first.ref(null);
  replacement.value = "new";
  second.onChange();
  expect(form.values.a).toBe("new");
  form.destroy();
  replacement.value = "detached";
  expect(form.getValue("a")).toBe("new");
});

it("respects wrapper order when reading blank numbers without evaluating defaults", () => {
  const fallback = vi.fn(() => 9);
  const schema = z.object({
    required: z.coerce.number().optional().nonoptional(),
    optional: z.number().nonoptional().optional(),
    nullable: z.number().nullable().transform(value => value ?? 5),
    defaulted: z.number().default(fallback).readonly(),
  });
  const form = new SnapFormStore(schema, { required: 1, optional: 2, nullable: 3, defaulted: 4 });
  for (const field of ["required", "optional", "nullable", "defaulted"] as const) {
    const input = document.createElement("input");
    input.type = "number";
    form.register(field).ref(input);
  }
  expect(form.getValues()).toStrictEqual({
    required: NaN, optional: undefined, nullable: null, defaulted: undefined,
  });
  expect(fallback).not.toHaveBeenCalled();
});

it("uses the array input schema for an empty multi-select and existing values otherwise", () => {
  const field = z.array(z.number().transform(String)).optional().readonly();
  const form = new SnapFormStore(z.object({ ids: field, labels: z.array(z.coerce.number()) }),
    { ids: [], labels: ["1"] });
  for (const key of ["ids", "labels"] as const) {
    const select = document.createElement("select");
    select.multiple = true;
    select.add(new Option("Two", "2"));
    form.register(key).ref(select);
    select.options[0].selected = true;
  }
  expect(form.getValues()).toEqual({ ids: [2], labels: ["2"] });
  expect(form.validate()).toEqual({ ids: ["2"], labels: [2] });
});

it("clears file inputs using declared nullability without running validation", () => {
  const check = vi.fn(() => true);
  const schema = z.object({
    photo: z.file().nullable().optional().refine(check),
    attachment: z.union([z.file(), z.null()]).optional(),
    receipt: z.file().optional(),
  });
  const form = new SnapFormStore(schema, { photo: undefined, attachment: undefined, receipt: undefined });
  for (const key of ["photo", "attachment", "receipt"] as const) {
    const input = document.createElement("input");
    input.type = "file";
    const reg = form.register(key);
    reg.ref(input);
    reg.onChange();
  }
  expect(form.getValues()).toStrictEqual({ photo: null, attachment: null, receipt: undefined });
  expect(check).not.toHaveBeenCalled();
  expect(form.validate()).toEqual(form.getValues());
  expect(check).toHaveBeenCalledOnce();
});

it.each([
  ["nullable intersection", z.file().nullable().and(z.unknown()), null],
  ["one non-nullable side", z.file().nullish().and(z.file().optional()), undefined],
  ["lazy union member", z.union([z.lazy(() => z.file().nullable()), z.string()]), null],
  ["ambiguous exclusive union", z.xor([z.file().nullable(), z.null()]).optional(), undefined],
  ["narrowing pipe", z.file().nullish().pipe(z.file().optional()), undefined],
] as const)("preserves the cleared file value with %s", (_, field, empty) => {
  const file = new File(["x"], "test.txt");
  const form = new SnapFormStore(z.object({ file: field }), { file });
  const input = document.createElement("input");
  input.type = "file";
  const reg = form.register("file");
  reg.ref(input);
  reg.onChange();
  expect(form.getValue("file")).toBe(empty);
  expect(form.validate()).toStrictEqual({ file: empty });
});

it("defers file preprocessing and fallbacks until validation", () => {
  const file = new File(["x"], "test.txt");
  const preprocess = vi.fn((value: unknown) => value);
  const fallback = vi.fn(() => file);
  const filename = vi.fn((value: File | null) => value?.name ?? "none");
  const form = new SnapFormStore(z.object({
    photo: z.preprocess(preprocess, z.file().nullable()),
    attachment: z.file().catch(fallback).optional(),
    upload: z.file().nullable().transform(filename).pipe(z.string()),
  }), { photo: file, attachment: file, upload: file });
  for (const name of ["photo", "attachment", "upload"] as const) {
    const input = document.createElement("input");
    input.type = "file";
    const reg = form.register(name);
    reg.ref(input);
    reg.onChange();
  }
  expect(form.getValues()).toStrictEqual({ photo: null, attachment: null, upload: null });
  expect(preprocess).not.toHaveBeenCalled();
  expect(fallback).not.toHaveBeenCalled();
  expect(filename).not.toHaveBeenCalled();
  expect(form.validate()).toStrictEqual({ photo: null, attachment: file, upload: "none" });
  expect(preprocess).toHaveBeenCalledOnce();
  expect(fallback).toHaveBeenCalledOnce();
  expect(filename).toHaveBeenCalledOnce();
});
