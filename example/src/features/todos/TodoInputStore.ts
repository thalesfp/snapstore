import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";
import type { TodoStore } from "./TodoStore";

const schema = z.object({ text: z.string().trim().min(1) });

export class TodoInputStore extends SnapFormStore<z.infer<typeof schema>> {
  private todos: Pick<TodoStore, "addTodo" | "getStatus">;

  constructor(todos: Pick<TodoStore, "addTodo" | "getStatus">) {
    super(schema, { text: "" });
    this.todos = todos;
  }

  async submitTodo() {
    if (this.todos.getStatus("add").isLoading) return;
    const values = this.validate();
    if (!values) return;
    const draft = this.values;
    const result = await this.todos.addTodo(values.text);
    if (result?.ok && this.values === draft) this.clear();
    return result;
  }
}
