import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { catalogEntry, listCatalog, publicCatalog } from "./catalog.js";
import { DEEPSEEK_KEY, LOCAL_KEY, describeKey, describeRefs, putKey, readKey, removeKey } from "./credentials.js";
import {
  LEGACY_GATEWAY_ID,
  gatewayKeyEnv,
  gatewayPatchDocument,
  listGatewayModels,
  normalizeGatewayList,
  normalizeRoleGatewayId,
  normalizeRoleModel,
  pickGateway,
} from "./gateway.js";
import { DEFAULT_LOCAL_BASE, LOCAL_PLACEHOLDER, LOCAL_PROVIDER, listLocalModels, normalizeLocalBaseURL, normalizeLocalModelId } from "./local.js";

const require = createRequire(import.meta.url);
const YAML = require("yaml");

export const DEEPSEEK_MODELS = ["deepseek-v4-pro", "deepseek-flash"];
export { LOCAL_PROVIDER, listLocalModels, listGatewayModels };

const ROUTES = ["deepseek", "catalog", "gateway", "local"];

const DEFAULTS = {
  active: "deepseek",
  deepseekModel: "deepseek-v4-pro",
  catalogProvider: "",
  catalogModel: "",
  gateways: [],
  gatewayId: "",
  localBaseURL: DEFAULT_LOCAL_BASE,
  localModel: "",
  roles: [],
};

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

function storedGateways(parsed) {
  if (Array.isArray(parsed?.gateways)) return normalizeGatewayList(parsed.gateways, false);
  const base = typeof parsed?.gatewayBaseURL === "string" ? parsed.gatewayBaseURL : "";
  const model = typeof parsed?.gatewayModel === "string" ? parsed.gatewayModel : "";
  if (!base && !model) return [];
  return normalizeGatewayList([{
    id: LEGACY_GATEWAY_ID,
    name: "自定义网关",
    protocol: "openai-completions",
    baseURL: base,
    model,
    models: model ? [model] : [],
  }], false);
}

function storedGatewayId(parsed, gateways) {
  const id = typeof parsed?.gatewayId === "string" ? parsed.gatewayId : "";
  if (gateways.some((item) => item.id === id)) return id;
  if (gateways.length === 1) return gateways[0].id;
  return "";
}

async function readSettings(home) {
  try {
    const parsed = JSON.parse(await readFile(settingsPath(home), "utf8"));
    const active = ROUTES.includes(parsed?.active) ? parsed.active : "deepseek";
    const gateways = storedGateways(parsed);
    return {
      active,
      deepseekModel: DEEPSEEK_MODELS.includes(parsed?.deepseekModel) ? parsed.deepseekModel : DEFAULTS.deepseekModel,
      catalogProvider: typeof parsed?.catalogProvider === "string" ? parsed.catalogProvider : "",
      catalogModel: typeof parsed?.catalogModel === "string" ? parsed.catalogModel : "",
      gateways,
      gatewayId: storedGatewayId(parsed, gateways),
      localBaseURL: typeof parsed?.localBaseURL === "string" && parsed.localBaseURL.trim()
        ? parsed.localBaseURL
        : DEFAULTS.localBaseURL,
      localModel: typeof parsed?.localModel === "string" ? parsed.localModel : "",
      roles: normalizeRoles(parsed?.roles, false),
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return { ...DEFAULTS, gateways: [], roles: [] };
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
    const gatewayId = normalizeRoleGatewayId(item.gatewayId, strict);
    const model = normalizeRoleModel(item.model, strict);
    roles.push({ id, mention, brief, route, gatewayId, model });
  }
  return roles;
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
    gateways: settings.gateways,
    gatewayId: settings.gatewayId,
    localBaseURL: settings.localBaseURL,
    localModel: settings.localModel,
    roles: settings.roles,
  };
  await writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`);
  await rename(tmp, file);
}

export async function writeGatewayPatch(home, settings) {
  const file = gatewayPatchPath(home);
  if (!settings.gateways.length) {
    const { rm } = await import("node:fs/promises");
    await rm(file, { force: true });
    return "";
  }
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, YAML.stringify(gatewayPatchDocument(settings.gateways)));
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
  const gateways = [];
  for (const item of settings.gateways) {
    gateways.push({ ...item, key: viewKey(await describeKey(home, gatewayKeyEnv(item.id))) });
  }
  const chosen = pickGateway(gateways, settings.gatewayId);
  const gatewayReady = Boolean(chosen?.key.configured && chosen.baseURL && chosen.model);
  const ready = settings.active === "deepseek"
    ? deepseekKey.configured
    : settings.active === "catalog"
      ? catalogReady
      : settings.active === "local"
        ? localReady
        : gatewayReady;
  return {
    ...settings,
    gateways,
    deepseekKey,
    catalogKey,
    catalogKeys,
    catalog: await publicCatalog(),
    localKey,
    roles: settings.roles,
    ready,
  };
}

function routeReady(settings, route) {
  if (route === "deepseek") return settings.deepseekKey.configured;
  if (route === "catalog") {
    return Boolean(
      settings.catalogKey.configured && settings.catalogProvider && settings.catalogModel,
    );
  }
  if (route === "local") return settings.localBaseURL !== "" && settings.localModel !== "";
  return false;
}

function optionalText(value) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("设置格式不对。");
  return value;
}

async function assertCustomIds(providers) {
  for (const item of providers) {
    if (await catalogEntry(item.id)) throw new Error("这个 ID 已经是目录里的提供商。自定义接口换一个 ID。");
  }
}

async function applyGatewayKeys(home, previous, next, rawList) {
  const kept = new Set(next.map((item) => item.id));
  for (const item of previous) {
    if (!kept.has(item.id)) await removeKey(home, gatewayKeyEnv(item.id));
  }
  const rows = Array.isArray(rawList) ? rawList : [];
  for (const item of next) {
    const raw = rows.find((entry) => entry && typeof entry.id === "string" && entry.id.trim().toLowerCase() === item.id);
    if (!raw || typeof raw !== "object") continue;
    const key = optionalText(raw.key);
    if (typeof key === "string" && key.trim() !== "") await putKey(home, gatewayKeyEnv(item.id), key);
    else if (raw.clearKey === true) await removeKey(home, gatewayKeyEnv(item.id));
  }
}

export async function probeGatewayModels(home, payload) {
  let key = typeof payload?.key === "string" ? payload.key : "";
  const providerId = normalizeRoleGatewayId(payload?.providerId, false);
  if (!key.trim() && providerId) key = await readKey(home, gatewayKeyEnv(providerId));
  return listGatewayModels({
    baseURL: typeof payload?.baseURL === "string" ? payload.baseURL : "",
    protocol: typeof payload?.protocol === "string" ? payload.protocol : "",
    key,
  });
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
  if (patch.gateways !== undefined) {
    next.gateways = normalizeGatewayList(patch.gateways, true);
    await assertCustomIds(next.gateways);
  }
  if (patch.gatewayId !== undefined) {
    const requested = optionalText(patch.gatewayId);
    if (requested === undefined) throw new Error("设置格式不对。");
    const trimmed = requested.trim().toLowerCase();
    if (trimmed && !next.gateways.some((item) => item.id === trimmed)) {
      if (patch.gateways === undefined) throw new Error("这家接口不在列表里。");
      next.gatewayId = "";
    } else {
      next.gatewayId = trimmed;
    }
  }
  if (!next.gateways.some((item) => item.id === next.gatewayId)) {
    next.gatewayId = next.gateways.length === 1 ? next.gateways[0].id : "";
  }
  const localBase = optionalText(patch.localBaseURL);
  if (localBase !== undefined && localBase.trim() !== "") next.localBaseURL = normalizeLocalBaseURL(localBase);
  const localModel = optionalText(patch.localModel);
  if (localModel !== undefined && localModel.trim() !== "") next.localModel = normalizeLocalModelId(localModel);
  if (patch.roles !== undefined) next.roles = normalizeRoles(patch.roles, true);
  if (next.active === "gateway") {
    const chosen = pickGateway(next.gateways, next.gatewayId);
    if (!chosen?.model) throw new Error(chosen ? "这家至少留一个模型 ID。" : "先加上一个自定义接口，并选定默认的一家。");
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
  const catalogKey = optionalText(patch.catalogKey);
  const localKey = optionalText(patch.localKey);
  if (patch.clearDeepseekKey === true) await removeKey(home, DEEPSEEK_KEY);
  if (typeof deepseekKey === "string" && deepseekKey.trim() !== "") await putKey(home, DEEPSEEK_KEY, deepseekKey);
  if (patch.gateways !== undefined) await applyGatewayKeys(home, current.gateways, next.gateways, patch.gateways);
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

const MISSING_ROUTE = "这个角色用的模型还没接上。打开设置，把密钥和模型填好。";

export async function routeFor(home, route, pick = {}) {
  const settings = await publicSettings(home);
  const which = ROUTES.includes(route) ? route : settings.active;
  if (which === "gateway") {
    const requested = typeof pick.gatewayId === "string" && pick.gatewayId.trim() ? pick.gatewayId.trim() : settings.gatewayId;
    const chosen = pickGateway(settings.gateways, requested);
    if (!chosen?.key?.configured || !chosen.model) {
      return { ok: false, code: "missing-key", message: MISSING_ROUTE };
    }
    let model = chosen.model;
    if (typeof pick.model === "string" && pick.model.trim()) {
      const wanted = pick.model.trim();
      if (!chosen.models.some((item) => item.id === wanted)) {
        return { ok: false, code: "bad-request", message: "这个角色选的模型不在这家接口上。" };
      }
      model = wanted;
    }
    const patch = await writeGatewayPatch(home, settings);
    return { ok: true, provider: chosen.id, model, patches: [patch] };
  }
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
