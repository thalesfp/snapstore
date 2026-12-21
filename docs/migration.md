# Upgrading from 0.11 to 0.12

This alpha changes package boundaries and some defaults. Upgrade the Snapstore packages you import together. Keep React and Zod as application dependencies where you use them.

| Before | After | Why |
| --- | --- | --- |
| `store.getSnapshot().items.push(item)` or a mutable `Item[]` view prop | `store.add(item)` using `this.state.append("items", item)` and `readonly Item[]` props | Writes through actions preserve notifications, revisions and dirty tracking. Copy incoming objects before insertion when another owner must keep mutating them. |
| `import { SnapStore, setHttpClient } from "@snapstore/react"` for a network store | `import { HttpStore } from "@snapstore/http"`, then `new Notes(initial, { httpClient: client })` | Core, React and forms no longer import a transport. Move HTTP types including `HttpClient` and `ApiAccessor` to the HTTP import too. |
| `setDefaultHeaders(headers)` or `setHttpClient(next)` | `{ headers: () => headers, httpClient: () => current }` passed at construction | Each app controls its own settings. Providers support live replacement. |
| Implicit latest-target ordering for `this.api.post({ key, url, target })` | `this.request({ key, url, method: "POST", target, strategy: "latest" })` | Mutations now default to parallel. Use latest to suppress older writes **and callbacks**, or queue to serialize saves. |
| `await this.api.get(...)` with a catch for transport failures | `const r = await this.request<Data>(...)` then `if (r.ok) use(r.data)` or `if ("error" in r) report(r.error)` | Per-call results distinguish a failed request from cancellation. Fallbacks and error callbacks do not turn failed typed requests into successes. |
| `await this.api.fetch({ key, fn })` and a stale `undefined` | `await this.api.run({ key }, ctx => work(ctx))` and a discriminated `Result` | The caller can distinguish a successful void action from a replaced call. Use `ctx.fail` for expected failures. |
| `form.connect(View, mapper)` and `this.http.request` in the form | `connect(View, { stores: { form }, select, actions })` and an injected client inside `submitResult` | Plain forms depend on core and Zod. Registration is available on `SnapFormStore`. Use `FormStore` from `@snapstore/form/plain` without native elements. |
| Two overlapping `form.submit("save", send)` calls | `form.submitResult("save", send)` skips duplicates and resolves with `reason: "ignored"`. Use a third argument of `"latest"` for deliberate replacement. | A user double-click should send one request. Validation errors stay separate from transport status. |
| `store.connect(View, { setup, props })` reading location implicitly | Supply `urlParams: createUrlParams()` to that legacy connection or bind navigation in setup and dispose it in cleanup | React installs without the URL adapter and has no implicit browser dependency. Browser pushes now preserve history state and the hash. |
| `resetStatus(key)` suppressing only the final status | Check `ctx.signal` and guard commits after awaiting work. Keep a save that must outlive a page in a shared store. | Reset and destruction abort owned work. A scoped store can no longer publish after unmount. |

## Compatibility methods

The React subclass still supports instance `connect` and static `scoped`. For new code, use [standalone connections](./react-integration.md). Core retains explicit `state.computed(deps, fn)`, `derive` and `api.fetch`. Keyed `api.fetch` still resolves to `undefined` when superseded. Cancelling unkeyed work rejects with `AbortError` so a successful result keeps its declared type. Rejections from the supplied function retain their original value. HTTP verb methods and `api.all` are available on `HttpStore` and retain void promises and handled errors. Unhandled request failures still reject there. Errors thrown from callbacks now propagate separately.

Existing actions named `run`, `watch` or `onStatusChange` keep their names. Use `this.api.run` for scheduled work and `this.state.watch` for observers that stop when the store is destroyed.

Subclasses can still call `this.syncSubmitStatus(key)` before `this.api.fetch`. For an already validated draft, `this.runSubmission(key, handler)` binds the status and returns the typed result in one step.

The legacy `submit` returns `undefined` for invalid or duplicate submissions and rejects handler failures. `submitResult` returns a promise for every call. See [form submission](./forms.md#submission) and [async outcomes](./async-http.md).
