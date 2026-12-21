import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { connect } from "@snapstore/react";
import { TodoEditorStore } from "./TodoEditorStore";
import { todoStore, type Todo } from "../../stores";

interface RowProps {
  todo: Todo;
  editing: boolean;
  draft: string;
  saving: boolean;
  error: string | null;
  onToggle(id: string): void;
  onRemove(id: string): void;
  onOpen(text: string): void;
  onChange(text: string): void;
  onSave(id: string): void;
  onCancel(): void;
}

export function TodoItemInner({
  todo,
  editing,
  draft,
  saving,
  error,
  onToggle,
  onRemove,
  onOpen,
  onChange,
  onSave,
  onCancel,
}: RowProps) {
  const [editorHeight, setEditorHeight] = useState<number>();

  const rename = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const remove = useRef<HTMLButtonElement>(null);

  const skipBlurRef = useRef(false);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (editing || saving || !returnFocus.current) {
      return;
    }

    returnFocus.current = false;

    // A save may finish after the user has already moved to another control.
    if (document.activeElement === document.body) {
      rename.current?.focus({ preventScroll: true });
    }
  }, [editing, saving]);

  function openEditor(event: React.MouseEvent<HTMLButtonElement>) {
    // Keep controls below a wrapped title out from under the second click.
    setEditorHeight(event.currentTarget.getBoundingClientRect().height);
    skipBlurRef.current = false;
    onOpen(todo.text);
  }

  function handleFocus(event: React.FocusEvent<HTMLTextAreaElement>) {
    skipBlurRef.current = false;

    const input = event.currentTarget;
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }

  function handleChange(event: React.ChangeEvent<HTMLTextAreaElement>) {
    returnFocus.current = false;
    skipBlurRef.current = false;
    onChange(event.target.value.replace(/\n/g, " "));
  }

  function handleBlur(event: React.FocusEvent) {
    if (skipBlurRef.current) {
      skipBlurRef.current = false;
      return;
    }

    // Tab between the editor and Delete without submitting a draft.
    const next = event.relatedTarget;

    if (next && (next === remove.current || next === editor.current)) {
      return;
    }

    onSave(todo.id);
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) {
      return;
    }

    returnFocus.current = true;
    skipBlurRef.current = true;

    if (event.key === "Enter") {
      event.preventDefault();
      onSave(todo.id);
    } else {
      onCancel();
    }
  }

  function handleRemove() {
    skipBlurRef.current = true;
    onRemove(todo.id);
  }

  return (
    <li className={`todo-item ${todo.completed ? "completed" : ""} ${saving ? "saving" : ""}`}>
      <input
        type="checkbox"
        aria-label={todo.text}
        checked={todo.completed}
        onChange={() => onToggle(todo.id)}
        disabled={saving}
      />

      {editing ? (
        <textarea
          ref={editor}
          rows={1}
          className="edit-input"
          style={{ minHeight: editorHeight }}
          aria-label="Task name"
          value={draft}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={saving}
          autoFocus
        />
      ) : (
        <>
          <button
            ref={rename}
            type="button"
            className="todo-text"
            aria-label={`Rename ${todo.text}`}
            onClick={openEditor}
            onDoubleClick={openEditor}
            disabled={saving}
          >
            {todo.text}
          </button>

          <Link
            className="detail-link"
            to={`/todos/${todo.id}`}
            aria-label={`Details for ${todo.text}`}
          >
            ›
          </Link>
        </>
      )}

      {error && <span role="alert">{error}</span>}

      {saving ? (
        <span className="save-spinner" />
      ) : (
        <button
          ref={remove}
          className="delete-btn"
          aria-label={`Delete ${todo.text}`}
          onMouseDown={editing ? (event) => event.preventDefault() : undefined}
          onBlur={editing ? handleBlur : undefined}
          onClick={handleRemove}
        >
          ×
        </button>
      )}
    </li>
  );
}

export const TodoItem = connect(TodoItemInner, {
  stores: { todoStore, editor: () => new TodoEditorStore(todoStore) },

  select: ({ todoStore, editor }, { todo }: { todo: Todo }) => ({
    ...editor.getSnapshot(),
    saving: todoStore.getStatus("edit", todo.id).isLoading,
  }),

  actions: ({ todoStore, editor }) => ({
    onToggle: (id: string) => todoStore.toggleTodo(id),
    onRemove: (id: string) => todoStore.removeTodo(id),
    onOpen: (text: string) => editor.open(text),
    onChange: (text: string) => editor.change(text),
    onSave: (id: string) => editor.save(id),
    onCancel: () => editor.cancel(),
  }),
});
