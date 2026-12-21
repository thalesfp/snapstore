import { HttpStore, type HttpOptions } from "@snapstore/http";
import type { User } from "../../shared/types";

interface Session { user: User; token: string }
interface AuthState { user: User | null; token: string | null }
interface Persistence {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TOKEN_KEY = "snapstate_token";

export class AuthStore extends HttpStore<AuthState, "login" | "restore"> {
  private storage?: Persistence;

  constructor(options?: HttpOptions, storage?: Persistence) {
    super({ user: null, token: null }, options);
    this.storage = storage;
  }

  get isAuthenticated() { return this.token !== null; }
  get user() { return this.state.get("user"); }
  get token() { return this.state.get("token"); }

  signIn(email: string, password: string) {
    this.resetStatus("restore");
    return this.request<Session>({
      method: "POST", key: "login", strategy: "ignore",
      url: "/api/auth/login", body: { email, password },
      onSuccess: data => this.acceptSession(data),
    });
  }

  async login(email: string, password: string) {
    const result = await this.signIn(email, password);
    if (!result.ok && "error" in result) throw result.error;
  }

  logout() {
    this.resetStatus();
    this.storage?.removeItem(TOKEN_KEY);
    this.state.reset();
  }

  restore() {
    const token = this.storage?.getItem(TOKEN_KEY);
    if (!token || this.getStatus("login").isLoading) return;
    this.state.set("token", token);
    return this.request<User>({
      key: "restore", url: "/api/auth/me", target: "user",
      onError: () => this.logout(),
    });
  }

  acceptSession(data: Session) {
    this.resetStatus("restore");
    this.storage?.setItem(TOKEN_KEY, data.token);
    this.state.merge({ user: data.user, token: data.token });
  }

  setUser(user: User) {
    this.resetStatus("restore");
    this.state.set("user", user);
  }

  setToken(token: string) {
    this.resetStatus("restore");
    this.storage?.setItem(TOKEN_KEY, token);
    this.state.set("token", token);
  }
}
