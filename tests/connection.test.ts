import { Component, createElement as h, StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { SnapStore, computed } from "@snapstore/core";
import { connect } from "@snapstore/react";
import { createUrlParams } from "@snapstore/url";

class Shared extends SnapStore<{ owner: boolean; user: boolean; admin: boolean }> {
  calculate = vi.fn(() => this.state.get("admin") || this.state.get("owner") === this.state.get("user"));
  allowed = computed(this.calculate);
  flip(key: "owner" | "user" | "admin") { this.state.set(key, old => !old); }
  load() { return this.api.run({ key: "load" }, ctx => ctx.fail("offline")); }
}
class Editor extends SnapStore<{ edits: number }> {
  edit() { this.state.set("edits", n => n + 1); }
  override destroy = vi.fn(() => super.destroy());
}

it.each([1, 2] as const)("replays reactive branches and unmounts row %i first", async first => {
  vi.resetModules();
  const model = await import("../verification/reactivity.tla");
  const shared = new Shared({ owner: false, user: false, admin: false }, { autoBatch: false });
  const editors: Editor[] = [];
  const actions: (() => void)[] = [];
  const Row = connect(({ allowed, edits, edit }: { allowed: boolean; edits: number; edit(): void }) => {
    actions.push(edit);
    return h("button", { onClick: edit }, String(allowed) + edits);
  }, {
    stores: { shared, editor: () => {
      const editor = new Editor({ edits: 0 }, { autoBatch: false });
      editors.push(editor);
      return editor;
    } },
    select: ({ shared, editor }) => ({ allowed: shared.allowed.get(), edits: editor.getSnapshot().edits }),
    actions: ({ editor }) => ({ edit: () => editor.edit() }),
  });
  const pages = [render(h(Row)), render(h(Row))];
  const edit = actions[0];
  act(() => edit());
  pages[0].rerender(h(Row));
  expect(actions.at(-1)).toBe(edit);
  const check = () => {
    expect(pages[0].container.textContent).toBe(model.first ? String(model.firstValue) + "1" : "");
    expect(pages[1].container.textContent).toBe(model.second ? String(model.secondValue) + "0" : "");
  };
  function change(field: "admin" | "owner" | "user") {
    model.change(field);
    act(() => shared.flip(field));
    check();
  }
  check();
  change("admin");
  const reads = shared.calculate.mock.calls.length;
  change("owner");
  change("user");
  expect(shared.calculate).toHaveBeenCalledTimes(reads);
  model.unmount(first);
  pages[first - 1].unmount();
  expect(editors[first - 1].destroy).toHaveBeenCalledOnce();
  expect(editors[2 - first].destroy).not.toHaveBeenCalled();
  change("admin");
  change("owner");
  change("user");
  model.unmount(first === 1 ? 2 : 1);
  pages[2 - first].unmount();
  expect(editors[2 - first].destroy).toHaveBeenCalledOnce();
  const before = shared.calculate.mock.calls.length;
  change("owner");
  expect(shared.calculate).toHaveBeenCalledTimes(before);
  expect(shared.getSnapshot().owner).toBe(true);
});

it("renders shared stores on the server and observes status-only changes", async () => {
  const shared = new Shared({ owner: false, user: false, admin: false });
  const View = connect(({ phase }: { phase: string }) => h("b", null, phase), {
    stores: { shared }, select: ({ shared }) => ({ phase: shared.getStatus("load").status.value }),
  });
  expect(renderToString(h(View))).toBe("<b>idle</b>");
  const page = render(h(View));
  await act(async () => { await shared.load(); });
  expect(page.container.textContent).toBe("error");
});

it("respects typed failures, route changes and scoped cleanup in StrictMode", async () => {
  const stores: Editor[] = [];
  const load = vi.fn(async (id: string) => id === "a"
    ? { ok: false as const, error: Error("offline") } : { ok: true as const, data: id });
  const View = connect(({ id }: { id: string }) => h("b", null, id), {
    stores: { editor: () => {
      const editor = new Editor({ edits: 0 });
      stores.push(editor);
      return editor;
    } },
    select: () => ({}),
    fetch: (_, { id }) => load(id),
    deps: ({ id }) => [id],
    error: ({ error }) => h("b", null, error),
    loading: () => h("i", null, "loading"),
  });
  const view = (id: string) => h(StrictMode, null, h(View, { id }));
  const page = render(view("a"));
  expect(await page.findByText("offline")).toBeTruthy();
  page.rerender(view("b"));
  expect(page.container.textContent).toBe("loading");
  expect(await page.findByText("b")).toBeTruthy();
  page.unmount();
  const immediate = render(view("c"));
  immediate.unmount();
  await act(async () => {});
  expect(load.mock.calls).toEqual([["a"], ["b"]]);
  for (const store of stores) expect(store.destroy).toHaveBeenCalledOnce();
});

it("leaves shared work alive when its last view unmounts", async () => {
  let finish!: () => void;
  class Remote extends SnapStore<{ saved: boolean }> {
    save() {
      return this.api.run({ key: "save" }, async ctx => {
        await new Promise<void>(resolve => { finish = resolve; });
        ctx.commit(() => this.state.set("saved", true));
      });
    }
  }
  const remote = new Remote({ saved: false });
  const View = connect(({ saved }: { saved: boolean }) => h("b", null, String(saved)), {
    stores: { remote },
    select: ({ remote }) => ({ saved: remote.getSnapshot().saved }),
    fetch: ({ remote }) => remote.save(),
  });
  const page = render(h(View));
  await act(async () => {});
  expect(remote.getStatus("save").isLoading).toBe(true);
  page.unmount();
  finish();
  await act(async () => {});
  expect(remote.getSnapshot().saved).toBe(true);
  expect(remote.getStatus("save").status.isReady).toBe(true);
});

class Rows extends SnapStore<{ items: { name: string }[] }> {
  clear() { this.state.set("items", []); }
}

const missingRow = new Error("missing row");
function firstRow(rows: Rows) {
  return connect(({ name }: { name: string }) => h("b", null, name), {
    stores: { rows },
    select: ({ rows }) => {
      const item = rows.getSnapshot().items[0];
      if (!item) throw missingRow;
      return { name: item.name };
    },
  });
}

it.each([false, true])("reconciles the parent before surfacing a removed row error (batch %s)", async autoBatch => {
  vi.resetModules();
  const model = await import("../verification/row.tla");
  const rows = new Rows({ items: [{ name: "Ada" }] }, { autoBatch });
  const Row = firstRow(rows);
  const Parent = connect(({ count }: { count: number }) => count ? h(Row) : null, {
    stores: { rows }, select: ({ rows }) => ({ count: rows.getSnapshot().items.length }),
  });
  const page = render(h(Parent));
  expect(page.container.textContent).toBe("Ada");
  model.remove(true);
  if (autoBatch) model.notifyParent();
  model.notifyRow();
  if (!autoBatch) model.notifyParent();
  model.reconcile();
  await act(async () => { rows.clear(); });
  expect(page.container.textContent).toBe(model.mounted ? "Ada" : "");
  expect(model.boundary).toBe(false);
  page.unmount();
});

it("reports selector errors from a mounted row to its React error boundary", async () => {
  vi.resetModules();
  const model = await import("../verification/row.tla");
  class Boundary extends Component<{ children?: ReactNode }> {
    state = { failed: false };
    static getDerivedStateFromError(error: unknown) { return { failed: error === missingRow }; }
    render() { return this.state.failed ? "missing row" : this.props.children; }
  }
  const rows = new Rows({ items: [{ name: "Ada" }] }, { autoBatch: false });
  const page = render(h(Boundary, null, h(firstRow(rows))));
  const expected = (event: ErrorEvent) => { if (event.error === missingRow) event.preventDefault(); };
  window.addEventListener("error", expected);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    model.remove(false);
    model.notifyRow();
    model.notifyParent();
    model.reconcile();
    act(() => rows.clear());
    expect(page.container.textContent).toBe(model.boundary ? "missing row" : "Ada");
  } finally {
    window.removeEventListener("error", expected);
    log.mockRestore();
    page.unmount();
  }
});

it("subscribes to an external URL snapshot alongside tracked state and detaches on unmount", () => {
  const original = location.href;
  history.replaceState({}, "", "/?q=old");
  const params = createUrlParams<{ q: string }>();
  const editor = new Editor({ edits: 0 }, { autoBatch: false });
  const select = vi.fn(() => ({ label: params.getSnapshot().q + editor.getSnapshot().edits }));
  const View = connect(({ label }: { label: string }) => h("b", null, label), {
    stores: { params, editor }, select,
  });
  const page = render(h(View));
  try {
    expect(page.container.textContent).toBe("old0");
    act(() => history.replaceState({}, "", "/?q=new"));
    act(() => editor.edit());
    expect(page.container.textContent).toBe("new1");
    page.unmount();
    const reads = select.mock.calls.length;
    history.replaceState({}, "", "/?q=gone");
    editor.edit();
    expect(select).toHaveBeenCalledTimes(reads);
  } finally {
    params.destroy();
    history.replaceState({}, "", original);
  }
});

it("runs cleanup before scoped disposal on same-turn unmount", async () => {
  const trace: string[] = [];
  class Session extends SnapStore<object> {
    override destroy() { trace.push("destroy"); super.destroy(); }
  }
  const View = connect(() => null, {
    stores: { session: () => new Session({}) },
    select: () => ({}),
    cleanup: () => trace.push("cleanup"),
  });
  const page = render(h(View));
  page.unmount();
  await Promise.resolve();
  expect(trace).toEqual(["cleanup", "destroy"]);
});
