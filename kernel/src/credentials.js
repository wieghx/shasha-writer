import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { maskSecret } from "./mask.js";

const require = createRequire(import.meta.url);
const YAML = require("yaml");

export const DEEPSEEK_KEY = "DEEPSEEK_API_KEY";
export const GATEWAY_KEY = "SHASHA_GATEWAY_API_KEY";
export const LOCAL_KEY = "SHASHA_LOCAL_API_KEY";

function credentialsPath(home) {
  return path.join(home, ".credentials.yaml");
}

async function readDocument(home) {
  const file = credentialsPath(home);
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return { refs: {}, records: undefined };
    }
    throw new Error("凭据文件读不了，没有改动。", { cause: error });
  }
  let parsed;
  try {
    parsed = YAML.parse(text);
  } catch (error) {
    throw new Error("凭据文件读不了，没有改动。", { cause: error });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("凭据文件读不了，没有改动。");
  }
  const refs = parsed.refs && typeof parsed.refs === "object" && !Array.isArray(parsed.refs) ? { ...parsed.refs } : {};
  const records = parsed.records && typeof parsed.records === "object" ? parsed.records : undefined;
  return { refs, records };
}

async function writeDocument(home, doc) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  const file = credentialsPath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  const text = YAML.stringify({ version: 1, refs: doc.refs, ...(doc.records ? { records: doc.records } : {}) });
  await writeFile(tmp, text, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
  await chmod(file, 0o600);
}

function cleanSecret(value) {
  if (typeof value !== "string") throw new Error("密钥不是文本。");
  const trimmed = value.trim();
  if (!trimmed) throw new Error("密钥是空的。");
  if (trimmed.length > 4000 || /[\r\n]/.test(trimmed)) throw new Error("密钥格式不对。");
  return trimmed;
}

function viewSecret(value) {
  if (typeof value !== "string" || value.length === 0) return { configured: false, masked: "" };
  return { configured: true, masked: maskSecret(value) };
}

export async function describeKey(home, name) {
  const { refs } = await readDocument(home);
  return viewSecret(refs[name]);
}

/** Kernel-only. Callers must not send this string to the window. */
export async function readKey(home, name) {
  const { refs } = await readDocument(home);
  const value = refs[name];
  return typeof value === "string" ? value : "";
}

/** Masked previews only. The raw secrets stay out of this object. */
export async function describeRefs(home) {
  const { refs } = await readDocument(home);
  const views = {};
  for (const [name, value] of Object.entries(refs)) {
    const view = viewSecret(value);
    if (view.configured) views[name] = view;
  }
  return views;
}

/** Raw values stay in this process so a model error can be scrubbed. */
export async function storedSecrets(home) {
  const { refs } = await readDocument(home);
  return Object.values(refs).filter((value) => typeof value === "string" && value.length > 0);
}

export async function putKey(home, name, value) {
  const secret = cleanSecret(value);
  const doc = await readDocument(home);
  doc.refs[name] = secret;
  await writeDocument(home, doc);
}

export async function removeKey(home, name) {
  const doc = await readDocument(home);
  delete doc.refs[name];
  await writeDocument(home, doc);
}
