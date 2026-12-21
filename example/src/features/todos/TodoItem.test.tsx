import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";

import { TodoItemInner as C, TodoItem } from "./TodoItem";
import { todoStore } from "../../stores";

const row = {
  editing: false, draft: "", saving: false, error: null,
  onToggle: vi.fn(), onRemove: vi.fn(), onSave: vi.fn(), onChange: vi.fn(), onCancel: vi.fn(), onOpen: vi.fn(),
};

const todo = { id: "1", text: "Test todo", completed: false } as const;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>{children}</MemoryRouter>
);

describe("TodoItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders todo text", () => {
    render(<C todo={todo} {...row} />, { wrapper });
    expect(screen.getByText("Test todo")).toBeTruthy();
  });

  it("names each row action and supports keyboard renaming", async () => {
    const user = userEvent.setup();
    render(<C todo={todo} {...row} />, { wrapper });
    screen.getByRole("checkbox", { name: todo.text }).focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Test todo" }));
    await user.keyboard("{Enter}");
    expect(row.onOpen).toHaveBeenCalledExactlyOnceWith(todo.text);
    expect(screen.getByRole("link", { name: "Details for Test todo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Test todo" })).toBeTruthy();
  });

  it("applies completed class when todo is completed", () => {
    const { container } = render(
      <C todo={{ ...todo, completed: true, completedAt: "2024-12-01T10:00:00Z" }} {...row} />,
      { wrapper },
    );
    expect(container.querySelector("li")!.className).toContain("completed");
  });

  it("does not apply completed class when todo is active", () => {
    const { container } = render(
      <C todo={todo} {...row} />,
      { wrapper },
    );
    expect(container.querySelector("li")!.className).not.toContain("completed");
  });

  it("checks the checkbox when completed", () => {
    const { container } = render(
      <C todo={{ ...todo, completed: true, completedAt: "2024-12-01T10:00:00Z" }} {...row} />,
      { wrapper },
    );
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
  });

  it("unchecks the checkbox when active", () => {
    const { container } = render(
      <C todo={todo} {...row} />,
      { wrapper },
    );
    const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
  });

  it("calls toggleTodo on checkbox click", async () => {
    const { container } = render(
      <C todo={todo} {...row} />,
      { wrapper },
    );
    const checkbox = container.querySelector('input[type="checkbox"]')!;
    await userEvent.click(checkbox);
    expect(row.onToggle).toHaveBeenCalledWith("1");
  });

  it("calls removeTodo on delete button click", async () => {
    const { container } = render(
      <C todo={todo} {...row} />,
      { wrapper },
    );
    await userEvent.click(container.querySelector(".delete-btn")!);
    expect(row.onRemove).toHaveBeenCalledWith("1");
  });

  it("suppresses just the blur following Enter", () => {
    const page = render(<C {...row} todo={todo} editing draft="New" />, { wrapper });
    const input = page.getByDisplayValue("New");
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(row.onSave).toHaveBeenCalledExactlyOnceWith("1");
  });

  it("saves the corrected draft on blur after an invalid Enter", () => {
    const page = render(<C {...row} todo={todo} editing draft="" />, { wrapper });
    const input = page.getByRole("textbox");
    fireEvent.keyDown(input, { key: "Enter" });
    page.rerender(<C {...row} todo={todo} editing draft="" error="Enter a todo" />);
    fireEvent.change(input, { target: { value: "Corrected" } });
    fireEvent.blur(input);
    expect(row.onSave).toHaveBeenCalledTimes(2);
  });

  it("saves on blur after Escape and reopening", () => {
    const page = render(<C {...row} todo={todo} editing draft="New" />, { wrapper });
    fireEvent.keyDown(page.getByDisplayValue("New"), { key: "Escape" });
    expect(row.onCancel).toHaveBeenCalledOnce();
    page.rerender(<C {...row} todo={todo} />);
    fireEvent.doubleClick(page.getByText(todo.text));
    expect(row.onOpen).toHaveBeenCalledWith(todo.text);
    page.rerender(<C {...row} todo={todo} editing draft="Next" />);
    fireEvent.blur(page.getByDisplayValue("Next"));
    expect(row.onSave).toHaveBeenCalledExactlyOnceWith("1");
  });
});

describe("connected row", () => {
  beforeEach(() => {
    todoStore.setTodos([todo]);
    vi.spyOn(todoStore, "editTodo").mockResolvedValue({ ok: true, data: {} });
    return () => { vi.restoreAllMocks(); };
  });

  it("enters edit mode on double-click", async () => {
    render(<TodoItem todo={todo} />, { wrapper });
    await userEvent.dblClick(screen.getByText("Test todo"));
    expect(screen.getByDisplayValue("Test todo")).toBeTruthy();
  });

  it("calls editTodo on Enter in edit mode", async () => {
    const { container } = render(
      <TodoItem todo={todo} />,
      { wrapper },
    );
    await userEvent.dblClick(screen.getByText("Test todo"));
    const editInput = container.querySelector(".edit-input") as HTMLTextAreaElement;
    await userEvent.clear(editInput);
    await userEvent.type(editInput, "Updated{Enter}");
    expect(todoStore.editTodo).toHaveBeenCalledWith("1", "Updated");
  });

  it("cancels editing on Escape", async () => {
    const { container } = render(
      <TodoItem todo={todo} />,
      { wrapper },
    );
    await userEvent.dblClick(screen.getByText("Test todo"));
    const editInput = container.querySelector(".edit-input") as HTMLTextAreaElement;
    await userEvent.clear(editInput);
    await userEvent.type(editInput, "Changed{Escape}");
    expect(container.querySelector(".edit-input")).toBeNull();
    expect(screen.getByText("Test todo")).toBeTruthy();
  });

  it("exits edit mode after saving", async () => {
    const { container } = render(
      <TodoItem todo={todo} />,
      { wrapper },
    );
    await userEvent.dblClick(screen.getByText("Test todo"));
    const editInput = container.querySelector(".edit-input") as HTMLTextAreaElement;
    await userEvent.type(editInput, "{Enter}");
    await waitFor(() => {
      expect(container.querySelector(".edit-input")).toBeNull();
    });
  });
});
