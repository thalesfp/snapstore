import type { Listener, Unsubscribe } from "@snapstore/core";

/** Search includes its leading question mark. The adapter owns the rest of the URL. */
export interface Navigation {
  pathname(): string;
  search(): string;
  write(search: string, mode: "push" | "replace"): void;
  subscribe(listener: Listener): Unsubscribe;
}

const HISTORY_EVENT = "snapstate:urlchange";
let readers = 0;
const restore: Unsubscribe[] = [];

function listen(refresh: Listener) {
  if (readers++ === 0) {
    const history = window.history;
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method];
      const patched = function (this: History, ...args: Parameters<typeof original>) {
        original.apply(this, args);
        window.dispatchEvent(new Event(HISTORY_EVENT));
      };
      history[method] = patched;
      restore.push(() => {
        if (history[method] === patched) history[method] = original;
      });
    }
  }
  window.addEventListener("popstate", refresh);
  window.addEventListener(HISTORY_EVENT, refresh);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    window.removeEventListener("popstate", refresh);
    window.removeEventListener(HISTORY_EVENT, refresh);
    if (--readers === 0) restore.splice(0).forEach(fn => fn());
  };
}

export function browserNavigation(): Navigation | undefined {
  if (typeof window === "undefined") return undefined;
  return {
    pathname: () => window.location.pathname,
    search: () => window.location.search,
    write(search, mode) {
      const url = window.location.pathname + search + window.location.hash;
      if (mode === "push") window.history.pushState(window.history.state, "", url);
      else window.history.replaceState(window.history.state, "", url);
    },
    subscribe: listen,
  };
}
