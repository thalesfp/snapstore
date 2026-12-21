import { createStore } from "@snapstore/core";
import type { HttpClient } from "@snapstore/http";
import { Hono } from "hono";
import { createList, todoRoutes, type RequestBindings } from "../../shared/todos";
import type { User } from "../shared/types";

const STORAGE_KEY = "snapstore.demo.v1";
const DEFAULT_NAME = "Demo User";

interface DemoData {
  user: User;
  list: ReturnType<typeof createList>;
  token: string | null;
}

function createSampleData(): DemoData {
  const list = createList();
  list.todos[0].text = "Explore Snapstore";
  list.todos[1].text = "Tap or click to rename this task";
  list.todos[2].text = "Try the active filter";

  const user: User = {
    id: "1",
    name: DEFAULT_NAME,
    email: "demo@example.com",
    theme: "system",
    notifications: true,
  };

  return { user, list, token: null };
}

function getSessionStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    // Browsers can block access to storage. The demo still works in memory.
    return undefined;
  }
}

function readSavedData(storage?: Storage): DemoData | undefined {
  try {
    const saved = storage?.getItem(STORAGE_KEY);

    if (!saved) {
      return undefined;
    }

    const data = JSON.parse(saved);

    if (!data?.user?.id || !Array.isArray(data.list?.todos)) {
      return undefined;
    }

    // Older versions allowed blank names. Keep the rest of the session.
    if (typeof data.user.name !== "string" || !data.user.name.trim()) {
      data.user.name = DEFAULT_NAME;
    }

    return data;
  } catch {
    // Start with sample data if the saved session is unreadable.
    return undefined;
  }
}

// The Pages build handles all requests in this tab.
function createDemoClient(data: DemoData, save: () => void): HttpClient {
  const api = new Hono<{ Bindings: RequestBindings }>();
  const session = () => ({ token: "demo", user: data.user });

  api.post("/api/auth/login", (c) => c.json(session()));
  api.get("/api/auth/me", (c) => c.json(data.user));

  api.patch("/api/account/profile", async (c) => {
    const { name, email, notifications, theme } = c.env.parsedBody ?? (await c.req.json());

    data.user = { ...data.user, name, email, notifications, theme };
    save();

    return c.json(session());
  });

  // Persist mutations before the simulated response delay, even on a fast reload.
  api.route(
    "/api/todos",
    todoRoutes(() => data.list, save),
  );

  return {
    async request(url, init) {
      const { body, method = "GET", signal, headers } = init ?? {};
      signal?.throwIfAborted();

      // Reading a Request stream yields to the browser, which can unload the
      // page before the write. Pass this request's already parsed body directly.
      const response = await api.request(
        url,
        { method, signal, headers },
        { parsedBody: body },
      );

      if (!response.ok) {
        const { error } = await response.json();
        throw new Error(error);
      }

      if (response.status !== 204) {
        return response.json();
      }
    },
  };
}

export function createDemo() {
  const storage = getSessionStorage();
  const data = readSavedData(storage) ?? createSampleData();
  const status = createStore({ memoryOnly: !storage, resetFailed: false });
  let resetting = false;

  function save() {
    if (resetting || !storage) {
      return;
    }

    status.set("resetFailed", false);

    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      status.set("memoryOnly", true);
      return;
    }

    status.set("memoryOnly", false);
  }

  function reset() {
    try {
      storage?.removeItem(STORAGE_KEY);
    } catch {
      status.set("resetFailed", true);
      return false;
    }

    // Ignore late writes only after the saved session has been removed.
    resetting = true;
    return true;
  }

  const session = {
    getItem: () => data.token,

    setItem: (_key: string, token: string) => {
      data.token = token;
      save();
    },

    removeItem: () => {
      data.token = null;
      save();
    },
  };

  return {
    client: createDemoClient(data, save),
    status,
    session,
    reset,
    retrySave: storage ? save : undefined,
  };
}
