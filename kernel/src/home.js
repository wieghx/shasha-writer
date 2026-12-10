import path from "node:path";
import { fileURLToPath } from "node:url";

const kernelRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Isolated harness home for this app. Never ~/.dsh. */
export function harnessHome() {
  return path.join(kernelRoot, "var", "home");
}

export function writingPatchPath() {
  return path.join(kernelRoot, "patches", "writing.yml");
}
