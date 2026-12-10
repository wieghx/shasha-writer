import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "vite";

const require = createRequire(import.meta.url);
const electronPath = require("electron");

const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) {
  await server.close();
  console.error("Vite 没有给出本地地址");
  process.exit(1);
}

const env = { ...process.env, VITE_DEV_SERVER_URL: url, SHASHA_NODE: process.execPath };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, ["."], {
  stdio: "inherit",
  env,
});

let stopping = false;

async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (child.exitCode === null && !child.killed) child.kill();
  await server.close();
  process.exit(code);
}

child.on("exit", (code) => {
  stop(code ?? 0);
});

process.on("SIGINT", () => {
  stop(0);
});
process.on("SIGTERM", () => {
  stop(0);
});
