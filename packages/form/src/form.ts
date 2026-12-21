import { z } from "zod";
import { SnapStore, asyncStatus, storedValue } from "@snapstore/core";
import type { OperationContext, OperationState, Result, StoreOptions, Snapshot } from "@snapstore/core";

/** When to run field validation: on form submit, on field blur, or on every change. */
export type ValidationMode = "onSubmit" | "onBlur" | "onChange";

/** Configuration for a `SnapFormStore`. */
export interface FormConfig extends StoreOptions {
  /** When to trigger field-level validation. */
  validationMode: ValidationMode;
}

/** Per-field error messages keyed by field name. */
export type FormErrors<V> = { [K in keyof V]?: string[] };

/** Internal state shape managed by `SnapFormStore`. */
export interface FormState<V extends Record<string, unknown>> {
  values: V;
  initial: V;
  errors: FormErrors<V>;
  formErrors?: string[];
  submitStatus: OperationState;
}

/** Unwrap a Zod schema to its inner `ZodObject`, or return `null` if not an object schema. */
export function getObjectSchema(
  schema: z.ZodTypeAny,
): z.ZodObject<any> | null {
  if (schema instanceof z.ZodObject) return schema;
  if (schema instanceof z.ZodPipe)
    return getObjectSchema((schema as any)._zod.def.in);
  return null;
}

export const INNER_TYPE_WRAPPERS = new Set([
  "optional", "nullable", "default", "prefault",
  "catch", "nonoptional", "success", "readonly",
]);

/** Recursively unwrap a Zod schema to its base type name (e.g. `"string"`, `"number"`, `"boolean"`). */
export function getBaseSchemaType(schema: unknown): string | null {
  if (
    !schema ||
    typeof schema !== "object" ||
    !("_zod" in schema) ||
    !(schema as any)._zod?.def?.type
  ) {
    return null;
  }
  const type: string = (schema as any)._zod.def.type;
  if (INNER_TYPE_WRAPPERS.has(type)) {
    return getBaseSchemaType((schema as any)._zod.def.innerType);
  }
  if (type === "pipe") {
    return getBaseSchemaType((schema as any)._zod.def.in);
  }
  if (type === "literal") {
    const vals = (schema as any)._zod.def.values;
    if (Array.isArray(vals) && vals.length > 0) {
      if (vals[0] === null) { return "null"; }
      return typeof vals[0];
    }
    return "string";
  }
  return type;
}

// Preserve the type of an initialized field even when Zod accepts a broader
// input (e.g. unknown for coercion). Null and empty placeholders still need
// the schema's input type so a form can later accept a File or array items.
type PlaceholderInput<Input, F> = F extends keyof Input
  ? unknown extends Input[F] ? never : Input[F]
  : never;

export type Editable<V, Input> = {
  [F in keyof V]: V[F] extends null | undefined | never[]
    ? V[F] | PlaceholderInput<Input, F>
    : V[F];
};

/** Framework-independent form state, validation and submission. */
export class FormStore<
  V extends Record<string, unknown>,
  K extends string = string,
  Output = V,
  Input = unknown,
> extends SnapStore<FormState<Editable<V, Input>>, K> {
  private schema: z.ZodType<Output, Input>;
  private submitKey?: K;
  protected objectSchema: z.ZodObject<any> | null;
  private formConfig: FormConfig;
  constructor(
    schema: z.ZodType<Output, Input>,
    initialValues: V,
    config?: Partial<FormConfig>,
  ) {
    super({
      values: { ...initialValues },
      initial: { ...initialValues },
      errors: {} as FormErrors<V>,
      formErrors: [],
      submitStatus: { status: asyncStatus("idle"), error: null },
    }, config);
    this.schema = schema;
    this.objectSchema = getObjectSchema(schema);
    this.formConfig = {
      validationMode: config?.validationMode ?? "onSubmit",
    };
  }

  /** Current form values. */
  get values(): Snapshot<Editable<V, Input>> {
    return this.state.get("values") as Snapshot<Editable<V, Input>>;
  }

  protected get initialValues() {
    return this.state.get("initial") as Snapshot<Editable<V, Input>>;
  }

  /** Current per-field validation errors. */
  get errors(): Snapshot<FormErrors<V>> {
    return this.state.get("errors") as Snapshot<FormErrors<V>>;
  }

  /** Schema issues without a field path, e.g. cross-field refinements. */
  get formErrors(): readonly string[] {
    return this.state.get("formErrors") ?? [];
  }

  /** `true` if any field value differs from its initial value. */
  get isDirty(): boolean {
    const values = this.values;
    const initial = this.initialValues;
    const shapeKeys = this.objectSchema ? Object.keys(this.objectSchema.shape) : [];
    const allKeys = new Set([...Object.keys(initial), ...shapeKeys]);
    for (const key of allKeys) {
      if (!this.valuesEqual(values[key], initial[key])) { return true; }
    }
    return false;
  }

  /** `true` if there are no validation errors. */
  get isValid(): boolean {
    const errors = this.errors;
    return Object.keys(errors).length === 0 && this.formErrors.length === 0;
  }

  protected beforeValidate(): void {}
  protected afterChange(_field: string, _value: unknown): void {}
  protected afterReset(): void {}

  getValues() { return this.values; }

  getValue<F extends keyof V & string>(field: F) {
    return this.values[field];
  }

  /** Programmatically update a field and trigger change validation. */
  setValue<F extends keyof V & string>(field: F, value: Editable<V, Input>[F]): void {
    this.state.set(`values.${field}` as any, storedValue(value));
    this.afterChange(field, value);
    this.handleChange(field);
  }

  /** Trigger blur-time validation if `validationMode` is `"onBlur"`. */
  handleBlur(field: keyof V & string): void {
    if (this.formConfig.validationMode === "onBlur") {
      this.validateField(field);
    }
  }

  /** Trigger change-time validation if `validationMode` is `"onChange"`. */
  handleChange(field: keyof V & string): void {
    if (this.formConfig.validationMode === "onChange") {
      this.validateField(field);
    }
  }

  /** Check if a single field's value differs from its initial value. */
  isFieldDirty(field: keyof V & string): boolean {
    return !this.valuesEqual(
      this.state.get(`values.${field}` as any),
      this.state.get(`initial.${field}` as any),
    );
  }

  /** Manually add an error message to a field (appended to existing errors). */
  setError(field: keyof V & string, message: string): void {
    const errors = this.errors;
    const existing = errors[field] ?? [];
    this.state.set(`errors.${field}` as any, [...existing, message] as any);
  }

  /** Remove all validation errors. */
  clearErrors(): void {
    this.state.merge({ errors: {} as FormErrors<V>, formErrors: [] });
  }

  /** Run the full schema, returning the parsed output or null on failure. */
  validate(): Output | null {
    const result = this.parseForm();
    return result.success ? result.data : null;
  }

  private parseForm() {
    this.beforeValidate();
    const result = this.schema.safeParse(this.values);
    const errors: Record<string, string[]> = Object.create(null);
    const formErrors: string[] = [];
    if (!result.success) {
      for (const issue of result.error.issues) {
        const key = issue.path[0];
        if (key === undefined) formErrors.push(issue.message);
        else (errors[String(key)] ??= []).push(issue.message);
      }
    }
    this.state.merge({ errors: errors as FormErrors<V>, formErrors });
    return result;
  }

  /** Validate a single field against its schema. Updates or clears that field's errors. */
  validateField(field: keyof V & string): void {
    if (!this.objectSchema) return;
    const fieldSchema = this.objectSchema.shape[field];
    if (!fieldSchema) return;
    const value = this.state.get(`values.${field}` as any);
    const result = (fieldSchema as z.ZodTypeAny).safeParse(value);
    if (result.success) {
      const errors = { ...this.errors };
      delete errors[field];
      this.state.set("errors", errors as FormErrors<V>);
    } else {
      const messages = (result as any).error.issues.map(
        (i: { message: string }) => i.message,
      );
      this.state.set(`errors.${field}` as any, messages as any);
    }
  }

  /** Reset all fields to their initial values and clear errors. */
  reset(): void {
    const initial = this.initialValues;
    this.state.batch(() => {
      this.resetStatus();
      this.submitKey = undefined;
      this.state.set("values", { ...initial } as Editable<V, Input>);
      this.clearErrors();
      this.state.set("submitStatus", { status: asyncStatus("idle"), error: null });
    });
    this.afterReset();
  }

  /** Clear all fields to empty/zero values (based on type) and clear errors. */
  clear(): void {
    const initial = this.initialValues;
    const shapeKeys = this.objectSchema ? Object.keys(this.objectSchema.shape) : [];
    const allKeys = new Set([...Object.keys(initial), ...shapeKeys]);
    const empty = [...allKeys].reduce(
      (acc, key) => {
        const val = initial[key];
        if (val === undefined || val === null) {
          const ft = this.getFieldType(key);
          if (ft === "number") { (acc as any)[key] = 0; }
          else if (ft === "boolean") { (acc as any)[key] = false; }
          else if (ft === "null") { (acc as any)[key] = null; }
          else if (val === null && ft === "string") { (acc as any)[key] = ""; }
          else if (val === null && ft === "date") { (acc as any)[key] = null; }
          else if (val === null && ft === "array") { (acc as any)[key] = []; }
          else if (val === null && (ft === "object" || ft === "record")) { (acc as any)[key] = {}; }
          else { (acc as any)[key] = val; }
        } else if (val instanceof Date) { (acc as any)[key] = null; }
        else if (typeof val === "number") { (acc as any)[key] = 0; }
        else if (typeof val === "boolean") { (acc as any)[key] = false; }
        else if (Array.isArray(val)) { (acc as any)[key] = []; }
        else if (typeof val === "object") { (acc as any)[key] = {}; }
        else { (acc as any)[key] = ""; }
        return acc;
      },
      {} as V,
    );
    this.state.batch(() => {
      this.state.set("values", empty);
      this.clearErrors();
    });
    this.afterReset();
  }

  /** Update initial values and reset the form to them. Useful for populating from an API response. */
  setInitialValues(values: Partial<Editable<V, Input>>): void {
    const current = this.initialValues;
    const merged = { ...current, ...values } as Editable<V, Input>;
    this.state.batch(() => {
      this.state.set("values", { ...merged });
      this.state.set("initial", merged);
    });
    this.afterReset();
  }

  private valuesEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    if (Array.isArray(a) && Array.isArray(b)) {
      return a.length === b.length && a.every((v, i) => v === b[i]);
    }
    return false;
  }

  protected getFieldType(field: string): string {
    const initial = this.initialValues;
    const val = initial[field];
    if (val instanceof Date) { return "date"; }
    if (Array.isArray(val)) { return "array"; }
    if (val !== undefined && val !== null) { return typeof val; }
    if (this.objectSchema) {
      const base = getBaseSchemaType(this.objectSchema.shape[field]);
      if (base) { return base; }
    }
    return "string";
  }

  private prepare() {
    const parsed = this.parseForm();
    if (!parsed.success && this.submitKey !== undefined) {
      // Detach feedback without cancelling a save that may already be
      // committed. Its operation key still tracks it.
      const previous = this.submitKey;
      this.submitKey = undefined;
      this.state.set("submitStatus", { status: asyncStatus("idle"), error: null });
      if (!this.getStatus(previous).isLoading) this.resetStatus(previous);
    }
    return parsed;
  }

  /** Validation failures stay in field/form errors, separate from operation failures. */
  async submitResult<R>(
    key: K,
    handler: (values: Output, context: OperationContext) => R | Promise<R>,
    strategy: "ignore" | "latest" = "ignore",
  ): Promise<Result<R>> {
    if (strategy === "ignore" && this.getStatus(key).isLoading) return { ok: false, reason: "ignored" };
    const parsed = this.prepare();
    if (!parsed.success) return { ok: false, error: parsed.error };
    return this.runSubmission(key, context => handler(parsed.data, context), strategy);
  }

  /** Bind the next tracked operation to submitStatus for existing subclasses. */
  protected syncSubmitStatus(key: K): void {
    this.submitKey = key;
  }

  /** For actions that already validated the draft. */
  protected runSubmission<R>(key: K, work: (context: OperationContext) => R | Promise<R>, strategy: "ignore" | "latest" = "ignore") {
    this.syncSubmitStatus(key);
    return this.api.run({ key, strategy }, work);
  }

  /** Compatibility API. Invalid and duplicate submissions return undefined. */
  submit(key: K, handler: (values: Output) => Promise<void>): Promise<void> | undefined {
    if (this.getStatus(key).isLoading) return undefined;
    const parsed = this.prepare();
    if (!parsed.success) return undefined;
    return this.runSubmission(key, async context => {
      try { await handler(parsed.data); }
      catch (error) { context.fail(error); }
    }).then(result => {
      if (!result.ok && "error" in result) throw result.error;
    });
  }

  protected override onStatusChange() {
    if (this.submitKey !== undefined) {
      const status = this.getStatus(this.submitKey);
      if (this.state.get("submitStatus") !== status) {
        this.state.batch(() => this.state.set("submitStatus", status));
        return true;
      }
    }
    return false;
  }
}
