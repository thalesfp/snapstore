# Snapstore’s goal

**Keep business logic out of components.** Developers should be able to test business rules in plain Node.js and render views with props alone.

Snapstore should let developers manage state, fetch data, and run actions on mount and unmount without writing hooks.

## Where behavior belongs

- **Stores** own state, business rules, and workflows. Inject dependencies so tests can replace them without mocking imports or browser globals.
- **Views** render data and call callbacks passed through props. They may use hooks for focus, layout, and DOM events. Views should work without importing Snapstore or a store instance.
- **Connections** select data and actions from one or more stores and bind lifecycle events to existing actions. Keep business decisions in the stores.

For example, when saving a todo fails, the store keeps the editor open and preserves the draft. The view displays the error. Test each behavior independently.

## How to evolve the library

Lead with class-based stores and explicit actions. Give each value one owner, expose readonly snapshots, and make store lifetimes explicit. Keep the core small and framework-independent. Offer React, HTTP, forms, and URL support as optional packages.

Before merging a feature, cover every affected layer with tests. If testing a rule requires rendering a component or testing a view requires mocking a store, fix that dependency first.

Review every public API against these principles. During alpha, change or remove conflicting APIs. For each breaking change, name the principle it protects and show a before-and-after migration example.

See [DESIGN.md](./DESIGN.md) for the target behavior and proposed APIs. The [usage guide](./docs/README.md) covers the current API.
