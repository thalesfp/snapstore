import { test, expect } from "@playwright/test";
import { login } from "./auth.setup";

test.beforeEach(async ({ page, request }) => {
  await request.post("/api/todos/reset");
  await request.post("/api/account/reset");
  await login(page);
});

test("navigate to profile and see form with current data", async ({ page }) => {
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  await expect(page.getByTestId("profile-name")).toHaveValue("Demo User");
  await expect(page.getByTestId("profile-email")).toHaveValue("demo@example.com");
  await expect(page.getByTestId("profile-notifications")).toBeChecked();
  await expect(page.getByTestId("profile-theme")).toHaveValue("system");
});

test("update name reflects in header and form", async ({ page }) => {
  await page.getByRole("link", { name: "Profile" }).click();

  await page.getByTestId("profile-name").clear();
  await page.getByTestId("profile-name").fill("New Name");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.locator(".profile-success")).toHaveText("Profile updated!");
  await expect(page.getByTestId("profile-name")).toHaveValue("New Name");
  await expect(page.locator(".user-info")).toHaveText("New Name");
});

test("toggle notifications and change theme, then save", async ({ page }) => {
  await page.getByRole("link", { name: "Profile" }).click();

  await page.getByTestId("profile-notifications").uncheck();
  await page.getByTestId("profile-theme").selectOption("dark");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.locator(".profile-success")).toHaveText("Profile updated!");
  await expect(page.getByTestId("profile-notifications")).not.toBeChecked();
  await expect(page.getByTestId("profile-theme")).toHaveValue("dark");
});

test("back to todos still works", async ({ page }) => {
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();

  await page.getByRole("link", { name: "Back to Todos" }).click();
  await expect(page.getByRole("heading", { name: "Todos" })).toBeVisible();
  await expect(page.locator(".todo-item")).toHaveCount(3);
});

test("invalid profiles never send a save or show success", async ({ page }) => {
  const saves: string[] = [];
  page.on("request", req => {
    if (req.url().endsWith("/api/account/profile")) saves.push(req.method());
  });
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByTestId("profile-name").clear();
  await page.getByTestId("profile-name").press("Enter");
  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.locator(".profile-success")).toHaveCount(0);
  expect(saves).toEqual([]);
});

test("profile initializes after delayed user restoration", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/auth/me", async route => {
    await waiting;
    await route.continue();
  });
  await page.goto("/profile");
  await expect(page.getByTestId("profile-name")).toBeVisible();
  release();
  await expect(page.locator(".user-info")).toHaveText("Demo User");
  await expect(page.getByTestId("profile-name")).toHaveValue("Demo User");
});

test("leaving the profile during a save keeps the confirmed name", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/account/profile", async route => {
    const response = await route.fetch();
    await waiting;
    await route.fulfill({ response });
  });
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByTestId("profile-name").fill("Saved");
  const sent = page.waitForRequest("**/api/account/profile");
  await page.getByRole("button", { name: "Save" }).click();
  await sent;
  await page.getByRole("link", { name: "Back to Todos" }).click();
  await expect(page.getByRole("heading", { name: "Todos" })).toBeVisible();
  release();
  await expect(page.locator(".user-info")).toHaveText("Saved");
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByTestId("profile-name")).toHaveValue("Saved");
  await expect(page.locator(".profile-success")).toHaveCount(0);
});

test("saving A does not replace B while typing", async ({ page }) => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/account/profile", async route => {
    const response = await route.fetch();
    await waiting;
    await route.fulfill({ response });
  });
  await page.getByRole("link", { name: "Profile" }).click();
  const name = page.getByTestId("profile-name");
  await name.fill("Confirmed A");
  const save = page.getByRole("button", { name: "Save" });
  await save.click();
  await name.fill("Draft B");
  release();
  await expect(page.locator(".user-info")).toHaveText("Confirmed A");
  await expect(name).toHaveValue("Draft B");
  await expect(page.locator(".profile-success")).toHaveCount(0);
  await save.click();
  await expect(page.locator(".user-info")).toHaveText("Draft B");
});
