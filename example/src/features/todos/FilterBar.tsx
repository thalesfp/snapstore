import { connect } from "@snapstore/react";
import { todoStore, type Filter } from "../../stores";
import { FILTER_VALUES } from "../../shared/types";

interface FilterBarProps {
  filter: Filter;
  onFilter: (filter: Filter) => void;
  onClear: () => void;
}

export function FilterBarInner({ filter, onFilter, onClear }: FilterBarProps) {
  return (
    <div className="filter-bar">
      <div className="filter-buttons">
        {FILTER_VALUES.map((value) => (
          <button
            key={value}
            className={filter === value ? "active" : ""}
            onClick={() => onFilter(value)}
          >
            {value}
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
