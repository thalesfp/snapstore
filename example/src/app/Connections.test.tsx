import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { setHttpClient } from "@snapstore/react";
import { authStore, accountStore, todoStore } from "../stores";
import { ProfilePage } from "../features/account/ProfilePage";
import { LoginForm } from "../features/auth/LoginForm";
import { TodoApp } from "../features/todos/TodoApp";
import { TodoInput } from "../features/todos/TodoInput";

const user = { name: "Ada", email: "ada@example.org", id: "1", theme: "system" as const, notifications: true };

afterEach(() => {
  cleanup();
  authStore.logout();
  todoStore.resetStatus();
  history.replaceState(null, "", "/");
});

it("keeps an initial filter through user restoration and stops syncing after unmount", async () => {
  const request = vi.fn().mockResolvedValue([]);
  setHttpClient({ request });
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
  const request = vi.fn().mockRejectedValue(Error("offline"));
  setHttpClient({ request });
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
  setHttpClient({ request: vi.fn().mockRejectedValue(Error("login failed")) });
  const page = render(<LoginForm />);
  fireEvent.submit(page.getByPlaceholderText("Email").closest("form")!);
  expect(await page.findByText("login failed")).toBeTruthy();
});

it("reports rejected additions while keeping the draft", async () => {
  setHttpClient({ request: vi.fn().mockRejectedValue(Error("add failed")) });
  const page = render(<TodoInput />);
  const input = page.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Draft" } });
  fireEvent.submit(input.closest("form")!);
  expect(await page.findByText("add failed")).toBeTruthy();
  expect(input.value).toBe("Draft");
});
