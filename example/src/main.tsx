import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { authStore } from "./stores";
import { App } from "./app/App";

void authStore.restore();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
