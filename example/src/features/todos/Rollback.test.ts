import { it, expect, vi } from "vitest";
import { setHttpClient, type HttpClient } from "@snapstore/react";
import { TodoStore } from "./TodoStore";

function createStore(request: HttpClient["request"]) {
  setHttpClient({ request });
  const store = new TodoStore({ getSnapshot: () => ({ user: null }), subscribe: () => () => {} });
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
