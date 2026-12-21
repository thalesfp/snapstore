import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../stores", async () => {
  const { createStores } = await import("./createStores");
  return { ...createStores({ request }), demo: undefined };
});
import { authStore, accountStore, todoStore } from "../stores";
import { ProfilePage } from "../features/account/ProfilePage";
import { LoginForm } from "../features/auth/LoginForm";
import { TodoApp } from "../features/todos/TodoApp";
import { TodoDetail } from "../features/todos/TodoDetail";
import { TodoInput } from "../features/todos/TodoInput";

const user = { name: "Ada", email: "ada@example.org", id: "1", theme: "system" as const, notifications: true };

afterEach(() => {
  cleanup();
  request.mockReset();
  authStore.logout();
  todoStore.resetStatus();
  history.replaceState(null, "", "/");
});

it("keeps an initial filter through user restoration and stops syncing after unmount", async () => {
  request.mockResolvedValue([]);
  history.replaceState({ idx: 0 }, "", "/todos?filter=active");
  authStore.setUser(user);
  await act(async () => {});
  expect(location.search).toBe("?filter=active");
  const page = render(<MemoryRouter><TodoApp /></MemoryRouter>);
  await act(async () => {});
  expect(todoStore.filter).toBe("active");
  await act(async () => { history.pushState(null, "", "/todos?filter=completed"); });
  expect(todoStore.filter).toBe("completed");
  expect(request).toHaveBeenCalledOnce();
  page.unmount();
  history.replaceState(null, "", "/profile");
  todoStore.setFilter("active");
  await act(async () => {});
  expect(location.search).toBe("");
});

it("shows validation errors and rejected saves without false success", async () => {
  authStore.setUser(user);
  request.mockRejectedValue(Error("offline"));
  const page = render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  await act(async () => {});
  const input = page.getByTestId("profile-name");
  await act(async () => {
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(request).not.toHaveBeenCalled();
  expect(accountStore.errors.name).toBeDefined();
  expect(page.queryByText("Profile updated!")).toBeNull();
  await act(async () => {
    fireEvent.change(input, { target: { value: "New name" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(page.getByRole("alert").textContent).toBe("offline");
  expect(page.queryByText("Profile updated!")).toBeNull();
});

it("retains a dirty profile when user restoration finishes", async () => {
  const page = render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  await act(async () => {});
  const input = page.getByTestId("profile-name") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Draft" } });
  await act(async () => { authStore.setUser(user); });
  expect(input.value).toBe("Draft");
});

it("reports login failures without an unhandled rejection", async () => {
  request.mockRejectedValue(Error("login failed"));
  const page = render(<LoginForm />);
  fireEvent.submit(page.getByPlaceholderText("Email").closest("form")!);
  expect(await page.findByText("login failed")).toBeTruthy();
});

it("reports rejected additions while keeping the draft", async () => {
  request.mockRejectedValue(Error("add failed"));
  const page = render(<TodoInput />);
  const input = page.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Draft" } });
  fireEvent.submit(input.closest("form")!);
  expect(await page.findByText("add failed")).toBeTruthy();
  expect(input.value).toBe("Draft");
});

it("isolates a failing edit from another row through a successful retry", async () => {
  const todos = [
    { id: "1", completed: false, text: "First" },
    { id: "2", completed: false, text: "Second" },
  ];
  let reject!: (error: Error) => void;
  request.mockResolvedValueOnce(todos)
    .mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }))
    .mockResolvedValueOnce({});
  const page = render(<MemoryRouter><TodoApp /></MemoryRouter>);
  fireEvent.doubleClick(await page.findByText("First"));
  const first = page.getByDisplayValue("First");
  fireEvent.change(first, { target: { value: "Draft 1" } });
  fireEvent.keyDown(first, { key: "Enter" });
  fireEvent.blur(first);
  fireEvent.doubleClick(page.getByText("Second"));
  const second = page.getByDisplayValue("Second") as HTMLTextAreaElement;
  fireEvent.change(second, { target: { value: "Draft 2" } });
  expect(page.container.querySelectorAll(".save-spinner")).toHaveLength(1);
  expect(second.disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => reject(Error("offline")));
  expect(page.getByRole("alert").textContent).toBe("offline");
  expect(page.getByDisplayValue("Draft 1")).toBe(first);
  expect(second.value).toBe("Draft 2");
  await act(async () => { fireEvent.keyDown(first, { key: "Enter" }); });
  expect(page.getByText("Draft 1")).toBeTruthy();
  expect(page.queryByRole("alert")).toBeNull();
  expect(second.value).toBe("Draft 2");
});

it("loads a scoped detail and activity together and cancels both on navigation", async () => {
  request.mockImplementation((url: string) => {
    if (url.startsWith("/api/todos/2")) return new Promise(() => {});
    return Promise.resolve(url.endsWith("/activity")
      ? [{ id: "event", action: "Created", timestamp: "2024-01-01" }]
      : { id: "1", text: "First task", completed: false });
  });
  const detail = (id: string) => <MemoryRouter><TodoDetail id={id} /></MemoryRouter>;
  const page = render(detail("1"));
  expect(await page.findByText("First task")).toBeTruthy();
  expect(page.getByText(/Created/)).toBeTruthy();
  await act(async () => page.rerender(detail("2")));
  expect(page.queryByText("First task")).toBeNull();
  expect(request).toHaveBeenCalledTimes(4);
  page.unmount();
  for (const [, init] of request.mock.calls.slice(2)) expect(init.signal.aborted).toBe(true);
});
