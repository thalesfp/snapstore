# Snapstore design

This document describes the target behavior behind [Snapstore’s goal](./GOAL.md). API examples are proposals. See the [usage guide](./docs/README.md) for the current API.

## Stores and dependencies

Lead with methods on a `SnapStore` class. Name actions after what users can do, such as `completeTodo(id)`. Keep `createStore()` available for simple state and custom integrations.

### Package boundaries

Keep state, subscriptions, computed values, and generic async tracking in `@snapstore/core`. React, HTTP, forms, and URL synchronization belong in optional packages that can work together. For example, core tracks whether a save is pending, succeeded, or failed. The HTTP package handles headers and response parsing.

Inject other stores, HTTP clients, and storage services through a constructor or options. The application chooses which instances to share. Put browser APIs such as `localStorage` and `window.history` behind adapters.

A form store should accept plain data, validate it, track edits, and submit it. A DOM adapter reads and converts input values. The view manages focus. This lets a Node.js test exercise the entire submission workflow without React, jsdom, or mocked browser globals.

### State ownership

Expose deeply readonly snapshots in TypeScript. Route writes through actions so business rules run and subscribers see updates. For example, callers can use `store.addTodo(todo)`. TypeScript should reject `store.getSnapshot().todos.push(todo)`.

During development, detect direct mutations at runtime, including writes to nested objects and arrays. Omit those checks from production builds.

Read or compute shared values from the store that owns them. A todo store can read the current user ID from its injected auth store. A separate copy makes sense when it has independent meaning, such as an editable draft that must survive a background refresh.

## Views and connections

A view receives all data and callbacks through props. Only the connection needs to know both the view and its stores. It selects values, exposes actions as callbacks, and binds mount and unmount events to existing actions. Framework integrations may use hooks internally.

### Store lifetime

Choose a lifetime for each store in a connection. Snapstore manages each subscription independently.

| Lifetime | What the application supplies | What happens on unmount |
| --- | --- | --- |
| Shared | An existing store instance | Snapstore removes the view’s subscriptions. Other consumers can keep using the store. |
| Scoped | A factory that creates a store per mount | Snapstore destroys that instance. Reopening the view starts fresh. |

### How a todo editor works

- A shared `TodoStore` owns the saved todos. A scoped `TodoEditorStore` owns `editing` and `draft`, so two open editors can have independent drafts.
- The connection selects the saved todo from the shared store. The editor store supplies the draft, editing state, and callbacks for saving and canceling.
- The editor’s save action calls its injected `TodoStore`. It closes the editor only on success. On failure it preserves the draft and exposes the error for the view to display.
- The view maps Enter to `onSave` and Escape to `onCancel`. It can use `skipBlurRef` to prevent the blur event after Enter from triggering a second save. The store decides how saving or canceling changes the draft.

### File organization

A store used by one view can live alongside the view and connection in the same file. Give a store used by multiple views its own module. In either layout, move business rules into a plain TypeScript module if testing them would otherwise require React.

## Reactivity

### Derive values with `computed()`

Use `computed()` to declare a reactive calculation in a store class. Snapstore tracks the values it reads, including reads from injected stores, and updates those dependencies on each run. Plain getters remain ordinary getters.

```ts
canEdit = computed(() =>
  this.auth.isAdmin || this.todo.ownerId === this.auth.userId
)
```

For an admin, the calculation reads only `isAdmin`. When admin access ends, it starts tracking both IDs. Snapstore manages the dependencies and cleans up the subscriptions automatically.

### Trigger actions with `watch()`

By default, `watch(selector, callback)` records the initial value and runs the callback only when the selected value changes. Add `{ immediate: true }` to also run it once at registration with the current value.

```ts
this.state.watch(
  () => this.auth.userId,
  id => this.loadTodos(id),
  { immediate: true }
)
```

Snapstore tracks only reads in the selector and automatically disposes of the watcher when its owning store is destroyed. If `loadTodos` reads the loading status, changes to that status must never trigger another request.

## Async actions

### Results and errors

Snapstore tracks operation status for views. Each caller also receives a typed result so a store can decide what to do next.

| What happened | Result |
| --- | --- |
| The action succeeded. | `{ ok: true, data }` |
| The action encountered an expected failure. | `{ ok: false, error }` |
| The caller or owning store canceled the work. | `{ ok: false, reason: "cancelled" }` |
| An `ignore` policy skipped a duplicate call. | `{ ok: false, reason: "ignored" }` |
| A newer call replaced this one under `latest`. | `{ ok: false, reason: "superseded" }` |

Only an expected failure should set an error for the view. Ignored and superseded calls must leave the active call’s status untouched. Unexpected programming errors propagate.

For example, `submitTodo` can check the result of `addTodo` and clear the draft only when `result.ok` is true. The view just displays the error it receives through props.

### Concurrency

Actions can override the strategy per operation. Snapstore schedules calls and handles stale results.

| Strategy | Behavior | Example |
| --- | --- | --- |
| `latest` | Only the newest call can update the result. | Search as the user types |
| `ignore` | Skip new calls while one is running. | Prevent a double submission |
| `parallel` | Let each call run and finish independently. | Upload several files |
| `queue` | Run calls one at a time in the order received. | Save a sequence of edits |

Calls without a key run in parallel. Keyed operations use these defaults.

- Use `latest` for data fetching and generic async work.
- Use `parallel` for HTTP mutations.
- Use `ignore` for form submissions, even when a form sends an HTTP mutation.

Apply the strategy per store and operation key. If the action supplies an item ID, apply it independently per ID. Under `latest`, loading todos 1 and 2 can proceed together. Reloading todo 1 supersedes only the earlier load for todo 1.

### Individual and group status

Pair a typed operation key with an optional item ID. A connection can use `store.getStatus("edit", todo.id)` for one row and `store.getStatus("edit")` for the whole list. A save should affect only that row’s spinner and error message.

Report pending work and failures independently. If two of five saves succeed, one fails, and two are still running, the group reports `pendingCount: 2` and `errorCount: 1`. Both `isLoading` and `hasErrors` are true.

### Cleanup

Destroying a store must immediately invalidate all its pending work and cancel the underlying operations where supported. Even if cancellation fails, late results and errors must never update the destroyed store or trigger its completion callbacks.

Closing a dialog should cancel a load owned by that dialog. A save that must finish after navigation belongs to a shared store. Canceling a request cannot undo a change the server has already committed.

## Tests before merging

Cover each affected layer in Snapstore’s test suite.

| Layer | What the test must demonstrate |
| --- | --- |
| Store | Run actions in plain Node.js with injected dependencies. Check the resulting state and business outcomes. |
| View | Render with plain props and callback spies. Check what users see and which actions they trigger. |
| Connection | Mount the view with real stores. Verify updates from each store, action wiring, and cleanup for each lifetime. |
| End-to-end | Exercise the complete user journey in a browser, including relevant failure and recovery paths. |

For the todo editor, test in Node.js that a failed save leaves the draft intact and the editor open. In a separate view test, press Enter and then blur the input. Verify that `onSave` fires exactly once.

For concurrent searches, let the older request fail after the newer one succeeds. Verify that the first caller receives `superseded`, the store keeps the newer results, and the view shows no error.
