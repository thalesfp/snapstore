import { HttpStore, type HttpOptions } from "@snapstore/http";
import type { Todo, Activity } from "../../shared/types";

interface TodoDetailState {
  todo: Todo | null;
  activity: Activity[];
}

export class TodoDetailStore extends HttpStore<TodoDetailState, "fetch"> {
  constructor(options?: HttpOptions) {
    super({ todo: null, activity: [] }, options);
  }

  fetchTodo(id: string) {
    return this.requestAll({
      key: "fetch",
      requests: [
        { url: `/api/todos/${id}`, target: "todo" },
        { url: `/api/todos/${id}/activity`, target: "activity" },
      ],
    });
  }
}
