import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Providers whose API key is not spelled with envApiKeyAuth in the source. */
const EXTRA_KEY_ENV = {
  anthropic: "ANTHROPIC_API_KEY",
};

/** Shown first. These are the vendors the writing desk is expected to offer. */
const PREFERRED = [
  "qwen-token-plan-cn",
  "qwen-token-plan",
  "qwen-token-plan-individual-cn",
  "qwen-token-plan-individual",
  "xiaomi",
  "xiaomi-token-plan-cn",
  "xiaomi-token-plan-sgp",
  "xiaomi-token-plan-ams",
  "moonshotai-cn",
  "moonshotai",
  "kimi-coding",
  "zai-coding-cn",
  "zai",
  "minimax-cn",
  "minimax",
  "deepseek",
];

let pending;

function fixedHttps(url) {
  return typeof url === "string" && url.startsWith("https://") && !url.includes("{");
}

function keyEnvFromSource(text) {
  const start = text.indexOf("envApiKeyAuth(");
  if (start < 0) return "";
  const array = text.slice(start, start + 600).match(/\[([\s\S]*?)\]/);
  if (!array) return "";
  const found = array[1].match(/"([A-Z][A-Z0-9_]*)"/);
  return found ? found[1] : "";
}

function readKeyEnv(dir, id) {
  if (EXTRA_KEY_ENV[id]) return EXTRA_KEY_ENV[id];
  try {
    return keyEnvFromSource(readFileSync(path.join(dir, `${id}.js`), "utf8"));
  } catch {
    return "";
  }
}

async function loadCatalog() {
  const { builtinProviders, getBuiltinModels } = await import("@earendil-works/pi-ai/providers/all");
  const dir = path.dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-ai/providers/all")));
  const rank = new Map(PREFERRED.map((id, index) => [id, index]));
  const items = [];
  for (const provider of builtinProviders()) {
    const keyEnv = readKeyEnv(dir, provider.id);
    if (!/^[A-Z][A-Z0-9_]{0,80}$/.test(keyEnv)) continue;
    const providerUrl = fixedHttps(provider.baseUrl);
    const models = [];
    const seen = new Set();
    for (const model of getBuiltinModels(provider.id)) {
      if (!model || typeof model.id !== "string" || seen.has(model.id)) continue;
      if (model.id.length > 200 || /[\r\n]/.test(model.id)) continue;
      if (!providerUrl && !fixedHttps(model.baseUrl)) continue;
      seen.add(model.id);
      models.push({
        id: model.id,
        name: typeof model.name === "string" && model.name.trim() ? model.name : model.id,
        seesImages: Array.isArray(model.input) && model.input.includes("image"),
      });
    }
    if (models.length === 0) continue;
    items.push({
      id: provider.id,
      name: typeof provider.name === "string" && provider.name.trim() ? provider.name : provider.id,
      keyEnv,
      models,
    });
  }
  items.sort((a, b) => {
    const left = rank.has(a.id) ? rank.get(a.id) : 1000;
    const right = rank.has(b.id) ? rank.get(b.id) : 1000;
    if (left !== right) return left - right;
    return a.name.localeCompare(b.name, "en");
  });
  return items;
}

export function listCatalog() {
  pending ??= loadCatalog();
  return pending;
}

export async function publicCatalog() {
  return (await listCatalog()).map(({ id, name, models }) => ({ id, name, models }));
}

export async function catalogEntry(id) {
  return (await listCatalog()).find((item) => item.id === id);
}
