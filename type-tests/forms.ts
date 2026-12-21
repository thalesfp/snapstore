import { SnapFormStore, type FormState } from "@snapstore/form";
import { z } from "zod";

const form = new SnapFormStore(z.object({ name: z.string() }), { name: "A" });
// 0.11.0 consumers supplied this shape before form-wide errors existed.
const initial: FormState<{ name: string }> = {
  values: form.values, initial: form.values, errors: {}, submitStatus: form.getSnapshot().submitStatus,
};
const messages: readonly string[] = form.formErrors;

// Broad schema inputs must not erase the editable type supplied at construction.
const numeric = z.object({ age: z.coerce.number() });
new SnapFormStore<{ age: number }>(numeric, { age: 3 });
const age: number = new SnapFormStore(numeric, { age: 3 }).values.age;
const defaulted = z.object({ count: z.number().default(1) });
new SnapFormStore<{ count: number }>(defaulted, { count: 0 });
const count: number = new SnapFormStore(defaulted, { count: 0 }).values.count;
const account = new SnapFormStore(z.object({ nick: z.string().optional() }), { nick: "me" });
account.values.nick.toUpperCase();
// @ts-expect-error The initialized field remains a string.
account.setValue("nick", false);

const upload = new SnapFormStore(z.object({
  doc: z.file().nullable(),
  tags: z.array(z.string()),
}), { doc: null, tags: [] });
upload.setValue("doc", new File([], "draft.txt"));
upload.setValue("tags", ["one"]);
// @ts-expect-error A placeholder must not accept values of an unrelated type.
upload.setValue("doc", "draft.txt");
// @ts-expect-error The schema defines string array elements.
upload.setValue("tags", [1]);

const nested = new SnapFormStore(z.object({ rows: z.array(z.object({ id: z.number() })) }), { rows: [{ id: 1 }] });
// @ts-expect-error Replace nested form fields through actions.
nested.values.rows[0].id = 2;
// @ts-expect-error Field getters are also read-only.
nested.getValue("rows").push({ id: 1 });
