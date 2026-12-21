import { createStores } from "./app/createStores";

export const { authStore, todoStore, accountStore, loginFormStore, httpClient, filterSync } =
  createStores(undefined, typeof window === "undefined" ? undefined : window.localStorage);

export type { Todo, Filter, User } from "./shared/types";
