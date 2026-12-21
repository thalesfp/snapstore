# Checking Snapstore’s state transitions

Run these commands from the repository root with Node 24 or 26.

```sh
npm ci
npm run verify
npm test -- verification scheduler-replay reactivity connection
npm run build
npm run example:test -- Editor
```

The root uses the pinned development package `tla@0.0.24` from [TLA-ts](https://github.com/aidenybai/tla-ts). The CLI compiles three TypeScript models to TLA+ and checks the scheduler specification with its adjacent configuration. CI runs all four checks on Node 24 and 26. Runtime replay runs with the library tests on Node 20, 22, 24, and 26.

## What is checked

| Model | Bounds | Safety properties | Distinct states in the reference run |
| --- | --- | --- | ---: |
| [Latest request](./latest.tla.ts) | One store and key, up to two GETs, either completion order, success or failure, reset and destruction | Only the current request can publish. Reset invalidates older calls. No publication after destruction. A loading state has an owner and a ready state shows the latest result. | 95 |
| [Editor](./editor.tla.ts) | One open editor, three draft revisions, repeated submits, failures and retries | One submission at a time. Failure preserves the draft. Saving an older revision cannot discard newer edits. Saving the current revision closes the editor. | 25 |
| [Scheduler](./Scheduler.tla) and [configuration](./Scheduler.cfg) | One store and key, one policy per run, calls for A, B, A, A in that order, success or failure in any enabled order and disposal | B remains independent. Only parallel calls can overlap for one item. Queued work runs in order. Parallel calls start immediately. The latest policy replaces older active calls. Pending and failed counts agree with call states after retries and disposal. | 938 |
| [Reactivity](./reactivity.tla.ts) | Two consumers, three Boolean inputs, either unmount order | Both mounted consumers reflect the current branch. Admin mode drops both ID dependencies. Unmount destroys only the corresponding editor. | 72 |

The counts help spot accidental reductions in coverage. Review any change to the set of reachable states. A successful check must finish with no violations and zero states left on the queue.

## Relationship to the implementation

The four models explore 1,130 distinct states. These are bounded safety checks. They do not prove progress, arbitrary user callbacks, browser behavior, or every possible sequence in the implementation. Runtime replay connects each specification to concrete behavior.

- [Latest requests](../tests/verification.test.ts) compare the actual target, status and error after each step. Two completion orders, four outcome pairs and five interruption timings give 40 traces. Interruptions include reset and destruction before either reply or between replies.
- [Scheduler replay](../tests/scheduler-replay.test.mjs) calls TLA-ts directly, records its graph and drives a real core store along a path to each transition. Every non-stuttering edge checks the group and item counts, call start or delay, and terminal outcomes. The check uses the in-memory graph because the CLI requires a newer Node runtime. The Node 20 test temporarily supplies the missing `Map.groupBy` during model checking.
- [Editor replay](../example/src/features/todos/Editor.test.ts) compares a real editor and todo store against the same TypeScript transitions for duplicate submissions, newer edits during a request, failure and retry. The [profile tests](../example/src/features/account/AccountStore.test.ts) separately cover baseline reconciliation and navigation.
- [Connection replay](../tests/connection.test.ts) changes admin access and both IDs, then unmounts two consumers in each order. [Watcher tests](../tests/reactivity.test.ts) check branch switching, callback isolation, synchronous batch reads, cycles and disposal.

## Investigating a failure

Read the named invariant and the sequence of actions in the CLI trace. Reproduce the shortest failing sequence against the affected module using deferred replies. Fix the violated rule or document an intentional change in [DESIGN.md](../DESIGN.md), then rerun both checks.

These counterexamples came from temporary copies with a single guard removed or changed.

| Changed guard | Failing trace | Invariant |
| --- | --- | --- |
| Publish a stale reply | Start twice, then fail the first request | `onlyCurrentReplyPublishes` |
| Retain ownership on destroy | Start, destroy, then fail the request | `noPublicationAfterDestroy` |
| Close on every success | Submit, edit, then confirm the original revision | `unsavedRevisionSurvives` |
| Resume the newest queued call first | Submit A, B, A, A, then complete the first A | `QueueOrder` |

When updating the verifier, keep its TypeScript dependency nested with `npm install --save-dev --save-exact --install-strategy=nested tla@<version>` (replace `<version>` with the release). Check that `node_modules/.bin/tsc -v` still matches the project’s TypeScript version after a clean install.
