import { httpClient } from "../../stores";
import { Link } from "react-router";
import { connect } from "@snapstore/react";
import { TodoDetailStore } from "./TodoDetailStore";
import { TodoDetailLayout } from "./TodoDetailLayout";
import { TodoDetailError } from "./TodoDetailError";
import type { Todo, Activity } from "../../shared/types";

function TodoDetailInner({
  todo,
  activity,
}: {
  id: string;
  todo: Todo | null;
  activity: readonly Activity[];
}) {
  return (
    <>
      {!todo ? (
        <p className="empty-message">Todo not found</p>
      ) : (
        <>
          <h2 className="todo-detail-title">{todo.text}</h2>
          <span
            className={`todo-detail-status ${todo.completed ? "completed" : "active"}`}
          >
            {todo.completed ? `Completed ${new Date(todo.completedAt).toLocaleDateString()}` : "Active"}
          </span>
          {activity.length > 0 && (
            <ul className="todo-detail-activity">
              {activity.map((a) => (
                <li key={a.id}>
                  {a.action} - {new Date(a.timestamp).toLocaleString()}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Link className="todo-detail-back" to="/todos">
        &larr; Back to list
      </Link>
    </>
  );
}

export const TodoDetail = connect(TodoDetailInner, {
  stores: { detail: () => new TodoDetailStore({ httpClient }) },
  select: ({ detail }) => ({ ...detail.getSnapshot() }),
  template: TodoDetailLayout,
  loading: () => <div className="loading-spinner" />,
  error: TodoDetailError,
  fetch: ({ detail }, props) => detail.fetchTodo(props.id),
  deps: props => [props.id],
});
