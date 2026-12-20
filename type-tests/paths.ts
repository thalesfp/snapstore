import { createStore, SnapStore, type DotPaths, type GetByPath, type RawStore } from "@snapstore/core";

type State = {
  user?: { name: string; nick?: string };
  items: { id: number }[];
  tuple: readonly [string, number];
};
const store = createStore<State>({ items: [], tuple: ["x", 1] });
store.set("user.name", old => old ?? "Ada");
store.set("user.nick", undefined);
store.set("items.0.id", old => (old ?? 0) + 1);
const length: 2 = store.get("tuple.length");
const coordinate: number = store.get("tuple.1");
// @ts-expect-error A missing parent does not make its required leaf optional.
store.set("user.name", undefined);
// @ts-expect-error Updaters must return a valid name.
store.set("user.name", prev => prev);
// @ts-expect-error An absent entry can be read but undefined cannot be written.
store.set("items.0", undefined);
// @ts-expect-error Required fields stay required when reached via an index.
store.set("items.0.id", undefined);
// @ts-expect-error An updater input may be undefined when the item is missing.
store.set("items.0.id", (prev: number) => prev + 1);
// @ts-expect-error Indices are unsigned.
store.set("items.-1.id", 3);
// @ts-expect-error Indices cannot have leading zeroes.
store.get("items.01.id");
// @ts-expect-error Exponent notation does not name an array index.
store.set("items.1e1.id", 3);
// @ts-expect-error Tuples have a fixed set of indices.
store.get("tuple.2");

class Example extends SnapStore<State> {
  update() {
    this.state.set("user.name", "Jane");
    // @ts-expect-error Class-based accessors have the same write contract.
    this.state.set("user.name", undefined);
    // @ts-expect-error The updater may read undefined but cannot store it.
    this.state.set("items.0.id", () => undefined);
  }
}

const deep = createStore({ a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } });
const value: number = deep.get("a.b.c.d.e.f.g.h.i");
deep.set("a.b.c.d.e.f.g.h.i", value + 1);

// Consumers can still implement the 0.11.0 RawStore contract.
const { get, set, getSnapshot, subscribe, computed, batch, notify, reset, destroy } = createStore({ x: 1 });
const custom: RawStore<{ x: number }> = {
  get, set, getSnapshot, subscribe, computed, batch, notify, reset, destroy,
};

// Keep interpolated numeric indices usable. The runtime checks the actual index.
declare const index: number;
const dynamicId: number | undefined = store.get(`items.${index}.id`);
store.set(`items.${index}.id`, 2);
type Chain = { id: string; parent?: Chain };
const chain = createStore<Chain>({ id: "a" });
const ancestor: string | undefined = chain.get("parent.parent.parent.parent.parent.parent.parent.id");

// Pre-existing forwarding helpers accepting DotPaths must still compile.
function read<T extends object, const P extends DotPaths<T>>(source: RawStore<T>, path: P): GetByPath<T, P> {
  return source.get(path);
}
const forwarded: number | undefined = read(store, "items.0.id");
// @ts-expect-error A decimal point is a path separator, not part of an index.
store.set("items.1.5.id", 3);
