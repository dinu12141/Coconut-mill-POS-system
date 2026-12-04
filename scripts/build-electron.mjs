import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

fs.mkdirSync(path.resolve("dist-electron"), { recursive: true });

await Promise.all([
  build({
    entryPoints: ["electron/main.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    outfile: "dist-electron/main.cjs",
    external: ["electron"],
    sourcemap: false,
  }),
  build({
    entryPoints: ["electron/preload.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    outfile: "dist-electron/preload.cjs",
    external: ["electron"],
    sourcemap: false,
  }),
]);

console.log("Built Electron main & preload into dist-electron/");
