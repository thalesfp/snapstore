import { expect, it, vi } from "vitest";
import { createDemo } from "./client";

it("persists changes synchronously and keeps a reset through late responses", async () => {
  vi.useFakeTimers();
  const demo = createDemo();
  try {
    const edit = demo.client.request("/api/todos/2", { method: "PATCH", body: { completed: true } });
    const add = demo.client.request("/api/todos", { method: "POST", body: { text: "Keep me" } });
    const profile = demo.client.request("/api/account/profile", {
      method: "PATCH", body: { name: "Sam", email: "sam@example.com", theme: "dark", notifications: false },
    });
    // Recreate the client in the same turn, before even a microtask can run.
    const reload = createDemo().client;
    demo.reset();
    const todos = reload.request("/api/todos");
    const user = reload.request("/api/auth/me");
    await vi.runAllTimersAsync();
    await Promise.all([edit, add, profile]);
    expect(await todos).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "2", completed: true }),
      expect.objectContaining({ text: "Keep me" }),
    ]));
    expect(await user).toMatchObject({ name: "Sam", theme: "dark" });

    const fresh = createDemo().client.request("/api/todos/2");
    await vi.runAllTimersAsync();
    expect(await fresh).toMatchObject({ id: "2", completed: false });
  } finally {
    demo.reset();
    vi.useRealTimers();
  }
});
