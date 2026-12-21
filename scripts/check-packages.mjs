import { buildSync } from "esbuild";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { join, resolve } from "node:path";

const root = mkdtempSync(join(tmpdir(), "snapstore-consumers-"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const npm = (cwd, ...args) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: "utf8" });
const samples = {
  core: "new lib.SnapStore({ items: [1] }).getSnapshot().items[0] === 1",
  http: "typeof lib.createHttpClient().request === 'function'",
  form: "typeof lib.SnapFormStore === 'function'",
  react: "typeof lib.connect === 'function'",
  url: "lib.createUrlParams({ initialParams: { a: 1 } }).getSnapshot().a === 1",
};

try {
  let core;
  for (const [name, sample] of Object.entries(samples)) {
    const cwd = join(root, name);
    mkdirSync(cwd);
    const pkg = "@snapstore/" + name;
    const source = resolve("packages", name);
    const { peerDependencies = {} } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    const tarball = npm(source, "pack", "--silent", "--pack-destination", root).trim();
    const file = "file:" + join(root, tarball);
    if (name === "core") core = file;
    const dependencies = { "@snapstore/core": core, [pkg]: file };
    for (const peer in peerDependencies) dependencies[peer] = lock.packages["node_modules/" + peer].version;
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, dependencies }));
    npm(cwd, "install", "--prefer-offline", "--no-audit", "--no-fund", "--ignore-scripts");
    for (const mode of ["module", "commonjs"]) {
      const load = id => mode === "module" ? 'await import("' + id + '")' : 'require("' + id + '")';
      const checks = [
        "const lib = " + load(pkg),
        'if (!(' + sample + ')) throw Error("Missing entry point")',
      ];
      if (name === "form") checks.push('if (!(' + load(pkg + "/plain") + ').FormStore) throw Error("Missing plain forms")');
      if (name === "core") checks.push('if (Object.isFrozen(lib.createStore({}).getSnapshot())) throw Error("Production freeze")');
      execFileSync(process.execPath, ["--input-type=" + mode, "-e", checks.join(";\n")], {
        cwd, env: { ...process.env, NODE_ENV: "production" },
      });
    }
    if (name === "core") {
      // Load the unmodified browser entry without a bundler providing Node globals.
      execFileSync(process.execPath, ["--input-type=module", "-e", [
        'delete globalThis.process',
        'const { createStore } = await import("@snapstore/core")',
        'if (createStore({ n: 1 }).get("n") !== 1) throw Error("Native ESM import")',
      ].join(";")], { cwd });
      execFileSync(process.execPath, ["--input-type=module", "-e", `
        import { createRequire } from "node:module";
        import { computed, watch } from "@snapstore/core";
        const raw = createRequire(import.meta.url)("@snapstore/core").createStore({ n: 0 }, { autoBatch: false });
        const ref = computed(() => raw.get("n"));
        const values = [];
        const stop = watch(() => ref.get(), n => values.push(n));
        raw.set("n", 1);
        stop();
        raw.set("n", 2);
        if (ref.get() !== 2 || String(values) !== "1") throw Error("Mixed ESM and CommonJS tracking");
      `], { cwd });
      // Check both runtime freezing without a process shim and dead-code elimination.
      for (const mode of ["production", "development"]) {
        const { outputFiles } = buildSync({
          absWorkingDir: cwd, entryPoints: [pkg], platform: "browser",
          bundle: true, minify: true, write: false, globalName: "Snapstore",
          define: { "process.env.NODE_ENV": JSON.stringify(mode) },
        });
        const bundle = outputFiles[0].text;
        assert.equal(bundle.includes("new WeakSet"), mode === "development");
        const frozen = runInNewContext(bundle + ";Object.isFrozen(Snapstore.createStore({}).getSnapshot())");
        assert.equal(frozen, mode === "development");
      }
    }
    if (name === "core" || name === "form") {
      const consumer = name === "core"
        ? 'import { SnapStore } from "@snapstore/core"; new SnapStore({ n: 0 });'
        : 'import { FormStore } from "@snapstore/form/plain"; import { z } from "zod"; new FormStore(z.object({ n: z.number() }), { n: 0 });';
      writeFileSync(join(cwd, "consumer.mts"), consumer);
      writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify({
        compilerOptions: { strict: true, types: [], lib: ["ES2022"], target: "ES2022", module: "NodeNext", noEmit: true },
      }));
      execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc")], { cwd, stdio: "inherit" });
    }
    console.log(pkg + " passed ESM and CommonJS checks");
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
