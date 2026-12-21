// @vitest-environment node
import { it, expect, vi } from "vitest";
import { type HttpClient } from "@snapstore/http";
import { TodoStore } from "./TodoStore";

function createStore(request: HttpClient["request"]) {
  const store = new TodoStore({ httpClient: { request } });
  store.setTodos([{ id: "1", text: "initial", completed: false }]);
  return store;
}

it("restores the original order after a failed clear", async () => {
  const store = createStore(vi.fn().mockRejectedValue(Error("offline")));
  const completedAt = new Date().toISOString();
  store.setTodos([
    { id: "1", text: "a", completed: true, completedAt },
    { id: "2", text: "b", completed: false },
    { id: "3", text: "c", completed: true, completedAt },
    { id: "4", text: "d", completed: false },
  ]);
  await store.clearCompleted();
  expect(store.filteredTodos.map(t => t.id)).toEqual(["1", "2", "3", "4"]);
});

it("an older failed edit cannot erase a later saved edit", async () => {
  let reject!: (e: Error) => void;
  const request = vi.fn().mockImplementationOnce(() => new Promise((_, r) => { reject = r; }))
    .mockResolvedValueOnce({});
  const store = createStore(request);
  const old = store.editTodo("1", "first");
  await store.editTodo("1", "second");
  reject(Error("first edit failed"));
  await old;
  expect(store.filteredTodos[0].text).toBe("second");
});

it("recovers the confirmed value when both overlapping edits fail", async () => {
  const store = createStore(vi.fn().mockRejectedValue(Error("offline")));
  await Promise.all([store.editTodo("1", "first"), store.editTodo("1", "second")]);
  expect(store.filteredTodos[0].text).toBe("initial");
});

it.each([true, false])("a refresh replaces outstanding removals, row present %s", async present => {
  const store = createStore(vi.fn().mockRejectedValue(Error("offline")));
  const removal = store.removeTodo("1");
  const fresh = present ? [{ id: "1", text: "fresh", completed: false as const }] : [];
  store.setTodos(fresh);
  await removal;
  expect(store.filteredTodos).toEqual(fresh);
});

for (const first of [0, 1]) {
  it.each(["remove", "clear", "edit"])("reconciles overlapping %s and delete failures, first " + first, async kind => {
    const reject: ((e: Error) => void)[] = [];
    const store = createStore(() => new Promise((_, fail) => reject.push(fail)));
    const initial = [
      { id: "a", text: "a", completed: false as const },
      { id: "b", text: "b", completed: true as const, completedAt: "now" },
      { id: "c", text: "c", completed: false as const },
    ];
    store.setTodos(initial);
    const pending = [
      kind === "clear" ? store.clearCompleted() : kind === "remove" ? store.removeTodo("b") : store.editTodo("a", "new"),
      store.removeTodo("a"),
    ];
    for (const i of [first, 1 - first]) {
      reject[i](Error("offline"));
      await pending[i];
    }
    expect(store.filteredTodos).toEqual(initial);
  });
}

it.each(["edit", "toggle"] as const)("drops a cancelled %s before another rollback", async key => {
  const request = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce(Error("offline"));
  const store = createStore(request);
  const change = (text: string) => key === "edit" ? store.editTodo("1", text) : store.toggleTodo("1");
  const first = change("cancelled");
  store.resetStatus(key, "1");
  expect(await first).toEqual({ ok: false, reason: "cancelled" });
  await change("next");
  expect(store.filteredTodos).toEqual([{ id: "1", text: "initial", completed: false }]);
});

it.each(["remove", "clearCompleted"] as const)("restores cancelled %s in order", async key => {
  const store = createStore(() => new Promise(() => {}));
  const rows = [
    { id: "a", text: "one", completed: true as const, completedAt: "now" },
    { id: "b", text: "two", completed: false as const },
  ];
  store.setTodos(rows);
  const call = key === "remove" ? store.removeTodo("a") : store.clearCompleted();
  store.resetStatus(key);
  expect(await call).toEqual({ ok: false, reason: "cancelled" });
  expect(store.filteredTodos).toEqual(rows);
});

it("does not duplicate or overwrite a refreshed row when its POST returns late", async () => {
  const store = createStore(vi.fn().mockResolvedValue({ id: "2", text: "old", completed: false }));
  const pending = store.addTodo("old");
  const rows = [{ id: "2", text: "new", completed: false as const }];
  store.setTodos(rows);
  await pending;
  expect(store.filteredTodos).toEqual(rows);
});
