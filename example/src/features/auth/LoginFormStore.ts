import { SnapFormStore } from "@snapstore/form";
import { z } from "zod";
import type { AuthStore } from "./AuthStore";

const loginSchema = z.object({
  email: z.string().email("Invalid email"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

export class LoginFormStore extends SnapFormStore<LoginValues, "login"> {
  private readonly auth: AuthStore;

  constructor(authStore: AuthStore) {
    super(loginSchema, { email: "demo@example.com", password: "Demo@2024!" });
    this.auth = authStore;
  }

  login() {
    const values = this.validate();

    if (values) {
      return this.auth.signIn(values.email, values.password);
    }
  }
}
