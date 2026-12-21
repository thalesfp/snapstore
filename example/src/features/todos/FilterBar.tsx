import { connect } from "@snapstore/react";
import { todoStore } from "../../stores";
import type { Filter } from "../../stores";
import { FILTER_VALUES } from "../../shared/types";

export function FilterBarInner({ filter, onFilter, onClear }: { filter: Filter; onFilter: (filter: Filter) => void; onClear: () => void }) {
  return (
    <div className="filter-bar">
      <div className="filter-buttons">
        {FILTER_VALUES.map((f) => (
          <button
            key={f}
            className={filter === f ? "active" : ""}
            onClick={() => onFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
      <button className="clear-btn" onClick={onClear}>
        Clear completed
      </button>
    </div>
  );
}

export const FilterBar = connect(FilterBarInner, {
  stores: { todoStore },
  select: ({ todoStore }) => ({ filter: todoStore.filter }),
  actions: ({ todoStore }) => ({
    onFilter: (filter: Filter) => todoStore.setFilter(filter),
    onClear: () => todoStore.clearCompleted(),
  }),
});
