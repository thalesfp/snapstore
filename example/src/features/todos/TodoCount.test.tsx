import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import type { Todo } from "../../shared/types";

import { TodoCountInner as C } from "./TodoCount";

describe("TodoCount", () => {
  it("shows singular form for 1 item", () => {
    render(<C todos={[{ id: "1", text: "A", completed: false }]} />);
    expect(screen.getByText("1 item left")).toBeTruthy();
  });

  it("shows plural form for 0 items", () => {
    render(<C todos={[]} />);
    expect(screen.getByText("0 items left")).toBeTruthy();
  });

  it("shows plural form for multiple items", () => {
    const todos: Todo[] = [
      { id: "1", text: "A", completed: false },
      { id: "2", text: "B", completed: false },
      { id: "3", text: "C", completed: true, completedAt: "2024-12-01T10:00:00Z" },
      { id: "4", text: "D", completed: false },
      { id: "5", text: "E", completed: false },
      { id: "6", text: "F", completed: false },
    ];
    render(<C todos={todos} />);
    expect(screen.getByText("5 items left")).toBeTruthy();
  });
});
