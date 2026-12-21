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

// File inputs prefer null when the schema accepts it. Follow the declared
// branches without parsing null, which would run validation on every DOM read.
export function acceptsNull(schema?: z.core.$ZodType): boolean {
  const active = new Set<z.core.$ZodType>();
  // A pipe only needs to check its next schema if null passes through unchanged.
  type NullResult = false | "unchanged" | "transformed";
  function visit(input: z.core.$ZodType): NullResult {
    if (input instanceof z.core.$ZodLazy) {
      if (active.has(input)) return false;
      active.add(input);
      const result = visit(input._zod.innerType);
      active.delete(input);
      return result;
    }
    const def = (input as z.core.$ZodTypes)._zod.def;
    switch (def.type) {
      case "nullable": case "null": case "any": case "unknown":
        return "unchanged";
      case "catch": case "transform":
        return "transformed";
      case "literal":
        return def.values.includes(null) && "unchanged";
      case "intersection": {
        const left = visit(def.left);
        if (!left) return false;
        const right = visit(def.right);
        return right === "unchanged" ? left : right;
      }
      case "union": {
        let match: NullResult = false;
        for (const option of def.options) {
          const result = visit(option);
          if (!result) continue;
          if (def.inclusive !== false) return result;
          if (match) return false;
          match = result;
        }
        return match;
      }
      case "pipe": {
        // A preprocessor declares the field on its output side.
        if (def.in._zod.def.type === "transform") return visit(def.out) && "transformed";
        const value = visit(def.in);
        if (value !== "unchanged") return value;
        return "reverseTransform" in def ? "transformed" : visit(def.out);
      }
      default:
        return INNER_TYPE_WRAPPERS.has(def.type) && "innerType" in def && visit(def.innerType);
    }
  }
  return !!schema && visit(schema) !== false;
}
