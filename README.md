# Snapstore

Snapstore lets React components share state through a TypeScript class. You can test the class without rendering a component.

[Try the live demo](https://thalesfp.github.io/snapstore/) · [View the example code](./example/)

**Modules** · [Core](./packages/core/) · [React](./packages/react/) · [HTTP](./packages/http/) · [Form](./packages/form/) · [URL](./packages/url/)

> **Alpha** — APIs may change between releases.

## Quick start

In a React 18+ app, install Snapstore.

```bash
npm install @snapstore/core @snapstore/react
```

Paste this into `src/App.tsx`. Click either button and both counters update together.

```tsx
import { SnapStore } from "@snapstore/core";
import { connect } from "@snapstore/react";

type State = { count: number };

class CounterStore extends SnapStore<State> {
  increment() {
    this.state.set("count", n => n + 1);
  }
}

const counter = new CounterStore({ count: 0 });

function CounterButton({ count, onClick }: State & { onClick(): void }) {
  return <button onClick={onClick}>Count {count}</button>;
}

const Counter = connect(CounterButton, {
  stores: { counter },
  select: ({ counter }) => ({ count: counter.getSnapshot().count }),
  actions: ({ counter }) => ({ onClick: () => counter.increment() }),
});

export default function App() {
  return (
    <>
      <Counter />
      <Counter />
    </>
  );
}
```

Both buttons share one store. The view just displays the count and calls `onClick`.

## A checklist with a live count

Replace `src/App.tsx` with this example. When you toggle a checkbox, `setDone` updates just that task. `computed()` keeps the remaining count in sync.

```tsx
import { computed, SnapStore } from "@snapstore/core";
import { connect } from "@snapstore/react";

type Task = { id: number; title: string; done: boolean };

class TaskStore extends SnapStore<{ tasks: Task[] }> {
  remaining = computed(() => this.state.count("tasks", task => !task.done));

  setDone = (id: number, done: boolean) => {
    this.state.patch("tasks", task => task.id === id, { done });
  };
}

const createList = () => new TaskStore({
  tasks: [
    { id: 1, title: "Pack a lunch", done: false },
    { id: 2, title: "Fill the water bottle", done: false },
  ],
});

type Props = {
  tasks: readonly Task[];
  remaining: number;
  onChange(id: number, done: boolean): void;
};

function Checklist({ tasks, remaining, onChange }: Props) {
  return (
    <fieldset>
      <legend>{remaining} left</legend>
      {tasks.map(task => (
        <label key={task.id} style={{ display: "block" }}>
          <input
            type="checkbox"
            checked={task.done}
            onChange={e => onChange(task.id, e.currentTarget.checked)}
          />
          {task.title}
        </label>
      ))}
    </fieldset>
  );
}

export default connect(Checklist, {
  stores: { list: createList },
  select: ({ list }) => ({
    tasks: list.getSnapshot().tasks,
    remaining: list.remaining.get(),
  }),
  actions: ({ list }) => ({ onChange: list.setDone }),
});
```

Passing `createList` as a factory gives each mounted checklist its own store. To share one list, pass `createList()` instead.

## Learn more

[Upgrading from 0.11](./docs/migration.md) · [Verification](./verification/README.md)

- [Run the todo app](./example/README.md) to see shared state, forms, and API calls in action.
- [Read the React guide](./docs/react-integration.md) or look up a [store method](./docs/store-api.md).
- Explore [data fetching](./docs/async-http.md), [forms with Zod](./docs/forms.md), or [URL parameters](./docs/url-params.md).
- Use [`@snapstore/core`](./docs/advanced.md#using-without-react) without React.

[All docs](./docs/SUMMARY.md) · [Packages](./docs/README.md) · [Benchmarks](./BENCHMARKS.md) · [MIT license](./LICENSE)
