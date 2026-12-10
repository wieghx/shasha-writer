import readline from "node:readline";
import { doctor } from "./doctor.js";
import { harnessHome } from "./home.js";
import { createBook, createChapter, listLibrary, openBook, readChapter, removeChapter, saveBook } from "./library.js";
import { redact } from "./redact.js";
import { listLocalModels, probeGatewayModels, publicSettings, saveSettings } from "./settings.js";
import { writeTurn } from "./write.js";

const command = process.argv[2] ?? "doctor";

function booksRoot() {
  const root = process.env.SHASHA_BOOKS_ROOT;
  if (!root) throw new Error("没有书库目录。");
  return root;
}

function fail(error) {
  return redact(error instanceof Error ? error.message : String(error));
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("格式不对");
    return parsed;
  } catch {
    throw new Error("请求格式不对。");
  }
}

async function dispatch(name, payload = {}) {
  if (name === "doctor") return doctor();
  const home = harnessHome();
  if (name === "settings-get") return publicSettings(home);
  if (name === "settings-save") return saveSettings(home, payload);
  if (name === "local-models") return listLocalModels(payload.baseURL);
  if (name === "gateway-models") return probeGatewayModels(home, payload);
  if (name === "library-list") return listLibrary(booksRoot());
  if (name === "library-open") return openBook(booksRoot(), payload.id, payload.chapterId);
  if (name === "library-create") return createBook(booksRoot(), payload);
  if (name === "library-save") return saveBook(booksRoot(), payload);
  if (name === "chapter-create") return createChapter(booksRoot(), payload.id);
  if (name === "chapter-remove") return removeChapter(booksRoot(), payload.id, payload.chapterId);
  if (name === "chapter-read") return readChapter(booksRoot(), payload.id, payload.chapterId);
  if (name === "write") return writeTurn(home, payload);
  throw new Error(`unknown command: ${name}`);
}

async function serve() {
  booksRoot();
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let request;
    try {
      request = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const id = request?.id;
    try {
      const result = await dispatch(request?.command, request?.payload ?? {});
      process.stdout.write(`${JSON.stringify({ id, ok: true, result })}\n`);
    } catch (error) {
      process.stdout.write(`${JSON.stringify({ id, ok: false, error: fail(error) })}\n`);
    }
  }
}

if (command === "serve") {
  serve().catch((error) => {
    process.stderr.write(`${fail(error)}\n`);
    process.exit(1);
  });
} else {
  try {
    const payload = command === "doctor" ? {} : await readStdin();
    const report = await dispatch(command, payload);
    process.stdout.write(`${JSON.stringify(report)}\n`);
  } catch (error) {
    process.stderr.write(`${fail(error)}\n`);
    process.exit(1);
  }
}
