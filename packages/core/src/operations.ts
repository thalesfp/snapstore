import { asyncStatus, type AsyncStatusValue, type OperationState } from "./types.js";

function operationState(status: AsyncStatusValue, error: string | null = null): OperationState {
  return Object.freeze({ status: asyncStatus(status), error });
}

const idle = operationState("idle");

export class Operations<K extends string> {
  private current = new Map<K, OperationState>();

  constructor(private notify: () => void) {}

  get(key: K): OperationState {
    return this.current.get(key) ?? idle;
  }

  reset(key?: K): void {
    if (key === undefined) {
      if (!this.current.size) return;
      this.current.clear();
    } else if (!this.current.delete(key)) {
      return;
    }
    this.notify();
  }

  async run<R>(key: K | undefined, work: (isStale: () => boolean) => Promise<R>): Promise<R | undefined> {
    if (key === undefined) return work(() => false);

    // Each immutable loading state is also a unique token. Resetting a key
    // invalidates its pending work without retaining a generation counter.
    const pending = operationState("loading");
    const stale = () => this.current.get(key) !== pending;
    const observerErrors: unknown[] = [];
    const publish = (state: OperationState) => {
      this.current.set(key, state);
      try { this.notify(); } catch (error) { observerErrors.push(error); }
    };

    publish(pending);
    let result: R;
    try {
      result = await work(stale);
    } catch (error) {
      if (stale()) return undefined;
      publish(operationState("error", error instanceof Error ? error.message : "Unknown error"));
      if (observerErrors.length) {
        throw new AggregateError([error, ...observerErrors], "Operation and subscriber failed");
      }
      throw error;
    }
    if (stale()) return undefined;
    publish(operationState("ready"));
    // Notify all subscribers, then surface their failure without changing
    // the outcome of work that already completed.
    if (observerErrors.length) throw observerErrors[0];
    return result;
  }
}
