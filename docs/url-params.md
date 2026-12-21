---
title: URL Parameters
description: Reactive reading and writing of URL search params
---

# URL Parameters

`@snapstore/url` treats the URL search string as another reactive data source. Read it with `createUrlParams`, write to it with `syncToUrl`.

Direction matters: use `createUrlParams` when the URL drives the app (a shareable `?filter=active` link), and `syncToUrl` when the app should keep the URL up to date. Most filter UIs use both.

## Reading: createUrlParams()

Returns a typed `Subscribable` over `window.location.search`. It reacts to `popstate` and to SPA navigation (it patches `history.pushState`/`replaceState` once, globally, because the browser fires no event for those).

```typescript
import { createUrlParams } from "@snapstore/url";

export const urlParams = createUrlParams<{ filter?: string; page?: string }>();

urlParams.getSnapshot(); // { filter: "active", page: "2" } from ?filter=active&page=2
```

### With connect()

Pass the URL source alongside other stores to [`connect`](./react-integration.md). Reading it in `select` updates the view on navigation. Repeated or nested query keys can produce arrays or objects, so check the value before displaying it.

```tsx
import { connect } from "@snapstore/react";

const FilterLabel = connect(({ filter }: { filter: string }) => <span>{filter}</span>, {
  stores: { urlParams },
  select: ({ urlParams }) => {
    const { filter } = urlParams.getSnapshot();
    return { filter: typeof filter === "string" ? filter : "all" };
  },
});
```

For an [existing React subclass](./react-integration.md#existing-react-subclasses), pass `urlParams` to `store.connect`. Use `deps: (_, params) => [params.filter]` to rerun setup and fetch only when the filter changes.

### With derive()

Use [`derive`](./store-api.md#derive) when the store needs a locally editable filter that resets when the URL filter changes.

```typescript
class AppStore extends SnapStore<{ filter: string }> {
  constructor() {
    super({ filter: "all" });
    this.derive("filter", urlParams, (p) => (typeof p.filter === "string" ? p.filter : "all"));
  }
}
```

## Writing: syncToUrl()

Subscribes to a store and mirrors selected state into the search string on every change:

```typescript
import { syncToUrl } from "@snapstore/url";

const unsub = syncToUrl(todoStore, {
  params: {
    filter: (s) => s.filter,
    page: (s) => s.page,
  },
  history: "replace", // default; "push" adds history entries for back-button navigation
});
```

Empty strings, `null`, and `undefined` are omitted from the URL. Use `history: "replace"` for filter-style state (no history spam) and `"push"` when each state should be a back-button stop.

Each writer owns only its configured keys and their nested fields. Other query pairs, including repeated keys, retain their original encoding. Both history modes preserve `history.state` and the hash. When a router owns history entries, use replacement or route pushes through the router.

With `initialParams`, call `refresh()` to switch from the supplied snapshot to the current browser query, even if the URL has stayed the same since construction.

## Parsing Features

Parsing is powered by `qs` and supports nested objects, arrays, and dot notation:

```
?user[name]=John            -> { user: { name: "John" } }
?colors[]=red&colors[]=blue -> { colors: ["red", "blue"] }
?user.name=John             -> { user: { name: "John" } }
```

All parsed values are strings (or nested objects/arrays of strings). Coerce numbers and booleans yourself where you consume them.

## Options

```typescript
createUrlParams({
  initialParams: { filter: "all" },  // SSR and tests: skip window access
  listen: true,                      // react to navigation (default: true in browser)
  depth: 5,                          // max nesting depth (default: 5)
  parameterLimit: 1000,              // max params parsed (default: 1000)
  arrayFormat: "brackets",           // "brackets" | "indices" | "comma" | "repeat"
});
```

## Cleanup

```typescript
urlParams.destroy();  // remove navigation listeners
unsub();              // stop syncing to URL (return value of syncToUrl)
```

For app-wide params created at module scope, cleanup is usually unnecessary; they live as long as the app.


## Injected navigation

The default browser adapter wraps `pushState` and `replaceState` while readers are active. Destroy each reader once its owner goes away. The last reader removes the wrappers it still owns. `listen: false` avoids installing listeners. Without a browser you can provide `initialParams` or a navigation adapter.

Pass the same `navigation` option to both functions to use a router or an in-memory history. Its `pathname()` and `search()` read the current location, `write(search, mode)` applies a query string, and `subscribe(listener)` returns a disposer. The [example composition](../example/src/app/createStores.ts) starts and stops filter synchronization with the route.
