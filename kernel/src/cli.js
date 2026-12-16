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

async function dispatch(name, payload = {}, options = {}) {
  if (name === "doctor") return doctor();
  if (name === "cancel") return { ok: true };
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
  if (name === "write") return writeTurn(home, payload, options);
  throw new Error(`unknown command: ${name}`);
}

let output = Promise.resolve();

function writeLine(value) {
  const line = `${JSON.stringify(value)}\n`;
  output = output.then(() => {
    if (process.stdout.write(line)) return undefined;
    return new Promise((resolve) => process.stdout.once("drain", resolve));
  });
  return output;
}

async function serve() {
  booksRoot();
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let tail = Promise.resolve();
  let active = null;
  let skipWrite = false;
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
    if (request?.command === "cancel") {
      if (active?.command === "write") active.abort();
      else skipWrite = true;
      await writeLine({ id, ok: true, result: { ok: true } });
      continue;
    }
    tail = tail.then(async () => {
      if (request.command === "write" && skipWrite) {
        skipWrite = false;
        await writeLine({ id, ok: true, result: { ok: false, code: "cancelled", message: "已停下。" } });
        return;
      }
      const controller = new AbortController();
      const token = {};
      active = {
        command: request.command,
        token,
        abort() {
          controller.abort();
        },
      };
      try {
        const result = await dispatch(request.command, request.payload ?? {}, {
          signal: controller.signal,
          onText: (text) => {
            void writeLine({ id, event: "delta", text });
          },
        });
        await writeLine({ id, ok: true, result });
      } catch (error) {
        await writeLine({ id, ok: false, error: fail(error) });
      } finally {
        if (active?.token === token) active = null;
      }
    }).catch((error) => {
      process.stderr.write(`${fail(error)}\n`);
    });
  }
  await tail;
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
