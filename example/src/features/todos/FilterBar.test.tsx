import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { FilterBarInner as C } from "./FilterBar";

const actions = { onFilter: vi.fn(), onClear: vi.fn() };

describe("FilterBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders all three filter buttons", () => {
    const { container } = render(<C {...actions} filter="all" />);
    const buttons = container.querySelectorAll(".filter-buttons button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0].textContent).toBe("all");
    expect(buttons[1].textContent).toBe("active");
    expect(buttons[2].textContent).toBe("completed");
  });

  it("marks the current filter as active", () => {
    const { container } = render(<C {...actions} filter="active" />);
    const buttons = container.querySelectorAll(".filter-buttons button");
    expect(buttons[0].className).toBe("");
    expect(buttons[1].className).toBe("active");
    expect(buttons[2].className).toBe("");
  });

  it("calls setFilter when a filter button is clicked", async () => {
    const { container } = render(<C {...actions} filter="all" />);
    const buttons = container.querySelectorAll(".filter-buttons button");
    await userEvent.click(buttons[2]);
    expect(actions.onFilter).toHaveBeenCalledWith("completed");
  });

  it("calls clearCompleted when clear button is clicked", async () => {
    render(<C {...actions} filter="all" />);
    await userEvent.click(screen.getByText("Clear completed"));
    expect(actions.onClear).toHaveBeenCalled();
  });
});
