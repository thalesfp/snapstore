import { createElement, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { computed, shallowEqual, SnapStore, watch } from "@snapstore/core";
import { renderFetchGuard, useFetchLifecycle, useLifecycle, type Compatible, type FetchResult } from "./store.js";

interface Store {
  destroy(): void;
  getSnapshot(): object;
  subscribe(listener: () => void): () => void;
}
type Sources = Record<string, Store | (() => Store)>;
type Instances<S extends Sources> = { [K in keyof S]: S[K] extends () => infer T ? T : S[K] };
type Props = Record<string, unknown>;

interface Config<S extends Sources, Data extends Props, Actions extends Props, Own> {
  stores: S;
  select: (stores: Instances<S>, own: Own) => Data;
  actions?: (stores: Instances<S>, own: Own) => Actions;
  setup?: (stores: Instances<S>, own: Own) => void;
  cleanup?: (stores: Instances<S>, own: Own) => void;
  fetch?: (stores: Instances<S>, own: Own) => Promise<FetchResult>;
  deps?: (own: Own) => unknown[];
  loading?: React.ComponentType;
  error?: React.ComponentType<{ error: string }>;
  template?: React.ComponentType<{ children: React.ReactNode }>;
}

/** Map plain stores into view props. Factories are owned by the mount. */
export function connect<P extends object, S extends Sources, D extends Props, A extends Props = {}>(
  View: React.ComponentType<P>,
  config: Config<S, D, A, Omit<P, keyof D | keyof A>> & Compatible<P, D & A>,
): React.FC<Omit<P, keyof D | keyof A>> {
  type Own = Omit<P, keyof D | keyof A>;
  const entries = Object.entries(config.stores);
  const scoped = entries.some(([, value]) => typeof value === "function");

  function Connected(props: Own) {
    const [previous, setPrevious] = useState(props);
    const own = shallowEqual(previous, props) ? previous : props;
    if (own !== previous) setPrevious(own);
    const [stores, setStores] = useState<Instances<S> | null>(scoped ? null : config.stores as Instances<S>);
    const deps = [stores, ...(config.deps?.(own) ?? [])];
    const selection = useMemo(() => {
      const external = stores && (Object.values(stores) as Store[]).filter(s => !(s instanceof SnapStore));
      let last: { data: D } | undefined;
      const selected = computed(() => {
        if (!stores) return null;
        try {
          const next = config.select(stores, own);
          if (!last || !shallowEqual(last.data, next)) last = { data: next };
          return last;
        } catch (error) {
          // The parent may be removing this row in the same update. Let
          // React reconcile first and surface errors only on a live render.
          return { error };
        }
      }, external || undefined);
      return {
        read: () => selected.get(),
        subscribe: (listener: () => void) => watch(() => selected.get(), listener),
      };
    }, [stores, own]);
    const snapshot = useSyncExternalStore(selection.subscribe, selection.read, selection.read);
    const actions = useMemo(() => stores && config.actions?.(stores, own), [stores, own]);

    useLifecycle(stores,
      stores && config.setup ? () => config.setup!(stores, own) : undefined,
      stores && config.cleanup ? () => config.cleanup!(stores, own) : undefined,
      deps, scoped,
    );

    // Pair creation with destruction even on StrictMode probe mounts.
    useEffect(() => {
      if (!scoped) return;
      const owned = new Set<Store>();
      const dispose = () => owned.forEach(store => store.destroy());
      try {
        const instances = Object.fromEntries(entries.map(([key, source]) => {
          if (typeof source !== "function") return [key, source];
          const store = source();
          owned.add(store);
          return [key, store];
        }));
        setStores(instances as Instances<S>);
      } catch (error) {
        dispose();
        throw error;
      }
      return dispose;
    }, []);

    const fetchConfig = {
      fetchFn: stores && config.fetch ? () => config.fetch!(stores, own) : undefined,
      deps, loadingComponent: config.loading, errorComponent: config.error,
    };
    const state = useFetchLifecycle(stores, fetchConfig);
    if (!snapshot) return config.loading ? createElement(config.loading) : null;
    if ("error" in snapshot) throw snapshot.error;
    const guard = renderFetchGuard(state, fetchConfig);
    if (guard) return guard;
    const inner = createElement(View, { ...own, ...snapshot.data, ...actions } as unknown as P);
    return config.template ? createElement(config.template, { children: inner }) : inner;
  }
  Connected.displayName = `Connect(${View.displayName || View.name || "View"})`;
  return Connected;
}
