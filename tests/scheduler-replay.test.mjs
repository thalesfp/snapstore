// @vitest-environment node
import { it } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SnapStore } from "@snapstore/core";

// TLA-ts uses Map.groupBy, introduced in Node 22. Keep this polyfill local
// to the model check so the same replay runs on the Node 20 test worker.
async function schedulerGraph() {
  const native = Map.groupBy;
  Map.groupBy ??= (items, keyOf) => {
    const groups = new Map();
    let index = 0;
    for (const item of items) {
      const key = keyOf(item, index++);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups;
  };
  try {
    const { check } = await import("tla");
    const nodes = new Map();
    const edges = [];
    const record = (state, initial) => {
      if (nodes.has(state.fingerprint)) return;
      const { pending, errors, policy, phase } = state.getRecord();
      nodes.set(state.fingerprint, { pending, errors, policy, phase: [...phase.range], initial });
    };
    const result = await check({
      source: readFileSync("verification/Scheduler.tla", "utf8"),
      config: readFileSync("verification/Scheduler.cfg", "utf8"),
      stateGraph: {
        addInitialState(state) { record(state, true); },
        addStep(state, next, action) {
          record(next, false);
          if (action.name !== "Done") edges.push({
            from: state.fingerprint, to: next.fingerprint, action: action.signature,
          });
        },
      },
    });
    assert.equal(result.status, "success");
    assert.equal(result.queuedStates, 0);
    assert.equal(result.distinctStates, nodes.size);
    return { nodes, edges };
  } finally {
    if (!native) delete Map.groupBy;
  }
}

class Scheduler extends SnapStore {
  replies = [];
  calls = [];
  items = ["A", "B", "A", "A"];

  async step(action, policy) {
    if (action === "Start") {
      const i = this.calls.length;
      this.calls.push(this.api.run({ key: "save", itemId: this.items[i], strategy: policy }, async ctx => {
        const ok = await new Promise(resolve => { this.replies[i] = resolve; });
        if (!ok) ctx.fail("failed");
        return i;
      }));
    } else if (action.startsWith("Reset(")) {
      const [, item] = action.match(/^Reset\("([AB])"\)$/);
      const other = item === "A" ? "B" : "A";
      const before = this.getStatus("save", other);
      this.resetStatus("save", item);
      assert.equal(this.getStatus("save", item).status.isIdle, true);
      assert.equal(this.getStatus("save", other), before);
    } else if (action === "Dispose") {
      this.destroy();
    } else {
      const [, index, result] = action.match(/^Finish\((\d+),"(success|error)"\)$/);
      const i = Number(index) - 1;
      this.replies[i](result === "success");
      const outcome = await this.calls[i];
      if (result === "success") assert.deepEqual(outcome, { ok: true, data: i });
      else assert.equal(outcome.error.message, "failed");
    }
  }

  async compare(state) {
    const status = this.getStatus("save");
    assert.equal(status.pendingCount, state.pending);
    assert.equal(status.errorCount, state.errors);
    for (const item of ["A", "B"]) {
      const phases = state.phase.filter((_, i) => this.items[i] === item);
      const row = this.getStatus("save", item);
      assert.equal(row.pendingCount, phases.filter(p => p === "running" || p === "waiting").length);
      assert.equal(row.errorCount, phases.filter(p => p === "error").length);
    }
    for (const [i, phase] of state.phase.entries()) {
      if (phase === "running") assert.ok(this.replies[i]);
      if (phase === "waiting" || phase === "ignored") assert.equal(this.replies[i], undefined);
      if (["cancelled", "ignored", "superseded"].includes(phase)) {
        assert.deepEqual(await this.calls[i], { ok: false, reason: phase });
      }
    }
  }
}

it("replays every reachable scheduler transition against core", async () => {
  const { nodes, edges } = await schedulerGraph();
  const paths = new Map();
  for (const [id, node] of nodes) if (node.initial) paths.set(id, []);
  assert.equal(paths.size, 4);
  // Each reset retires at least one active or completed call. Only Done stutters.
  for (const edge of edges) {
    const path = [...paths.get(edge.from), edge.action];
    if (!paths.has(edge.to)) paths.set(edge.to, path);
    const target = nodes.get(edge.to);
    const store = new Scheduler({});
    try {
      for (const action of path) await store.step(action, target.policy);
      await store.compare(target);
    } catch (e) {
      throw new Error([target.policy, ...path].join(" → "), { cause: e });
    } finally {
      store.destroy();
    }
  }
  assert.equal(paths.size, nodes.size);
  assert.equal(nodes.size, 2223);
  assert.ok(edges.some(edge => edge.action === 'Reset("A")'));
  assert.ok(edges.some(edge => edge.action === 'Reset("B")'));
}, 20000);
