import { createHttpClient, type HttpClient } from "@snapstore/http";
import { browserNavigation, createUrlParams, syncToUrl } from "@snapstore/url";
import { TodoStore } from "../features/todos/TodoStore";
import { AuthStore } from "../features/auth/AuthStore";
import { AccountStore } from "../features/account/AccountStore";
import { LoginFormStore } from "../features/auth/LoginFormStore";
import { FILTER_VALUES } from "../shared/types";

function filters(todos: TodoStore) {
  let stop: (() => void) | undefined;
  return {
    start() {
      stop?.();
      const navigation = browserNavigation();
      if (!navigation) return;
      const source = createUrlParams({ navigation });
      const path = navigation.pathname();
      const read = () => {
        if (navigation.pathname() !== path) return;
        todos.setFilter(FILTER_VALUES.find(f => f === source.getSnapshot().filter) ?? "all");
      };
      read();
      const unsubscribe = source.subscribe(read);
      const unbind = syncToUrl({
        getSnapshot: todos.getSnapshot,
        subscribe: cb => todos.subscribe("filter", () => {
          if (navigation.pathname() === path) cb();
        }),
      }, { navigation, params: { filter: s => s.filter === "all" ? undefined : s.filter } });
      stop = () => { unsubscribe(); unbind(); source.destroy(); };
    },
    stop() { stop?.(); stop = undefined; },
  };
}

export function createStores(transport?: HttpClient, storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  const httpClient: HttpClient = createHttpClient({
    httpClient: transport,
    headers(): Record<string, string> {
      const token = authStore.token;
      return token ? { Authorization: `Bearer ${token}` } : {};
    },
  });
  const authStore = new AuthStore({ httpClient }, storage);
  const todoStore = new TodoStore({ httpClient }, () =>
    authStore.user?.id ?? (authStore.isAuthenticated ? null : undefined));
  return {
    authStore, todoStore, httpClient,
    accountStore: new AccountStore(authStore, httpClient),
    loginFormStore: new LoginFormStore(authStore),
    filterSync: filters(todoStore),
  };
}
