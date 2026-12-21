// @vitest-environment node
import { it, expect, vi } from "vitest";
import { TodoEditorStore } from "./TodoEditorStore";
import { TodoInputStore } from "./TodoInputStore";
import { TodoStore } from "./TodoStore";

for (const newer of [false, true]) {
  it.each([true, false])("replays duplicate, response %s and retry, newer draft " + newer, async ok => {
    vi.resetModules();
    const model = await import("../../../../verification/editor.tla");
    let reply!: () => void;
    const request = vi.fn().mockReturnValueOnce(new Promise((resolve, reject) => {
      reply = () => ok ? resolve({}) : reject(Error("offline"));
    })).mockResolvedValue({});
    const todos = new TodoStore({ httpClient: { request } });
    todos.setTodos([{ id: "1", text: "saved", completed: false }]);
    const editor = new TodoEditorStore(todos);
    editor.open("1");
    const compare = () => {
      expect(editor.getSnapshot().draft).toBe(model.draft ? String(model.draft) : "");
      expect(editor.getSnapshot().editing).toBe(model.editing);
      expect(Boolean(editor.getSnapshot().error)).toBe(model.failed);
      expect(todos.getStatus("edit", "1").isLoading).toBe(Boolean(model.pending));
    };
    compare();
    model.submit();
    const call = editor.save("1");
    model.submit();
    expect(await editor.save("1")).toEqual({ ok: false, reason: "ignored" });
    expect(request).toHaveBeenCalledOnce();
    compare();
    if (newer) {
      model.edit();
      editor.change("2");
      compare();
    }
    model.reply(ok);
    reply();
    expect((await call).ok).toBe(ok);
    compare();
    expect(todos.filteredTodos[0].text).toBe(ok ? "1" : "saved");
    if (model.editing) {
      model.submit();
      await editor.save("1");
      model.reply(true);
      compare();
    }
    expect(todos.filteredTodos[0].text).toBe(newer ? "2" : "1");
  });
}

it("preserves a new input draft and suppresses duplicate creation", async () => {
  const request = vi.fn().mockResolvedValue({ id: "1", text: "A", completed: false });
  const todos = new TodoStore({ httpClient: { request } });
  const form = new TodoInputStore(todos);
  form.setValue("text", "A");
  const save = form.submitTodo();
  void form.submitTodo();
  form.setValue("text", "B");
  await save;
  expect(request).toHaveBeenCalledOnce();
  expect(form.values.text).toBe("B");
});

it("never shows a failed earlier session in a reopened editor", async () => {
  const request = vi.fn().mockRejectedValue(Error("late error"));
  const todos = new TodoStore({ httpClient: { request } });
  todos.setTodos([{ id: "1", text: "initial", completed: false }]);
  const editor = new TodoEditorStore(todos);
  editor.open("first");
  const pending = editor.save("1");
  editor.cancel();
  editor.open("second");
  await pending;
  expect(editor.getSnapshot()).toEqual({ draft: "second", editing: true, error: null });
});
