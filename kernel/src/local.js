export const LOCAL_PROVIDER = "shasha-local";
export const DEFAULT_LOCAL_BASE = "http://127.0.0.1:11434/v1";
export const LOCAL_PLACEHOLDER = "shasha-local-unkeyed";

function isLocalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return true;
  if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) return true;
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return false;
  const [a, b] = parts;
  if (a === 127 || a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return a === 169 && b === 254;
}

export function normalizeLocalBaseURL(raw) {
  const text = typeof raw === "string" && raw.trim() ? raw.trim() : DEFAULT_LOCAL_BASE;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error("本地地址无法识别。");
  }
  if (url.username || url.password) throw new Error("地址里不要写密钥。");
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("本地地址要用 http 或 https。");
  if (!isLocalHost(url.hostname)) throw new Error("本地模型只连接这台电脑或局域网。");
  url.hash = "";
  url.search = "";
  const bare = url.pathname === "" || url.pathname === "/";
  url.pathname = bare ? "/v1" : url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
}

export function normalizeLocalModelId(raw) {
  if (typeof raw !== "string") throw new Error("先填写本机模型。");
  const model = raw.trim();
  if (!/^[\w.\-:/]{1,128}$/.test(model)) {
    throw new Error("模型名只能用字母、数字、点、横线、下划线、冒号和斜线。");
  }
  return model;
}

function originOf(base) {
  const url = new URL(base);
  url.pathname = "";
  url.search = "";
  return url.toString().replace(/\/$/, "");
}

async function readJson(url) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

function addModel(models, id, name) {
  if (typeof id !== "string") return;
  const trimmed = id.trim();
  if (!trimmed || models.has(trimmed) || trimmed.length > 128) return;
  models.set(trimmed, typeof name === "string" && name.trim() ? name.trim() : trimmed);
}

/**
 * Ask a local OpenAI-compatible server, and Ollama's own tags endpoint, which models are installed.
 * @param {string} raw
 */
export async function listLocalModels(raw) {
  let base;
  try {
    base = normalizeLocalBaseURL(raw);
  } catch (error) {
    return { ok: false, models: [], message: error instanceof Error ? error.message : "本地地址无法识别。" };
  }
  const models = new Map();
  let reached = false;
  try {
    const body = await readJson(`${base}/models`);
    reached = true;
    const rows = Array.isArray(body?.data) ? body.data : [];
    for (const row of rows) addModel(models, row?.id, row?.name || row?.id);
  } catch {
    // The OpenAI list is optional. Ollama's tag list is the other door.
  }
  try {
    const body = await readJson(`${originOf(base)}/api/tags`);
    reached = true;
    const rows = Array.isArray(body?.models) ? body.models : [];
    for (const row of rows) addModel(models, row?.name || row?.model, row?.name || row?.model);
  } catch {
    // A server that only speaks the OpenAI list has already been read.
  }
  const listed = [...models.entries()].slice(0, 200).map(([id, name]) => ({ id, name }));
  if (!reached) {
    return { ok: false, models: [], message: "没有连上。先在这台电脑运行 Ollama，或检查地址。" };
  }
  if (listed.length === 0) return { ok: true, models: [], message: "连上了，但这里还没有模型。" };
  return { ok: true, models: listed, message: `读到 ${listed.length} 个模型。` };
}
