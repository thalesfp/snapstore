import { SnapStore, type Result } from "@snapstore/core";
import type { TodoStore } from "./TodoStore";

interface Editor { editing: boolean; draft: string; error: string | null }

export class TodoEditorStore extends SnapStore<Editor> {
  private session = 0;
  private todos: Pick<TodoStore, "editTodo" | "getStatus">;

  constructor(todos: Pick<TodoStore, "editTodo" | "getStatus">) {
    super({ editing: false, draft: "", error: null });
    this.todos = todos;
  }

  open(text: string) {
    this.session++;
    this.state.merge({ editing: true, draft: text, error: null });
  }

  change(draft: string) { this.state.set("draft", draft); }
  cancel() { this.session++; this.state.reset(); }

  async save(id: string): Promise<Result<unknown>> {
    if (!this.state.get("editing") || this.todos.getStatus("edit", id).isLoading) {
      return { ok: false, reason: "ignored" };
    }
    this.state.set("error", null);
    const session = this.session;
    const draft = this.state.get();
    const result = await this.todos.editTodo(id, draft.draft);
    if (session !== this.session) return result ?? { ok: false, reason: "cancelled" };
    if (!result) {
      this.state.set("error", "Enter a todo");
      return { ok: false, error: Error("Enter a todo") };
    }
    if (!result.ok && "error" in result && this.state.get("editing")) {
      this.state.set("error", result.error.message);
    } else if (result.ok && this.state.get() === draft) {
      this.cancel();
    }
    return result;
  }
}
