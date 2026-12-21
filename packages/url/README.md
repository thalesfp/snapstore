# @snapstore/url

Make a filter shareable by keeping it in the query string. `createUrlParams` reads the current URL and follows browser navigation. `syncToUrl` writes selected store values back to the URL.

```sh
npm install @snapstore/url @snapstore/core
```

## Keep a task filter in the URL

Run this in a browser on `/todos?tag=work&filter=active#list`. Switching to completed tasks changes only `filter`. Choosing **All** removes that parameter.

```ts
import { SnapStore } from "@snapstore/core";
import { createUrlParams, syncToUrl, type UrlParams } from "@snapstore/url";

type Filter = "all" | "active" | "completed";

class TaskFilters extends SnapStore<{ filter: Filter }> {
  constructor(params: UrlParams) {
    super({ filter: "all" }, { autoBatch: false });

    this.derive("filter", params, ({ filter }) =>
      filter === "active" || filter === "completed" ? filter : "all",
    );
  }

  show(filter: Filter) {
    this.state.set("filter", filter);
  }
}

const params = createUrlParams();
const filters = new TaskFilters(params);

const stopWriting = syncToUrl(filters, {
  params: {
    filter: ({ filter }) => (filter === "all" ? undefined : filter),
  },
});

console.log(filters.getSnapshot().filter); // active

filters.show("completed");
console.log(location.search); // ?tag=work&filter=completed

filters.show("all");
console.log(location.search); // ?tag=work

// In an app, run these when the page unmounts.
stopWriting();
filters.destroy();
params.destroy();
```

## Control navigation

- `derive` reads the initial filter and follows later URL changes. The explicit checks handle unknown values, repeated keys, and nested parameters.
- `autoBatch: false` makes the example write immediately so you can inspect `location.search` on the next line. The default store batches notifications in a microtask.
- `syncToUrl` replaces the current history entry by default and preserves the hash. Set `history: "push"` to let the Back button step through filter changes.

For tests or a router, pass the same `navigation` adapter to the reader and writer. To parse a single query string without subscribing, use `parseSearch`.

[URL guide](https://github.com/thalesfp/snapstore/blob/main/docs/url-params.md) · [Demo filter synchronization](https://github.com/thalesfp/snapstore/blob/main/example/src/app/createStores.ts) · [Upgrading from 0.11](https://github.com/thalesfp/snapstore/blob/main/docs/migration.md)
