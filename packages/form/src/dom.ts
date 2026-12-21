import type { z } from "zod";
import { storedValue, type Snapshot } from "@snapstore/core";
import { FormStore, getBaseSchemaType, INNER_TYPE_WRAPPERS, type Editable } from "./form.js";

/** Union of native form elements supported by `register()`. */
export type FormElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// isNullable() parses null, which a required coerced number accepts as zero.
// Inspect the input wrappers without running coercion, refinements or defaults.
function blankNumber(schema?: z.ZodType): number | null | undefined {
  let nullable = false;
  let required = false;
  while (schema) {
    const def = schema._zod.def as { type: string; innerType?: z.ZodType; in?: z.ZodType };
    if (def.type === "pipe") {
      schema = def.in;
      continue;
    }
    if (!INNER_TYPE_WRAPPERS.has(def.type)) break;
    if (def.type === "nullable") nullable = true;
    if (def.type === "nonoptional") required = true;
    if (!required && (def.type === "optional" || def.type === "default" || def.type === "prefault")) {
      return undefined;
    }
    schema = def.innerType;
  }
  return nullable ? null : NaN;
}

/** Optional native input binding for a schema-backed form. */
export class SnapFormStore<
  V extends Record<string, unknown>, K extends string = string, Output = V, Input = unknown,
> extends FormStore<V, K, Output, Input> {
  private selectedFiles = new WeakSet<HTMLInputElement>();
  private _refs: Map<string, FormElement> = new Map();
  private _radioRefs: Map<string, Set<FormElement>> = new Map();

  /**
   * Bind a form field to a native input element. Returns props to spread onto the element.
   * @example <input {...form.register("email")} />
   */
  register(field: keyof V & string): {
    ref: (el: FormElement | null) => void;
    name: string;
    defaultValue?: string;
    defaultChecked?: boolean;
    onBlur: () => void;
    onChange: () => void;
  } {
    const value = this.state.get(`values.${field}` as any);
    const isBool = this.getFieldType(field) === "boolean";
    const trackedEls = new Set<FormElement>();
    return {
      ref: (el: FormElement | null) => {
        if (el) {
          if ((el as HTMLInputElement).type === "radio") {
            if (!this._radioRefs.has(field)) this._refs.delete(field);
            let set = this._radioRefs.get(field);
            if (!set) { set = new Set(); this._radioRefs.set(field, set); }
            set.add(el);
            // Only named radios have native mutual exclusion.
            if (el.name === field) (el as HTMLInputElement).checked = value != null && el.value === String(value);
          } else {
            this._refs.set(field, el);
            if (value instanceof Date || Array.isArray(value)) {
              this.afterChange(field, value);
            }
          }
          trackedEls.add(el);
        } else {
          for (const tracked of trackedEls) {
            const set = this._radioRefs.get(field);
            if (set) {
              set.delete(tracked);
              if (set.size === 0) this._radioRefs.delete(field);
            } else if (this._refs.get(field) === tracked) {
              this._refs.delete(field);
            }
          }
          trackedEls.clear();
        }
      },
      name: field,
      ...(isBool
        ? { defaultChecked: Boolean(value) }
        : Array.isArray(value) ? {}
        : { defaultValue: value instanceof Date ? this.formatLocalDateTime(value) : String(value ?? "") }),
      onBlur: () => {
        this.syncRefToState(field);
        this.handleBlur(field);
      },
      onChange: () => {
        const el = this._refs.get(field);
        if (el && el instanceof HTMLInputElement && el.type === "file") this.selectedFiles.add(el);
        this.syncRefToState(field);
        this.handleChange(field);
      },
    };
  }

  /** Read all current values, including any pending DOM input not yet synced to state. */
  override getValues(): Snapshot<Editable<V, Input>> {
    const stateValues = this.values;
    const merged: Record<string, unknown> = { ...stateValues };
    for (const field of this.registeredFields()) {
      merged[field] = this.getValue(field);
    }
    return merged as Snapshot<Editable<V, Input>>;
  }

  /** Read a single field's current value, including any pending DOM input. */
  override getValue<F extends keyof V & string>(field: F): Snapshot<Editable<V, Input>>[F] {
    if (this._radioRefs.has(field)) {
      return this.coerceRadioValue(field) as Snapshot<Editable<V, Input>>[F];
    }
    const el = this._refs.get(field);
    if (el) return this.coerceRefValue(field, el) as Snapshot<Editable<V, Input>>[F];
    return this.state.get(`values.${field}` as any);
  }

  private getArrayItemType(field: string): string {
    const initial = this.initialValues;
    const val = initial[field];
    if (Array.isArray(val) && val.length > 0) return typeof val[0];
    if (this.objectSchema) {
      let schema: any = this.objectSchema.shape[field];
      while (schema?._zod?.def) {
        if (schema._zod.def.type === "array") {
          const itemType = getBaseSchemaType(schema._zod.def.element);
          if (itemType) return itemType;
          break;
        }
        schema = schema._zod.def.innerType ?? schema._zod.def.in;
        if (!schema) break;
      }
    }
    return "string";
  }

  private getRadioValue(field: string): string | undefined {
    const set = this._radioRefs.get(field);
    if (!set) return undefined;
    for (const el of set) {
      if ((el as HTMLInputElement).checked) return el.value;
    }
    return undefined;
  }

  private formatLocalDateTime(date: Date): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
  }

  private formatDateForInput(el: HTMLInputElement, date: Date): string {
    const full = this.formatLocalDateTime(date);
    if (el.type === "datetime-local") return full;
    if (el.type === "time") return full.slice(11);
    return full.slice(0, 10);
  }

  private coerceStringValue(field: string, raw: string): unknown {
    const typ = this.getFieldType(field);
    if (typ === "number") {
      if (raw !== "") return Number(raw);
      return blankNumber(this.objectSchema?.shape[field]);
    }
    if (typ === "date") {
      if (raw === "") return null;
      // HH:MM (time input) — set hours/minutes on today's date
      if (/^\d{2}:\d{2}$/.test(raw)) {
        const [h, m] = raw.split(":").map(Number);
        const d = new Date();
        d.setHours(h, m, 0, 0);
        return d;
      }
      // YYYY-MM-DD (date input) — append T00:00:00 to parse as local, not UTC
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        raw = raw + "T00:00:00";
      }
      const d = new Date(raw);
      return isNaN(d.getTime()) ? null : d;
    }
    return raw;
  }

  private coerceRadioValue(field: string): unknown {
    const raw = this.getRadioValue(field);
    if (raw === undefined) return undefined;
    return this.coerceStringValue(field, raw);
  }

  private coerceRefValue(field: string, el: FormElement): unknown {
    if (el instanceof HTMLInputElement && el.type === "file") {
      if (el.files && el.files.length > 0) {
        this.selectedFiles.add(el);
        return el.multiple ? Array.from(el.files) : el.files[0];
      }
      // A programmatic value has no FileList. Only an actual DOM selection
      // or change event makes an empty list an explicit removal.
      if (this.selectedFiles.has(el)) {
        if (el.multiple) return [];
        const schema = this.objectSchema?.shape[field] as z.ZodType | undefined;
        return this.initialValues[field] === null || schema?.isNullable() ? null : undefined;
      }
      return this.values[field];
    }
    const typ = this.getFieldType(field);
    if (typ === "boolean") { return (el as HTMLInputElement).checked; }
    if (typ === "array" && el instanceof HTMLSelectElement && el.multiple) {
      const itemType = this.getArrayItemType(field);
      return Array.from(el.selectedOptions, (o) =>
        itemType === "number" ? (o.value === "" ? NaN : Number(o.value)) : o.value,
      );
    }
    return this.coerceStringValue(field, el.value);
  }

  private *registeredFields() {
    yield* this._refs.keys();
    yield* this._radioRefs.keys();
  }

  private syncRefToState(field: keyof V & string): void {
    if (!this._refs.has(field) && !this._radioRefs.has(field)) return;
    this.state.set(`values.${field}` as any, storedValue(this.getValue(field)));
  }

  protected override beforeValidate(): void {
    if (!this._refs.size && !this._radioRefs.size) return;
    this.state.batch(() => {
      for (const field of this.registeredFields()) {
        // Standalone, unnamed radio refs cannot initialize as a native group.
        // Apply the default only when the corresponding option still exists.
        const radios = this._radioRefs.get(field);
        if (radios && [...radios].every(el => !el.name) && this.getRadioValue(field) === undefined) {
          this.afterChange(field, this.values[field]);
        }
        this.syncRefToState(field);
      }
    });
  }

  protected override afterChange(field: string, value: unknown): void {
    const radioSet = this._radioRefs.get(field);
    if (radioSet) {
      const strVal = value == null ? undefined : String(value);
      for (const el of radioSet) {
        (el as HTMLInputElement).checked = el.value === strVal;
      }
      return;
    }
    const el = this._refs.get(field);
    if (!el) { return; }
    if (el instanceof HTMLInputElement && el.type === "file") {
      this.selectedFiles.delete(el);
      el.value = "";
      return;
    }
    const ft = this.getFieldType(field);
    if (ft === "boolean") {
      (el as HTMLInputElement).checked = Boolean(value);
    } else if (ft === "date" && value instanceof Date) {
      el.value = this.formatDateForInput(el as HTMLInputElement, value);
    } else if (ft === "array" && el instanceof HTMLSelectElement && el.multiple && Array.isArray(value)) {
      const vals = new Set(value.map(String));
      for (let i = 0; i < el.options.length; i++) {
        el.options[i].selected = vals.has(el.options[i].value);
      }
    } else {
      el.value = String(value ?? "");
    }
  }

  protected override afterReset(): void {
    if (this._refs.size === 0 && this._radioRefs.size === 0) return;
    const values = this.values;
    for (const field of this.registeredFields()) {
      this.afterChange(field, values[field]);
    }
  }

  override destroy(): void {
    this._refs.clear();
    this._radioRefs.clear();
    super.destroy();
  }
}
