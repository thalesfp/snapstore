import {
  useSyncExternalStore,
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
  createElement,
  forwardRef,
} from "react";
import { SnapStore, asyncStatus, shallowEqual } from "@snapstore/core";
import type { Snapshot, StoreOptions, AsyncStatus, DotPaths, GetByPath, Subscribable } from "@snapstore/core";
import type { Result } from "@snapstore/core";

type UrlParams<T extends object> = Subscribable<T>;
export type FetchResult = void | Result<unknown>;

type OwnProps = Record<string, unknown>;

// Allow extra template props, but every injected view prop must be assignable.
export type Compatible<P, M> = string extends keyof M ? unknown : Pick<M, keyof M & keyof P> extends Pick<P, keyof M & keyof P>
  ? unknown : never;

interface LifecycleEvents<S, Own, Params extends OwnProps> {
  /** Run on mount and whenever the dependencies change, before fetching. */
  setup?: (store: S, props: Own, params: Params) => void;
  /** Supply search parameters to setup, fetch and deps. */
  urlParams?: UrlParams<Params>;
  /** Release resources on unmount or when the dependencies change. */
  cleanup?: (store: S, props: Own) => void;
  /** @example deps: (ownProps, params) => [params.filter] */
  deps?: (props: Own, params: Params) => unknown[];
}

interface LifecycleOptions<S, Own = OwnProps, Params extends OwnProps = OwnProps>
  extends LifecycleEvents<S, Own, Params> {
  /** Fetch on mount and whenever the dependencies change. */
  fetch?: (store: S, props: Own, params: Params) => Promise<FetchResult>;
  /** Render while the request is pending. */
  loading?: React.ComponentType;
  /** Render on failure with the error message. */
  error?: React.ComponentType<{ error: string }>;
}

/** Map props without a fetch or injected loading and error states. */
export interface ConnectPropsConfig<S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps>
  extends LifecycleEvents<S, Own, Params> {
  /** Map store state to view props on each store change. */
  props: (store: S) => MappedProps;
  /** A template receives the mapped props and children. */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
}

/** Fetch on mount and inject status and error alongside mapped props. */
export interface ConnectConfig<S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps>
  extends ConnectPropsConfig<S, MappedProps, Own, Params>, LifecycleOptions<S, Own, Params> {
  fetch: (store: S, props: Own, params: Params) => Promise<FetchResult>;
}

/**
 * Selector function passed to `select`. Call `pick("path")` to subscribe to specific state paths.
 * @example select: pick => ({ name: pick("user.name"), count: pick("items").length })
 */
export type PickFn<T extends object> = <P extends DotPaths<T>>(path: P) => GetByPath<T, P>;

/**
 * Connect config using granular path-based subscriptions via `select`.
 * The component only re-renders when the selected paths change.
 * Paths are captured once at connect-time — `select` must use a stable set of paths.
 */
export interface SelectConnectConfig<T extends object, S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps>
  extends LifecycleOptions<S, Own, Params> {
  /**
   * Granular path-based selector. Use `pick("path")` to subscribe to specific state paths.
   * @example select: pick => ({ name: pick("user.name"), todos: pick("todos") })
   */
  select: (pick: PickFn<T>) => MappedProps;
  /** Wrapper component around the connected component. Receives mapped props and `children`. */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
}

/** `SelectConnectConfig` variant where `fetch` is required — enables loading/error UI. */
export interface SelectFetchConnectConfig<T extends object, S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps> extends SelectConnectConfig<T, S, MappedProps, Own, Params> {
  fetch: (store: S, props: Own, params: Params) => Promise<FetchResult>;
}

/**
 * Connect config using an array of top-level keys for granular subscriptions.
 * Shorthand for `select: pick => ({ key: pick("key"), ... })`.
 * @example select: ["user", "todos"]
 */
export interface SelectArrayConnectConfig<
  T extends object,
  S,
  Keys extends readonly (keyof T & string)[],
  Own = OwnProps,
  Params extends OwnProps = OwnProps,
> extends LifecycleOptions<S, Own, Params> {
  select: [...Keys];
  template?: React.ComponentType<Pick<Snapshot<T>, Keys[number]> & { children: React.ReactNode }>;
}

/** `SelectArrayConnectConfig` variant where `fetch` is required — enables loading/error UI. */
export interface SelectArrayFetchConnectConfig<
  T extends object,
  S,
  Keys extends readonly (keyof T & string)[],
  Own = OwnProps,
  Params extends OwnProps = OwnProps,
> extends SelectArrayConnectConfig<T, S, Keys, Own, Params> {
  fetch: (store: S, props: Own, params: Params) => Promise<FetchResult>;
}

/**
 * Connect config for component-scoped stores. Each mount creates a fresh store instance via `factory`.
 * The store is destroyed on unmount.
 */
export interface ScopedConfig<S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps>
  extends ConnectPropsConfig<S, MappedProps, Own, Params>, LifecycleOptions<S, Own, Params> {
  factory: () => S;
}

/** `ScopedConfig` variant where `fetch` is required — enables loading/error UI. */
export interface ScopedFetchConfig<S, MappedProps, Own = OwnProps, Params extends OwnProps = OwnProps> extends ScopedConfig<S, MappedProps, Own, Params> {
  fetch: (store: S, ownProps: Own, params: Params) => Promise<FetchResult>;
}

interface FetchConfig<S> {
  fetchFn?: (store: S) => Promise<FetchResult>;
  deps?: unknown[];
  loadingComponent?: React.ComponentType;
  errorComponent?: React.ComponentType<{ error: string }>;
}

interface FetchState {
  status: AsyncStatus;
  error: string | null;
}

const idleFetchState: FetchState = { status: asyncStatus("idle"), error: null };

export function useFetchLifecycle<S>(store: S, config: FetchConfig<S>): FetchState {
  const { fetchFn, deps } = config;

  // The dependency identity changes during render, before effects can reset status.
  const request = useMemo(() => ({}), deps ?? []);
  const [result, setResult] = useState<{ request: object; state: FetchState }>();

  useEffect(() => {
    if (!fetchFn) return;
    let cancelled = false;
    const publish = (state: FetchState) => {
      if (!cancelled) setResult({ request, state });
    };
    publish({ status: asyncStatus("loading"), error: null });
    Promise.resolve()
      .then(() => { if (!cancelled) return fetchFn(store); })
      .then(
        outcome => {
          if (!outcome || outcome.ok) publish({ status: asyncStatus("ready"), error: null });
          else if ("error" in outcome) publish({ status: asyncStatus("error"), error: outcome.error.message });
          else publish(idleFetchState);
        },
        (e) => publish({
          status: asyncStatus("error"),
          error: e instanceof Error ? e.message : "Unknown error",
        }),
      );
    return () => { cancelled = true; };
  }, [request]);

  if (result?.request === request) return result.state;
  return fetchFn ? { status: asyncStatus("loading"), error: null } : idleFetchState;
}

export function renderFetchGuard<S>(
  asyncState: FetchState,
  config: FetchConfig<S>,
): React.ReactElement | null {
  const { fetchFn, loadingComponent, errorComponent } = config;
  if (!fetchFn) { return null; }
  if (loadingComponent && asyncState.status.isLoading) {
    return createElement(loadingComponent);
  }
  if (errorComponent && asyncState.status.isError) {
    return createElement(errorComponent, { error: asyncState.error ?? "Unknown error" });
  }
  return null;
}

function wrapWithTemplate(
  inner: React.ReactElement,
  template: React.ComponentType<any> | undefined,
  mappedProps: Record<string, unknown>,
): React.ReactElement {
  if (template) {
    return createElement(template, mappedProps, inner);
  }
  return inner;
}

export function useLifecycle<S>(
  store: S,
  setupFn: ((store: S) => void) | undefined,
  cleanupFn: ((store: S) => void) | undefined,
  deps?: unknown[],
  scoped = false,
): void {
  const generation = useRef(0);
  useEffect(() => {
    if (!setupFn && !cleanupFn) return;
    const current = ++generation.current;
    let active = true;
    let started = false;
    // Skip StrictMode's probe mount and any real mount torn down in this turn.
    queueMicrotask(() => {
      if (!active) return;
      started = true;
      setupFn?.(store);
    });
    return () => {
      active = false;
      // A scoped store is destroyed synchronously by the next cleanup.
      // Its factory already ran after the StrictMode probe mount.
      if (started || (scoped && !setupFn)) {
        cleanupFn?.(store);
      } else if (!setupFn && cleanupFn) {
        // Cleanup-only connections still need teardown on immediate unmount.
        queueMicrotask(() => {
          if (current === generation.current) cleanupFn(store);
        });
      }
    };
  }, deps ?? []);
}

const emptyParams: OwnProps = {};
const noop = () => {};

// Capture callbacks and their source once. Props and URL values stay live.
function captureLifecycle<S>(config: LifecycleOptions<S>): LifecycleOptions<S> {
  const { fetch, setup, cleanup, deps, urlParams, loading, error } = config;
  return { fetch, setup, cleanup, deps, urlParams, loading, error };
}

function useBoundLifecycle<S>(own: OwnProps, config: LifecycleOptions<S>) {
  const { fetch, setup, cleanup, deps, urlParams } = config;
  const subscribe = useCallback((cb: () => void) => urlParams?.subscribe(cb) ?? noop, [urlParams]);
  const snapshot = useCallback(() => urlParams?.getSnapshot() ?? emptyParams, [urlParams]);
  const params = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    deps: deps?.(own, params),
    fetchFn: fetch ? (s: S) => fetch(s, own, params) : undefined,
    setupFn: setup ? (s: S) => { setup(s, own, params); } : undefined,
    cleanupFn: cleanup ? (s: S) => { cleanup(s, own); } : undefined,
  };
}

// Read the version from the store itself. React rechecks after subscribing,
// including writes made by child layout effects before we had a listener.
function useMappedProps<S extends SnapStore<any, any>, M extends Record<string, unknown>>(
  store: S | null,
  map: (store: S) => M,
  paths?: readonly string[],
): M | null {
  const { subscribe, read } = useMemo(() => {
    let cached: { revision: number; props: M } | undefined;
    let legacyRevision = 0;

    function subscribe(notify: () => void) {
      if (!store) return () => {};
      let listener = notify;
      if (!store.getRevision) {
        // Core 0.11.0 has no revision. Invalidate once on attachment to catch
        // layout-effect writes, then on every notification (including status).
        legacyRevision++;
        listener = () => { legacyRevision++; notify(); };
      }
      if (!paths) return store.subscribe(listener);
      const unsubs = paths.map(path => store.subscribe(path, listener));
      return () => unsubs.forEach(unsub => unsub());
    }

    function read() {
      if (!store) return null;
      const revision = store.getRevision?.() ?? legacyRevision;
      if (cached?.revision === revision) return cached.props;
      const next = map(store);
      const props = cached && shallowEqual(cached.props, next) ? cached.props : next;
      cached = { revision, props };
      return props;
    }

    return { subscribe, read };
  }, [store, map, paths]);

  return useSyncExternalStore(subscribe, read, read);
}

export class ReactSnapStore<T extends object, K extends string = string> extends SnapStore<T, K> {
  // Keep the two-argument signature visible to runtime reflection.
  constructor(initialState: T, options?: StoreOptions) {
    super(initialState, options);
  }

  /** Wire a component to the store, injecting props derived from state via `mapToProps`. */
  connect<P extends object, MappedProps extends Record<string, unknown>>(
    Component: React.ComponentType<P>,
    mapToProps: ((store: this) => MappedProps) & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps>>;
  /** Wire a component to the store with async data fetching, loading, and error handling. */
  connect<P extends object, MappedProps extends Record<string, unknown>, Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: ConnectConfig<this, MappedProps, Omit<P, keyof MappedProps | "status" | "error">, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps | "status" | "error">>;
  /** Wire a component to the store with props mapping and optional cleanup. */
  connect<P extends object, MappedProps extends Record<string, unknown>, Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: ConnectPropsConfig<this, MappedProps, Omit<P, keyof MappedProps>, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps>>;
  /** Wire a component with array-based `select` shorthand plus async `fetch`. Top-level keys only. */
  connect<P extends object, Keys extends readonly (keyof T & string)[], Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: SelectArrayFetchConnectConfig<T, this, Keys, Omit<P, Keys[number] | "status" | "error">, Params> & Compatible<P, Pick<Snapshot<T>, Keys[number]>>,
  ): React.FC<Omit<P, Keys[number] | "status" | "error">>;
  /** Wire a component with array-based `select` shorthand. Top-level keys only.
   *  @example store.connect(View, { select: ["user", "todos"] }) */
  connect<P extends object, Keys extends readonly (keyof T & string)[], Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: SelectArrayConnectConfig<T, this, Keys, Omit<P, Keys[number]>, Params> & Compatible<P, Pick<Snapshot<T>, Keys[number]>>,
  ): React.FC<Omit<P, Keys[number]>>;
  /** Wire a component with granular `select` subscriptions plus async `fetch` for mount-time init. */
  connect<P extends object, MappedProps extends Record<string, unknown>, Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: SelectFetchConnectConfig<T, this, MappedProps, Omit<P, keyof MappedProps | "status" | "error">, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps | "status" | "error">>;
  /** Wire a component to the store with granular path-based subscriptions via `select`.
   *  Paths are captured once at connect-time — select must use a stable set of paths.
   *  For conditional/dynamic path selection, use the `mapToProps` overload instead. */
  connect<P extends object, MappedProps extends Record<string, unknown>, Params extends OwnProps = OwnProps>(
    Component: React.ComponentType<P>,
    config: SelectConnectConfig<T, this, MappedProps, Omit<P, keyof MappedProps>, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps>>;
  connect<P extends object, MappedProps extends Record<string, unknown>>(
    Component: React.ComponentType<P>,
    configOrMapper:
      | ((store: this) => MappedProps)
      | ConnectPropsConfig<this, MappedProps>
      | ConnectConfig<this, MappedProps>
      | SelectConnectConfig<T, this, MappedProps>
      | SelectArrayConnectConfig<T, this, readonly (keyof T & string)[]>,
  ): React.FC<Omit<P, keyof MappedProps>> {
    const store = this;

    const config = typeof configOrMapper === "function" ? null : configOrMapper;
    let mapToProps: (store: this) => MappedProps;
    let paths: string[] | undefined;

    if (typeof configOrMapper === "function") {
      mapToProps = configOrMapper;
    } else if ("select" in configOrMapper) {
      const select = configOrMapper.select;
      const pick: PickFn<T> = path => store.state.get(path);
      if (typeof select === "function") {
        const tracked = new Set<string>();
        select(path => {
          tracked.add(path);
          return pick(path);
        });
        paths = [...tracked];
        mapToProps = () => select(pick);
      } else {
        const keys = [...new Set(select)];
        paths = keys;
        mapToProps = () => Object.fromEntries(
          keys.map(key => [key, store.getSnapshot()[key]]),
        ) as MappedProps;
      }
    } else {
      mapToProps = configOrMapper.props;
    }

    const lifecycle = captureLifecycle<typeof store>(config ?? {});
    const Connected = forwardRef<unknown, Omit<P, keyof MappedProps>>(function Connected(ownProps, ref) {
      const { deps, fetchFn, setupFn, cleanupFn } = useBoundLifecycle(ownProps, lifecycle);
      const mappedProps = useMappedProps(store, mapToProps, paths)!;

      useLifecycle(store, setupFn, cleanupFn, deps);

      const fetchConfig: FetchConfig<typeof store> = {
        fetchFn, deps,
        loadingComponent: lifecycle.loading,
        errorComponent: lifecycle.error,
      };
      const asyncState = useFetchLifecycle(store, fetchConfig);

      const guard = renderFetchGuard(asyncState, fetchConfig);
      if (guard) { return guard; }

      const inner = createElement(Component, {
        ...ownProps,
        ...mappedProps,
        ...(lifecycle.fetch ? asyncState : {}),
        ref,
      } as unknown as P);

      return wrapWithTemplate(inner, config?.template as React.ComponentType<any> | undefined, mappedProps);
    });

    Connected.displayName = `Connect(${Component.displayName || Component.name || "Component"})`;
    return Connected as unknown as React.FC<Omit<P, keyof MappedProps>>;
  }

  /** Create a component-scoped store: instantiated on mount, destroyed on unmount. */
  static scoped<
    S extends ReactSnapStore<any, any>,
    P extends object,
    MappedProps extends Record<string, unknown>,
    Params extends OwnProps = OwnProps,
  >(
    Component: React.ComponentType<P>,
    config: ScopedFetchConfig<S, MappedProps, Omit<P, keyof MappedProps | "status" | "error">, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps | "status" | "error">>;
  /** Create a component-scoped store with props mapping only (no fetch). */
  static scoped<
    S extends ReactSnapStore<any, any>,
    P extends object,
    MappedProps extends Record<string, unknown>,
    Params extends OwnProps = OwnProps,
  >(
    Component: React.ComponentType<P>,
    config: ScopedConfig<S, MappedProps, Omit<P, keyof MappedProps>, Params> & Compatible<P, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps>>;
  static scoped<
    S extends ReactSnapStore<any, any>,
    P extends object,
    MappedProps extends Record<string, unknown>,
  >(
    Component: React.ComponentType<P>,
    config: ScopedConfig<S, MappedProps>,
  ): React.FC<Omit<P, keyof MappedProps>> {
    const lifecycle = captureLifecycle(config);
    const Scoped = forwardRef<unknown, Omit<P, keyof MappedProps>>(function Scoped(ownProps, ref) {
      const [store, setStore] = useState<S | null>(null);

      const bound = useBoundLifecycle(ownProps, lifecycle);
      const deps = [...(bound.deps ?? []), store];
      const mappedProps = useMappedProps(store, config.props);
      useLifecycle(store as S, store ? bound.setupFn : undefined, store ? bound.cleanupFn : undefined, deps, true);

      // Register destruction after lifecycle cleanup. Creating in an effect
      // pairs every instance with destruction even during StrictMode probes.
      useEffect(() => {
        const newStore = config.factory();
        setStore(newStore);
        return () => newStore.destroy();
      }, []);

      const fetchFn = store ? bound.fetchFn : undefined;
      const fetchConfig: FetchConfig<S> = {
        fetchFn, deps,
        loadingComponent: lifecycle.loading,
        errorComponent: lifecycle.error,
      };
      const asyncState = useFetchLifecycle(store as S, fetchConfig);

      if (!store || !mappedProps) {
        return lifecycle.loading ? createElement(lifecycle.loading) : null;
      }

      const guard = renderFetchGuard(asyncState, fetchConfig);
      if (guard) { return guard; }

      const inner = createElement(Component, {
        ...ownProps,
        ...mappedProps,
        ...(lifecycle.fetch ? asyncState : {}),
        ref,
      } as unknown as P);

      return wrapWithTemplate(inner, config.template, mappedProps);
    });

    Scoped.displayName = `Scoped(${Component.displayName || Component.name || "Component"})`;
    return Scoped as unknown as React.FC<Omit<P, keyof MappedProps>>;
  }
}
