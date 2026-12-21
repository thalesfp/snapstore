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
  todo, editing, draft, saving, error, onToggle, onRemove, onOpen, onChange, onSave, onCancel,
}: RowProps) {
  const skipBlurRef = useRef(false);
  const [editorHeight, setEditorHeight] = useState<number>();
  const rename = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (editing || saving || !returnFocus.current) return;
    returnFocus.current = false;
    // A save may finish after the user has already moved to another control.
    if (document.activeElement === document.body) rename.current?.focus({ preventScroll: true });
  }, [editing, saving]);

  const open = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Keep controls below a wrapped title out from under the second click.
    setEditorHeight(event.currentTarget.getBoundingClientRect().height);
    skipBlurRef.current = false;
    onOpen(todo.text);
  };

  const handleBlur = (event: React.FocusEvent) => {
    if (skipBlurRef.current) {
      skipBlurRef.current = false;
      return;
    }
    // Tab between the editor and Delete without submitting a draft.
    const next = event.relatedTarget;
    if (next && (next === remove.current || next === editor.current)) return;
    onSave(todo.id);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      returnFocus.current = true;
      skipBlurRef.current = true;
      onSave(todo.id);
    }
    if (e.key === "Escape") {
      returnFocus.current = true;
      skipBlurRef.current = true;
      onCancel();
    }
  };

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
          onChange={(e) => {
            returnFocus.current = false;
            skipBlurRef.current = false;
            onChange(e.target.value.replace(/\n/g, " "));
          }}
          onFocus={event => {
            skipBlurRef.current = false;
            const input = event.currentTarget;
            input.setSelectionRange(input.value.length, input.value.length);
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={saving}
          autoFocus
        />
      ) : (
        <>
          <button ref={rename} type="button" className="todo-text" aria-label={`Rename ${todo.text}`}
            onClick={open} onDoubleClick={open} disabled={saving}>
            {todo.text}
          </button>
          <Link className="detail-link" to={`/todos/${todo.id}`} aria-label={`Details for ${todo.text}`}>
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
          onMouseDown={editing ? event => event.preventDefault() : undefined}
          onBlur={editing ? handleBlur : undefined}
          onClick={() => {
            skipBlurRef.current = true;
            onRemove(todo.id);
          }}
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
