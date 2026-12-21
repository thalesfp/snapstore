# Snapstore Example

This example app demonstrates how Snapstore fits together in a small React application with auth, todos, forms, scoped detail views, and URL-backed filters.

In the [live demo](https://thalesfp.github.io/snapstore/), choose **Open demo** to start without an account. Your tasks and profile stay in this tab through reloads. **Reset demo** restores the sample data.

Tap or click a task title to edit it, or focus it with Tab and press Enter. Press Enter to save or Escape to cancel. In **Profile**, save a theme to switch between Light, Dark, and System.

If the browser blocks storage or runs out of space, a warning appears. Keep the tab open while you work. If **Retry save** is available, free some space and retry before reloading.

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

## GitHub Pages

The public demo runs the same todo handlers in the browser. It uses session storage and hash routes so task links work after a refresh. The local app still uses the Node server and its login form.

After the root build and example install, run these commands in `example/` and open [the local preview](http://localhost:4173/snapstore/).

```bash
npm run build:demo
npm run preview -- --base=/snapstore/
```

To test the build, stop the preview and run `npm run test:demo` with the Playwright browsers installed. CI tests the static build on pull requests. On `main`, GitHub Pages publishes the tested contents of `example/dist`. CI then compares each public file with the uploaded artifact and opens the demo in Chromium.

## Project Structure

- `src/app/App.tsx`: App shell and route composition
- `src/stores.ts`: Application store instances and browser persistence
- `src/features/auth/`: Auth store, login form store, and login UI
- `src/features/todos/`: Todo list, route-scoped filter synchronization, input, detail page, and scoped detail store
- `src/features/account/`: Profile form/store flow
- `src/app/createStores.ts` creates isolated clients, live authorization headers and filter synchronization
- `server/index.ts`: Local Hono mock API used during development and e2e tests
- `shared/todos.ts`: Todo routes shared by both versions
- `src/demo/`: Browser-only transport, reset control and demo welcome screen
- `e2e/`: Playwright coverage for auth, todos, detail views, and account flows

## Demo Credentials

- Email: `demo@example.com`
- Password: `Demo@2024!`
