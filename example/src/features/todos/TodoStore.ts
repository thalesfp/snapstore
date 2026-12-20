import { syncToUrl, type UrlParams } from "@snapstore/url";
import { FILTER_VALUES } from "../../shared/types";
import { SnapStore } from "@snapstore/react";
import type { Subscribable } from "@snapstore/core";
import type { Todo, CompletedTodo, Filter, User } from "../../shared/types";

type TodoOp = "fetch" | "add" | "toggle" | "remove" | "edit" | "clearCompleted";

export interface TodoState {
  todos: Todo[];
  filter: Filter;
  userId: string;
}

export class TodoStore extends SnapStore<TodoState, TodoOp> {
  private unsubscribeFilter?: () => void;
  private pending = new Map<string, { base: Partial<Todo>; patches: Partial<Todo>[] }>();

  startFilterSync(source: UrlParams<{ filter?: string }>) {
    this.stopFilterSync();
    const path = window.location.pathname;
    const read = () => {
      if (window.location.pathname !== path) return;
      const value = source.getSnapshot().filter;
      this.setFilter(FILTER_VALUES.find(f => f === value) ?? "all");
    };
    read();
    const stopReading = source.subscribe(read);
    const stopWriting = syncToUrl({
      getSnapshot: this.getSnapshot,
      subscribe: cb => this.subscribe("filter", cb),
    }, { params: { filter: s => s.filter === "all" ? undefined : s.filter } });
    this.unsubscribeFilter = () => { stopReading(); stopWriting(); };
  }

  stopFilterSync() {
    this.unsubscribeFilter?.();
    this.unsubscribeFilter = undefined;
  }

  override destroy() {
    this.stopFilterSync();
    super.destroy();
  }

  constructor(auth: Subscribable<{ user: User | null }>) {
    super({ todos: [], filter: "all", userId: "" });
    this.derive("userId", auth, (s) => s.user?.id ?? "");
  }

  fetchTodos() {
    return this.api.get<Todo[]>({
      key: "fetch",
      url: "/api/todos",
      onSuccess: (todos) => this.setTodos(todos),
    });
  }

  /** The current visibility filter. */
  get filter(): Filter {
    return this.state.get().filter;
  }

  get filteredTodos(): Todo[] {
    switch (this.state.get().filter) {
      case "active":
        return this.state.filter("todos", (t) => !t.completed);
      case "completed":
        return this.completedTodos;
      default:
        return this.state.get("todos");
    }
  }

  get completedTodos(): CompletedTodo[] {
    return this.state.filter("todos", (t): t is CompletedTodo => t.completed);
  }

  /** Number of incomplete todos. */
  get remaining(): number {
    return this.state.count("todos", (t) => !t.completed);
  }

  /** Number of completed todos. */
  get completedCount(): number {
    return this.state.count("todos", (t) => t.completed);
  }

  /** Create a todo via the API. No-ops if text is blank. */
  addTodo(text: string) {
    const trimmed = text.trim();

    if (!trimmed) return;

    return this.api.post<Todo>({
      key: "add",
      url: "/api/todos",
      body: { text: trimmed },
      onSuccess: (todo) => {
        this.state.append("todos", todo);
      },
    });
  }

  toggleTodo(id: string) {
    const todo = this.state.find("todos", (t) => t.id === id);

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
    return this.patchTodo("toggle", id, previous, optimisticUpdate, { completed: newCompleted });
  }

  // Each edit or toggle replaces its field. Keep the last confirmed value
  // plus newer pending replacements, independently for each todo and field.
  private patchTodo(
    key: "edit" | "toggle", id: string, base: Partial<Todo>,
    patch: Partial<Todo>, body: Partial<Todo> = patch,
  ) {
    const field = key + ":" + id;
    const changes = this.pending.get(field) ?? { base, patches: [] };
    this.pending.set(field, changes);
    changes.patches.push(patch);
    this.state.patch("todos", t => t.id === id, patch);

    const settle = (success: boolean) => {
      if (this.pending.get(field) !== changes) return;
      const index = changes.patches.indexOf(patch);
      if (index < 0) return;
      if (success) {
        changes.base = patch;
        changes.patches.splice(0, index + 1);
      } else {
        changes.patches.splice(index, 1);
        const current = changes.patches.at(-1) ?? changes.base;
        this.state.patch("todos", t => t.id === id, current);
      }
      if (!changes.patches.length) this.pending.delete(field);
    };
    return this.api.patch({
      key, url: `/api/todos/${id}`, body,
      onSuccess: () => settle(true),
      onError: () => settle(false),
    });
  }

  /** Delete a todo. Optimistic with rollback to original position. */
  removeTodo(id: string) {
    const idx = this.state.findIndexOf("todos", (t) => t.id === id);

    if (idx === -1) {
      return;
    }

    const removed = this.state.at("todos", idx);

    if (!removed) {
      return;
    }

    this.state.removeAt("todos", idx);

    return this.api.delete({
      key: "remove",
      url: `/api/todos/${id}`,
      onError: () => this.state.insertAt("todos", idx, removed),
    });
  }

  /** Rename a todo. Optimistic with rollback. No-ops if text is blank. */
  editTodo(id: string, text: string) {
    const trimmed = text.trim();

    if (!trimmed) {
      return;
    }

    const todo = this.state.find("todos", t => t.id === id);
    if (todo) return this.patchTodo("edit", id, { text: todo.text }, { text: trimmed });
  }

  /** Set the visibility filter applied by {@link filteredTodos}. */
  setFilter(filter: Filter) {
    this.state.set("filter", filter);
  }

  /** Replace the full todo list, e.g. after an initial fetch. */
  setTodos(todos: Todo[]) {
    this.pending.clear();
    this.state.set("todos", todos);
  }

  /** Remove all completed todos. Optimistic with rollback. */
  clearCompleted() {
    const removed = this.state.get("todos").entries();
    const positions = Array.from(removed).filter(([, todo]) => todo.completed);
    if (!positions.length) return;
    this.state.remove("todos", (t) => t.completed);

    return this.api.post({
      key: "clearCompleted",
      url: "/api/todos/clear-completed",
      onError: () => this.state.set("todos", todos => {
        const restored = todos.slice();
        const ids = new Set(todos.map(t => t.id));
        for (const [index, todo] of positions) {
          if (!ids.has(todo.id)) restored.splice(index, 0, todo);
        }
        return restored;
      }),
    });
  }
}
