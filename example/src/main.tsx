import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { authStore } from "./stores";
import { App } from "./app/App";

if (import.meta.env.MODE === "demo") await import("./demo/demo.css");
void authStore.restore();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
