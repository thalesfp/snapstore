import { Hono } from "hono";

interface Todo {
  id: string;
  text: string;
  completed: boolean;
  completedAt?: string;
  createdAt: string;
}

const initialTodos: Todo[] = [
  {
    id: "1",
    text: "Learn snapstate",
    completed: true,
    completedAt: "2024-12-01T10:00:00Z",
    createdAt: "2024-12-01T09:00:00Z",
  },
  {
    id: "2",
    text: "Build a todo app",
    completed: false,
    createdAt: "2024-12-01T09:30:00Z",
  },
  {
    id: "3",
    text: "Add fetch support",
    completed: false,
    createdAt: "2024-12-01T09:45:00Z",
  },
];

export function createList() {
  return { todos: initialTodos.map((todo) => ({ ...todo })), nextId: 4 };
}

type List = ReturnType<typeof createList>;
export type RequestBindings = { parsedBody?: unknown };

// Both the local server and the static demo run the same handlers.
export function todoRoutes(
  getList: (authorization?: string) => List | null,
  onChange?: () => void,
) {
  const app = new Hono<{ Bindings: RequestBindings; Variables: { list: List } }>();

  app.use("*", async (c, next) => {
    const list = getList(c.req.header("Authorization"));

    if (!list) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("list", list);
    await next();
  });

  app.get("/:id", async (c) => {
    const id = c.req.param("id");
    const list = c.var.list;
    const todo = list.todos.find((row) => row.id === id);

    if (!todo) {
      return c.json({ error: "Not found" }, 404);
    }

    await delay(300);
    return c.json(todo);
  });

  app.get("/:id/activity", async (c) => {
    const id = c.req.param("id");
    const list = c.var.list;
    const todo = list.todos.find((row) => row.id === id);

    if (!todo) {
      return c.json({ error: "Not found" }, 404);
    }

    await delay(200);

    const activity = [{ id: "1", action: "Created", timestamp: todo.createdAt }];

    if (todo.completed) {
      activity.push({
        id: "2",
        action: "Completed",
        timestamp: todo.completedAt ?? new Date().toISOString(),
      });
    }

    return c.json(activity);
  });

  app.get("/", async (c) => {
    const list = c.var.list;

    await delay(500);
    return c.json(list.todos);
  });

  app.post("/", async (c) => {
    const { text } = c.env?.parsedBody ?? (await c.req.json());
    const list = c.var.list;

    const todo: Todo = {
      id: String(list.nextId++),
      text,
      completed: false,
      createdAt: new Date().toISOString(),
    };

    list.todos.push(todo);
    onChange?.();

    await delay(300);
    return c.json(todo);
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const updates = c.env?.parsedBody ?? (await c.req.json());
    const list = c.var.list;
    const todo = list.todos.find((row) => row.id === id);

    if (!todo) {
      return c.json({ error: "Not found" }, 404);
    }

    Object.assign(todo, updates);

    if (typeof updates.completed === "boolean") {
      todo.completedAt = updates.completed ? new Date().toISOString() : undefined;
    }

    onChange?.();

    await delay(300);
    return c.json(todo);
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const list = c.var.list;
    const index = list.todos.findIndex((todo) => todo.id === id);

    if (index === -1) {
      return c.json({ error: "Not found" }, 404);
    }

    list.todos.splice(index, 1);
    onChange?.();

    await delay(300);
    return c.body(null, 204);
  });

  app.post("/clear-completed", async (c) => {
    const list = c.var.list;
    const before = list.todos.length;

    list.todos = list.todos.filter((todo) => !todo.completed);
    onChange?.();

    await delay(300);
    return c.json({ deleted: before - list.todos.length });
  });

  return app;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
