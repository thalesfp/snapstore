import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", plain: "src/form.ts" },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
});
