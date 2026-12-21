import { asyncStatus, type OperationState } from "./types.js";

export type Strategy = "latest" | "ignore" | "parallel" | "queue";
export type ItemId = string | number;
export interface OperationOptions<K extends string> {
  key?: K;
  itemId?: ItemId;
  strategy?: Strategy;
}
export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: Error }
  | { ok: false; reason: "ignored" | "superseded" | "cancelled" };

export interface OperationContext {
  readonly signal: typeof globalThis extends { AbortSignal: { prototype: infer S } } ? S : { readonly aborted: boolean };
  isStale(): boolean;
  /** Mark a domain or transport error as an expected outcome. Other throws propagate. */
  fail(error: unknown): never;
  commit(write: () => void): void;
}

export interface Status extends OperationState {
  readonly pendingCount: number;
  readonly errorCount: number;
  readonly isLoading: boolean;
  readonly hasErrors: boolean;
}

class Failure {
  constructor(readonly error: Error) {}
}

function summary(pending: number, failures: number, error: string | null, ready: boolean, previous?: Status): Status {
  const status = asyncStatus(pending ? "loading" : failures ? "error" : ready ? "ready" : "idle");
  if (previous?.status === status && previous.pendingCount === pending &&
    previous.errorCount === failures && previous.error === error) return previous;
  return Object.freeze({
    status,
    error, pendingCount: pending, errorCount: failures, isLoading: pending > 0, hasErrors: failures > 0,
  });
}
const idle = summary(0, 0, null, false);

interface Job {
  start(): void;
  stop(reason: "cancelled" | "superseded"): void;
}
class Lane {
  active = new Set<Job>();
  waiting: Job[] = [];
  status = idle;
  successes = 0;
  errors = 0;
  error: string | null = null;
  get size() { return this.active.size + this.waiting.length; }

  clearErrors() {
    this.errors = 0;
    this.error = null;
  }

  detach() {
    const jobs = [...this.active, ...this.waiting];
    this.active.clear();
    this.waiting = [];
    return jobs;
  }
}

class Group {
  lanes = new Map<ItemId | undefined, Lane>();
  status = idle;
  update(lane?: Lane) {
    if (lane) lane.status = summary(lane.size, lane.errors, lane.error, lane.successes > 0, lane.status);
    if (this.lanes.size === 1) {
      this.status = this.lanes.values().next().value!.status;
      return;
    }
    let pending = 0, failures = 0, ready = false;
    let error: string | null = null;
    for (const entry of this.lanes.values()) {
      pending += entry.size;
      failures += entry.errors;
      error ??= entry.error;
      ready ||= entry.successes > 0;
    }
    this.status = summary(pending, failures, error, ready, this.status);
  }
}

export class Operations<K extends string> {
  private groups = new Map<K, Group>();
  private unkeyed = new Lane();
  private disposed = false;

  constructor(private notify: () => void) {}

  get(key: K, itemId?: ItemId): Status {
    const group = this.groups.get(key);
    return (itemId === undefined ? group?.status : group?.lanes.get(itemId)?.status) ?? idle;
  }

  reset(key?: K, itemId?: ItemId): void {
    if (this.disposed) return;
    const cancelled = key === undefined && itemId === undefined ? this.unkeyed.detach() : [];
    const groups = key === undefined ? [...this.groups.keys()] : [key];
    let changed = false;
    for (const name of groups) {
      const group = this.groups.get(name);
      if (!group) continue;
      for (const [id, lane] of group.lanes) {
        if (itemId !== undefined && id !== itemId) continue;
        changed = true;
        group.lanes.delete(id);
        cancelled.push(...lane.detach());
      }
      if (!group.lanes.size) this.groups.delete(name);
      else if (changed) group.update();
    }
    for (const job of cancelled) job.stop("cancelled");
    if (changed && !this.disposed) this.notify();
  }

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    const jobs = this.unkeyed.detach();
    for (const group of this.groups.values()) {
      for (const lane of group.lanes.values()) jobs.push(...lane.detach());
    }
    this.groups.clear();
    for (const job of jobs) job.stop("cancelled");
  }

  run<R>(options: OperationOptions<K>, work: (context: OperationContext) => Promise<R> | R): Promise<Result<R>> {
    if (this.disposed) return Promise.resolve({ ok: false, reason: "cancelled" });
    const { key, itemId, strategy = key === undefined ? "parallel" : "latest" } = options;
    let group: Group | undefined;
    let lane = this.unkeyed;
    if (key !== undefined) {
      group = this.groups.get(key) ?? new Group();
      this.groups.set(key, group);
      lane = group.lanes.get(itemId) ?? new Lane();
      group.lanes.set(itemId, lane);
    }
    if (strategy === "ignore" && lane.size) return Promise.resolve({ ok: false, reason: "ignored" });
    const replaced = strategy === "latest" ? lane.detach() : [];
    if (!lane.size) {
      lane.clearErrors();
      lane.successes = 0;
    }

    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      const errors: unknown[] = [];
      const publish = () => {
        if (!group || this.disposed) return;
        group.update(lane);
        try { this.notify(); } catch (error) { errors.push(error); }
      };
      const stale = () => this.disposed || !lane.active.has(job);
      const context: OperationContext = {
        signal: controller.signal,
        isStale: stale,
        fail(error) { throw new Failure(error instanceof Error ? error : new Error(String(error))); },
        commit(write) { if (!stale()) write(); },
      };
      const execute = async () => {
        if (stale()) return; // A loading subscriber can reset or destroy the store.
        let result: Result<R> | undefined;
        try {
          const data = await work(context);
          if (stale()) return;
          result = { ok: true, data };
          lane.successes++;
        } catch (failure) {
          if (stale()) return;
          if (failure instanceof Failure) {
            result = { ok: false, error: failure.error };
            lane.errors++;
            lane.error = failure.error.message;
            if (errors.length) errors.unshift(failure.error);
          } else errors.push(failure);
        }
        lane.active.delete(job);
        const next = !lane.active.size ? lane.waiting.shift() : undefined;
        if (next) {
          lane.clearErrors();
          lane.active.add(next);
        }
        publish();
        if (errors.length > 1) reject(new AggregateError(errors, "Operation and subscriber failed"));
        else if (errors.length) reject(errors[0]);
        else resolve(result!);
        next?.start();
      };
      const job: Job = {
        start: () => { void execute(); },
        stop(reason) {
          resolve({ ok: false, reason });
          controller.abort();
        },
      };

      const queued = strategy === "queue" && lane.size > 0;
      if (queued) lane.waiting.push(job);
      else lane.active.add(job);
      for (const old of replaced) old.stop("superseded");
      if (!queued && stale()) return;
      publish();
      if (!queued) job.start();
    });
  }
}
