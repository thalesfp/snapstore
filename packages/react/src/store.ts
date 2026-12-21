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

/** Full connect config with required `fetch` for async data loading on mount. */
export interface ConnectConfig<S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * Map store state to component props. Called on every store change.
   * @example props: store => ({ todos: store.getSnapshot().todos })
   */
  props: (store: S) => MappedProps;
  /**
   * Sync side-effect called on mount and whenever `deps` change.
   * Runs before `fetch`. Use for imperative setup like setting store values from props.
   * @example setup: (store, ownProps) => store.setFilter(ownProps.initialFilter)
   */
  setup?: (store: S, props: Own, params: Params) => void;
  /**
   * Async function called on mount and whenever `deps` change.
   * Automatically tracks loading/error status — use `loading` and `error` to render UI for each state.
   * @example fetch: store => store.fetchTodos()
   */
  fetch: (store: S, props: Own, params: Params) => Promise<FetchResult>;
  /**
   * Parse URL search params and pass them as the `params` argument to `fetch`, `setup`, and `deps`.
   * @example urlParams: { filter: "string" }  // ?filter=active → params.filter === "active"
   */
  urlParams?: UrlParams<Params>;
  /**
   * Called on unmount. Use to cancel subscriptions or reset store state.
   * @example cleanup: store => store.resetStatus()
   */
  cleanup?: (store: S, props: Own) => void;
  /**
   * Dependency array factory. When any returned value changes, `fetch` and `setup` re-run.
   * @example deps: (ownProps, params) => [params.filter]
   */
  deps?: (props: Own, params: Params) => unknown[];
  /**
   * Component rendered while `fetch` is in progress (status is `"loading"`).
   * @example loading: () => <Spinner />
   */
  loading?: React.ComponentType;
  /**
   * Component rendered when `fetch` fails (status is `"error"`). Receives the error message.
   * @example error: ({ error }) => <p>Failed: {error}</p>
   */
  error?: React.ComponentType<{ error: string }>;
  /**
   * Wrapper component around the connected component. Receives mapped props and `children`.
   * @example template: AppLayout  // wraps the connected component in AppLayout
   */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
}

/** Connect config with props mapping only — no async `fetch`, so no loading/error states. */
export interface ConnectPropsConfig<S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> {
  /** Map store state to component props. Called on every store change. */
  props: (store: S) => MappedProps;
  /** Sync side-effect called on mount and whenever `deps` change. */
  setup?: (store: S, props: Own, params: Params) => void;
  /** Parse URL search params and pass them as `params` to `setup` and `deps`. */
  urlParams?: UrlParams<Params>;
  /** Called on unmount. Use to cancel subscriptions or reset store state. */
  cleanup?: (store: S, props: Own) => void;
  /** Dependency array factory. When any returned value changes, `setup` re-runs. */
  deps?: (props: Own, params: Params) => unknown[];
  /** Wrapper component around the connected component. Receives mapped props and `children`. */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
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
export interface SelectConnectConfig<T extends object, S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * Granular path-based selector. Use `pick("path")` to subscribe to specific state paths.
   * @example select: pick => ({ name: pick("user.name"), todos: pick("todos") })
   */
  select: (pick: PickFn<T>) => MappedProps;
  /**
   * Async function called on mount and whenever `deps` change.
   * When provided, enables `loading` and `error` UI.
   * @example fetch: store => store.fetchTodos()
   */
  fetch?: (store: S, props: Own, params: Params) => Promise<FetchResult>;
  /** Parse URL search params and pass them as `params` to `fetch`, `setup`, and `deps`. */
  urlParams?: UrlParams<Params>;
  /** Sync side-effect called on mount and whenever `deps` change. Runs before `fetch`. */
  setup?: (store: S, props: Own, params: Params) => void;
  /** Called on unmount. Use to cancel subscriptions or reset store state. */
  cleanup?: (store: S, props: Own) => void;
  /** Dependency array factory. When any returned value changes, `setup` (and `fetch`, if provided) re-run. */
  deps?: (props: Own, params: Params) => unknown[];
  /** Component rendered while `fetch` is in progress (status is `"loading"`). */
  loading?: React.ComponentType;
  /** Component rendered when `fetch` fails (status is `"error"`). Receives the error message. */
  error?: React.ComponentType<{ error: string }>;
  /** Wrapper component around the connected component. Receives mapped props and `children`. */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
}

/** `SelectConnectConfig` variant where `fetch` is required — enables loading/error UI. */
export interface SelectFetchConnectConfig<T extends object, S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> extends SelectConnectConfig<T, S, MappedProps, Own, Params> {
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
  Params extends Record<string, unknown> = Record<string, unknown>,
> {
  select: [...Keys];
  fetch?: (store: S, props: Own, params: Params) => Promise<FetchResult>;
  urlParams?: UrlParams<Params>;
  setup?: (store: S, props: Own, params: Params) => void;
  cleanup?: (store: S, props: Own) => void;
  deps?: (props: Own, params: Params) => unknown[];
  loading?: React.ComponentType;
  error?: React.ComponentType<{ error: string }>;
  template?: React.ComponentType<Pick<Snapshot<T>, Keys[number]> & { children: React.ReactNode }>;
}

/** `SelectArrayConnectConfig` variant where `fetch` is required — enables loading/error UI. */
export interface SelectArrayFetchConnectConfig<
  T extends object,
  S,
  Keys extends readonly (keyof T & string)[],
  Own = OwnProps,
  Params extends Record<string, unknown> = Record<string, unknown>,
> extends SelectArrayConnectConfig<T, S, Keys, Own, Params> {
  fetch: (store: S, props: Own, params: Params) => Promise<FetchResult>;
}

/**
 * Connect config for component-scoped stores. Each mount creates a fresh store instance via `factory`.
 * The store is destroyed on unmount.
 */
export interface ScopedConfig<S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * Factory function that creates a new store instance. Called once per component mount.
   * @example factory: () => new TodoStore()
   */
  factory: () => S;
  /** Map store state to component props. Called on every store change. */
  props: (store: S) => MappedProps;
  /**
   * Async function called on mount and whenever `deps` change.
   * When provided, enables `loading` and `error` UI.
   * @example fetch: store => store.fetchTodos()
   */
  fetch?: (store: S, ownProps: Own, params: Params) => Promise<FetchResult>;
  /** Parse URL search params and pass them as `params` to `fetch`, `setup`, and `deps`. */
  urlParams?: UrlParams<Params>;
  /** Sync side-effect called on mount and whenever `deps` change. Runs before `fetch`. */
  setup?: (store: S, ownProps: Own, params: Params) => void;
  /** Called on unmount. Use to cancel subscriptions or reset store state. */
  cleanup?: (store: S, ownProps: Own) => void;
  /** Dependency array factory. When any returned value changes, `setup` (and `fetch`, if provided) re-run. */
  deps?: (ownProps: Own, params: Params) => unknown[];
  /** Component rendered while `fetch` is in progress (status is `"loading"`). */
  loading?: React.ComponentType;
  /** Component rendered when `fetch` fails (status is `"error"`). Receives the error message. */
  error?: React.ComponentType<{ error: string }>;
  /** Wrapper component around the connected component. Receives mapped props and `children`. */
  template?: React.ComponentType<MappedProps & { children: React.ReactNode }>;
}

/** `ScopedConfig` variant where `fetch` is required — enables loading/error UI. */
export interface ScopedFetchConfig<S, MappedProps, Own = OwnProps, Params extends Record<string, unknown> = Record<string, unknown>> extends ScopedConfig<S, MappedProps, Own, Params> {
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

interface LifecycleConfig<S> {
  fetchFn?: (store: S, props: OwnProps, params: Record<string, unknown>) => Promise<FetchResult>;
  getParams: () => Record<string, unknown>;
  urlParamsSource?: Subscribable<Record<string, unknown>>;
  setupFn?: (store: S, props: OwnProps, params: Record<string, unknown>) => void;
  cleanupFn?: (store: S, props: OwnProps) => void;
  depsFn?: (props: OwnProps, params: Record<string, unknown>) => unknown[];
  loadingComponent?: React.ComponentType;
  errorComponent?: React.ComponentType<{ error: string }>;
}

// Public config interfaces use narrower Own/Params types for callbacks,
// but LifecycleConfig erases them to OwnProps/Record<string,unknown>.
// Call sites cast to ConnectLifecycleInput to bridge the variance gap.
// This is safe because bindLifecycle passes the actual ownProps unchanged.
interface ConnectLifecycleInput<S> {
  fetch?: LifecycleConfig<S>["fetchFn"];
  urlParams?: UrlParams<Record<string, unknown>>;
  setup?: LifecycleConfig<S>["setupFn"];
  cleanup?: LifecycleConfig<S>["cleanupFn"];
  deps?: LifecycleConfig<S>["depsFn"];
  loading?: React.ComponentType;
  error?: React.ComponentType<{ error: string }>;
}

function buildLifecycleConfig<S>(config: ConnectLifecycleInput<S>): LifecycleConfig<S> {
  const up = config.urlParams;
  return {
    fetchFn: config.fetch,
    getParams: up ? () => up.getSnapshot() : noopGetSnapshot,
    urlParamsSource: up,
    setupFn: config.setup,
    cleanupFn: config.cleanup,
    depsFn: config.deps,
    loadingComponent: config.loading,
    errorComponent: config.error,
  };
}

const emptyParams: Record<string, unknown> = {};
const noopSubscribe = () => () => {};
const noopGetSnapshot = () => emptyParams;

function useUrlParams(source: Subscribable<Record<string, unknown>> | undefined): void {
  const subscribe = useCallback(
    (cb: () => void) => source ? source.subscribe(cb) : noopSubscribe(),
    [source],
  );
  const snapshot = useCallback(
    () => source ? source.getSnapshot() : emptyParams,
    [source],
  );
  useSyncExternalStore(subscribe, snapshot, noopGetSnapshot);
}

function bindLifecycle<S>(ownProps: Record<string, unknown>, config: LifecycleConfig<S>) {
  const own = ownProps as OwnProps;
  const params = config.getParams();
  const deps = config.depsFn ? config.depsFn(own, params) : undefined;

  const wrapFetch = config.fetchFn;
  const wrapSetup = config.setupFn;
  const wrapCleanup = config.cleanupFn;

  const fetchFn = wrapFetch
    ? (s: S) => { return wrapFetch(s, own, params); }
    : undefined;
  const setupFn = wrapSetup
    ? (s: S) => { wrapSetup(s, own, params); }
    : undefined;
  const cleanupFn = wrapCleanup
    ? (s: S) => { wrapCleanup(s, own); }
    : undefined;

  return { deps, fetchFn, setupFn, cleanupFn };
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

    const lcConfig = buildLifecycleConfig((config ?? {}) as ConnectLifecycleInput<typeof store>);
    const Connected = forwardRef<unknown, Omit<P, keyof MappedProps>>(function Connected(ownProps, ref) {
      useUrlParams(lcConfig.urlParamsSource);
      const { deps, fetchFn, setupFn, cleanupFn } = bindLifecycle(ownProps as OwnProps, lcConfig);
      const mappedProps = useMappedProps(store, mapToProps, paths)!;

      useLifecycle(store, setupFn, cleanupFn, deps);

      const fetchConfig: FetchConfig<typeof store> = {
        fetchFn, deps,
        loadingComponent: lcConfig.loadingComponent,
        errorComponent: lcConfig.errorComponent,
      };
      const asyncState = useFetchLifecycle(store, fetchConfig);

      const guard = renderFetchGuard(asyncState, fetchConfig);
      if (guard) { return guard; }

      const inner = createElement(Component, {
        ...ownProps,
        ...mappedProps,
        ...(lcConfig.fetchFn ? asyncState : {}),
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
    const lcConfig = buildLifecycleConfig(config as ConnectLifecycleInput<S>);

    const Scoped = forwardRef<unknown, Omit<P, keyof MappedProps>>(function Scoped(ownProps, ref) {
      const [store, setStore] = useState<S | null>(null);
      useUrlParams(lcConfig.urlParamsSource);

      const bound = bindLifecycle(ownProps as OwnProps, lcConfig);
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
        loadingComponent: lcConfig.loadingComponent,
        errorComponent: lcConfig.errorComponent,
      };
      const asyncState = useFetchLifecycle(store as S, fetchConfig);

      if (!store || !mappedProps) {
        return lcConfig.loadingComponent ? createElement(lcConfig.loadingComponent) : null;
      }

      const guard = renderFetchGuard(asyncState, fetchConfig);
      if (guard) { return guard; }

      const inner = createElement(Component, {
        ...ownProps,
        ...mappedProps,
        ...(lcConfig.fetchFn ? asyncState : {}),
        ref,
      } as unknown as P);

      return wrapWithTemplate(inner, config.template, mappedProps);
    });

    Scoped.displayName = `Scoped(${Component.displayName || Component.name || "Component"})`;
    return Scoped as unknown as React.FC<Omit<P, keyof MappedProps>>;
  }
}
