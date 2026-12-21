# Async actions and HTTP

Use `this.api.run` in a core store to schedule an action. The returned `Result<T>` describes this call. Read `getStatus(key, itemId?)` when rendering ongoing work.

```ts
import { SnapStore } from "@snapstore/core";

class Search extends SnapStore<{ names: string[] }, "find"> {
  find(query: string, lookup: (q: string) => Promise<string[]>) {
    return this.api.run({ key: "find" }, async ctx => {
      let names: string[];
      try {
        names = await lookup(query);
      } catch (error) {
        return ctx.fail(error);
      }
      ctx.commit(() => this.state.set("names", names));
      return names;
    });
  }
}
```

Keep the catch around the operation that can fail. `ctx.fail(error)` records an expected failure. Other throws reject the promise without turning a programming error into a user-facing message. Pass `ctx.signal` to cancellable work. After an `await`, use `ctx.commit` for synchronous writes or check `ctx.isStale()` before side effects. Cancellation cannot reverse an already committed server change.

| Outcome | Caller sees |
| --- | --- |
| Success | `{ ok: true, data }` |
| Expected failure | `{ ok: false, error: Error }` |
| Duplicate suppressed, replaced by a newer call, or cancelled | `{ ok: false, reason: "ignored" \| "superseded" \| "cancelled" }` |

## Scheduling and status

Each store isolates its keys. Supplying an `itemId` (string or number) isolates calls within a key. For example, two saves for different rows can proceed independently.

| Strategy | Behavior | Default for |
| --- | --- | --- |
| `latest` | Replace running and queued calls for that item | Keyed reads, batches and generic actions |
| `ignore` | Skip a duplicate while work is pending | Form submissions |
| `parallel` | Complete each call independently | HTTP mutations and unkeyed calls |
| `queue` | Start the next call after settlement, including failure | Explicit opt-in |

`getStatus("save", id)` describes one item. `getStatus("save")` combines all items, including work without an ID. `pendingCount` counts running and queued calls. `errorCount` counts expected failures, including multiple parallel failures on the same item. A new call on an idle item, a queued retry starting, or a replacement under `latest` clears that item's earlier errors. A group can have both `isLoading` and `hasErrors`. The compatibility `status.value` prioritizes loading over error, ready and idle.

Completed calls release their execution data. The last status remains available until a retry, `resetStatus(key, id)`, or destruction. Reset retired IDs when a long-lived store no longer needs to display their results. Unkeyed calls have no public status. Resetting a key cancels queued and running calls for that key. Destroying the owner aborts every call, including unkeyed calls.

## Optional JSON transport

Install `@snapstore/http`. Each application can provide a client or a function returning the current client. Headers are read at dispatch time. Per-request headers override defaults case-insensitively.

```ts
import { HttpStore } from "@snapstore/http";

type Note = { id: string; text: string };
class Notes extends HttpStore<{ notes: Note[] }, "list" | "edit"> {
  load() {
    return this.request<Note[]>({ key: "list", url: "/notes", target: "notes" });
  }
  edit(id: string, text: string) {
    return this.request<Note>({
      key: "edit", itemId: id, strategy: "latest",
      method: "PATCH", url: "/notes/" + id, body: { text },
      onSuccess: note => this.state.patch("notes", n => n.id === id, note),
    });
  }
}

const notes = new Notes({ notes: [] }, { headers: () => ({ "X-App": "notes" }) });
const result = await notes.load();
if (result.ok) console.log(result.data.length);
else if ("error" in result) console.warn(result.error.message);
```

Choose either `target` or `onSuccess`. A targeted `request` checks the response and fallback types against the path. For object responses, use structured-cloneable data. The caller receives a separate readonly copy. Legacy void helpers avoid this copy. A synchronous provider exception rejects without writing a fallback. A GET fallback writes its value to the target on failure. The typed result still carries the error. Pass an injected `HttpClient` to use a fake, or call `createHttpClient(options)` for an untracked transport inside a form submission. The default client uses fetch and parses JSON.

`requestAll({ key, requests })` runs requests concurrently and commits successful targets together. A request with its own `onError` is optional. Its handler handles the failure and its target stays unchanged. A required failure skips the commit, invokes the group handler if provided, and returns the failure. Exceptions from handlers and subscribers propagate.

See the [scoped detail store](../example/src/features/todos/TodoDetailStore.ts) and the [migration guide](./migration.md) for compatibility methods.
