import { expect, it, vi } from "vitest";
import { createDemo } from "./client";

it("persists a toggle before responding and keeps a reset through late responses", async () => {
  vi.useFakeTimers();
  const demo = createDemo();
  try {
    const edit = demo.client.request("/api/todos/2", { method: "PATCH", body: { completed: true } });
    // Allow the request body to be read without finishing the 300 ms delay.
    await vi.advanceTimersByTimeAsync(1);
    const reload = createDemo().client.request("/api/todos/2");
    demo.reset();
    await vi.runAllTimersAsync();
    await edit;
    expect(await reload).toMatchObject({ id: "2", completed: true });

    const fresh = createDemo().client.request("/api/todos/2");
    await vi.runAllTimersAsync();
    expect(await fresh).toMatchObject({ id: "2", completed: false });
  } finally {
    demo.reset();
    vi.useRealTimers();
  }
});
