import { expect, test, type Page } from "@playwright/test";

async function start(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "Open demo" }).click();
  await expect(page.locator(".todo-item")).toHaveCount(3);
}

test("an immediate refresh keeps the last toggle", async ({ page }) => {
  await start(page);
  const checkbox = page.locator(".todo-item").last().getByRole("checkbox");
  await checkbox.click();
  await page.reload();
  await expect(checkbox).toBeChecked();
  await expect(page.locator(".todo-count")).toHaveText("1 item left");
});

test("the static build works under the project path without an API server", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", req => {
    if (["fetch", "xhr"].includes(req.resourceType())) calls.push(req.url());
  });
  await start(page);
  await page.getByPlaceholder("What needs to be done?").fill("Ship a demo");
  await page.getByRole("button", { name: "Add" }).click();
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
