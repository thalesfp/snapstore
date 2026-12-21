# React integration

Keep business logic in a plain store. The connection supplies data and stable callbacks to a view. Start with the [counter](../README.md#quick-start).

## Shared and scoped stores

Pass an existing instance to share it. Pass a factory to create a fresh instance for each mount. A connection can mix the two.

```tsx
import { connect } from "@snapstore/react";

const Row = connect(RowView, {
  stores: { todos, editor: () => new TodoEditorStore(todos) },
  select: ({ todos, editor }, { id }: { id: string }) => ({
    ...editor.getSnapshot(),
    saving: todos.getStatus("edit", id).isLoading,
  }),
  actions: ({ editor }, { id }: { id: string }) => ({
    onSave: () => editor.save(id),
    onCancel: () => editor.cancel(),
    onChange: (text: string) => editor.change(text),
  }),
});
```

The parent supplies `id`. The view receives it alongside the selected values and callbacks. See the [complete editor](../example/src/features/todos/TodoItem.tsx). You can render the view in a test with plain values and callback spies.

- `select` tracks reads from core stores, including computed values and operation status. Explicit sources such as `createUrlParams()` also work. External sources need a stable `getSnapshot()` until their data changes. Use a getter for a specific path when you only need one field. The connection compares mapped props shallowly. Put derived arrays in a cached calculation.
- `actions` binds methods to the current stores and parent props. It stays stable while those inputs are unchanged. Read live state inside the action.
- Shared instances survive unmount. The connection releases its subscriptions and destroys each scoped store after cleanup. Factories run in an effect, so scoped content shows the loading component or nothing during server rendering. Shared connections support server rendering. Create independent stores per server request.

## Mount, route changes and cleanup

```tsx
const Detail = connect(DetailView, {
  stores: { detail: () => new TodoDetailStore({ httpClient }) },
  select: ({ detail }) => ({ ...detail.getSnapshot() }),
  deps: ({ id }) => [id],
  fetch: ({ detail }, { id }) => detail.fetchTodo(id),
  loading: () => <p>Loading…</p>,
  error: ({ error }) => <p role="alert">{error}</p>,
});
```

`setup(stores, own)` runs before `fetch(stores, own)`. A change in `deps(own)` triggers cleanup and runs them again. `cleanup(stores, own)` also runs on unmount. The connection ignores results for previous routes. A fetch may return a void promise or a typed result. Rejected promises and expected errors display the error component. Cancellation, supersession and ignored duplicates clear the loading guard. For shared, overlapping loads, select the store's live `getStatus` to render ongoing work.

Use `template` to wrap the rendered view in a layout. For route-specific search parameters, start and stop a [navigation adapter](./url-params.md) in lifecycle callbacks. See [TodoApp](../example/src/features/todos/TodoApp.tsx).

## Existing React subclasses

The compatibility `SnapStore` from `@snapstore/react` retains `store.connect(View, mapper)`, `store.connect(View, config)` and `SnapStore.scoped(View, config)`.

- `select: ["name"]` subscribes to those keys. `select: pick => ({ name: pick("user.name") })` captures a **fixed** set of paths once.
- `props: store => ({ ... })` supports dynamic reads and status. It runs on each notification and shallowly compares the result.
- `factory` supplies the scoped store. `template` receives mapped props and children. Configurations with `fetch` inject `status` and `error`.
- `urlParams` supplies an explicit subscribable source for `setup`, `fetch` and `deps`. Without it the parameters are empty.

For new stores, use the standalone function so the same class also works without React.
