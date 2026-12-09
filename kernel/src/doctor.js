import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PIN, clientLoads } from "./harness.js";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const kernelRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function dshCli() {
  const manifestPath = require.resolve("@deepseek-ai/dsh/package.json");
  const manifest = require("@deepseek-ai/dsh/package.json");
  const binField = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.dsh;
  if (!binField) {
    throw new Error("@deepseek-ai/dsh is missing a bin entry");
  }
  return path.resolve(path.dirname(manifestPath), binField);
}

export async function doctor() {
  const sdkClient = require("@deepseek-ai/dsh-sdk-client/package.json").version;
  const dsh = require("@deepseek-ai/dsh/package.json").version;
  const cli = dshCli();
  const home = path.join(kernelRoot, "var", "doctor-home");
  await mkdir(home, { recursive: true });

  let versionLine = "";
  let versionError = "";
  try {
    const { stdout } = await execFileAsync(process.execPath, [cli, "--version"], {
      cwd: kernelRoot,
      timeout: 20_000,
      env: { ...process.env, DSH_HOME: home },
    });
    versionLine = stdout.trim();
  } catch (error) {
    versionError = error instanceof Error ? error.message : String(error);
  }

  const pinOk = dsh === PIN && sdkClient === PIN;
  const versionOk = versionLine === PIN || versionLine.endsWith(PIN);
  const ok = pinOk && versionOk && clientLoads() && versionError === "";

  return {
    ok,
    pin: PIN,
    dsh,
    sdkClient,
    cli,
    dshHome: home,
    versionLine,
    clientLoaded: clientLoads(),
    error: versionError || (pinOk ? "" : `installed ${dsh} / ${sdkClient}, want ${PIN}`),
  };
}
