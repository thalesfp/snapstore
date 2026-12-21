import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";
import type { TodoStore } from "./TodoStore";

const todoSchema = z.object({
  text: z.string().trim().min(1),
});

type TodoValues = z.infer<typeof todoSchema>;
type TodoActions = Pick<TodoStore, "addTodo" | "getStatus">;

export class TodoInputStore extends SnapFormStore<TodoValues> {
  private readonly todos: TodoActions;

  constructor(todos: TodoActions) {
    super(todoSchema, { text: "" });
    this.todos = todos;
  }

  async submitTodo() {
    if (this.todos.getStatus("add").isLoading) {
      return;
    }

    const values = this.validate();

    if (!values) {
      return;
    }

    const draft = this.values;
    const result = await this.todos.addTodo(values.text);

    // Keep anything typed while the request was in flight.
    if (result?.ok && this.values === draft) {
      this.clear();
    }

    return result;
  }
}
