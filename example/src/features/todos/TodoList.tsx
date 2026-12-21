import { connect } from "@snapstore/react";
import { todoStore } from "../../stores";
import type { Todo } from "../../stores";
import { TodoItem } from "./TodoItem";

export function TodoListInner({ todos }: { todos: readonly Todo[] }) {
  if (todos.length === 0) {
    return <p className="empty-message">No todos to show</p>;
  }

  return (
    <ul className="todo-list">
      {todos.map((todo) => (
        <TodoItem key={todo.id} todo={todo} />
      ))}
    </ul>
  );
}

export const TodoList = connect(TodoListInner, {
  stores: { todoStore },
  select: ({ todoStore }) => ({ todos: todoStore.filteredTodos }),
});
