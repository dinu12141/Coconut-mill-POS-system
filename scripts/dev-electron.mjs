import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const electronBinary = require("electron");
const isOfflinePreview = process.argv.includes("--offline");

const env = { ...process.env };
if (isOfflinePreview) {
  delete env.VITE_DEV_SERVER_URL;
} else {
  env.VITE_DEV_SERVER_URL = env.VITE_DEV_SERVER_URL || "http://localhost:5175";
}

const child = spawn(electronBinary, ["."], {
  stdio: "inherit",
  env,
});

child.on("close", (code) => {
  process.exit(code ?? 0);
});
