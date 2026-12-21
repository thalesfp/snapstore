import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import jwt from "jsonwebtoken";
import { createList, todoRoutes } from "../shared/todos";

const JWT_SECRET = "snapstate-demo-secret";
const TOKEN_EXPIRY = "1h";

interface User {
  id: string;
  email: string;
  name: string;
  notifications: boolean;
  theme: string;
}

const DEFAULT_DEMO_USERS: Array<User & { password: string }> = [
  { id: "1", email: "demo@example.com", name: "Demo User", notifications: true, theme: "system", password: "Demo@2024!" },
];

const DEMO_USERS: Array<User & { password: string }> = DEFAULT_DEMO_USERS.map((u) => ({ ...u }));

const todosByUser = new Map<string, ReturnType<typeof createList>>();

function verifyToken(header: string | undefined): User | null {
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET) as User;
    return { id: payload.id, email: payload.email, name: payload.name, notifications: payload.notifications, theme: payload.theme };
  } catch {
    return null;
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const app = new Hono();

app.use("*", cors());

// --- Auth routes ---

app.post("/api/auth/login", async (c) => {
  const { email, password } = await c.req.json();
  const user = DEMO_USERS.find((u) => u.email === email && u.password === password);
  if (!user) return c.json({ error: "Invalid credentials" }, 401);

  const userData = { id: user.id, email: user.email, name: user.name, notifications: user.notifications, theme: user.theme };
  const token = jwt.sign(userData, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
  return c.json({ token, user: userData });
});

app.get("/api/auth/me", (c) => {
  const user = verifyToken(c.req.header("Authorization"));
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  return c.json(user);
});

// --- Reset (test-only, no auth) ---

app.post("/api/todos/reset", (c) => {
  todosByUser.clear();
  return c.json({ ok: true });
});

app.post("/api/account/reset", (c) => {
  DEMO_USERS.length = 0;
  DEMO_USERS.push(...DEFAULT_DEMO_USERS.map((u) => ({ ...u })));
  return c.json({ ok: true });
});

// --- Auth middleware for /api/account/* ---

app.use("/api/account/profile", async (c, next) => {
  const user = verifyToken(c.req.header("Authorization"));
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  c.set("user" as never, user as never);
  await next();
});

app.patch("/api/account/profile", async (c) => {
  const user = c.get("user" as never) as unknown as User;
  const { name, email, notifications, theme } = await c.req.json();
  const entry = DEMO_USERS.find((u) => u.id === user.id);
  if (!entry) return c.json({ error: "User not found" }, 404);

  if (name) entry.name = name;
  if (email) entry.email = email;
  if (typeof notifications === "boolean") entry.notifications = notifications;
  if (theme) entry.theme = theme;

  const updated = { id: entry.id, email: entry.email, name: entry.name, notifications: entry.notifications, theme: entry.theme };
  const token = jwt.sign(updated, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
  await delay(300);
  return c.json({ token, user: updated });
});

app.route("/api/todos", todoRoutes(header => {
  const user = verifyToken(header);
  if (!user) return null;
  if (!todosByUser.has(user.id)) todosByUser.set(user.id, createList());
  return todosByUser.get(user.id)!;
}));

console.log("Mock API server running on http://localhost:3001");
serve({ fetch: app.fetch, port: 3001 });
