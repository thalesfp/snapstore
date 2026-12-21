import qs from "qs";
import { shallowEqual, type Subscribable, type Snapshot, type Unsubscribe } from "@snapstore/core";

/** Options for `syncToUrl()`. */
export interface SyncToUrlOptions<T extends object, P extends Record<string, unknown> = Record<string, unknown>> {
  /** Map from URL param name to a selector on the store's state. */
  params: { [K in keyof P]: (state: Snapshot<T>) => P[K] };
  /** Use replaceState (default) or pushState. */
  history?: "replace" | "push";
}

/**
 * One-way sync: write selected store state into the URL search params on every change.
 * Returns an unsubscribe function.
 * @example
 * const unsub = syncToUrl(store, { params: { filter: s => s.filter } })
 */
export function syncToUrl<T extends object, P extends Record<string, unknown> = Record<string, unknown>>(
  store: Subscribable<T>,
  options: SyncToUrlOptions<T, P>,
): Unsubscribe {
  const hasBrowser = typeof window !== "undefined";
  if (!hasBrowser) return () => {};

  const { params, history: historyMode = "replace" } = options;
  const keys = Object.keys(params);
  let prev: Record<string, unknown> | undefined;

  return store.subscribe(() => {
    const state = store.getSnapshot();
    const next: Record<string, unknown> = {};
    for (const key of keys) {
      const value = params[key](state);
      if (value !== undefined && value !== null && value !== "") {
        next[key] = value;
      }
    }

    if (prev && shallowEqual(prev, next)) return;

    // Keep unrelated pairs verbatim (including repeated keys and encoding).
    const current = window.location.search.slice(1);
    const pairs = current ? current.split("&").filter(pair => {
      const name = new URLSearchParams(pair).keys().next().value;
      return !name || !keys.some(key =>
        name === key || name.startsWith(key + ".") || name.startsWith(key + "[")
      );
    }) : [];
    const managed = qs.stringify(next, { allowDots: true });
    if (managed) pairs.push(managed);
    const nextSearch = pairs.length ? "?" + pairs.join("&") : "";
    prev = next;
    if (nextSearch === window.location.search) return;

    const url = window.location.pathname + nextSearch + window.location.hash;
    if (historyMode === "push") {
      window.history.pushState(null, "", url);
    } else {
      window.history.replaceState(window.history.state, "", url);
    }
  });
}
