import { connect, type OperationState } from "@snapstore/react";
import { todoStore } from "../../stores";
import { TodoInputStore } from "./TodoInputStore";

interface TodoInputProps {
  addState: OperationState;
  input: React.InputHTMLAttributes<HTMLInputElement> & React.RefAttributes<HTMLInputElement>;
  onSubmit(): void;
}

export function TodoInputInner({ addState, input, onSubmit }: TodoInputProps) {
  const adding = addState.status.isLoading;

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="todo-input" onSubmit={handleSubmit}>
      <input
        type="text"
        {...input}
        placeholder="What needs to be done?"
        disabled={adding}
        autoFocus
      />

      <button type="submit" disabled={adding}>
        {adding ? "Adding..." : "Add"}
      </button>

      {addState.error && <p className="error">{addState.error}</p>}
    </form>
  );
}

export const TodoInput = connect(TodoInputInner, {
  stores: {
    todoStore,
    form: () => new TodoInputStore(todoStore),
  },

  select: ({ todoStore }) => ({ addState: todoStore.getStatus("add") }),

  actions: ({ form }) => ({
    input: form.register("text"),
    onSubmit: () => form.submitTodo(),
  }),
});
