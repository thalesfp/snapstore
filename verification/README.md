# Checking Snapstore’s state transitions

Run these commands from the repository root with Node 24 or 26.

```sh
npm ci
npm run verify
npm test -- verification scheduler-replay reactivity connection actions
npm run build
npm run example:test -- Editor
```

The root uses the pinned development package `tla@0.0.24` from [TLA-ts](https://github.com/aidenybai/tla-ts). The CLI compiles five TypeScript models to TLA+ and checks the scheduler specification with its adjacent configuration. CI runs all six checks on Node 24 and 26. Runtime replay runs with the library tests on Node 20, 22, 24, and 26.

## What is checked

| Model | Bounds | Safety properties | Distinct states in the reference run |
| --- | --- | --- | ---: |
| [Latest request](./latest.tla.ts) | One store and key, up to two GETs, either completion order, success or failure, reset and destruction | Only the current request can publish. Reset invalidates older calls. No publication after destruction. A loading state has an owner and a ready state shows the latest result. | 95 |
| [Editor](./editor.tla.ts) | One open editor, three draft revisions, repeated submits, failures and retries | One submission at a time. Failure preserves the draft. Saving an older revision cannot discard newer edits. Saving the current revision closes the editor. | 25 |
| [Scheduler](./Scheduler.tla) and [configuration](./Scheduler.cfg) | One store and key, one policy per run, calls for A, B, A, A in that order, success or failure in any enabled order, per-item resets and disposal | B remains independent. Only parallel calls can overlap for one item. Queued work runs in order. Parallel calls start immediately. The latest policy replaces older active calls. Pending and failed counts agree with call states after retries, resets and disposal. | 2,223 |
| [Reactivity](./reactivity.tla.ts) | Two consumers, three Boolean inputs, either unmount order | Both mounted consumers reflect the current branch. Admin mode drops both ID dependencies. Unmount destroys only the corresponding editor. | 72 |
| [Submission](./submission.tla.ts) | Two attempts, either valid or invalid, success or failure and reset | Only the current valid submission may publish its outcome. A rejected replacement keeps its validation feedback even if the earlier request completes. | 12 |
| [Connected row](./row.tla.ts) | One parent and child, either notification order, child removed or retained | A selector error waits for reconciliation. Only a retained child reaches the error boundary. Cleanup precedes scoped disposal. | 13 |

The counts help spot accidental reductions in coverage. Review any change to the set of reachable states. A successful check must finish with no violations and zero states left on the queue.

## Relationship to the implementation

The six models explore 2,440 distinct states. These are bounded safety checks. They do not prove progress, arbitrary user callbacks, browser behavior, or every possible sequence in the implementation. Runtime replay connects each specification to concrete behavior.

- [Latest requests](../tests/verification.test.ts) compare the actual target, status and error after each step. Two completion orders, four outcome pairs and five interruption timings give 40 traces. Interruptions include reset and destruction before either reply or between replies.
- [Scheduler replay](../tests/scheduler-replay.test.mjs) calls TLA-ts directly, records its graph and drives a real core store along a path to each transition. Every non-stuttering edge checks the group and item counts, call start or delay, and terminal outcomes. The check uses the in-memory graph because the CLI requires a newer Node runtime. The Node 20 test temporarily supplies the missing `Map.groupBy` during model checking.
- [Editor replay](../example/src/features/todos/Editor.test.ts) compares a real editor and todo store against the same TypeScript transitions for duplicate submissions, newer edits during a request, failure and retry. The [profile tests](../example/src/features/account/AccountStore.test.ts) separately cover baseline reconciliation and navigation.
- [Submission replay](../tests/actions.test.ts) follows an invalid replacement with either outcome of an older request. It compares the form feedback with the model while separately checking the outstanding work.
- [Row replay](../tests/connection.test.ts) removes a connected row with and without batching and checks the error boundary for a child that stays mounted. A separate same-turn unmount test records the cleanup and disposal order.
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
| Publish a reply after losing feedback ownership | Submit, submit invalid data, then fail the original save | `invalidHidesPreviousOutcome` |
| Deliver the error of a removed child | Remove the row, notify the parent and row, then reconcile | `removedChildDoesNotThrow` |

When updating the verifier, keep its TypeScript dependency nested with `npm install --save-dev --save-exact --install-strategy=nested tla@<version>` (replace `<version>` with the release). Check that `node_modules/.bin/tsc -v` still matches the project’s TypeScript version after a clean install.
