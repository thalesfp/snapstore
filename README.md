# Snapstore

Snapstore lets React components share state through a TypeScript class. You can test the class without rendering a component.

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

## Learn more

[Upgrading from 0.11](./docs/migration.md) · [Verification](./verification/README.md)

- [Run the todo app](./example/README.md) to see shared state, forms, and API calls in action.
- [Read the React guide](./docs/react-integration.md) or look up a [store method](./docs/store-api.md).
- Explore [data fetching](./docs/async-http.md), [forms with Zod](./docs/forms.md), or [URL parameters](./docs/url-params.md).
- Use [`@snapstore/core`](./docs/advanced.md#using-without-react) without React.

[All docs](./docs/SUMMARY.md) · [Packages](./docs/README.md) · [Benchmarks](./BENCHMARKS.md) · [MIT license](./LICENSE)
