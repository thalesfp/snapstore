import { z } from "zod";

/** Field validation uses the object before any output transforms. */
export function getObjectSchema(schema: z.ZodTypeAny): z.ZodObject<any> | null {
  let input: z.core.$ZodType = schema;
  while (input instanceof z.ZodPipe) input = input.in;
  return input instanceof z.ZodObject ? input : null;
}

export const INNER_TYPE_WRAPPERS = new Set([
  "optional", "nullable", "default", "prefault",
  "catch", "nonoptional", "success", "readonly",
]);

// Inspect the input side without parsing probe values. Parsing can run user
// callbacks or turn a missing number into zero before validation.
function inspectInput(schema: unknown) {
  let nullable = false;
  let optional = false;
  let required = false;
  while (true) {
    const def = (schema as z.core.$ZodTypes | undefined)?._zod?.def;
    if (def?.type === "pipe") {
      schema = def.in;
      continue;
    }
    if (!def || !INNER_TYPE_WRAPPERS.has(def.type) || !("innerType" in def)) {
      return { def, nullable, optional };
    }
    if (def.type === "nullable") nullable = true;
    // An outer nonoptional blocks inner defaults, but not the reverse.
    if (def.type === "nonoptional") required = true;
    if (!required && (def.type === "optional" || def.type === "default" || def.type === "prefault")) {
      optional = true;
    }
    schema = def.innerType;
  }
}

/** Return the input type, including the primitive behind a literal. */
export function getBaseSchemaType(schema: unknown): string | null {
  const { def } = inspectInput(schema);
  if (def?.type !== "literal") return def?.type ?? null;
  if (!def.values?.length) return "string";
  return def.values[0] === null ? "null" : typeof def.values[0];
}

export function arrayItemType(schema: unknown, initial: unknown): string {
  if (Array.isArray(initial) && initial.length) return typeof initial[0];
  const { def } = inspectInput(schema);
  return def?.type === "array" ? getBaseSchemaType(def.element) ?? "string" : "string";
}

export function blankNumber(schema: unknown): number | null | undefined {
  const { optional, nullable } = inspectInput(schema);
  return optional ? undefined : nullable ? null : NaN;
}

export function acceptsNull(schema: unknown): boolean {
  const { def, nullable } = inspectInput(schema);
  if (nullable || def?.type === "null" || def?.type === "any" || def?.type === "unknown") return true;
  if (def?.type === "literal") return def.values.includes(null);
  return def?.type === "union" && def.options.some(acceptsNull);
}
