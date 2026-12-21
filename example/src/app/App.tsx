import { connect } from "@snapstore/react";
import { BrowserRouter, HashRouter, Routes, Route, Navigate, Outlet, Link } from "react-router";
import { authStore, type User } from "../stores";
import { TodoApp } from "../features/todos/TodoApp";
import { TodoDetailPage } from "../features/todos/TodoDetailPage";
import { TodoDetailError } from "../features/todos/TodoDetailError";
import { LoginForm } from "../features/auth/LoginForm";
import { ProfilePage } from "../features/account/ProfilePage";
import { DemoHeader } from "../demo/Demo";

const Router = import.meta.env.MODE === "demo" ? HashRouter : BrowserRouter;

const authRoute = {
  stores: { authStore },
  select: ({ authStore: auth }: { authStore: typeof authStore }) => ({ token: auth.token }),
};

const GuestRoute = connect(
  ({ token }: { token: string | null }) =>
    token ? <Navigate to="/todos" replace /> : <Outlet />,
  authRoute,
);

const ProtectedRoute = connect(
  ({ token }: { token: string | null }) => (token ? <Outlet /> : <Navigate to="/" replace />),
  authRoute,
);

function AppLayoutInner({ user, onLogout }: { user: User | null; onLogout: () => void }) {
  return (
    <>
      <div className="app-header">
        <span className="user-info">{user?.name}</span>

        <Link to="/profile" className="logout-btn">
          Profile
        </Link>

        <button className="logout-btn" onClick={onLogout}>
          Logout
        </button>
      </div>

      <Outlet />
    </>
  );
}

const AppLayout = connect(AppLayoutInner, {
  stores: { authStore },
  select: ({ authStore }) => ({ user: authStore.user }),
  actions: ({ authStore }) => ({ onLogout: () => authStore.logout() }),
});

export function App() {
  return (
    <Router>
      {import.meta.env.MODE === "demo" && <DemoHeader />}

      <Routes>
        <Route element={<GuestRoute />}>
          <Route path="/" element={<LoginForm />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/todos" element={<TodoApp />} />
            <Route path="/todos/:id" element={<TodoDetailPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="*" element={<TodoDetailError error="Page not found" />} />
          </Route>
        </Route>
      </Routes>
    </Router>
  );
}
