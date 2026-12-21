# @snapstore/core

Keep state and business rules in a TypeScript class. You can run the store in Node.js or a browser, with no UI framework or runtime dependencies.

```sh
npm install @snapstore/core
```

## Count unfinished tasks

Derive the count from the tasks with `computed`. Completing the same task twice leaves the count at one.

To try it with Node.js 24, save the example as `tasks.mts` and run `node tasks.mts`.

```ts
import { computed, SnapStore } from "@snapstore/core";

type Task = { id: number; title: string; done: boolean };

class TaskList extends SnapStore<{ tasks: Task[] }> {
  readonly remaining = computed(() =>
    this.state.count("tasks", (task) => !task.done),
  );

  complete(id: number) {
    this.state.patch("tasks", (task) => task.id === id, { done: true });
  }
}

const list = new TaskList({
  tasks: [
    { id: 1, title: "Pack lunch", done: false },
    { id: 2, title: "Fill the water bottle", done: false },
  ],
});

console.log(list.remaining.get()); // 2

list.complete(1);
console.log(list.remaining.get()); // 1

list.complete(1);
console.log(list.remaining.get()); // Still 1
```

## Read and observe state

- Read `list.getSnapshot().tasks` outside the class. Snapshots are deeply readonly. Use an action like `complete` to make changes.
- `computed` tracks the state it reads. Its next `.get()` reflects a change immediately, even before subscribers run.
- `list.subscribe("tasks", listener)` returns a function that stops the subscription. By default, synchronous writes share one notification per listener in the next microtask.

Use `this.state.watch` to react to a change or [`this.api.run`](https://github.com/thalesfp/snapstore/blob/main/docs/async-http.md) to track an async action. Call `list.destroy()` when its owner is finished to stop the store’s watchers and cancel pending operations.

[Core concepts](https://github.com/thalesfp/snapstore/blob/main/docs/core-concepts.md) · [Store API](https://github.com/thalesfp/snapstore/blob/main/docs/store-api.md) · [Demo task store](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoStore.ts) · [Upgrading from 0.11](https://github.com/thalesfp/snapstore/blob/main/docs/migration.md)
