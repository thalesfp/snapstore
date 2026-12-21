# @snapstore/react

Use `connect` to pass store values and actions to a React component as props. The view can render with plain test data and the store can run without React.

In a React 18+ app, install both packages.

```sh
npm install @snapstore/core @snapstore/react
```

## Give each task its own checkbox

Paste this into `src/App.tsx`. Check **Pack lunch** and the second task stays unchecked.

```tsx
import { SnapStore } from "@snapstore/core";
import { connect } from "@snapstore/react";

class TaskStore extends SnapStore<{ done: boolean }> {
  toggle() {
    this.state.set("done", (done) => !done);
  }
}

type TaskProps = {
  title: string;
  done: boolean;
  onToggle(): void;
};

function TaskView({ title, done, onToggle }: TaskProps) {
  return (
    <label>
      <input type="checkbox" checked={done} onChange={onToggle} />
      {title}
    </label>
  );
}

const Task = connect(TaskView, {
  stores: { task: () => new TaskStore({ done: false }) },
  select: ({ task }) => ({ done: task.getSnapshot().done }),
  actions: ({ task }) => ({ onToggle: () => task.toggle() }),
});

export default function App() {
  return (
    <ul>
      <li>
        <Task title="Pack lunch" />
      </li>
      <li>
        <Task title="Fill the water bottle" />
      </li>
    </ul>
  );
}
```

The parent supplies `title`. The connection reads `done` in `select` and supplies `onToggle` through `actions`. You can test `TaskView` by passing those three props directly.

## Choose who owns the store

- **One per mount.** The factory above gives each task its own store. The connection destroys it on unmount. Factories run in an effect, so server rendering shows the `loading` component or nothing.
- **Shared.** Create `const task = new TaskStore({ done: false })` outside the component and use `stores: { task }`. Both checkboxes now show the same value. The owner controls when to destroy the store.

For data that depends on a route, use `fetch` to call a store action and `deps` to specify which prop changes should run it again. The [React guide](https://github.com/thalesfp/snapstore/blob/main/docs/react-integration.md) also covers existing subclasses of the legacy React `SnapStore`.

[Demo task row](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoItem.tsx) · [Route example](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoDetail.tsx) · [Upgrading from 0.11](https://github.com/thalesfp/snapstore/blob/main/docs/migration.md)
