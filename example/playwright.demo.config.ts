import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

const baseURL = process.env.DEMO_URL || "http://localhost:4173/snapstore/";

export default defineConfig({
  ...config,
  testMatch: "**/demo.pw.ts",
  use: { ...config.use, baseURL },
  webServer: process.env.DEMO_URL ? undefined : {
    command: "npm run preview -- --base=/snapstore/ --port 4173 --strictPort",
    url: baseURL,
  },
});
