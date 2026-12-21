---
title: Advanced
description: Cross-store sync, standalone usage, TypeScript types, and performance notes
---

# Advanced

## Cross-store synchronization

Use [`computed()`](./core-concepts.md#computed-values-and-watchers) to read another store and `this.state.watch()` to trigger an action when the selected value changes. Inject the other store so tests can supply their own instance.

### Compatibility with derive()

Use [`this.derive`](./store-api.md#derive) when a field needs an independently editable copy. The selector compares values with `Object.is`, so return a stable reference to preserve local edits across unrelated updates.

## Using Without React

The core `@snapstore/core` export has no React dependency. Stores work anywhere JavaScript runs:

```typescript
import { SnapStore } from "@snapstore/core";

class CounterStore extends SnapStore<{ count: number }> {
  constructor() {
    super({ count: 0 });
  }

  increment() {
    this.state.set("count", (prev) => prev + 1);
  }
}

const store = new CounterStore();

const unsub = store.subscribe("count", () => {
  console.log("Count:", store.getSnapshot().count);
});

store.increment(); // state updates immediately; the log arrives after the microtask flush
```

## Low-Level createStore

When a full class is overkill, `createStore` gives you the same reactive core as a plain object:

```typescript
import { createStore } from "@snapstore/core";

const store = createStore({ count: 0, name: "test" });

store.get("count");       // 0
store.set("count", 5);
store.subscribe("count", () => { /* ... */ });
store.getSnapshot();      // { count: 5, name: "test" }
store.reset("count");     // back to 0
store.destroy();
```

Prefer a `SnapStore` subclass as soon as the state has behavior attached; methods on a class are where business logic belongs.

## TypeScript Types

```typescript
import type {
  DotPaths,        // Union of all valid dot-paths for a type
  GetByPath,       // Extract the nested type at a dot-path
  AsyncStatus,     // { value, isIdle, isLoading, isReady, isError }
  OperationState,  // { status: AsyncStatus, error: string | null }
  Result, Status,  // caller outcome and observable operation state
  Subscribable,    // { subscribe(cb), getSnapshot() }
  ComputedRef,     // { get(), destroy() }
} from "@snapstore/core";
```

### DotPaths

Autocomplete for valid paths:

```typescript
interface State {
  user: { name: string; tags: string[] };
}

type Paths = DotPaths<State>;
// Includes "user", "user.name", "user.tags", "user.tags.length" and "user.tags.0".
```

### GetByPath

The type at a path:

```typescript
type Name = GetByPath<State, "user.name">; // string
type Tag = GetByPath<State, "user.tags.0">; // string | undefined
```

These two types are what make `state.get`/`state.set` fully typed; use them to build your own typed helpers on top of a store.

## Performance Notes

- **Structural sharing**: unchanged subtrees keep reference identity across updates, so shallow comparisons are reliable change signals.
- **Batched notifications**: all synchronous `set()` calls in one flush produce at most one call per listener.
- **Selection** in `connect()` tracks reads and shallowly compares props. Prefer narrow path getters.
- **Computed refs** compare dependency references on each read and recompute only when a dependency actually changed. Reads are always fresh, with no notification lag.
- **Take-latest** ensures a superseded response never overwrites newer data at a `target` path.
- **`getStatus` returns frozen, identity-stable objects**, so mapping status into props costs nothing between status changes.

The biggest lever in application code: prefer `select` over a `props` mapper that builds fresh objects or arrays, and derive expensive values with `computed` instead of recomputing them in every mapper run.
