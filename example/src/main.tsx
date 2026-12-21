import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { authStore } from "./stores";
import { App } from "./app/App";

if (import.meta.env.MODE === "demo") {
  await import("./demo/demo.css");
}

// Use the saved profile, keeping the browser in charge of system changes.
authStore.subscribe("user", () => {
  document.documentElement.dataset.theme = authStore.user?.theme ?? "system";
});

void authStore.restore();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
