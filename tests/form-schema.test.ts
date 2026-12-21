// @vitest-environment node
import { expect, it, vi } from "vitest";
import { FormStore, getBaseSchemaType, getObjectSchema } from "@snapstore/form/plain";
import { z } from "zod";

it("reads nested input schemas without executing defaults, refinements or transforms", () => {
  const fallback = vi.fn(() => 2);
  const check = vi.fn(() => true);
  const format = vi.fn(String);
  const qty = z.number().refine(check).default(fallback).transform(format).nullable().readonly();
  const fields = z.object({ qty });
  const schema = fields.transform(value => value.qty).transform(String);

  expect(getObjectSchema(schema)).toBe(fields);
  expect(getBaseSchemaType(qty)).toBe("number");
  const form = new FormStore(schema, { qty: null });
  form.clear();
  expect(form.values.qty).toBe(0);
  expect(fallback).not.toHaveBeenCalled();
  expect(check).not.toHaveBeenCalled();
  expect(format).not.toHaveBeenCalled();

  expect(form.validate()).toBe("0");
  expect(check).toHaveBeenCalledOnce();
  expect(format).toHaveBeenCalledOnce();
});

it("keeps the editable input type when a schema coerces a different type", () => {
  const form = new FormStore(z.object({ amount: z.coerce.number() }), { amount: "15" });
  expect(form.validate()).toEqual({ amount: 15 });
  form.clear();
  expect(form.values.amount).toBe("");
});
