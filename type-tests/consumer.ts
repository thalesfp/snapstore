import { createStore } from "@snapstore/core";
import { SnapStore } from "@snapstore/react";
import { createUrlParams } from "@snapstore/url";
import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";

// Compile against the package entry points a consumer would resolve.
type Tree = { id: string; parent?: Tree; children: Tree[] };
const tree = createStore<Tree>({ id: "root", children: [] });
const id: string = tree.get("id");
tree.set("children.0.id", id);
tree.set("parent.id", id);
tree.set("children.length", 0);
const child: string | undefined = tree.get("children.0.id");
// @ts-expect-error An optional parent might be absent.
const parent: string = tree.get("parent.id");
// @ts-expect-error Array methods are not state paths.
tree.set("children.map", () => []);
// @ts-expect-error Nested array writes are typed.
tree.set("children.0.id", 123);

const schema = z.object({ name: z.string().transform(name => name.length) });
const form = new SnapFormStore(schema, { name: "Sue" });
form.setValue("name", "Jane");
const output: number | undefined = form.validate()?.name;
form.submit("save", async values => {
  values.name.toFixed();
  // @ts-expect-error The submitted name has been transformed.
  values.name.toUpperCase();
});
// @ts-expect-error A non-transforming form cannot promise a transformed value.
new SnapFormStore<{ name: string }>(schema, { name: "Sue" });

const store = new SnapStore({ name: 1 });
const view = (_props: { name: string }) => null;
// @ts-expect-error An injected number is incompatible with the view.
store.connect(view, { select: ["name"] });
// @ts-expect-error Mappers must provide compatible view props.
store.connect(view, () => ({ name: 1 }));
// @ts-expect-error Config mappers must provide compatible view props.
store.connect(view, { props: () => ({ name: 1 }) });
// @ts-expect-error Callback selectors must provide compatible view props.
store.connect(view, { select: pick => ({ name: pick("name") }) });
// @ts-expect-error Scoped mappers must provide compatible view props.
SnapStore.scoped(view, { factory: () => store, props: () => ({ name: 1 }) });

const urlParams = createUrlParams<{ filter?: string }>();
store.connect((_props: { name: number }) => null, {
  select: ["name"],
  urlParams,
  setup: (_store, _props, params) => {
    const filter: string | undefined = params.filter;
    // @ts-expect-error The source defines no page parameter.
    params.page;
  },
});

const numericView = (_props: { name: number; id: string }) => null;
const connected = store.connect(numericView, {
  props: s => s.getSnapshot(),
  urlParams,
  deps: (own, params) => [own.id, params.filter],
  fetch: async (_store, own, params) => {
    const id: string = own.id;
    const filter: string | undefined = params.filter;
  },
});
connected({ id: "1" });
// @ts-expect-error The parent must still supply its own id.
connected({});

SnapStore.scoped(numericView, {
  factory: () => store,
  props: s => s.getSnapshot(),
  urlParams,
  setup: (_store, own, params) => {
    const id: string = own.id;
    const filter: string | undefined = params.filter;
  },
});

import { connect } from "@snapstore/react";
import { SnapStore as CoreStore, type Subscribable } from "@snapstore/core";

const plain = new CoreStore({ rows: [{ id: 2 }] });
const source: Subscribable<{ rows: { id: number }[] }> = plain;
// @ts-expect-error Public snapshots are deeply readonly.
source.getSnapshot().rows[0].id++;
// @ts-expect-error Raw getters protect nested arrays.
tree.get("children").push({ id: "a", children: [] });
// @ts-expect-error The full snapshot is protected.
plain.getSnapshot().rows.pop();
tree.set("children", rows => {
  // @ts-expect-error Updaters must not mutate the old array.
  rows.reverse();
  return [...rows];
});

const multi = connect((_props: { id: string; n: number; save(): void }) => null, {
  stores: { plain, local: () => new CoreStore({ saved: false }) },
  select: ({ plain }) => ({ n: plain.getSnapshot().rows.length }),
  actions: ({ local }) => ({ save: () => local.resetStatus() }),
  deps: own => [own.id],
});
multi({ id: "1" });
// @ts-expect-error Missing own prop.
multi({});
// @ts-expect-error Injected props have to match the view.
connect(view, { stores: { plain }, select: () => ({ name: 42 }) });

type Entries = { items: { tags: string[] }[] };
class List extends CoreStore<Entries> {
  constructor(source: CoreStore<Entries>) {
    super({ items: [] });
    this.derive("items", source, s => s.items);
    this.state.set("items", source.getSnapshot().items);
    // @ts-expect-error The inner elements still need to be strings.
    this.state.set("items", [{ tags: [123] }]);
  }
  watch(id: number) { return id; }
  onStatusChange(name: string) { return name; }
  run(): Promise<number | undefined> {
    return this.api.fetch({ key: "load", fn: async () => 42 });
  }
  unkeyed(): Promise<number> {
    return this.api.fetch({ fn: async () => 42 });
  }
}
