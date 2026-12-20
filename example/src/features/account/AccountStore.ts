import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";
import type { User } from "../../shared/types";
import type { AuthStore } from "../auth/AuthStore";

const profileSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email"),
  notifications: z.boolean(),
  theme: z.enum(["light", "dark", "system"]),
});

type ProfileValues = z.infer<typeof profileSchema>;

export class AccountStore extends SnapFormStore<ProfileValues, "update"> {
  private auth: AuthStore;
  private stopLoading?: () => void;
  private saveId = 0;
  private resetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(authStore: AuthStore) {
    super(profileSchema, { name: "", email: "", notifications: false, theme: "system" }, { validationMode: "onBlur" });
    this.auth = authStore;
  }

  loadProfile(user: User) {
    this.setInitialValues({ name: user.name, email: user.email, notifications: user.notifications, theme: user.theme });
  }

  loadCurrentProfile() {
    const user = this.auth.user;
    if (user) {
      this.loadProfile(user);
    }
  }

  startProfile() {
    this.stopLoading?.();
    if (this.auth.user) {
      this.loadCurrentProfile();
      return;
    }
    this.setInitialValues({ name: "", email: "", notifications: false, theme: "system" });
    this.stopLoading = this.auth.subscribe("user", () => {
      if (!this.auth.user) return;
      this.stopLoading?.();
      this.stopLoading = undefined;
      if (!this.isDirty) this.loadCurrentProfile();
    });
  }

  private cancelSave() {
    this.saveId++;
    if (this.resetTimer !== null) clearTimeout(this.resetTimer);
    this.resetTimer = null;
  }

  override reset() {
    this.stopLoading?.();
    this.stopLoading = undefined;
    this.cancelSave();
    super.reset();
  }

  override destroy() {
    this.stopLoading?.();
    this.cancelSave();
    super.destroy();
  }

  updateProfile() {
    this.cancelSave();
    this.resetStatus("update");
    const id = this.saveId;
    return this.submit("update", async (values) => {
      const result = await this.http.request<{ token: string; user: User }>("/api/account/profile", {
        method: "PATCH",
        body: values,
      });
      if (this.saveId !== id) return;
      this.setInitialValues({
        name: result.user.name,
        email: result.user.email,
        notifications: result.user.notifications,
        theme: result.user.theme,
      });
      this.auth.setUser(result.user);
      this.auth.setToken(result.token);

      this.resetTimer = setTimeout(() => {
        if (this.saveId !== id) return;
        this.resetTimer = null;
        this.resetStatus("update");
      }, 2000);
    });
  }
}
