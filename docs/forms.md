---
title: Forms
description: Zod-powered form stores with validation, DOM binding, and async submission
---

# Forms

Use `FormStore` from `@snapstore/form/plain` for plain data, Zod validation and submission without DOM declarations. `SnapFormStore` from `@snapstore/form` adds native input registration. Both accept store options such as `autoBatch` in their third argument and require Zod 4+. Neither requires React.

## Creating a form

```ts
import { z } from "zod";
import { SnapFormStore } from "@snapstore/form";
import { createHttpClient, type HttpClient } from "@snapstore/http";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email"),
});

class ContactForm extends SnapFormStore<z.infer<typeof schema>, "save"> {
  constructor(private client: HttpClient) {
    super(schema, { name: "", email: "" }, { validationMode: "onBlur" });
  }

  save() {
    return this.submitResult("save", async (values, ctx) => {
      try {
        return await this.client.request("/contacts", {
          method: "POST", body: values, signal: ctx.signal,
        });
      } catch (error) {
        return ctx.fail(error);
      }
    });
  }
}

const form = new ContactForm(createHttpClient());
```

The injected client handles transport. The form owns the operation. Replace the client with a fake to test the same action in Node.

### Transformed schemas

Editable fields keep the type of their initial values even when a schema accepts broader inputs, such as `z.coerce.number()`. For empty placeholders such as a nullable file, the constructor also infers the accepted field type from the schema. Full validation and submission use the parsed output. When subclassing a form with a transform, supply the third generic explicitly.

```typescript
const schema = z.object({ name: z.string().transform(value => value.length) });
class NameForm extends SnapFormStore<z.input<typeof schema>, "save", z.output<typeof schema>> {
  constructor() {
    super(schema, { name: "" });
  }
}
const form = new NameForm();
form.setValue("name", "Ada");
form.validate()?.name; // 3
```

### Validation modes

The third constructor argument sets when field validation runs:

| Mode | Behavior | Choose it when |
| --- | --- | --- |
| `onSubmit` (default) | Validate on submission with `submitResult()` or `submit()` | Short forms |
| `onBlur` | Validate a field when it loses focus | Most forms; errors appear once the user finishes a field |
| `onChange` | Validate on every change | Live feedback such as password strength |

## Binding to Inputs

`register(field)` returns input props for a native element. Pass them to the view through the connection.

```tsx
type Binding = ReturnType<typeof form.register>;
function ContactFormView(props: {
  name: Binding;
  email: Binding;
  submitting: boolean;
  error?: string;
  onSave(): void;
}) {
  return (
    <form onSubmit={event => { event.preventDefault(); props.onSave(); }}>
      <input {...props.name} />
      <input {...props.email} type="email" />
      {props.error && <span role="alert">{props.error}</span>}
      <button type="submit" disabled={props.submitting}>Save</button>
    </form>
  );
}
```

Supported elements: text, number, checkbox, radio, textarea, select (including multiple), range, date/time/datetime-local, and file inputs. Values are coerced back to the schema's types: a number field reads as `number`, a date input as `Date`, a multi-select of numbers as `number[]`.

## Reading and Setting Values

```typescript
form.values;            // current values from state
form.getValue("name");  // one field, including unsynced DOM input
form.getValues();       // all fields, including unsynced DOM input

form.setValue("name", "Alice");  // programmatic set + DOM sync + change validation
```

## Validation

```typescript
const parsed = form.validate();  // full schema; returns parsed values or null
if (parsed) {
  // parsed is the Zod output type
}

form.validateField("email");     // one field

form.errors;                     // { name?: string[], email?: string[] }
form.formErrors;                 // messages from issues with no field path
form.isValid;                    // no errors present
form.setError("email", "Already taken");  // append a manual error
form.clearErrors();
```

Blank numeric inputs yield `undefined` for optional fields, `null` for nullable fields and `NaN` for required numbers. Spread all registration props on each radio so the group has a shared name and the initial selection is visible.

Clearing a single file gives `null` when the field starts at `null` or its schema declares it nullable. Otherwise it gives `undefined`. Clearing a multiple-file input gives `[]`. Snapstore inspects the schema without running refinements or transforms. If a custom validator accepts `null` implicitly, add `.nullable()` to keep clearing the field to `null`.

## Dirty Tracking

```typescript
form.isDirty;               // any field differs from initial values
form.isFieldDirty("name");  // one field
```

Comparison is aware of `Date` objects and arrays, so a date field is not dirty just because a new `Date` instance holds the same timestamp.

## Submission

`submitResult(key, handler)` validates and returns a typed [result](./async-http.md). Invalid input returns the schema error without sending a request and clears previous success. The form tracks field and pathless validation errors separately from expected operation errors. The same key ignores duplicates by default. Pass `"latest"` as the third argument for intentional replacement.

The handler receives parsed output and the operation context. After awaiting work, guard writes with `ctx.commit`. Use `ctx.fail` to mark a transport failure. Unexpected throws reject. The most recent submission attempt owns the snapshot’s `submitStatus`. An invalid replacement clears this feedback, while an earlier in-flight save still reports its own outcome under `getStatus(key)`.

The compatibility `submit(key, handler)` returns `undefined` on invalid or duplicate submission. Otherwise it returns a void promise that rejects on handler failure.

## Reset and Clear

```typescript
form.reset();   // back to initial values; clears errors and submit status
form.clear();   // empty every field to a type-appropriate zero value
```

## Updating Initial Values

Populate the form from an API response. Updates both initial and current values and syncs the DOM:

```typescript
form.setInitialValues({ name: "Pre-filled" });
```

## Connecting to React

```tsx
import { connect } from "@snapstore/react";

const Contact = connect(ContactFormView, {
  stores: { form },
  select: ({ form }) => ({
    submitting: form.getStatus("save").isLoading,
    error: form.errors.name?.[0] ?? form.errors.email?.[0] ?? form.getStatus("save").error ?? undefined,
  }),
  actions: ({ form }) => ({
    name: form.register("name"),
    email: form.register("email"),
    onSave: () => form.save(),
  }),
});
```
