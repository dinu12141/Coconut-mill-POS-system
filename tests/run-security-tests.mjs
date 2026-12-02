import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const suites = [
  { entry: "tests/security.test.ts", out: "ceylon-oil-mill-security-test.mjs" },
  { entry: "tests/integrity.test.ts", out: "ceylon-oil-mill-integrity-test.mjs" },
];

for (const suite of suites) {
  const outFile = path.join(os.tmpdir(), suite.out);
  await build({
    entryPoints: [suite.entry],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: outFile,
    alias: {
      "@": path.resolve("src"),
    },
    define: {
      "import.meta.env": JSON.stringify({
        VITE_SUPABASE_URL: "",
        VITE_SUPABASE_ANON_KEY: "",
        VITE_SENTRY_DSN: "",
      }),
    },
  });

  const result = spawnSync(process.execPath, ["--test", outFile], {
    stdio: "inherit",
  });

  try {
    fs.unlinkSync(outFile);
  } catch {
    // Ignore cleanup errors
  }

  if ((result.status ?? 1) !== 0) {
    process.exit(result.status ?? 1);
  }
}
