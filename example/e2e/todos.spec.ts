import { test, expect } from "@playwright/test";
import { login } from "./auth.setup";

test.beforeEach(async ({ page, request }) => {
  await request.post("/api/todos/reset");
  await request.post("/api/account/reset");
  await login(page);
});

test("app loads with initial todos and count", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Todos" })).toBeVisible();
  await expect(page.locator(".todo-item")).toHaveCount(3);
  await expect(page.locator(".todo-count")).toHaveText("2 items left");
});

test("add todo", async ({ page }) => {
  await page.getByPlaceholder("What needs to be done?").fill("Write E2E tests");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page.locator(".todo-item")).toHaveCount(4);
  await expect(page.locator(".todo-text").last()).toHaveText("Write E2E tests");
  await expect(page.getByPlaceholder("What needs to be done?")).toHaveValue("");
  await expect(page.locator(".todo-count")).toHaveText("3 items left");
});

test("toggle todo", async ({ page }) => {
  const secondTodo = page.locator(".todo-item").nth(1);
  await secondTodo.getByRole("checkbox").click();

  await expect(secondTodo).toHaveClass(/completed/);
  await expect(page.locator(".todo-count")).toHaveText("1 item left");

  await secondTodo.getByRole("checkbox").click();
  await expect(secondTodo).not.toHaveClass(/completed/);
  await expect(page.locator(".todo-count")).toHaveText("2 items left");
});

test("edit todo", async ({ page }) => {
  const firstTodoText = page.locator(".todo-text").first();
  await firstTodoText.dblclick();

  const editInput = page.locator(".edit-input").first();
  await expect(editInput).toBeVisible();
  await editInput.fill("Learn snapstate deeply");
  await editInput.press("Enter");

  await expect(page.locator(".todo-text").first()).toHaveText(
    "Learn snapstate deeply"
  );
});

test("edit todo twice", async ({ page }) => {
  const firstTodoText = page.locator(".todo-text").first();

  // First edit
  await firstTodoText.dblclick();
  const editInput = page.locator(".edit-input").first();
  await editInput.fill("First edit");
  await editInput.press("Enter");
  await expect(page.locator(".todo-text").first()).toHaveText("First edit");

  // Second edit on same item
  await page.locator(".todo-text").first().dblclick();
  const editInput2 = page.locator(".edit-input").first();
  await expect(editInput2).toBeVisible();
  await editInput2.fill("Second edit");
  await editInput2.press("Enter");
  await expect(page.locator(".todo-text").first()).toHaveText("Second edit");
});

test("edit cancel with Escape", async ({ page }) => {
  const firstTodoText = page.locator(".todo-text").first();
  await firstTodoText.dblclick();

  const editInput = page.locator(".edit-input").first();
  await editInput.clear();
  await editInput.fill("Something else");
  await editInput.press("Escape");

  await expect(page.locator(".todo-text").first()).toHaveText(
    "Learn snapstate"
  );
});

test("delete todo", async ({ page }) => {
  const firstTodo = page.locator(".todo-item").first();
  await firstTodo.locator(".delete-btn").click();

  await expect(page.locator(".todo-item")).toHaveCount(2);
  await expect(page.locator(".todo-count")).toHaveText("2 items left");
});

test("keyboard Delete during editing only sends a deletion", async ({ page, browserName }) => {
  const writes: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/todos/1")) writes.push(request.method());
  });
  const row = page.locator(".todo-item").first();
  await row.locator(".todo-text").press("Enter");
  const editor = row.getByRole("textbox");
  await editor.fill("Do not submit");
  await editor.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(row.getByRole("button", { name: "Delete Learn snapstate" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".todo-item")).toHaveCount(2);
  await expect.poll(() => writes).toEqual(["DELETE"]);
});

test("filter: active", async ({ page }) => {
  await page.getByRole("button", { name: "active" }).click();

  await expect(page.locator(".todo-item")).toHaveCount(2);
  await expect(page.locator(".todo-text").first()).toHaveText(
    "Build a todo app"
  );
});

test("filter: completed", async ({ page }) => {
  await expect(page.locator(".todo-item")).toHaveCount(3);
  await page
    .getByRole("button", { name: "completed", exact: true })
    .click();

  await expect(page.locator(".todo-item")).toHaveCount(1);
  await expect(page.locator(".todo-text").first()).toHaveText(
    "Learn snapstate"
  );
});

test("filter: all", async ({ page }) => {
  await page.getByRole("button", { name: "active" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(2);

  await page.getByRole("button", { name: "all" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(3);
});

test("clear completed", async ({ page }) => {
  await page.getByRole("button", { name: "Clear completed" }).click();

  await expect(page.locator(".todo-item")).toHaveCount(2);
  await expect(page.locator(".todo-count")).toHaveText("2 items left");
});

test("history navigation updates the filter without reloading todos", async ({ page }) => {
  let reloads = 0;
  page.on("request", req => {
    if (req.url().endsWith("/api/todos")) reloads++;
  });
  await page.getByRole("button", { name: "active", exact: true }).click();
  await expect(page.locator(".todo-item")).toHaveCount(2);
  await page.evaluate(() => history.pushState(history.state, "", "/todos?filter=completed"));
  await expect(page.locator(".todo-item")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator(".todo-item")).toHaveCount(2);
  expect(reloads).toBe(0);
});

test("a failed edit affects only its own row and can be retried", async ({ page }) => {
  const rows = page.locator(".todo-item");
  await expect(rows).toHaveCount(3);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let patches = 0;
  await page.route("**/api/todos/*", async route => {
    if (route.request().method() === "PATCH" && ++patches === 1) {
      await waiting;
      await route.fulfill({ status: 503, json: { message: "offline" } });
    } else await route.continue();
  });
  const first = rows.first();
  const second = rows.nth(1);
  await first.locator(".todo-text").dblclick();
  const input = first.locator(".edit-input");
  await input.fill("Try again");
  await input.press("Enter");
  await expect(first.locator(".save-spinner")).toBeVisible();
  await expect(second.locator(".save-spinner")).toHaveCount(0);
  await second.locator(".todo-text").dblclick();
  await second.locator(".edit-input").fill("Independent draft");
  release();
  await expect(first.getByRole("alert")).toHaveText("offline");
  await expect(input).toHaveValue("Try again");
  await expect(second.locator(".edit-input")).toHaveValue("Independent draft");
  await second.locator(".edit-input").press("Escape");
  await input.press("Enter");
  await expect(first.locator(".todo-text")).toHaveText("Try again");
  expect(patches).toBe(2);
});

test("Escape then reopen and blur submits once", async ({ page }) => {
  const row = page.locator(".todo-item").first();
  let patches = 0;
  page.on("request", request => { if (request.method() === "PATCH") patches++; });
  await row.locator(".todo-text").dblclick();
  await row.locator(".edit-input").press("Escape");
  await row.locator(".todo-text").dblclick();
  await row.locator(".edit-input").fill("After escape");
  await page.getByRole("heading", { name: "Todos" }).click();
  await expect(row.locator(".todo-text")).toHaveText("After escape");
  expect(patches).toBe(1);
});

test("a corrected draft saves on blur after Enter failed validation", async ({ page }) => {
  const row = page.locator(".todo-item").first();
  let patches = 0;
  page.on("request", request => { if (request.method() === "PATCH") patches++; });
  await row.locator(".todo-text").dblclick();
  const input = row.locator(".edit-input");
  await input.fill("");
  await input.press("Enter");
  await expect(row.getByRole("alert")).toHaveText("Enter a todo");
  await input.fill("Valid correction");
  await page.getByRole("heading", { name: "Todos" }).click();
  await expect(row.locator(".todo-text")).toHaveText("Valid correction");
  expect(patches).toBe(1);
});
