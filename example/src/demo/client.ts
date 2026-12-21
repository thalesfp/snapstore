import type { HttpClient } from "@snapstore/http";
import { Hono } from "hono";
import { createList, todoRoutes, type RequestBindings } from "../../shared/todos";
import type { User } from "../shared/types";

const key = "snapstore.demo.v1";

function seed() {
  const list = createList();
  list.todos[0].text = "Explore Snapstore";
  list.todos[1].text = "Double-click to rename this task";
  list.todos[2].text = "Try the active filter";
  const user: User = {
    id: "1", name: "Demo User", email: "demo@example.com", theme: "system", notifications: true,
  };
  return { user, list, token: null as string | null };
}

function restore(storage?: Storage): ReturnType<typeof seed> {
  try {
    const saved = storage?.getItem(key);
    if (saved) {
      const data = JSON.parse(saved);
      if (data?.user?.id && Array.isArray(data.list?.todos)) return data;
    }
  } catch { /* Replace unreadable demo data with a fresh example. */ }
  return seed();
}

// Only the Pages build uses this transport. Hono dispatches requests in this
// tab, so no profile, task or login request goes to a remote server.
export function createDemo() {
  let storage: Storage | undefined;
  try {
    storage = window.sessionStorage;
  } catch { /* Storage may be blocked. The demo still works in memory. */ }
  const data = restore(storage);
  let resetting = false;
  function save() {
    if (resetting) return;
    try {
      storage?.setItem(key, JSON.stringify(data));
    } catch { /* Keep edits in memory if this origin's storage is full. */ }
  }

  const api = new Hono<{ Bindings: RequestBindings }>();
  const session = () => ({ token: "demo", user: data.user });
  api.post("/api/auth/login", c => c.json(session()));
  api.get("/api/auth/me", c => c.json(data.user));
  api.patch("/api/account/profile", async c => {
    const { name, email, notifications, theme } = c.env.parsedBody ?? await c.req.json();
    data.user = { ...data.user, name, email, notifications, theme };
    save();
    return c.json(session());
  });
  // Persist mutations before the simulated response delay, even on a fast reload.
  api.route("/api/todos", todoRoutes(() => data.list, save));

  const client: HttpClient = {
    async request(url, init) {
      const { body, method = "GET", signal, headers } = init ?? {};
      signal?.throwIfAborted();
      // Reading a Request stream yields to the browser, which can unload the
      // page before the write. Pass this request's already parsed body directly.
      const response = await api.request(url, { method, signal, headers }, { parsedBody: body });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error);
      }
      if (response.status !== 204) return response.json();
    },
  };

  return {
    client,
    session: {
      getItem: () => data.token,
      setItem: (_: string, token: string) => { data.token = token; save(); },
      removeItem: () => { data.token = null; save(); },
    },
    reset() {
      resetting = true;
      storage?.removeItem(key);
    },
  };
}
