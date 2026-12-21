import { createStore } from "@snapstore/core";
import type { HttpClient } from "@snapstore/http";
import { Hono } from "hono";
import { createList, todoRoutes, type RequestBindings } from "../../shared/todos";
import type { User } from "../shared/types";

const key = "snapstore.demo.v1";
const defaultName = "Demo User";

function seed() {
  const list = createList();
  list.todos[0].text = "Explore Snapstore";
  list.todos[1].text = "Tap or click to rename this task";
  list.todos[2].text = "Try the active filter";
  const user: User = {
    id: "1", name: defaultName, email: "demo@example.com", theme: "system", notifications: true,
  };
  return { user, list, token: null as string | null };
}

function restore(storage?: Storage): ReturnType<typeof seed> {
  try {
    const saved = storage?.getItem(key);
    if (saved) {
      const data = JSON.parse(saved);
      if (data?.user?.id && Array.isArray(data.list?.todos)) {
        // Older versions allowed blank names. Keep the rest of the session.
        if (typeof data.user.name !== "string" || !data.user.name.trim()) data.user.name = defaultName;
        return data;
      }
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
  const status = createStore({ memoryOnly: !storage, resetFailed: false });
  let resetting = false;
  function save() {
    if (resetting || !storage) return;
    status.set("resetFailed", false);
    try {
      storage.setItem(key, JSON.stringify(data));
    } catch {
      status.set("memoryOnly", true);
      return;
    }
    status.set("memoryOnly", false);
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
    status,
    retrySave: storage ? save : undefined,
    session: {
      getItem: () => data.token,
      setItem: (_: string, token: string) => { data.token = token; save(); },
      removeItem: () => { data.token = null; save(); },
    },
    reset() {
      try {
        storage?.removeItem(key);
      } catch {
        status.set("resetFailed", true);
        return false;
      }
      // Only retire this client once the reset has succeeded.
      resetting = true;
      return true;
    },
  };
}
