# Getting started

Start with the [two-button example](../README.md#quick-start). Keep the rules in a store, pass data and callbacks to the view, and choose the lifetime of each store where you connect them.

| Package | Use it for | Additional requirements |
| --- | --- | --- |
| [@snapstore/core](./store-api.md) | State, actions, computed values, watchers and async scheduling | None |
| [@snapstore/react](./react-integration.md) | Connecting shared and scoped stores to props | React 18+ |
| [@snapstore/http](./async-http.md) | JSON requests, batches and application-specific headers | A fetch implementation or an injected client |
| [@snapstore/form](./forms.md) | Form values, validation, submission and optional native input binding | Zod 4+ |
| [@snapstore/url](./url-params.md) | Reading and updating search parameters | Browser history or injected navigation |

Install the packages you import. The adapters depend on core and can be used independently. The [example application](../example/README.md) combines all five. For an existing application, follow the [0.12 migration guide](./migration.md).
