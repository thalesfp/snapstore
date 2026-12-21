# @snapstore/http

Use `HttpStore` to load JSON into a store and track loading, errors, and overlapping requests. The default client uses `fetch`. You can inject your own client for tests or an existing API.

```sh
npm install @snapstore/http
```

## Load a task list

The example uses a `data:` URL so you can try it without a server. With Node.js 24, save it as `load.mts` and run `node load.mts`.

```ts
import { HttpStore } from "@snapstore/http";

type Task = { id: number; title: string };

class TaskList extends HttpStore<{ tasks: Task[] }, "load"> {
  load(url: string) {
    return this.request<Task[]>({
      key: "load",
      url,
      target: "tasks",
    });
  }
}

const list = new TaskList({ tasks: [] });
const sample = [{ id: 1, title: "Pack lunch" }];
const url = "data:application/json," + encodeURIComponent(JSON.stringify(sample));

const pending = list.load(url);
console.log(list.getStatus("load").isLoading); // true

const result = await pending;

if (result.ok) {
  console.log(list.getSnapshot().tasks[0]?.title); // Pack lunch
} else if ("error" in result) {
  console.error(result.error.message);
} else {
  console.log(result.reason); // ignored, superseded, or cancelled
}
```

In a browser app, try `list.load("/api/tasks")` with an endpoint that returns the same JSON shape. The TypeScript type describes the expected response. Validate untrusted data before storing it.

## Choose how to handle a response

- `target` writes the response to a state path. For a partial update, use `onSuccess` instead and patch the affected row.
- `key` groups requests for `getStatus`. By default, a newer GET with the same key supersedes an older one. Add `itemId` to track different rows independently.
- `requestAll` runs a group of requests concurrently and writes their targets together when all required requests succeed.

Pass `{ httpClient }` as the second constructor argument to replace the transport. Use `createHttpClient` directly when another store, such as a form, already tracks the operation.

[HTTP guide](https://github.com/thalesfp/snapstore/blob/main/docs/async-http.md) · [Demo list and edits](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoStore.ts) · [Batched requests](https://github.com/thalesfp/snapstore/blob/main/example/src/features/todos/TodoDetailStore.ts) · [Upgrading from 0.11](https://github.com/thalesfp/snapstore/blob/main/docs/migration.md)
