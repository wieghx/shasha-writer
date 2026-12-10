import { GATEWAY_KEY } from "./credentials.js";

export const GATEWAY_PROTOCOLS = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
];

export const LEGACY_GATEWAY_ID = "shasha-gateway";

const MAX_PROVIDERS = 8;
const MAX_MODELS = 24;
const MAX_LISTED = 200;
const MAX_BODY = 1_000_000;
const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const MODEL_RE = /^[\w.\-:/]{1,128}$/;
const RESERVED = new Set(["shasha-local", "deepseek-official"]);
const ANTHROPIC_VERSION = "2023-06-01";

export function gatewayKeyEnv(id) {
  if (id === LEGACY_GATEWAY_ID) return GATEWAY_KEY;
  return `SHASHA_GW_${id.toUpperCase().replaceAll("-", "_")}`;
}

export function normalizeRoleGatewayId(raw, strict) {
  if (raw === undefined || raw === null || raw === "") return "";
  const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!ID_RE.test(id)) {
    if (!strict) return "";
    throw new Error("这个角色的接口认不出。");
  }
  return id;
}

export function normalizeRoleModel(raw, strict) {
  if (raw === undefined || raw === null || raw === "") return "";
  try {
    return normalizeGatewayModelId(raw);
  } catch (error) {
    if (!strict) return "";
    throw error;
  }
}

export function normalizeGatewayBaseURL(raw) {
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

export function normalizeGatewayModelId(raw) {
  if (typeof raw !== "string") throw new Error("先填写模型 ID。");
  const model = raw.trim();
  if (!MODEL_RE.test(model)) throw new Error("模型 ID 只能用字母、数字、点、横线、下划线、冒号和斜线。");
  return model;
}

function normalizeName(id, raw) {
  const name = typeof raw === "string" ? raw.replace(/[\r\n]/g, " ").trim().slice(0, 40) : "";
  return name || id;
}

function modelName(id, raw) {
  const name = typeof raw === "string" ? raw.replace(/[\r\n]/g, " ").trim().slice(0, 80) : "";
  return name || id;
}

function normalizeOne(item, strict) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    if (!strict) return null;
    throw new Error("自定义接口格式不对。");
  }
  const id = typeof item.id === "string" ? item.id.trim().toLowerCase() : "";
  if (!ID_RE.test(id)) {
    if (!strict) return null;
    throw new Error(id ? "Provider ID 用小写字母开头，后面只写小写字母、数字或横线。" : "先写 Provider ID。");
  }
  if (RESERVED.has(id)) {
    if (!strict) return null;
    throw new Error("这个 ID 留给写作台自己用。");
  }
  const protocol = GATEWAY_PROTOCOLS.includes(item.protocol) ? item.protocol : "";
  if (!protocol) {
    if (!strict) return null;
    throw new Error("协议要选这四种里的一种。");
  }
  let baseURL;
  try {
    baseURL = normalizeGatewayBaseURL(item.baseURL);
  } catch (error) {
    if (!strict) return null;
    throw error;
  }
  const models = [];
  const seen = new Set();
  const listed = Array.isArray(item.models) ? item.models : [];
  if (strict && listed.length > MAX_MODELS) throw new Error("一家最多留下 24 个模型。");
  for (const entry of listed) {
    if (models.length >= MAX_MODELS) break;
    const rawId = typeof entry === "string" ? entry : entry?.id;
    let modelId;
    try {
      modelId = normalizeGatewayModelId(rawId);
    } catch (error) {
      if (!strict) continue;
      throw error;
    }
    if (seen.has(modelId)) continue;
    seen.add(modelId);
    const rawName = typeof entry === "string" ? entry : entry?.name;
    models.push({ id: modelId, name: modelName(modelId, rawName) });
  }
  let model = "";
  if (typeof item.model === "string" && item.model.trim()) {
    try {
      model = normalizeGatewayModelId(item.model);
    } catch (error) {
      if (!strict) model = "";
      else throw error;
    }
  }
  if (model && !seen.has(model)) {
    if (models.length >= MAX_MODELS) {
      if (!strict) model = models[0]?.id ?? "";
      else throw new Error("一家最多留下 24 个模型。");
    } else {
      models.push({ id: model, name: model });
      seen.add(model);
    }
  }
  if (!model) model = models[0]?.id ?? "";
  if (strict && !model) throw new Error("这家至少留一个模型 ID。");
  return {
    id,
    name: normalizeName(id, item.name),
    protocol,
    baseURL,
    model,
    models,
  };
}

export function normalizeGatewayList(raw, strict) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    if (!strict) return [];
    throw new Error("自定义接口格式不对。");
  }
  if (raw.length > MAX_PROVIDERS) throw new Error("自定义接口最多八家。");
  const providers = [];
  const seen = new Set();
  for (const item of raw) {
    const normalized = normalizeOne(item, strict);
    if (!normalized) continue;
    if (seen.has(normalized.id)) {
      if (!strict) continue;
      throw new Error("两家不要用同一个 Provider ID。");
    }
    seen.add(normalized.id);
    providers.push(normalized);
  }
  return providers;
}

export function pickGateway(gateways, id) {
  if (typeof id === "string" && id) {
    const found = gateways.find((item) => item.id === id);
    if (found) return found;
  }
  if (gateways.length === 1) return gateways[0];
  return undefined;
}

export function gatewayPatchDocument(providers) {
  const entries = {};
  for (const item of providers) {
    const spec = {
      displayName: item.name,
      apiKeyEnv: gatewayKeyEnv(item.id),
      api: item.protocol,
      baseURL: item.baseURL,
      models: item.models.map((model) => ({ id: model.id, name: model.name || model.id })),
    };
    if (item.protocol === "openai-completions") spec.compat = { maxTokensField: "max_tokens" };
    entries[item.id] = spec;
  }
  return [{ id: "llm-pi-ai", config: { providers: entries } }];
}

function listingUrl(baseURL, protocol) {
  const base = baseURL.replace(/\/+$/, "");
  if (protocol === "google-generative-ai") return `${base}/models?pageSize=1000`;
  if (protocol !== "anthropic-messages") return `${base}/models`;
  const root = base.endsWith("/v1") ? base.slice(0, -3) : base;
  return `${root}/v1/models?limit=1000`;
}

function headerKey(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return "";
  const key = raw.trim();
  if (key.length > 4000) return null;
  for (let index = 0; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    if (code < 32 || code === 127 || code > 255) return null;
  }
  return key;
}

function addListed(models, id, name) {
  if (typeof id !== "string") return;
  const trimmed = id.trim().replace(/^models\//, "");
  if (!MODEL_RE.test(trimmed) || models.has(trimmed)) return;
  models.set(trimmed, modelName(trimmed, name));
}

function readListing(protocol, body) {
  const models = new Map();
  let rows = 0;
  if (protocol === "google-generative-ai") {
    const listed = body?.models;
    if (!Array.isArray(listed)) return null;
    for (const row of listed) {
      rows += 1;
      const methods = row?.supportedGenerationMethods;
      if (Array.isArray(methods) && !methods.includes("generateContent")) continue;
      const id = typeof row?.name === "string" ? row.name : "";
      addListed(models, id, row?.displayName);
    }
    return { models, rows };
  }
  if (Array.isArray(body?.data)) {
    for (const row of body.data) {
      rows += 1;
      addListed(models, row?.id, row?.name || row?.display_name || row?.displayName);
    }
    return { models, rows };
  }
  if (body?.models && typeof body.models === "object" && !Array.isArray(body.models)) {
    for (const [key, row] of Object.entries(body.models)) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      rows += 1;
      addListed(models, key || row.id, row.name || row.display_name || row.displayName);
    }
    return { models, rows };
  }
  return null;
}

async function readBounded(response) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

/**
 * Ask one custom endpoint which models it lists. The key stays in this process.
 * @param {{ baseURL?: string, protocol?: string, key?: string }} input
 */
export async function listGatewayModels(input) {
  let baseURL;
  try {
    baseURL = normalizeGatewayBaseURL(input?.baseURL);
  } catch (error) {
    return { ok: false, models: [], message: error instanceof Error ? error.message : "网关地址无法识别。" };
  }
  if (!GATEWAY_PROTOCOLS.includes(input?.protocol)) {
    return { ok: false, models: [], message: "协议要选这四种里的一种。" };
  }
  const key = headerKey(input?.key);
  if (key === null) return { ok: false, models: [], message: "密钥格式不对。" };
  const url = listingUrl(baseURL, input.protocol);
  const headers = { accept: "application/json" };
  if (input.protocol === "anthropic-messages") {
    headers["anthropic-version"] = ANTHROPIC_VERSION;
    if (key) headers["x-api-key"] = key;
  } else if (input.protocol === "google-generative-ai") {
    if (key) headers["x-goog-api-key"] = key;
  } else if (key) {
    headers.authorization = `Bearer ${key}`;
  }
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    return { ok: false, models: [], message: "没有连上。" };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const refused = response.status === 401 || response.status === 403;
    return { ok: false, models: [], message: refused ? "对方拒绝了密钥。" : `对方返回 ${response.status}。` };
  }
  const text = await readBounded(response);
  if (text === null) return { ok: false, models: [], message: "列表太长，自己填模型 ID。" };
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, models: [], message: "返回的不是模型列表。自己填模型 ID。" };
  }
  const listed = readListing(input.protocol, body);
  if (!listed) return { ok: false, models: [], message: "返回的不是模型列表。自己填模型 ID。" };
  const models = [...listed.models.entries()].slice(0, MAX_LISTED).map(([id, name]) => ({ id, name }));
  if (models.length === 0) {
    const message = listed.rows > 0
      ? "连上了，但这些模型 ID 写不进来。自己填一个。"
      : "连上了，但列表是空的。自己填模型 ID。";
    return { ok: true, models: [], message };
  }
  return { ok: true, models, message: `读到 ${models.length} 个模型。` };
}
