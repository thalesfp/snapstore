// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createStores } from "./createStores";

const user = { id: "a", name: "Ada", email: "a@example.org", notifications: false, theme: "dark" as const };
const row = { id: "1", text: "one", completed: false as const };

it.each([false, true])("retires old additions when changing accounts (logout %s)", async logout => {
  let finish!: (value: unknown) => void;
  const request = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([]);
  const { authStore, todoStore } = createStores({ request });
  authStore.acceptSession({ user, token: "first" });
  todoStore.setTodos([row]);
  const add = todoStore.addTodo("old");
  if (logout) authStore.logout();
  authStore.acceptSession({ user: { ...user, id: "b" }, token: "second" });
  expect(todoStore.filteredTodos).toEqual([]);
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  await todoStore.fetchTodos();
  finish(row);
  expect(await add).toEqual({ ok: false, reason: "cancelled" });
  expect(todoStore.filteredTodos).toEqual([]);
});

it("preserves todo work across profile updates and session restoration", async () => {
  const { authStore, todoStore } = createStores({ request: vi.fn().mockResolvedValue(row) });
  authStore.setToken("restoring");
  await Promise.resolve();
  const add = todoStore.addTodo("one");
  authStore.acceptSession({ user, token: "first" });
  authStore.acceptSession({ user: { ...user, name: "Grace" }, token: "renewed" });
  expect(await add).toMatchObject({ ok: true });
  expect(todoStore.filteredTodos).toEqual([row]);
});
