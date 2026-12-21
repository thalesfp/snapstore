import { computed } from "@snapstore/core";
import { HttpStore, type HttpOptions } from "@snapstore/http";
import type { Todo, CompletedTodo, Filter } from "../../shared/types";

type TodoOp = "fetch" | "add" | "toggle" | "remove" | "edit" | "clearCompleted";

interface PendingChanges {
  base: Partial<Todo>;
  patches: Partial<Todo>[];
}

export interface TodoState {
  todos: Todo[];
  filter: Filter;
}

export class TodoStore extends HttpStore<TodoState, TodoOp> {
  private removals = new Map<string, Todo>();
  private order: string[] = [];
  private pending = new Map<string, PendingChanges>();

  constructor(options?: HttpOptions, account?: () => string | null | undefined) {
    super({ todos: [], filter: "all" }, options);

    if (account) {
      this.state.watch(account, (id, previous) => {
        // A restoring session (null) may already have loaded its list.
        // Only leaving it or changing a known owner retires pending work.
        if (previous === undefined || (previous === null && id !== undefined)) {
          return;
        }

        this.setTodos([]);
        this.resetStatus();
      });
    }
  }

  fetchTodos() {
    return this.request<Todo[]>({
      key: "fetch",
      url: "/api/todos",
      onSuccess: (todos) => this.setTodos(todos),
    });
  }

  /** The current visibility filter. */
  get filter(): Filter {
    return this.state.get().filter;
  }

  get filteredTodos(): readonly Todo[] {
    return this.visible.get();
  }

  private visible = computed(() => {
    switch (this.state.get("filter")) {
      case "active":
        return this.state.filter("todos", (todo) => !todo.completed);
      case "completed":
        return this.completedTodos;
      default:
        return this.state.get("todos");
    }
  });

  get completedTodos(): CompletedTodo[] {
    return this.state.filter("todos", (todo): todo is CompletedTodo => todo.completed);
  }

  /** Number of incomplete todos. */
  get remaining(): number {
    return this.state.count("todos", (todo) => !todo.completed);
  }

  /** Create a todo via the API. No-ops if text is blank. */
  addTodo(text: string) {
    const trimmed = text.trim();

    if (!trimmed) {
      return;
    }

    return this.request<Todo>({
      method: "POST",
      key: "add",
      url: "/api/todos",
      body: { text: trimmed },

      onSuccess: (todo) => {
        // A refresh can include the new row before its POST returns.
        const alreadyAdded =
          this.removals.has(todo.id) || this.state.find("todos", (row) => row.id === todo.id);

        if (alreadyAdded) {
          return;
        }

        if (this.removals.size) {
          this.order.push(todo.id);
        }

        this.state.append("todos", todo);
      },
    });
  }

  toggleTodo(id: string) {
    const todo = this.state.find("todos", (row) => row.id === id);

    if (!todo) {
      return;
    }

    const newCompleted = !todo.completed;
    const optimisticUpdate = newCompleted
      ? { completed: true, completedAt: new Date().toISOString() }
      : { completed: false, completedAt: undefined };

    const previous = todo.completed
      ? { completed: true as const, completedAt: todo.completedAt }
      : { completed: false as const, completedAt: undefined };

    return this.patchTodo("toggle", id, previous, optimisticUpdate, {
      completed: newCompleted,
    });
  }

  /** Rename a todo. Optimistic with rollback. No-ops if text is blank. */
  editTodo(id: string, text: string) {
    const trimmed = text.trim();

    if (!trimmed) {
      return;
    }

    const todo = this.state.find("todos", (row) => row.id === id);

    if (todo) {
      return this.patchTodo("edit", id, { text: todo.text }, { text: trimmed });
    }
  }

  // Each edit or toggle replaces its field. Keep the last confirmed value
  // plus newer pending replacements, independently for each todo and field.
  private patchTodo(
    key: "edit" | "toggle",
    id: string,
    base: Partial<Todo>,
    patch: Partial<Todo>,
    body: Partial<Todo> = patch,
  ) {
    const field = `${key}:${id}`;
    const changes = this.pending.get(field) ?? { base, patches: [] };

    this.pending.set(field, changes);
    changes.patches.push(patch);
    this.state.patch("todos", (todo) => todo.id === id, patch);

    const settle = (success: boolean) => {
      if (this.pending.get(field) !== changes) {
        return;
      }

      const index = changes.patches.indexOf(patch);

      if (index < 0) {
        return;
      }

      if (success) {
        changes.base = patch;
        changes.patches.splice(0, index + 1);
      } else {
        changes.patches.splice(index, 1);
        this.restoreFields(id, changes.patches.at(-1) ?? changes.base);
      }

      if (!changes.patches.length) {
        this.pending.delete(field);
      }
    };

    return this.request({
      method: "PATCH",
      key,
      itemId: id,
      url: `/api/todos/${id}`,
      body,
    }).then(
      (result) => {
        // Cancellation suppresses transport callbacks, but the optimistic
        // patch must still leave its journal before another edit rolls back.
        settle(result.ok);
        return result;
      },
      (error) => {
        settle(false);
        throw error;
      },
    );
  }

  private restoreFields(id: string, fields: Partial<Todo>) {
    const removed = this.removals.get(id);

    // A pending deletion may still roll back and restore this row.
    if (removed) {
      this.removals.set(id, { ...removed, ...fields } as Todo);
      return;
    }

    this.state.patch("todos", (todo) => todo.id === id, fields);
  }

  removeTodo(id: string) {
    return this.removeMatching("remove", (todo) => todo.id === id, id);
  }

  /** Remove all completed todos. Optimistic with rollback. */
  clearCompleted() {
    return this.removeMatching("clearCompleted", (todo) => todo.completed);
  }

  // Keep one ordering for all overlapping removals. A refresh replaces the
  // map, so a late failure can never resurrect a row from an earlier list.
  private removeMatching(
    key: "remove" | "clearCompleted",
    matches: (todo: Todo) => boolean,
    itemId?: string,
  ) {
    const removed = this.state.filter("todos", matches);

    if (!removed.length) {
      return;
    }

    const pending = this.removals;

    if (!pending.size) {
      this.order = this.state.get("todos").map((todo) => todo.id);
    }

    for (const todo of removed) {
      pending.set(todo.id, todo);
    }

    this.state.remove("todos", matches);

    const settle = (restore: boolean) => {
      if (pending !== this.removals) {
        return;
      }

      const rows = restore
        ? new Map(this.state.get("todos").map((todo) => [todo.id, todo]))
        : undefined;

      for (const { id } of removed) {
        if (rows && !rows.has(id)) {
          rows.set(id, pending.get(id)!);
        }

        pending.delete(id);
      }

      if (rows) {
        this.state.set(
          "todos",
          this.order.flatMap((id) => rows.get(id) ?? []),
        );
      }

      if (!pending.size) {
        this.order = [];
      }
    };

    return this.request({
      key,
      itemId,
      method: key === "remove" ? "DELETE" : "POST",
      url: key === "remove" ? `/api/todos/${itemId}` : "/api/todos/clear-completed",
    }).then(
      (result) => {
        settle(!result.ok);
        return result;
      },
      (error) => {
        settle(true);
        throw error;
      },
    );
  }

  /** Set the visibility filter applied by {@link filteredTodos}. */
  setFilter(filter: Filter) {
    this.state.set("filter", filter);
  }

  /** Replace the full todo list, e.g. after an initial fetch. */
  setTodos(todos: Todo[]) {
    this.pending.clear();
    this.removals = new Map();
    this.order = [];
    this.state.set("todos", todos);
  }
}
