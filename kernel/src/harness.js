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
 * Provider and model come from the saved settings.
 *
 * @param {{ dshHome: string, novelDir: string, provider: string, model: string, patches?: string[] }} paths
 */
export function openNovelHarness({ dshHome, novelDir, provider, model, patches }) {
  if (!path.isAbsolute(dshHome) || !path.isAbsolute(novelDir)) {
    throw new Error("dshHome and novelDir must be absolute paths");
  }
  if (!provider || !model) throw new Error("provider and model are required");
  return new DeepSeekHarness({
    profile: "sdk",
    dshHome,
    cwd: novelDir,
    provider,
    model,
    patches,
    maxTokens: 4096,
    initializeTimeoutMs: 120_000,
    requestTimeoutMs: 180_000,
    onUserQuestion: async () => ({ cancelled: true }),
  });
}
