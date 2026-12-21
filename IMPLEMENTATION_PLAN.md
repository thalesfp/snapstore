# Snapstore review and implementation plan

Reviewed `main` at `b7f0ee0` against [GOAL.md](./GOAL.md) and [DESIGN.md](./DESIGN.md), including the working-tree [quick start](./README.md). The scope covers all four packages, their public exports, the example app, tests, documentation, and release workflow.

**Start with operation ownership.** A request can still publish after its store is destroyed. The same decision about which result may commit is currently spread across core, HTTP, forms, React, and the example stores. Fix that once in core, then use the todo editor as the first complete feature to demonstrate the design.

## Implementation status for 0.12

The findings and sequencing below describe the original review at `b7f0ee0`. The working tree now includes the following changes. See the [upgrade guide](./docs/migration.md) before adopting the alpha APIs.

| Scope | Implementation | Evidence |
| --- | --- | --- |
| P1 1–2 | Core owns pending work and guarded commits. The HTTP adapter separates transport and handler failures. | [Ownership](./tests/ownership.test.ts), [HTTP](./tests/http.test.ts), [late replies](./tests/verification.test.ts) |
| P1 3–4 | Submissions suppress duplicates. A shared profile save advances the confirmed baseline without replacing later edits. | [Plain actions](./tests/actions.test.ts), [form lifecycle](./tests/form-lifecycle.test.ts), [profile](./example/src/features/account/AccountStore.test.ts) |
| P1 5–6 | Independent row editors retain failed drafts. Removal rollback uses IDs, ordering and list generations. | [Editor replay](./example/src/features/todos/Editor.test.ts), [rollback](./example/src/features/todos/Rollback.test.ts), [browser journeys](./example/e2e/todos.spec.ts) |
| P1 7 | Reads are deeply readonly. Development freezes plain state and protects input aliases. | [Type fixtures](./type-tests/consumer.ts), [ownership tests](./tests/ownership.test.ts), [production package checks](./scripts/check-packages.mjs) |
| P2 A–B | Typed results, four scheduling strategies, per-item and combined status, conditional computations and watchers | [Scheduler replay](./tests/scheduler-replay.test.mjs), [reactivity](./tests/reactivity.test.ts), [formal verification](./verification/README.md) |
| P2 C–D | Optional [HTTP package](./packages/http), [navigation adapter](./packages/url/src/navigation.ts), plain forms and [DOM bindings](./packages/form/src/dom.ts) | [Packed consumers](./scripts/check-packages.mjs), [navigation](./tests/navigation.test.ts), [DOM tests](./tests/form.test.ts) |
| P2 E–F | [Standalone connection](./packages/react/src/connect.ts), shared and scoped stores, application composition and prop-driven views | [Lifetime tests](./tests/connection.test.ts), [example integration](./example/src/app/Connections.test.tsx), [browser suite](./example/e2e) |
| P3 | Updated package boundaries, examples, CI, release order and compatibility notes | [Migration](./docs/migration.md), [benchmarks](./BENCHMARKS.md#012-production-comparison), [CI](./.github/workflows/ci.yml) |

### Local verification

After the PR review fixes, 551 library tests and 110 example tests passed on Node 24.16.0. The [six bounded models](./verification/README.md) explored 2,440 distinct states without a violation. All 33 Playwright journeys passed in Chromium, Firefox and WebKit with retries disabled. The [CI matrix](./.github/workflows/ci.yml) checks the library on Node 20, 22, 24 and 26, and the example, package consumers and models on Node 24 and 26.

All five packed packages passed isolated ESM and CommonJS smoke tests and release dry runs. The [benchmark comparison](./BENCHMARKS.md#012-production-comparison) records the measured costs, including reduced throughput for cached computed reads. These are local results. No release was published.

## Original review and acceptance criteria

### What already works

- Keep [class-based actions](./packages/core/src/base.ts), the low-level [`createStore`](./packages/core/src/store.ts), structural sharing, path subscriptions, batched updates, and revision tracking. Core already runs without React.
- Preserve the [React integration’s](./packages/react/src/store.ts#L390-L427) snapshot caching, shallow comparison, and subscription race handling. Shared instances and per-mount factories already work separately. [Mount tests](./tests/mount.test.ts) cover cleanup order.
- Preserve [form validation](./packages/form/src/form.ts#L305-L345), schema input/output inference, [URL round trips](./tests/url.test.ts), and [optimistic patch ordering](./example/src/features/todos/Rollback.test.ts). Move these behaviors behind the appropriate interfaces.

## P1 findings and first changes

These scenarios were reproduced locally using controlled replies, direct store calls, or rendered views. The final column defines the regression test for each change.

| ID | Evidence and observed behavior | Required outcome |
| --- | --- | --- |
| 1 | [Destroy](./packages/core/src/base.ts#L185-L189) clears subscriptions but leaves [operations](./packages/core/src/operations.ts#L28-L56) alive. Start a GET, destroy, resolve. The target changes and status becomes ready. Unkeyed work always reports fresh. | Invalidate owned work synchronously. Test late success and failure, with and without a key, including batches, fallbacks and mutation callbacks. No late writes, notifications or completion callbacks. |
| 2 | [HTTP dispatch](https://github.com/thalesfp/snapstore/blob/b7f0ee0/packages/core/src/http.ts#L115-L139) catches callback exceptions with transport errors. Throw a `TypeError` in `onSuccess` with `onError` installed. The promise resolves as if the failure were handled. | Separate transport handling from callbacks and commits. The original programming error propagates once. Verify callbacks, targets, optional batch handlers and subscriber exceptions independently. |
| 3 | [Form submission](./packages/form/src/form.ts#L592-L615) invokes both handlers on a double submit. A valid submission followed by an invalid attempt can leave `submitStatus` ready while `isValid` is false. | Same-key duplicate submissions send one request. Validation failure sends none and clears stale success. Test retries, reset while pending, distinct keys and synchronous throws. |
| 4 | [Profile inputs](./example/src/features/account/ProfilePage.tsx#L27-L65) remain editable. [Save completion](./example/src/features/account/AccountStore.ts#L71-L99) replaces a newer same-page draft with the submitted version and marks it clean. | Save A, type B, confirm A. Keep B dirty, update the confirmed baseline to A, and allow retry. Preserve the [existing navigation and account-change cases](./example/src/features/account/AccountStore.test.ts#L154-L216). |
| 5 | [Todo patch rollback](./example/src/features/todos/TodoStore.ts#L135-L153) handles the failure, so [the row](./example/src/features/todos/TodoItem.tsx#L7-L37) closes on a failed save. Two rows show two spinners for one edit. Escape, reopen, then blur can skip the next save. | Failed PATCH preserves the open draft and shows a row-local error. Retry succeeds. Enter then blur saves once. Escape then reopen and blur also saves once. Test two editors independently. |
| 6 | [Delete rollback](./example/src/features/todos/TodoStore.ts#L157-L176) reinserts by an old index. Remove A, refresh with A, then reject deletion. The list contains A twice. | Reconcile by ID and list revision. Preserve newer rows, avoid duplicates and test overlapping deletes, refresh, edits and clear-completed in both completion orders. |
| 7 | [Snapshot reads](./packages/core/src/store.ts#L78-L98) expose live references. Pushing to a nested array changed the data with zero notifications and no revision change. [Form initialization](./packages/form/src/form.ts#L128-L150) shares nested values with the baseline, hiding edits from dirty tracking. | Type tests reject writes. Development checks catch direct mutation. Normal actions still notify, reset restores the baseline, and unrelated subtrees keep their identity. |

### Delivery sequence for P1

1. **Operation lifetime and exceptions (1–2).** Give [Operations](./packages/core/src/operations.ts) ownership of all pending calls, independent of visible keyed status. Distinguish reset, supersession and permanent disposal. Reject late commits even if transport cancellation fails. Forward an abort signal through the injected client where supported. Keep a living shared store’s requests alive on view unmount. Cover reentrant teardown, non-abortable clients, and repeated destruction. User callbacks that write after their own `await` need a guarded commit or an explicit freshness check.
2. **Protect drafts and rollbacks (3–6).** Put duplicate suppression in the form action before calling the handler. Separate the shared profile save from transient form feedback. Record a draft revision at submission and reconcile only the confirmed revision. Make the edit outcome explicit immediately, with an independent editor per row. Keep DOM event suppression local to the current input. Use the later common scheduler and connection work to remove temporary glue.
3. **Protect reads (7).** This can proceed alongside 1. Cover [raw stores, subscribers and state accessors](./packages/core/src/types.ts#L139-L186), class snapshots, selectors and form getters. Keep input and updater types usable. Define ownership of externally supplied objects and special values such as dates and files. Test nested writes, retained aliases, structural sharing and a production build with development checks removed.

Each step can ship in small changes. Preserve existing return shapes while fixing error propagation. Migrate callers and examples alongside any breaking change.

## P2 implementation order

A and B can start independently after their P1 prerequisites. C and D can proceed in parallel once A defines the shared operation rules. Build E on the core interfaces, then use F to prove the pieces work together.

### A. Give async work a single owner

**After P1 steps 1–2.** [Core](./packages/core/src/operations.ts#L10-L57) holds one loading token per key. It treats every keyed call as latest and returns `undefined` for stale work. [Current request types](./packages/core/src/types.ts#L281-L328) mix void promises, values and rejections. [Mutations](https://github.com/thalesfp/snapstore/blob/b7f0ee0/packages/core/src/http.ts#L125-L138) may still call stale handlers.

- Separate per-call results from observable status. Return a typed success or expected failure, or a distinct `cancelled`, `ignored` or `superseded` reason. Propagate programming errors. Only an expected failure should set a visible error. Define how existing validation, fallback and optional batch failures map to results before migrating callers.
- Schedule by store, typed key and optional item ID. Default to `latest` for keyed reads and generic async calls, `parallel` for mutations and unkeyed work, and `ignore` for submissions even if they send HTTP mutations. Support overrides including FIFO `queue`. A submission should have one tracking owner. Release queued work after success or failure and settle queued callers on disposal.
- Expose item status and group status with independent `pendingCount`, `errorCount`, `isLoading` and `hasErrors`. Specify whether counts represent calls or items when two calls share an ID, how retries clear errors, and when to release completed entries.

**Accept when** both completion orders for two items are independent, keys and stores cannot interfere, a stale failure leaves newer data and status intact, and five saves with two pending and one failed show both indicators. Check status references, per-call results, resets, cancellation and all four policies under [model replay](./verification/README.md).

#### Resolve conflicting expectations during migration

| Existing behavior | Migration and test |
| --- | --- |
| [Overlapping POSTs](./tests/http.test.ts#L684-L730) both acknowledge callbacks, but only the newest can write a target. | Retain the target-ordering test under explicit `latest`. Test independent completion under the new `parallel` default. Require an explicit ordering policy when a target must reflect invocation order. |
| [Profile tests](./example/src/features/account/AccountStore.test.ts#L206-L216) allow a second save to win. The action resets status on every call. | Separate duplicate submission from a deliberately changed draft. Check for pending work before clearing feedback. Keep the older-response test under explicit override semantics and test default `ignore` separately. |
| [HTTP clients](./tests/http.test.ts#L207-L215) can change after construction through a process-wide setter. | Replace the global with an injected provider when live replacement is needed. Test that changing one application’s provider leaves another instance untouched. |

### B. Track derived values and side effects

**After P1 step 3.** [Computed reads](./packages/core/src/computed.ts#L8-L44) compare explicit paths on one snapshot. [`derive`](./packages/core/src/base.ts#L160-L183) copies values into writable state. [TodoStore](./example/src/features/todos/TodoStore.ts#L45-L50) mirrors the auth user ID. There is no store-owned watcher.

- Track reads inside explicit `computed()` calculations across injected stores. Update dependencies as branches change and remove abandoned subscriptions. Keep plain getters ordinary. Preserve independent copies for drafts.
- Add store-owned `watch()` with selector-only tracking, change-only callbacks by default and opt-in `immediate`. Dispose subscriptions on teardown.

**Accept when** the admin example in [DESIGN.md](./DESIGN.md#reactivity) drops and reattaches both ID dependencies correctly. Test callback reads, unrelated writes, cleanup, nested calculations, errors and cycles, immediate reads during a batch, deduplicated notifications and compatibility with existing [computed](./tests/computed.test.ts) and [derive](./tests/derive.test.ts) behavior during migration.

### C. Extract HTTP and isolate browser adapters

**After A for HTTP.** [SnapStore](./packages/core/src/base.ts#L16-L40) constructs the HTTP interface even with an injected client. [Defaults](https://github.com/thalesfp/snapstore/blob/b7f0ee0/packages/core/src/http.ts#L43-L62) are process-wide. [React](./packages/react/src/store.ts#L11-L18) imports URL parsing and reads location by default. [The URL reader](./packages/url/src/params.ts#L13-L24) patches history permanently.

- Leave generic tracking in core. Move transport, headers, JSON, batches and response mapping to an optional HTTP package. Inject clients and header providers per application. Migrate re-exports in core, React and forms together.
- Keep parsing and [URL writes](./packages/url/src/sync.ts) in the URL adapter. Accept an injected navigation source, remove React’s mandatory URL dependency, and release browser listeners and any owned history patch when the last reader leaves.

**Accept when** a minimal core consumer typechecks without React or DOM declarations, React installs without URL, two app instances use independent client settings, and URL tests preserve browser history state, hash, unrelated parameters and back/forward navigation. Verify server-side rendering and cleanup with two readers.

### D. Separate form state from DOM binding

**After A.** [SnapFormStore](./packages/form/src/form.ts#L113-L145) inherits from the React store, owns element refs and cannot receive normal store options. [Parsing](./packages/form/src/form.ts#L310-L324) pulls values from the DOM. [Submission](./packages/form/src/form.ts#L592-L633) mirrors status with a second subscription.

Keep plain values, schema validation, initial values, dirty state, reset and submission in a framework-independent form module. Put registration, input conversion and DOM synchronization in an optional adapter. Derive submission status from A and keep form validation errors distinct from transport failures.

**Accept when** Node tests validate, submit, fail, retry and reset with injected dependencies and no browser globals. Preserve [Zod transforms](./type-tests/forms.ts), pathless errors, on-blur and on-change modes. Exercise radios, files, dates, nullable numbers, multiselects and ref cleanup through the DOM adapter.

### E. Connect plain stores to views

**After A, alongside B–D.** [Current connections](./packages/react/src/store.ts#L429-L532) require a React subclass and cache one store. [Scoped connections](./packages/react/src/store.ts#L543-L614) use a separate factory path. [Fetch state](./packages/react/src/store.ts#L224-L250) treats every fulfilled promise as success, which would misreport typed failures.

Provide a standalone React connection that can map data and stable action callbacks from multiple core stores. Let each source be a shared instance or a per-mount factory. Select data, expose existing actions and bind lifecycle events declaratively. Make status and error rendering agree with A.

**Accept when** two rows can share one todo store and use separate editors. Unmounting one removes only its subscriptions and destroys its editor once. Verify changes from every source, stable props, status-only updates, StrictMode, route changes, immediate unmount, and [own-prop inference](./type-tests/consumer.ts). Retain [legacy coverage](./tests/legacy-core.test.ts) until its migration ships.

### F. Migrate the example one workflow at a time

**After the relevant pieces of A–E.** Use [the composition module](./example/src/stores.ts) to create dependencies. A store for one view may live with its connection if the rules remain testable without loading React. Give shared stores their own modules.

1. **Todo editor and creation.** Wire the scoped editor and shared store through E. Move draft clearing from [TodoInput](./example/src/features/todos/TodoInput.tsx#L10-L26) into a submit action that checks its own result. Leave focus and keyboard event ordering in views.
2. **List and navigation.** Reuse store selectors for [filtering](./example/src/features/todos/TodoList.tsx#L7-L14) and [counts](./example/src/features/todos/TodoCount.tsx#L6-L9). Pass [filter actions](./example/src/features/todos/FilterBar.tsx) as props. Replace [direct location access](./example/src/features/todos/TodoStore.ts#L19-L49) with the URL adapter. Retain [detail loading](./example/src/features/todos/TodoDetail.tsx) as the scoped batch example.
3. **Auth and profile.** Replace [the auth hook and singleton logout](./example/src/app/App.tsx#L10-L40) with connected props. Inject persistence into [AuthStore](./example/src/features/auth/AuthStore.ts) and replace [global header setup](./example/src/app/createStores.ts) with a scoped provider. Consolidate duplicated login behavior. Prevent pending restores and saves from overwriting a changed account. Pass bindings and actions to [login](./example/src/features/auth/LoginForm.tsx) and [profile](./example/src/features/account/ProfilePage.tsx) without empty catches.

**Accept when** each view renders from plain props, uses callback spies instead of store mocks, and has a real-store connection test. Run browser journeys for save failure and retry, independent editors, profile changes during a save, delayed restoration, navigation and history.

## Test and release requirements

**Start with P1 and apply to every change.** Both [library](./vitest.config.ts) and [example](./example/vitest.config.ts) suites default to jsdom. Move pure store and operation tests to Node. Replace global client setters with injected fakes and [mocked stores in view tests](./example/src/features/todos/TodoItem.test.tsx#L6-L17) with plain props. Keep DOM fixtures for adapters and real stores for connections. Extend [Playwright](./example/e2e) with the failure and recovery cases above.

| Verification milestone | Evidence required |
| --- | --- |
| In this review | [Three finite models](./verification/README.md) run in [CI](./.github/workflows/ci.yml). [24 Node traces](./tests/verification.test.ts) compare actual keyed GET state with the model through both response orders, success, failure and reset. |
| P1 | Extend replay to destruction, late rejection, duplicate submit, failed save and newer edits. For each counterexample, add a regression through the affected public interface. |
| P2 A | Compare scheduler traces against real operations. Extend the model to cancellation of queued work and aggregate status once counting and retry semantics are settled. |
| P2 B and E | Model conditional dependency switching and two consumers unmounting in either order. Check that abandoned dependencies stop notifying and that one consumer cannot destroy another’s store. Replay through store and connection tests. |

**P3 — finish the alpha migration.** Include a before-and-after example and the principle protected in every breaking change. Update the [quick start](./README.md), which currently closes over a store, the [published guides](./docs/SUMMARY.md), package READMEs and type fixtures as features land. Make breaking return types, package moves and concurrency defaults explicit. Review old exports and remove obsolete paths after their callers migrate.

For each package split, update workspace dependencies, build order, declarations, test aliases, [example resolution](./example/vite.config.ts), [release order](./Makefile) and CI together. Test packed ESM and CommonJS consumers with only their declared dependencies. Run the Node matrix, type tests, formal checks, example build and lint, browser suite and release dry runs before publishing. Compare subscription, computed and update costs with [existing benchmarks](./BENCHMARKS.md).

## Review baseline

Local clean installs passed the build, type checks and 489 library tests on Node 20.19.5, 22.21.1 and 24.16.0. This includes the 465 existing tests and 24 new traces. Node 24 also passed the example build, lint, 78 example tests and 29 Chromium tests. The three models explored 564 distinct states in total. Model success is limited to the stated bounds. These were the results before the implementation above.
