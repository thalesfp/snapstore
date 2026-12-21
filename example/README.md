# Snapstore Example

This example app demonstrates how Snapstore fits together in a small React application with auth, todos, forms, scoped detail views, and URL-backed filters.

## What It Shows

- Shared app-level stores for auth, account data, and todos
- `SnapFormStore` for login and todo input workflows
- Standalone `connect` with shared todos, per-row editor factories and scoped detail state
- URL filter state via `createUrlParams()` and `syncToUrl()`
- A local mock API for login, profile updates, and todo CRUD
- Unit tests for stores and components plus Playwright end-to-end coverage

## Run It

Start in the repository root.

```bash
npm ci
npm run build
npm run example:install
npm run example:dev
```

The root install links the local packages. The example uses their package exports, so run `npm run build` from the root after editing the library.

## Test It

Install the browser versions for this example with `npx playwright install` from the `example/` directory before running the browser suite.

From the repository root:

```bash
npm run example:test
npm run example:test:e2e
```

From the `example/` directory directly:

```bash
npm test
npm run test:e2e
```

## Project Structure

- `src/app/App.tsx`: App shell and route composition
- `src/stores.ts`: Application store instances and browser persistence
- `src/features/auth/`: Auth store, login form store, and login UI
- `src/features/todos/`: Todo list, route-scoped filter synchronization, input, detail page, and scoped detail store
- `src/features/account/`: Profile form/store flow
- `src/app/createStores.ts` creates isolated clients, live authorization headers and filter synchronization
- `server/index.ts`: Local Hono mock API used during development and e2e tests
- `e2e/`: Playwright coverage for auth, todos, detail views, and account flows

## Demo Credentials

- Email: `demo@example.com`
- Password: `Demo@2024!`
