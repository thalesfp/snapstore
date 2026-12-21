import { connect } from "@snapstore/react";
import { todoStore } from "../../stores";

export function TodoCountInner({ remaining }: { remaining: number }) {
  return (
    <span className="todo-count">
      {remaining} {remaining === 1 ? "item" : "items"} left
    </span>
  );
}

export const TodoCount = connect(TodoCountInner, {
  stores: { todoStore },
  select: ({ todoStore }) => ({ remaining: todoStore.remaining }),
});
