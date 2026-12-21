import { expect, test, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

async function start(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(3);
}

test("the served demo matches the tested artifact and opens @deployment", async ({ request, page }) => {
  // A stale Pages deployment can have the correct asset prefix and return 200.
  for (const entry of readdirSync("dist", { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative("dist", path).split(sep).join("/");
    const response = await request.get(file === "index.html" ? "./" : file);
    expect(response.status(), file).toBe(200);
    expect((await response.body()).equals(readFileSync(path)), `Mismatched deployment file: ${file}`).toBe(true);
  }
  await start(page);
});

test("an immediate refresh keeps the last toggle", async ({ page }) => {
  await start(page);
  const checkbox = page.locator(".todo-item").last().getByRole("checkbox");
  await checkbox.click();
  await page.reload();
  await expect(checkbox).toBeChecked();
  await expect(page.locator(".todo-count")).toHaveText("1 item left");
});

test("double-clicking a wrapped task cannot hit Clear completed", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1050 });
  await start(page);
  const input = page.getByPlaceholder("What needs to be done?");
  await input.fill("Check the release notes and verify the task list. ".repeat(12));
  await input.press("Enter");
  const rows = page.locator(".todo-item");
  await expect(rows).toHaveCount(4);
  const title = rows.last().locator(".todo-text");
  const clear = page.getByRole("button", { name: "Clear completed" });
  const before = (await clear.boundingBox())!;
  // The clear button used to move under this point between clicks.
  const box = (await title.boundingBox())!;
  await title.dblclick({ position: { x: box.width - 32, y: 110 }, delay: 45 });
  const editor = rows.last().getByRole("textbox");
  await expect(editor).toBeFocused();
  expect(await editor.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect((await clear.boundingBox())!.y).toBeGreaterThanOrEqual(before.y);
  await page.reload();
  await expect(rows).toHaveCount(4);
  await expect(rows.first().getByRole("checkbox")).toBeChecked();
});

test("a task can be renamed with just the keyboard", async ({ page, browserName }) => {
  await start(page);
  const row = page.locator(".todo-item").first();
  await row.getByRole("checkbox").press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(row.getByRole("button", { name: "Rename Explore Snapstore" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row.getByRole("textbox", { name: "Task name" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" today");
  await page.keyboard.press("Enter");
  await expect(row.locator(".todo-text")).toHaveText("Explore Snapstore today");
  await expect(row.locator(".todo-text")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row.getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row.locator(".todo-text")).toBeFocused();
});

test("an edit finishing after focus moved does not steal focus", async ({ page }) => {
  await start(page);
  const row = page.locator(".todo-item").first();
  await row.locator(".todo-text").click();
  await row.getByRole("textbox").press("Enter");
  const input = page.getByPlaceholder("What needs to be done?");
  await input.focus();
  await expect(row.locator(".todo-text")).toBeVisible();
  await expect(input).toBeFocused();
});

test("Delete removes an open editor instead of submitting its draft", async ({ page }) => {
  await start(page);
  const row = page.locator(".todo-item").first();
  await row.locator(".todo-text").click();
  await row.getByRole("textbox").fill("Discard this");
  await row.getByRole("button", { name: "Delete Explore Snapstore" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".todo-item")).toHaveCount(2);
  await expect(page.getByText("Discard this")).toHaveCount(0);
});

test.describe("touch editing", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("tapping Delete while editing removes the task", async ({ page }) => {
    await start(page);
    const row = page.locator(".todo-item").first();
    await row.locator(".todo-text").tap();
    await row.getByRole("textbox").fill("Discard this");
    await row.getByRole("button", { name: "Delete Explore Snapstore" }).tap();
    await expect(page.locator(".todo-item")).toHaveCount(2);
  });

  test("one tap opens the editor and tapping outside saves", async ({ page }) => {
    await start(page);
    const row = page.locator(".todo-item").first();
    await row.getByRole("button", { name: "Rename Explore Snapstore" }).tap();
    const editor = row.getByRole("textbox", { name: "Task name" });
    await expect(editor).toBeFocused();
    await editor.fill("Renamed by touch");
    await page.getByRole("heading", { name: "Todos" }).tap();
    await expect(row.locator(".todo-text")).toHaveText("Renamed by touch");
    await page.reload();
    await expect(row.locator(".todo-text")).toHaveText("Renamed by touch");
  });
});

test("failed writes warn, keep edits in memory and can be retried", async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "snapstore.demo.v1") throw new DOMException("Full", "QuotaExceededError");
      write.call(this, key, value);
    };
    window.addEventListener("storage-restored", () => { Storage.prototype.setItem = write; });
  });
  const checkbox = page.locator(".todo-item").last().getByRole("checkbox");
  await checkbox.click();
  const warning = page.getByRole("alert").filter({ hasText: "Changes are in memory only" });
  await expect(warning).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByTestId("profile-name").fill("Sam");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Profile updated in memory only.")).toBeVisible();
  await expect(page.getByText("Profile updated!")).toHaveCount(0);
  const retry = page.getByRole("button", { name: "Retry save" });
  await retry.click();
  await expect(warning).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("storage-restored")));
  await retry.click();
  await expect(warning).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("profile-name")).toHaveValue("Sam");
  await page.getByRole("link", { name: "Back to Todos" }).click();
  await expect(checkbox).toBeChecked();
});

test("a failed reset leaves the page usable and future edits persistent", async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      Storage.prototype.removeItem = remove;
      if (key === "snapstore.demo.v1") throw new DOMException("Blocked", "SecurityError");
      remove.call(this, key);
    };
  });
  const reset = page.getByRole("button", { name: "Reset demo" });
  await reset.click();
  await expect(page.getByRole("alert")).toHaveText(/Could not reset/);
  const checkbox = page.locator(".todo-item").last().getByRole("checkbox");
  await checkbox.click();
  await page.reload();
  await expect(checkbox).toBeChecked();
  await reset.click();
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(checkbox).not.toBeChecked();
});

test("a legacy blank name is repaired without dropping the rest of the session", async ({ page }) => {
  await start(page);
  const checkbox = page.locator(".todo-item").last().getByRole("checkbox");
  await checkbox.click();
  await page.evaluate(() => {
    const key = "snapstore.demo.v1";
    const session = JSON.parse(sessionStorage.getItem(key)!);
    session.user.name = "   ";
    session.user.theme = "dark";
    sessionStorage.setItem(key, JSON.stringify(session));
  });
  await page.reload();
  await expect(page.locator(".user-info")).toHaveText("Demo User");
  await expect(checkbox).toBeChecked();
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByTestId("profile-name")).toHaveValue("Demo User");
  await expect(page.getByTestId("profile-theme")).toHaveValue("dark");
});

test("profile names must contain text", async ({ page }) => {
  await start(page);
  await page.getByRole("link", { name: "Profile" }).click();
  const name = page.getByTestId("profile-name");
  await name.fill("   ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.getByText("Profile updated!")).toHaveCount(0);
  await page.reload();
  await expect(name).toHaveValue("Demo User");
});

test("saved themes override the system and System follows live changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await start(page);
  await page.getByRole("link", { name: "Profile" }).click();
  const theme = page.getByTestId("profile-theme");
  const background = () => page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor);
  const save = async (value: string) => {
    await theme.selectOption(value);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Profile updated!")).toBeVisible();
  };
  await expect(theme).toHaveValue("system");
  const light = await background();
  await save("dark");
  await expect.poll(background).not.toBe(light);
  const dark = await background();
  await page.reload();
  await expect(theme).toHaveValue("dark");
  await expect.poll(background).toBe(dark);
  await page.emulateMedia({ colorScheme: "dark" });
  await save("light");
  await expect.poll(background).toBe(light);
  await save("system");
  await expect.poll(background).toBe(dark);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(background).toBe(light);
});

test("unknown routes recover to the list or the guest welcome", async ({ page }) => {
  await start(page);
  await page.goto("./#/not-a-route");
  await expect(page.getByText("Page not found")).toBeVisible();
  await page.getByRole("link", { name: "Back to list" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(3);
  await page.getByRole("button", { name: "Logout" }).click();
  await page.goto("./#/not-a-route");
  await expect(page.getByRole("button", { name: "Open demo" })).toBeVisible();
});

test("the static build works under the project path without an API server", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", req => {
    if (["fetch", "xhr"].includes(req.resourceType())) calls.push(req.url());
  });
  await start(page);
  await page.getByPlaceholder("What needs to be done?").fill("Ship a demo");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const task = page.locator(".todo-item").filter({ hasText: "Ship a demo" });
  await task.locator(".detail-link").click();
  await expect(page.locator(".todo-detail-title")).toHaveText("Ship a demo");
  expect([200, 304]).toContain((await page.reload())?.status());
  await expect(page.locator(".todo-detail-title")).toHaveText("Ship a demo");
  await page.getByRole("link", { name: "Back to list" }).click();
  await page.getByRole("button", { name: "active", exact: true }).click();
  await expect(page.locator(".todo-item")).toHaveCount(3);
  await expect(page).toHaveURL(/filter=active/);
  await page.reload();
  await expect(task).toBeVisible();
  await expect(page.locator(".todo-item")).toHaveCount(3);
  // The active filter removes the row as soon as it is checked.
  await task.getByRole("checkbox").click();
  await expect(task).toHaveCount(0);
  await page.getByRole("button", { name: "completed", exact: true }).click();
  await expect(task.getByRole("checkbox")).toBeChecked();
  await page.reload();
  await expect(task.getByRole("checkbox")).toBeChecked();
  expect(calls).toEqual([]);
});

test("profile and list edits stay in this tab and reset leaves other storage alone", async ({ page, context }) => {
  await start(page);
  await page.evaluate(() => sessionStorage.setItem("unrelated", "keep"));
  await page.locator(".delete-btn").first().click();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByTestId("profile-name").fill("Example User");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".user-info")).toHaveText("Example User");
  await page.reload();
  await expect(page.getByTestId("profile-name")).toHaveValue("Example User");

  const other = await context.newPage();
  await start(other);
  await expect(other.locator(".user-info")).toHaveText("Demo User");
  await other.close();

  await page.getByRole("button", { name: "Logout" }).click();
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(2);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.locator(".user-info")).toHaveText("Demo User");
  await expect(page.locator(".todo-item")).toHaveCount(3);
  expect(await page.evaluate(() => sessionStorage.getItem("unrelated"))).toBe("keep");
});
