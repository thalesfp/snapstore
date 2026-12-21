import { connect } from "@snapstore/react";
import { loginFormStore, authStore } from "../../stores";
import { DemoWelcome } from "../../demo/Demo";

interface LoginProps {
  isLoading: boolean;
  error: string | null;
  email: ReturnType<typeof loginFormStore.register>;
  password: ReturnType<typeof loginFormStore.register>;
  onLogin(): void;
}

export function LoginFormInner({ isLoading, error, email, password, onLogin }: LoginProps) {
  if (import.meta.env.MODE === "demo") {
    return <DemoWelcome onStart={onLogin} />;
  }

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onLogin();
  }

  return (
    <div className="login-form">
      <h1>Login</h1>

      <form onSubmit={handleSubmit}>
        <input type="email" placeholder="Email" {...email} disabled={isLoading} />
        <input type="password" placeholder="Password" {...password} disabled={isLoading} />

        <button type="submit" disabled={isLoading}>
          {isLoading ? "Logging in..." : "Login"}
        </button>

        {error && <p className="login-error">{error}</p>}
      </form>
    </div>
  );
}

export const LoginForm = connect(LoginFormInner, {
  stores: { loginFormStore, authStore },

  select: ({ authStore }) => ({
    isLoading: authStore.getStatus("login").isLoading,
    error: authStore.getStatus("login").error,
  }),

  actions: ({ loginFormStore: form }) => ({
    email: form.register("email"),
    password: form.register("password"),
    onLogin: () => form.login(),
  }),

  cleanup: ({ loginFormStore }) => {
    if (import.meta.env.MODE !== "demo") {
      loginFormStore.clear();
    }
  },
});
