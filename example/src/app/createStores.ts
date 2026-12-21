import { createHttpClient, type HttpClient } from "@snapstore/http";
import { browserNavigation, createUrlParams, syncToUrl } from "@snapstore/url";
import { TodoStore } from "../features/todos/TodoStore";
import { AuthStore } from "../features/auth/AuthStore";
import { AccountStore } from "../features/account/AccountStore";
import { LoginFormStore } from "../features/auth/LoginFormStore";
import { FILTER_VALUES } from "../shared/types";

function createFilterSync(todos: TodoStore) {
  let cleanup: (() => void) | undefined;

  return {
    start() {
      cleanup?.();

      const navigation = browserNavigation();

      if (!navigation) {
        return;
      }

      const source = createUrlParams({ navigation });
      const path = navigation.pathname();
      const isListPage = () => navigation.pathname() === path;

      const readFilter = () => {
        if (!isListPage()) {
          return;
        }

        const { filter } = source.getSnapshot();
        todos.setFilter(FILTER_VALUES.find((value) => value === filter) ?? "all");
      };

      readFilter();
      const unsubscribe = source.subscribe(readFilter);

      const stopWriting = syncToUrl(
        {
          getSnapshot: todos.getSnapshot,
          subscribe: (notify) =>
            todos.subscribe("filter", () => {
              if (isListPage()) {
                notify();
              }
            }),
        },
        {
          navigation,
          params: {
            filter: ({ filter }) => (filter === "all" ? undefined : filter),
          },
        },
      );

      cleanup = () => {
        unsubscribe();
        stopWriting();
        source.destroy();
      };
    },

    stop() {
      cleanup?.();
      cleanup = undefined;
    },
  };
}

export function createStores(
  transport?: HttpClient,
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">,
) {
  const httpClient: HttpClient = createHttpClient({
    httpClient: transport,
    headers(): Record<string, string> {
      const token = authStore.token;

      return token ? { Authorization: `Bearer ${token}` } : {};
    },
  });

  const authStore = new AuthStore({ httpClient }, storage);

  const todoStore = new TodoStore(
    { httpClient },
    () => authStore.user?.id ?? (authStore.isAuthenticated ? null : undefined),
  );

  return {
    authStore,
    todoStore,
    httpClient,
    accountStore: new AccountStore(authStore, httpClient),
    loginFormStore: new LoginFormStore(authStore),
    filterSync: createFilterSync(todoStore),
  };
}
