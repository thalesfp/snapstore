// @vitest-environment node
import { expect, it, vi } from "vitest";
import { HttpStore as SnapStore } from "@snapstore/http";

class Search extends SnapStore<{ visible: number }, "search"> {
  load() {
    return this.api.get({ key: "search", url: "/search", target: "visible" });
  }
}

const outcomes = [[false, false], [false, true], [true, false], [true, true]];
const orders = [[1, 2], [2, 1]] as const;
const interruptions = [
  { step: null, destroy: false },
  { step: 0, destroy: false }, { step: 1, destroy: false },
  { step: 0, destroy: true }, { step: 1, destroy: true },
];
const traces = orders.flatMap(order => outcomes.flatMap(success =>
  interruptions.map(interruption => ({ order, success, ...interruption })),
));

it.each(traces)("latest GET: order $order, success $success, interrupt before index $step, destroy $destroy",
  async ({ order, success, step, destroy }) => {
    // Each trace needs a fresh instance of the model's module state.
    vi.resetModules();
    const model = await import("../verification/latest.tla");
    const replies: Array<(ok: boolean) => void> = [];
    const store = new Search({ visible: 0 }, {
      httpClient: {
        request<R>() {
          const id = replies.length + 1;
          return new Promise<R>((resolve, reject) => {
            replies.push(ok => ok ? resolve(id as R) : reject(new Error("failed")));
          });
        },
      },
    });

    function compare() {
      const state = store.getStatus("search");
      expect(state.status.value).toBe(model.status);
      expect(state.error).toBe(model.status === "error" ? "failed" : null);
      expect(store.getSnapshot().visible).toBe(model.visible);
    }

    const calls = success.map(() => {
      model.start();
      const call = store.load();
      compare();
      return call;
    });
    for (const [index, id] of order.entries()) {
      if (index === step) {
        if (destroy) {
          model.destroy();
          store.destroy();
        } else {
          model.reset();
          store.resetStatus("search");
        }
        compare();
      }
      const ok = success[id - 1];
      const current = id === 2 && model.status === "loading";
      model.finish(id, ok);
      replies[id - 1](ok);
      const call = calls[id - 1];
      if (current && !ok) await expect(call).rejects.toThrow("failed");
      else await call;
      compare();
    }
    store.destroy();
  },
);
