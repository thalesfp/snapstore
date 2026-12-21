import { SnapStore, type Result } from "@snapstore/core";
import type { TodoStore } from "./TodoStore";

interface EditorState {
  editing: boolean;
  draft: string;
  error: string | null;
}

type TodoActions = Pick<TodoStore, "editTodo" | "getStatus">;

export class TodoEditorStore extends SnapStore<EditorState> {
  private readonly todos: TodoActions;
  private session = 0;

  constructor(todos: TodoActions) {
    super({ editing: false, draft: "", error: null });
    this.todos = todos;
  }

  open(text: string) {
    this.session++;
    this.state.merge({ editing: true, draft: text, error: null });
  }

  change(draft: string) {
    this.state.set("draft", draft);
  }

  cancel() {
    this.session++;
    this.state.reset();
  }

  async save(id: string): Promise<Result<unknown>> {
    if (!this.state.get("editing") || this.todos.getStatus("edit", id).isLoading) {
      return { ok: false, reason: "ignored" };
    }

    this.state.set("error", null);

    const session = this.session;
    const snapshot = this.state.get();
    const result = await this.todos.editTodo(id, snapshot.draft);

    // A previous save can finish after the editor has been reopened.
    if (session !== this.session) {
      return result ?? { ok: false, reason: "cancelled" };
    }

    if (!result) {
      const error = new Error("Enter a todo");
      this.state.set("error", error.message);
      return { ok: false, error };
    }

    if (!result.ok && "error" in result && this.state.get("editing")) {
      this.state.set("error", result.error.message);
    } else if (result.ok && this.state.get() === snapshot) {
      this.cancel();
    }

    return result;
  }
}
