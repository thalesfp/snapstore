// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { type HttpClient } from "@snapstore/http";
import { AuthStore } from "../auth/AuthStore";
import { AccountStore } from "./AccountStore";

const UPDATED_USER = { id: "1", email: "new@example.com", name: "New Name", notifications: false, theme: "dark" };
const UPDATED_TOKEN = "updated-jwt-token";

const client: HttpClient = {
  request: (async (url: string, init?: { method?: string; body?: unknown }) => {
    if (url === "/api/account/profile" && init?.method === "PATCH") {
      const { name, email, notifications, theme } = init.body as {
        name: string; email: string; notifications: boolean; theme: string;
      };
      return {
        token: UPDATED_TOKEN,
        user: { id: "1", email, name, notifications, theme },
      };
    }
  }) as HttpClient["request"],
};

describe("AccountStore", () => {
  let authStore: AuthStore;
  let store: AccountStore;

  beforeEach(() => {
    authStore = new AuthStore();
    store = new AccountStore(authStore, client);
  });

  it("starts with default values", () => {
    expect(store.values.name).toBe("");
    expect(store.values.email).toBe("");
    expect(store.values.notifications).toBe(false);
    expect(store.values.theme).toBe("system");
  });

  describe("loadProfile", () => {
    it("sets values and initial from user", () => {
      store.loadProfile({ id: "1", name: "Demo User", email: "demo@example.com", notifications: true, theme: "system" });
      expect(store.values.name).toBe("Demo User");
      expect(store.values.email).toBe("demo@example.com");
      expect(store.values.notifications).toBe(true);
      expect(store.values.theme).toBe("system");
      expect(store.isDirty).toBe(false);
    });
  });

  describe("setValue", () => {
    it("updates value without affecting initial", () => {
      store.loadProfile({ id: "1", name: "Demo User", email: "demo@example.com", notifications: true, theme: "system" });
      store.setValue("name", "New Name");
      store.setValue("email", "new@example.com");
      expect(store.values.name).toBe("New Name");
      expect(store.values.email).toBe("new@example.com");
      expect(store.isDirty).toBe(true);
    });

    it("updates boolean and enum fields", () => {
      store.loadProfile({ id: "1", name: "Demo User", email: "demo@example.com", notifications: true, theme: "system" });
      store.setValue("notifications", false);
      store.setValue("theme", "dark");
      expect(store.values.notifications).toBe(false);
      expect(store.values.theme).toBe("dark");
      expect(store.isDirty).toBe(true);
    });
  });

  describe("validation", () => {
    it("validates on blur (onBlur mode)", () => {
      store.setValue("email", "bad");
      expect(store.errors.email).toBeUndefined();
      store.handleBlur("email");
      expect(store.errors.email).toBeDefined();
    });

    it("validate() returns null for invalid data", () => {
      expect(store.validate()).toBeNull();
      expect(store.errors.name).toBeDefined();
      expect(store.errors.email).toBeDefined();
    });

    it("validate() returns data for valid input", () => {
      store.setValue("name", "John");
      store.setValue("email", "john@example.com");
      const data = store.validate();
      expect(data).toEqual({ name: "John", email: "john@example.com", notifications: false, theme: "system" });
    });
  });

  describe("updateProfile", () => {
    it("rejects whitespace-only names and saves trimmed names", async () => {
      store.setValue("email", "sam@example.com");
      store.setValue("name", " \t  ");
      expect(store.updateProfile()).toBeUndefined();
      expect(store.errors.name).toEqual(["Name is required"]);
      expect(authStore.user).toBeNull();
      store.setValue("name", "  Sam Lee  ");
      await store.updateProfile();
      expect(authStore.user?.name).toBe("Sam Lee");
      expect(store.values.name).toBe("Sam Lee");
    });

    it("does not call API when validation fails", () => {
      const result = store.updateProfile();
      expect(result).toBeUndefined();
    });

    it("updates values on success", async () => {
      store.setValue("name", "New Name");
      store.setValue("email", "new@example.com");
      store.setValue("notifications", false);
      store.setValue("theme", "dark");
      await store.updateProfile();
      expect(store.values.name).toBe("New Name");
      expect(store.values.email).toBe("new@example.com");
      expect(store.values.notifications).toBe(false);
      expect(store.values.theme).toBe("dark");
      expect(store.isDirty).toBe(false);
    });

    it("updates auth store user and token on success", async () => {
      store.setValue("name", "New Name");
      store.setValue("email", "new@example.com");
      store.setValue("notifications", false);
      store.setValue("theme", "dark");
      await store.updateProfile();
      expect(authStore.user).toEqual(UPDATED_USER);
      expect(authStore.token).toBe(UPDATED_TOKEN);
    });

    it("tracks operation status", async () => {
      store.setValue("name", "New Name");
      store.setValue("email", "new@example.com");
      expect(store.getStatus("update").status.isIdle).toBe(true);
      const promise = store.updateProfile();
      expect(store.getStatus("update").status.isLoading).toBe(true);
      await promise;
      expect(store.getStatus("update").status.isReady).toBe(true);
    });
  });
});

it("does not let a previous success timer reset a new pending save", async () => {
  vi.useFakeTimers();
  const user = { ...UPDATED_USER, theme: "dark" as const };
  let finish!: (data: unknown) => void;
  const request = vi.fn().mockResolvedValueOnce({ user, token: "demo" })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const store = new AccountStore(new AuthStore(), { request });
  store.loadProfile(user);
  try {
    await store.updateProfile();
    const second = store.updateProfile();
    vi.advanceTimersByTime(2001);
    expect(store.getStatus("update").status.isLoading).toBe(true);
    finish({ user, token: "demo" });
    await second;
    vi.advanceTimersByTime(2001);
    expect(store.getSnapshot().submitStatus.status.isIdle).toBe(true);
  } finally {
    store.destroy();
    vi.useRealTimers();
  }
});

describe("pending profile saves", () => {
  function startSave() {
    const user = { ...UPDATED_USER, name: "Old", theme: "dark" as const };
    const auth = new AuthStore();
    auth.setUser(user);
    const request = vi.fn();
    const store = new AccountStore(auth, { request });
    store.startProfile();
    store.setValue("name", "Saved");
    let finish!: (response: unknown) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = store.updateProfile();
    return { auth, user, store, request, async confirm() {
      finish({ user: { ...user, name: "Saved" }, token: "demo" });
      await pending;
    } };
  }

  it("confirms the submitted baseline without replacing a later same-page draft", async () => {
    const { auth, user, store, request, confirm } = startSave();
    await store.updateProfile();
    expect(request).toHaveBeenCalledOnce();
    store.setValue("name", "Draft B");
    await confirm();
    expect(auth.user?.name).toBe("Saved");
    expect(store.getSnapshot().initial.name).toBe("Saved");
    expect(store.values.name).toBe("Draft B");
    expect(store.isDirty).toBe(true);
    request.mockResolvedValue({ user: { ...user, name: "Draft B" }, token: "demo" });
    await store.updateProfile();
    expect(auth.user?.name).toBe("Draft B");
    expect(store.isDirty).toBe(false);
    store.destroy();
  });

  it("applies a confirmed save after leaving the page without restarting feedback", async () => {
    const { auth, store, confirm } = startSave();
    store.reset();
    await confirm();
    store.startProfile();
    expect(auth.user?.name).toBe("Saved");
    expect(store.values.name).toBe("Saved");
    expect(store.getSnapshot().submitStatus.status.isIdle).toBe(true);
    store.destroy();
  });

  it("preserves a new draft if the user reopened the page while saving", async () => {
    const { auth, store, confirm } = startSave();
    store.reset();
    store.startProfile();
    store.setValue("name", "New draft");
    await confirm();
    expect(auth.user?.name).toBe("Saved");
    expect(store.values.name).toBe("New draft");
    store.destroy();
  });

  it("ignores a late save after the active account changes", async () => {
    const { auth, user, store, confirm } = startSave();
    store.reset();
    auth.setUser({ ...user, id: "2", name: "Other" });
    await confirm();
    expect(auth.user?.name).toBe("Other");
    expect(auth.token).toBeNull();
    store.destroy();
  });

  it("prevents an older save from overriding a later successful one", async () => {
    const { auth, user, store, request, confirm } = startSave();
    store.setValue("name", "Latest");
    request.mockResolvedValue({ user: { ...user, name: "Latest" }, token: "demo" });
    await store.updateProfile();
    await confirm();
    expect(auth.user?.name).toBe("Latest");
    expect(store.values.name).toBe("Latest");
    store.destroy();
  });
});
