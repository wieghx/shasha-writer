import path from "node:path";
import { DeepSeekHarness } from "@deepseek-ai/dsh-sdk-client";

/** Pinned with kernel/package.json. Preview builds break across versions. */
export const PIN = "0.2.2-rc.5";

export function clientLoads() {
  return typeof DeepSeekHarness === "function";
}

/**
 * Open one isolated harness for a novel directory.
 * The caller owns close(). This does not read ~/.dsh.
 *
 * @param {{ dshHome: string, novelDir: string }} paths
 */
export function openNovelHarness({ dshHome, novelDir }) {
  if (!path.isAbsolute(dshHome) || !path.isAbsolute(novelDir)) {
    throw new Error("dshHome and novelDir must be absolute paths");
  }
  return new DeepSeekHarness({
    profile: "sdk",
    dshHome,
    cwd: novelDir,
    provider: "deepseek-official",
    model: "deepseek-v4-flash",
  });
}
