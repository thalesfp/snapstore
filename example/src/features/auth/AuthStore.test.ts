// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { type HttpClient } from "@snapstore/http";
import { AuthStore } from "./AuthStore";

const VALID_EMAIL = "demo@example.com";
const VALID_PASSWORD = "Demo@2024!";
const MOCK_USER = { id: "1", email: VALID_EMAIL, name: "Demo User", notifications: true, theme: "system" as const };
const MOCK_TOKEN = "mock-jwt-token";

const client: HttpClient = {
  request: (async (url: string, init?: { method?: string; body?: unknown }) => {
    if (url === "/api/auth/login" && init?.method === "POST") {
      const { email, password } = init.body as { email: string; password: string };
      if (email === VALID_EMAIL && password === VALID_PASSWORD) {
        return { token: MOCK_TOKEN, user: MOCK_USER };
      }
      throw new Error("Invalid credentials");
    }
  }) as HttpClient["request"],
};

describe("AuthStore", () => {
  let store: AuthStore;

  beforeEach(() => {
    store = new AuthStore({ httpClient: client });
  });

  it("starts unauthenticated", () => {
    expect(store.isAuthenticated).toBe(false);
    expect(store.token).toBeNull();
    expect(store.user).toBeNull();
  });

  describe("signIn", () => {
    it("sets token and user on success", async () => {
      const result = await store.signIn(VALID_EMAIL, VALID_PASSWORD);
      expect(result).toEqual({ ok: true, data: { token: MOCK_TOKEN, user: MOCK_USER } });
      expect(store.getStatus("login").status.isReady).toBe(true);
      expect(store.token).toBe(MOCK_TOKEN);
      expect(store.user).toEqual(MOCK_USER);
      expect(store.isAuthenticated).toBe(true);
    });

    it("sets error status on invalid credentials", async () => {
      const result = await store.signIn("wrong@email.com", "wrong");
      expect(result).toEqual({ ok: false, error: Error("Invalid credentials") });
      expect(store.user).toBeNull();
      expect(store.getStatus("login").status.isError).toBe(true);
      expect(store.getStatus("login").error).toBe("Invalid credentials");
      expect(store.isAuthenticated).toBe(false);
    });
  });

  describe("logout", () => {
    it("clears token and user", async () => {
      await store.signIn(VALID_EMAIL, VALID_PASSWORD);
      store.logout();
      expect(store.token).toBeNull();
      expect(store.user).toBeNull();
      expect(store.isAuthenticated).toBe(false);
    });
  });

  describe("setUser", () => {
    it("updates the user", () => {
      store.setUser(MOCK_USER);
      expect(store.user).toEqual(MOCK_USER);
    });
  });

  describe("setToken", () => {
    it("updates the token", () => {
      store.setToken("new-token");
      expect(store.token).toBe("new-token");
      expect(store.isAuthenticated).toBe(true);
    });
  });
});

it.each([true, false])("a delayed restore cannot replace a newer session, success %s", async ok => {
  const storage = { getItem: () => "old", setItem: vi.fn(), removeItem: vi.fn() };
  const request = vi.fn().mockReturnValueOnce(new Promise((resolve, reject) => {
    queueMicrotask(() => ok ? resolve(MOCK_USER) : reject(Error("expired")));
  }));
  const auth = new AuthStore({ httpClient: { request } }, storage);
  const pending = auth.restore();
  auth.acceptSession({ user: { ...MOCK_USER, id: "2" }, token: "fresh" });
  await pending;
  expect(auth.user?.id).toBe("2");
  expect(auth.token).toBe("fresh");
  expect(storage.removeItem).not.toHaveBeenCalled();
});
