# @snapstore/form

Validate form values with Zod 4+, show field errors, and track submissions. Use `FormStore` from `@snapstore/form/plain` in Node.js or any UI. Use `SnapFormStore` from `@snapstore/form` when you also need native input bindings.

```sh
npm install @snapstore/form zod
```

## Reject a blank task and submit a valid one

The handler receives the parsed Zod output. A title containing only spaces fails validation. A valid title is trimmed before it reaches the list.

To try it with Node.js 24, save the example as `form.mts` and run `node form.mts`.

```ts
import { FormStore } from "@snapstore/form/plain";
import { z } from "zod";

const schema = z.object({
  title: z.string().trim().min(1, "Enter a task"),
});

const form = new FormStore(schema, { title: "" });
const tasks: string[] = [];

function addTask() {
  return form.submitResult("add", ({ title }) => {
    tasks.push(title);
  });
}

form.setValue("title", "   ");
await addTask();

console.log(form.errors.title?.[0]); // Enter a task
console.log(tasks.length); // 0

form.setValue("title", "  Pack lunch  ");
const result = await addTask();

if (result.ok) {
  console.log(tasks); // ["Pack lunch"]
  form.reset();
}
```

## Connect the form to a view

- For native inputs, switch to `SnapFormStore` and pass `form.register("title")` to the view. Spread the returned props onto the input.
- Validation runs on submit by default. Pass `{ validationMode: "onBlur" }` or `{ validationMode: "onChange" }` as the third constructor argument for earlier feedback.
- Read `form.errors.title` for field errors and `form.formErrors` for issues that apply to the whole form. `form.isDirty` tells you whether the values differ from their initial state.
- Disable the submit button with `form.getStatus("add").isLoading`. While a submission is pending, `submitResult` ignores duplicate calls with the same key by default.

[Forms guide](https://github.com/thalesfp/snapstore/blob/main/docs/forms.md) · [Demo input bindings](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoInput.tsx) · [Profile submission](https://github.com/thalesfp/snapstore/blob/main/example/src/features/account/AccountStore.ts) · [Upgrading from 0.11](https://github.com/thalesfp/snapstore/blob/main/docs/migration.md)
