import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { asyncStatus } from "@snapstore/react";

import { TodoInputInner } from "./TodoInput";
import { TodoInputStore } from "./TodoInputStore";
import { TodoStore } from "./TodoStore";

const onSubmit = vi.fn();
const props = { onSubmit, input: { name: "text" } };

function renderForm(success: boolean) {
  const request = vi.fn();
  if (success) request.mockResolvedValue({ id: "1", text: "Buy milk", completed: false });
  else request.mockRejectedValue(Error("Failed"));
  const todos = new TodoStore({ httpClient: { request } });
  const form = new TodoInputStore(todos);
  render(<TodoInputInner addState={idle} input={form.register("text")} onSubmit={() => form.submitTodo()} />);
  return request;
}

type OpState = { status: ReturnType<typeof asyncStatus>; error: string | null };
const idle: OpState = { status: asyncStatus("idle"), error: null };
const loading: OpState = { status: asyncStatus("loading"), error: null };
const errorState: OpState = { status: asyncStatus("error"), error: "Something went wrong" };

describe("TodoInputInner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders input and submit button", () => {
    render(<TodoInputInner {...props} addState={idle} />);
    expect(screen.getByPlaceholderText("What needs to be done?")).toBeTruthy();
    expect(screen.getByText("Add")).toBeTruthy();
  });

  it("disables input and button while adding", () => {
    render(<TodoInputInner {...props} addState={loading} />);
    const input = screen.getByPlaceholderText("What needs to be done?") as HTMLInputElement;
    const button = screen.getByText("Adding...");
    expect(input.disabled).toBe(true);
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows button text as 'Adding...' while loading", () => {
    render(<TodoInputInner {...props} addState={loading} />);
    expect(screen.getByText("Adding...")).toBeTruthy();
  });

  it("shows error message", () => {
    render(<TodoInputInner {...props} addState={errorState} />);
    expect(screen.getByText("Something went wrong")).toBeTruthy();
  });

  it("does not show error when idle", () => {
    const { container } = render(<TodoInputInner {...props} addState={idle} />);
    expect(container.querySelector(".error")).toBeNull();
  });

  it("calls addTodo on form submit", async () => {
    render(<TodoInputInner {...props} addState={idle} />);
    await userEvent.type(
      screen.getByPlaceholderText("What needs to be done?"),
      "Buy milk",
    );
    await userEvent.click(screen.getByText("Add"));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("clears input after successful add", async () => {
    const request = renderForm(true);
    const input = screen.getByPlaceholderText("What needs to be done?") as HTMLInputElement;
    await userEvent.type(input, "Buy milk");
    await userEvent.click(screen.getByText("Add"));
    expect(request).toHaveBeenCalledWith("/api/todos", expect.objectContaining({ body: { text: "Buy milk" } }));
    await waitFor(() => {
      expect(input.value).toBe("");
    });
  });

  it("keeps input value when add fails", async () => {
    renderForm(false);
    const input = screen.getByPlaceholderText("What needs to be done?") as HTMLInputElement;
    await userEvent.type(input, "Buy milk");
    await userEvent.click(screen.getByText("Add"));
    await waitFor(() => {
      expect(input.value).toBe("Buy milk");
    });
  });
});
