import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { catalogEntry, listCatalog, publicCatalog } from "./catalog.js";
import { DEEPSEEK_KEY, GATEWAY_KEY, LOCAL_KEY, describeKey, describeRefs, putKey, readKey, removeKey } from "./credentials.js";
import { DEFAULT_LOCAL_BASE, LOCAL_PLACEHOLDER, LOCAL_PROVIDER, listLocalModels, normalizeLocalBaseURL, normalizeLocalModelId } from "./local.js";

const require = createRequire(import.meta.url);
const YAML = require("yaml");

export const DEEPSEEK_MODELS = ["deepseek-v4-pro", "deepseek-flash"];
export const GATEWAY_PROVIDER = "shasha-gateway";
export { LOCAL_PROVIDER, listLocalModels };

const ROUTES = ["deepseek", "catalog", "gateway", "local"];

const DEFAULTS = {
  active: "deepseek",
  deepseekModel: "deepseek-v4-pro",
  catalogProvider: "",
  catalogModel: "",
  gatewayBaseURL: "",
  gatewayModel: "",
  localBaseURL: DEFAULT_LOCAL_BASE,
  localModel: "",
  roles: [],
};

const MISSING_ROUTE = "这个角色用的模型还没接上。打开设置，把密钥和模型填好。";

function settingsPath(home) {
  return path.join(home, "shasha-settings.json");
}

export function gatewayPatchPath(home) {
  return path.join(home, "shasha-gateway.patch.yml");
}

export function catalogPatchPath(home) {
  return path.join(home, "shasha-catalog.patch.yml");
}

export function localPatchPath(home) {
  return path.join(home, "shasha-local.patch.yml");
}

async function readSettings(home) {
  try {
    const parsed = JSON.parse(await readFile(settingsPath(home), "utf8"));
    const active = ROUTES.includes(parsed?.active) ? parsed.active : "deepseek";
    return {
      active,
      deepseekModel: DEEPSEEK_MODELS.includes(parsed?.deepseekModel) ? parsed.deepseekModel : DEFAULTS.deepseekModel,
      catalogProvider: typeof parsed?.catalogProvider === "string" ? parsed.catalogProvider : "",
      catalogModel: typeof parsed?.catalogModel === "string" ? parsed.catalogModel : "",
      gatewayBaseURL: typeof parsed?.gatewayBaseURL === "string" ? parsed.gatewayBaseURL : "",
      gatewayModel: typeof parsed?.gatewayModel === "string" ? parsed.gatewayModel : "",
      localBaseURL: typeof parsed?.localBaseURL === "string" && parsed.localBaseURL.trim()
        ? parsed.localBaseURL
        : DEFAULTS.localBaseURL,
      localModel: typeof parsed?.localModel === "string" ? parsed.localModel : "",
      roles: normalizeRoles(parsed?.roles, false),
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return { ...DEFAULTS, roles: [] };
    }
    throw new Error("设置读不了。", { cause: error });
  }
}

function normalizeRoles(raw, strict) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    if (!strict) return [];
    throw new Error("角色格式不对。");
  }
  if (raw.length > 8) throw new Error("角色最多八个。");
  const roles = [];
  const seen = new Set();
  for (const item of raw) {
    const mention = item && typeof item.mention === "string" ? item.mention.trim() : "";
    const route = item && ROUTES.includes(item.route) ? item.route : "";
    const mentionOk = /^[\p{L}\p{N}_-]{1,16}$/u.test(mention) && !seen.has(mention);
    if (!item || typeof item !== "object" || !mentionOk || !route) {
      if (!strict) continue;
      if (!mention) throw new Error("给角色起一个称呼。");
      if (!mentionOk) throw new Error(seen.has(mention) ? "两个角色不要用同一个称呼。" : "称呼用文字或数字，不要空格。");
      throw new Error("给角色选一个模型。");
    }
    seen.add(mention);
    const brief = typeof item.brief === "string" ? item.brief.trim().slice(0, 400) : "";
    const id = typeof item.id === "string" && /^[0-9a-f-]{8,40}$/i.test(item.id) ? item.id : randomUUID();
    roles.push({ id, mention, brief, route });
  }
  return roles;
}

function normalizeBaseURL(raw) {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("先填写网关地址。");
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("网关地址无法识别。");
  }
  if (url.username || url.password) throw new Error("地址里不要写密钥。");
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("地址要用 https。");
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
}

function normalizeModelId(raw) {
  if (typeof raw !== "string") throw new Error("先填写模型 ID。");
  const model = raw.trim();
  if (!/^[\w.\-:]{1,128}$/.test(model)) throw new Error("模型 ID 只能用字母、数字、点、横线、下划线和冒号。");
  return model;
}

async function writeSettings(home, settings) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const file = settingsPath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  const body = {
    active: settings.active,
    deepseekModel: settings.deepseekModel,
    catalogProvider: settings.catalogProvider,
    catalogModel: settings.catalogModel,
    gatewayBaseURL: settings.gatewayBaseURL,
    gatewayModel: settings.gatewayModel,
    localBaseURL: settings.localBaseURL,
    localModel: settings.localModel,
    roles: settings.roles,
  };
  await writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`);
  await rename(tmp, file);
}

export async function writeGatewayPatch(home, settings) {
  const file = gatewayPatchPath(home);
  if (!settings.gatewayBaseURL || !settings.gatewayModel) {
    const { rm } = await import("node:fs/promises");
    await rm(file, { force: true });
    return "";
  }
  const patch = [{
    id: "llm-pi-ai",
    config: {
      providers: {
        [GATEWAY_PROVIDER]: {
          displayName: "自定义网关",
          apiKeyEnv: GATEWAY_KEY,
          api: "openai-completions",
          baseURL: settings.gatewayBaseURL,
          compat: { maxTokensField: "max_tokens" },
          models: [{ id: settings.gatewayModel, name: settings.gatewayModel }],
        },
      },
    },
  }];
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, YAML.stringify(patch));
  await rename(tmp, file);
  return file;
}

export async function writeLocalPatch(home, settings) {
  const file = localPatchPath(home);
  if (!settings.localBaseURL || !settings.localModel) {
    const { rm } = await import("node:fs/promises");
    await rm(file, { force: true });
    return "";
  }
  const patch = [{
    id: "llm-pi-ai",
    config: {
      providers: {
        [LOCAL_PROVIDER]: {
          displayName: "本地模型",
          apiKeyEnv: LOCAL_KEY,
          api: "openai-completions",
          baseURL: settings.localBaseURL,
          compat: { maxTokensField: "max_tokens" },
          models: [{ id: settings.localModel, name: settings.localModel }],
        },
      },
    },
  }];
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, YAML.stringify(patch));
  await rename(tmp, file);
  return file;
}

async function ensureLocalCredential(home) {
  if (await readKey(home, LOCAL_KEY)) return;
  await putKey(home, LOCAL_KEY, LOCAL_PLACEHOLDER);
}

export async function writeCatalogPatch(home, settings) {
  const file = catalogPatchPath(home);
  const entry = await catalogEntry(settings.catalogProvider);
  const known = entry && entry.models.some((model) => model.id === settings.catalogModel);
  if (!known) {
    const { rm } = await import("node:fs/promises");
    await rm(file, { force: true });
    return "";
  }
  const patch = [{
    id: "llm-pi-ai",
    config: {
      providers: {
        [entry.id]: {
          apiKeyEnv: entry.keyEnv,
        },
      },
    },
  }];
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, YAML.stringify(patch));
  await rename(tmp, file);
  return file;
}

function viewKey(info) {
  return { configured: info.configured, masked: info.configured ? info.masked : "" };
}

async function catalogKeyViews(refs) {
  const views = {};
  for (const entry of await listCatalog()) {
    const view = refs[entry.keyEnv];
    if (view?.configured) views[entry.id] = view;
  }
  return views;
}

export async function publicSettings(home) {
  const settings = await readSettings(home);
  const deepseekKey = viewKey(await describeKey(home, DEEPSEEK_KEY));
  const gatewayKey = viewKey(await describeKey(home, GATEWAY_KEY));
  const storedLocal = await readKey(home, LOCAL_KEY);
  const localKey = storedLocal && storedLocal !== LOCAL_PLACEHOLDER
    ? viewKey(await describeKey(home, LOCAL_KEY))
    : { configured: false, masked: "" };
  const refs = await describeRefs(home);
  const catalogKeys = await catalogKeyViews(refs);
  const entry = await catalogEntry(settings.catalogProvider);
  const catalogKey = (entry && catalogKeys[entry.id]) || { configured: false, masked: "" };
  const catalogReady = Boolean(
    entry && catalogKey.configured && entry.models.some((model) => model.id === settings.catalogModel),
  );
  const localReady = settings.localBaseURL !== "" && settings.localModel !== "";
  const ready = settings.active === "deepseek"
    ? deepseekKey.configured
    : settings.active === "catalog"
      ? catalogReady
      : settings.active === "local"
        ? localReady
        : gatewayKey.configured && settings.gatewayBaseURL !== "" && settings.gatewayModel !== "";
  return {
    ...settings,
    deepseekKey,
    catalogKey,
    catalogKeys,
    catalog: await publicCatalog(),
    gatewayKey,
    localKey,
    roles: settings.roles,
    ready,
  };
}

function routeReady(settings, route) {
  if (route === "deepseek") return settings.deepseekKey.configured;
  if (route === "catalog") {
    const known = settings.catalog.some((item) => (
      item.id === settings.catalogProvider && item.models.some((model) => model.id === settings.catalogModel)
    ));
    return Boolean(settings.catalogKey.configured && known);
  }
  if (route === "gateway") return Boolean(settings.gatewayKey.configured && settings.gatewayBaseURL && settings.gatewayModel);
  if (route === "local") return settings.localBaseURL !== "" && settings.localModel !== "";
  return false;
}

function optionalText(value) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("设置格式不对。");
  return value;
}

/**
 * Keys are written only to the credentials file. The returned object is safe
 * to show: it carries a masked preview, never the secret.
 * @param {string} home
 * @param {Record<string, unknown>} patch
 */
export async function saveSettings(home, patch) {
  const current = await readSettings(home);
  const next = { ...current };
  if (patch.active !== undefined) {
    if (!ROUTES.includes(patch.active)) throw new Error("模型来源无法识别。");
    next.active = patch.active;
  }
  if (patch.deepseekModel !== undefined) {
    if (!DEEPSEEK_MODELS.includes(patch.deepseekModel)) throw new Error("DeepSeek 模型无法识别。");
    next.deepseekModel = patch.deepseekModel;
  }
  const catalogProvider = optionalText(patch.catalogProvider);
  if (catalogProvider !== undefined && catalogProvider.trim() !== "") next.catalogProvider = catalogProvider.trim();
  const catalogModel = optionalText(patch.catalogModel);
  if (catalogModel !== undefined && catalogModel.trim() !== "") next.catalogModel = catalogModel.trim();
  const gatewayBase = optionalText(patch.gatewayBaseURL);
  if (gatewayBase !== undefined && gatewayBase.trim() !== "") next.gatewayBaseURL = normalizeBaseURL(gatewayBase);
  const gatewayModel = optionalText(patch.gatewayModel);
  if (gatewayModel !== undefined && gatewayModel.trim() !== "") next.gatewayModel = normalizeModelId(gatewayModel);
  const localBase = optionalText(patch.localBaseURL);
  if (localBase !== undefined && localBase.trim() !== "") next.localBaseURL = normalizeLocalBaseURL(localBase);
  const localModel = optionalText(patch.localModel);
  if (localModel !== undefined && localModel.trim() !== "") next.localModel = normalizeLocalModelId(localModel);
  if (patch.roles !== undefined) next.roles = normalizeRoles(patch.roles, true);
  if (next.active === "gateway") {
    next.gatewayBaseURL = normalizeBaseURL(next.gatewayBaseURL);
    next.gatewayModel = normalizeModelId(next.gatewayModel);
  }
  if (next.active === "local") {
    next.localBaseURL = normalizeLocalBaseURL(next.localBaseURL);
    next.localModel = normalizeLocalModelId(next.localModel);
  }
  const selected = await catalogEntry(next.catalogProvider);
  if (next.active === "catalog") {
    if (!selected) throw new Error("这个提供商不在目录里。");
    if (!selected.models.some((model) => model.id === next.catalogModel)) throw new Error("先选择这个提供商的模型。");
  }

  const deepseekKey = optionalText(patch.deepseekKey);
  const gatewayKey = optionalText(patch.gatewayKey);
  const catalogKey = optionalText(patch.catalogKey);
  const localKey = optionalText(patch.localKey);
  if (patch.clearDeepseekKey === true) await removeKey(home, DEEPSEEK_KEY);
  if (typeof deepseekKey === "string" && deepseekKey.trim() !== "") await putKey(home, DEEPSEEK_KEY, deepseekKey);
  if (patch.clearGatewayKey === true) await removeKey(home, GATEWAY_KEY);
  if (typeof gatewayKey === "string" && gatewayKey.trim() !== "") await putKey(home, GATEWAY_KEY, gatewayKey);
  if (patch.clearLocalKey === true) await removeKey(home, LOCAL_KEY);
  if (typeof localKey === "string" && localKey.trim() !== "") await putKey(home, LOCAL_KEY, localKey);
  if (next.active === "local") await ensureLocalCredential(home);
  if (patch.clearCatalogKey === true || (typeof catalogKey === "string" && catalogKey.trim() !== "")) {
    if (!selected) throw new Error("这个提供商不在目录里。");
  }
  if (patch.clearCatalogKey === true) await removeKey(home, selected.keyEnv);
  if (typeof catalogKey === "string" && catalogKey.trim() !== "") await putKey(home, selected.keyEnv, catalogKey);

  await writeSettings(home, next);
  await writeGatewayPatch(home, next);
  await writeCatalogPatch(home, next);
  await writeLocalPatch(home, next);
  return publicSettings(home);
}

export async function routeFor(home, route) {
  const settings = await publicSettings(home);
  const which = ROUTES.includes(route) ? route : settings.active;
  if (!routeReady(settings, which)) {
    return { ok: false, code: "missing-key", message: MISSING_ROUTE };
  }
  if (which === "catalog") {
    const patch = await writeCatalogPatch(home, settings);
    return {
      ok: true,
      provider: settings.catalogProvider,
      model: settings.catalogModel,
      patches: patch ? [patch] : [],
    };
  }
  if (which === "gateway") {
    const patch = await writeGatewayPatch(home, settings);
    return {
      ok: true,
      provider: GATEWAY_PROVIDER,
      model: settings.gatewayModel,
      patches: [patch],
    };
  }
  if (which === "local") {
    await ensureLocalCredential(home);
    const patch = await writeLocalPatch(home, settings);
    return {
      ok: true,
      provider: LOCAL_PROVIDER,
      model: settings.localModel,
      patches: [patch],
    };
  }
  return { ok: true, provider: "deepseek-official", model: settings.deepseekModel, patches: [] };
}
