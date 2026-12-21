import { createStores } from "./app/createStores";
import { createDemo } from "./demo/client";

export const demo = import.meta.env.MODE === "demo" ? createDemo() : undefined;

export const { authStore, todoStore, accountStore, loginFormStore, httpClient, filterSync } =
  createStores(demo?.client, demo?.session ?? (typeof window === "undefined" ? undefined : window.localStorage));

export type { Todo, Filter, User } from "./shared/types";
