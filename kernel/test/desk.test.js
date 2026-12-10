import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { DEEPSEEK_KEY, LOCAL_KEY, describeKey, putKey, readKey } from "../src/credentials.js";
import { LOCAL_PLACEHOLDER } from "../src/local.js";
import { createBook, createChapter, listLibrary, openBook, readChapter, removeChapter, saveBook } from "../src/library.js";
import { maskSecret } from "../src/mask.js";
import { buildPrompt } from "../src/prompt.js";
import { redact } from "../src/redact.js";
import { listLocalModels, publicSettings, saveSettings } from "../src/settings.js";
import { writeTurn } from "../src/write.js";

const SECRET = "sk-test-abcdefghijklmnopqrstuvwxyz123456";

async function tempDir() {
  return mkdtemp(path.join(tmpdir(), "shasha-desk-"));
}

test("mask hides the middle of a long key", () => {
  const masked = maskSecret(SECRET);
  assert.equal(masked.includes(SECRET), false);
  assert.match(masked, /^sk-test-/);
  assert.match(masked, /3456$/);
  assert.match(masked, /•{8,}/);
});

test("short secrets are fully masked", () => {
  assert.equal(maskSecret("sk-short"), "•".repeat("sk-short".length));
});

test("settings save returns a redacted view and locks the file", async () => {
  const home = await tempDir();
  try {
    const saved = await saveSettings(home, { deepseekKey: SECRET, deepseekModel: "deepseek-flash" });
    assert.equal(saved.deepseekKey.configured, true);
    assert.equal(JSON.stringify(saved).includes(SECRET), false);
    assert.equal(saved.deepseekModel, "deepseek-flash");
    assert.equal(saved.ready, true);
    const again = await publicSettings(home);
    assert.equal(again.deepseekKey.masked, saved.deepseekKey.masked);
    const settingsFile = await readFile(path.join(home, "shasha-settings.json"), "utf8");
    assert.equal(settingsFile.includes(SECRET), false);
    const credentials = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(credentials.includes(SECRET), true);
    const mode = (await stat(path.join(home, ".credentials.yaml"))).mode & 0o777;
    assert.equal(mode, 0o600);
    const described = await describeKey(home, DEEPSEEK_KEY);
    assert.equal(described.masked.includes(SECRET), false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("saving one key keeps the other", async () => {
  const home = await tempDir();
  const gateway = "gw-test-abcdefghijklmnopqrstuvwxyz123456";
  try {
    await saveSettings(home, {
      deepseekKey: SECRET,
      gatewayKey: gateway,
      gatewayBaseURL: "https://gateway.example/v1",
      gatewayModel: "demo-model",
    });
    await saveSettings(home, { deepseekKey: `${SECRET}zz` });
    const credentials = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(credentials.includes(gateway), true);
    assert.equal(credentials.includes(SECRET), true);
    assert.equal(credentials.includes(`${SECRET}zz`), true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("clearing a key leaves the route without a credential", async () => {
  const home = await tempDir();
  try {
    await saveSettings(home, { deepseekKey: SECRET });
    const cleared = await saveSettings(home, { clearDeepseekKey: true });
    assert.equal(cleared.deepseekKey.configured, false);
    assert.equal(cleared.ready, false);
    const credentials = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(credentials.includes(SECRET), false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("catalog providers keep the key out of the patch", async () => {
  const home = await tempDir();
  try {
    const view = await publicSettings(home);
    const xiaomi = view.catalog.find((item) => item.id === "xiaomi");
    const qwen = view.catalog.find((item) => item.id === "qwen-token-plan-cn");
    const moonshot = view.catalog.find((item) => item.id === "moonshotai-cn");
    const moonshotGlobal = view.catalog.find((item) => item.id === "moonshotai");
    assert.ok(xiaomi);
    assert.ok(qwen);
    assert.ok(moonshot);
    assert.ok(xiaomi.models.some((model) => model.id === "mimo-v2.6-pro"));
    assert.ok(qwen.models.some((model) => model.id.includes("qwen")));
    const saved = await saveSettings(home, {
      active: "catalog",
      catalogProvider: "xiaomi",
      catalogModel: xiaomi.models[0].id,
      catalogKey: SECRET,
      deepseekKey: `${SECRET}zz`,
    });
    assert.equal(saved.ready, true);
    assert.equal(saved.active, "catalog");
    assert.equal(saved.catalogProvider, "xiaomi");
    assert.equal(JSON.stringify(saved).includes(SECRET), false);
    assert.equal(saved.catalogKeys.xiaomi.configured, true);
    const patch = await readFile(path.join(home, "shasha-catalog.patch.yml"), "utf8");
    assert.match(patch, /xiaomi:/);
    assert.match(patch, /XIAOMI_API_KEY/);
    assert.equal(patch.includes(SECRET), false);
    const settingsFile = await readFile(path.join(home, "shasha-settings.json"), "utf8");
    assert.equal(settingsFile.includes(SECRET), false);
    const credentials = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(credentials.includes("XIAOMI_API_KEY"), true);
    assert.equal(credentials.includes("DEEPSEEK_API_KEY"), true);
    const shared = await saveSettings(home, {
      active: "catalog",
      catalogProvider: "moonshotai-cn",
      catalogModel: moonshot.models[0].id,
      catalogKey: SECRET,
    });
    assert.equal(shared.catalogKeys["moonshotai-cn"].masked, shared.catalogKeys.moonshotai.masked);
    assert.equal(moonshotGlobal.models.length > 0, true);
    const cleared = await saveSettings(home, {
      active: "catalog",
      catalogProvider: "xiaomi",
      catalogModel: xiaomi.models[0].id,
      clearCatalogKey: true,
    });
    assert.equal(cleared.catalogKeys.xiaomi, undefined);
    assert.equal(cleared.ready, false);
    await assert.rejects(
      () => saveSettings(home, { active: "catalog", catalogProvider: "not-a-provider", catalogModel: "x" }),
      /目录/,
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("gateway settings keep the key out of the patch", async () => {
  const home = await tempDir();
  try {
    await saveSettings(home, {
      active: "gateway",
      gatewayBaseURL: "https://gateway.example/v1/",
      gatewayModel: "demo-model",
      gatewayKey: SECRET,
    });
    const patch = await readFile(path.join(home, "shasha-gateway.patch.yml"), "utf8");
    assert.match(patch, /https:\/\/gateway\.example\/v1/);
    assert.match(patch, /SHASHA_GATEWAY_API_KEY/);
    assert.match(patch, /demo-model/);
    assert.equal(patch.includes(SECRET), false);
    await assert.rejects(() => saveSettings(home, { gatewayBaseURL: "http://example.com/v1" }), /https/);
    await assert.rejects(() => saveSettings(home, { gatewayBaseURL: "https://user:pw@example.com/v1" }), /密钥/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("local ollama route is ready without a user key", async () => {
  const home = await tempDir();
  try {
    const saved = await saveSettings(home, { active: "local", localModel: "qwen2.5:7b" });
    assert.equal(saved.ready, true);
    assert.equal(saved.active, "local");
    assert.equal(saved.localBaseURL, "http://127.0.0.1:11434/v1");
    assert.equal(saved.localModel, "qwen2.5:7b");
    assert.equal(saved.localKey.configured, false);
    assert.equal(JSON.stringify(saved).includes(LOCAL_PLACEHOLDER), false);
    const patch = await readFile(path.join(home, "shasha-local.patch.yml"), "utf8");
    assert.match(patch, /127\.0\.0\.1:11434\/v1/);
    assert.match(patch, /qwen2\.5:7b/);
    assert.match(patch, /SHASHA_LOCAL_API_KEY/);
    assert.equal(patch.includes(LOCAL_PLACEHOLDER), false);
    assert.equal(await readKey(home, LOCAL_KEY), LOCAL_PLACEHOLDER);
    const settings = await readFile(path.join(home, "shasha-settings.json"), "utf8");
    assert.equal(settings.includes(LOCAL_PLACEHOLDER), false);
    await assert.rejects(() => saveSettings(home, { active: "local", localBaseURL: "http://example.com/v1", localModel: "qwen2.5:7b" }), /局域网/);
    await assert.rejects(() => saveSettings(home, { active: "local", localBaseURL: "http://user:pw@127.0.0.1:11434/v1", localModel: "qwen2.5:7b" }), /密钥/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("local route keeps a real key out of the patch", async () => {
  const home = await tempDir();
  try {
    const saved = await saveSettings(home, {
      active: "local",
      localBaseURL: "http://192.168.1.8:11434",
      localModel: "llama3.2:latest",
      localKey: SECRET,
    });
    assert.equal(saved.localBaseURL, "http://192.168.1.8:11434/v1");
    assert.equal(saved.localKey.configured, true);
    assert.equal(JSON.stringify(saved).includes(SECRET), false);
    const patch = await readFile(path.join(home, "shasha-local.patch.yml"), "utf8");
    assert.equal(patch.includes(SECRET), false);
    assert.equal(await readKey(home, LOCAL_KEY), SECRET);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("roles round-trip without secrets", async () => {
  const home = await tempDir();
  try {
    const saved = await saveSettings(home, {
      roles: [
        { id: "11111111-1111-4111-8111-111111111111", mention: "编辑", brief: "只改选段。", route: "local" },
      ],
    });
    assert.equal(saved.roles.length, 1);
    assert.equal(saved.roles[0].mention, "编辑");
    assert.equal(saved.roles[0].route, "local");
    assert.equal(saved.roles[0].brief, "只改选段。");
    const again = await publicSettings(home);
    assert.equal(again.roles[0].mention, "编辑");
    assert.equal(JSON.stringify(again).includes(SECRET), false);
    await assert.rejects(
      () => saveSettings(home, { roles: [{ mention: "编辑 二", brief: "", route: "local" }] }),
      /空格/,
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("local model list reads ollama tags and the openai list", async () => {
  const server = createServer((request, response) => {
    if (request.url === "/api/tags") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ models: [{ name: "qwen2.5:7b" }, { name: "llama3.2:latest" }] }));
      return;
    }
    if (request.url === "/v1/models") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ data: [{ id: "qwen2.5:7b" }] }));
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    const listed = await listLocalModels(`http://127.0.0.1:${port}/v1`);
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.models.map((model) => model.id).sort(), ["llama3.2:latest", "qwen2.5:7b"]);
    const refused = await listLocalModels("http://example.com/v1");
    assert.equal(refused.ok, false);
    assert.match(refused.message, /局域网/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("library round trip keeps chapters, outline, and character cards apart", async () => {
  const root = await tempDir();
  try {
    const created = await createBook(root, {
      title: "  海边  ",
      manuscript: "第一章",
      outline: "总纲",
      characters: "阿海",
    });
    assert.equal(created.book.title, "海边");
    assert.equal(created.manuscript, "第一章");
    assert.equal(created.chapters.length, 1);
    assert.equal(created.chapters[0].title, "第一章");
    assert.equal(created.characters.length, 1);
    assert.equal(created.characters[0].name, "人物");
    assert.equal(created.characters[0].voice, "阿海");
    const listed = await listLibrary(root);
    assert.equal(listed.activeId, created.book.id);
    assert.equal(listed.books.length, 1);
    const chapterFile = path.join(root, created.book.id, "chapters", `${created.activeChapterId}.md`);
    const cardId = "22222222-2222-4222-8222-222222222222";
    await saveBook(root, {
      id: created.book.id,
      chapterId: created.activeChapterId,
      manuscript: "第二章",
      outline: "新纲",
      beat: "码头",
      characters: [{ id: cardId, name: "阿海", role: "渔人", motive: "要出海", voice: "少话" }],
    });
    const opened = await openBook(root, created.book.id);
    assert.equal(opened.manuscript, "第二章");
    assert.equal(opened.outline, "新纲");
    assert.equal(opened.beat, "码头");
    assert.equal(opened.characters[0].name, "阿海");
    assert.equal(opened.characters[0].role, "渔人");
    assert.equal(opened.characters[0].id, cardId);
    const manuscript = await readFile(chapterFile, "utf8");
    assert.equal(manuscript, "第二章");
    assert.equal(manuscript.includes("新纲"), false);
    await assert.rejects(() => readFile(path.join(root, created.book.id, "manuscript.md"), "utf8"));
    const indexFile = path.join(root, "index.json");
    const metaFile = path.join(root, created.book.id, "book.json");
    const beforeIndex = await readFile(indexFile, "utf8");
    const beforeMeta = await readFile(metaFile, "utf8");
    await saveBook(root, { id: created.book.id, chapterId: created.activeChapterId, manuscript: "第三章" });
    assert.equal(await readFile(indexFile, "utf8"), beforeIndex);
    assert.equal(await readFile(metaFile, "utf8"), beforeMeta);
    assert.equal(await readFile(chapterFile, "utf8"), "第三章");
    assert.equal(await readFile(path.join(root, created.book.id, "outline.md"), "utf8"), "新纲");
    await saveBook(root, { id: created.book.id, title: "远海" });
    const renamed = await listLibrary(root);
    assert.equal(renamed.books[0].title, "远海");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a second chapter leaves the first chapter file alone", async () => {
  const root = await tempDir();
  try {
    const created = await createBook(root, { title: "海边", manuscript: "旧正文", outline: "", characters: "" });
    const firstId = created.activeChapterId;
    const firstFile = path.join(root, created.book.id, "chapters", `${firstId}.md`);
    const added = await createChapter(root, created.book.id);
    assert.equal(added.chapters.length, 2);
    assert.equal(added.chapters[1].title, "第二章");
    assert.equal(added.activeChapterId, added.chapters[1].id);
    assert.equal(added.manuscript, "");
    assert.equal(await readFile(firstFile, "utf8"), "旧正文");
    const peeked = await readChapter(root, created.book.id, firstId);
    assert.equal(peeked.manuscript, "旧正文");
    assert.equal(peeked.title, "第一章");
    const still = await openBook(root, created.book.id);
    assert.equal(still.activeChapterId, added.activeChapterId);
    const removed = await removeChapter(root, created.book.id, added.activeChapterId);
    assert.equal(removed.chapters.length, 1);
    assert.equal(removed.manuscript, "旧正文");
    await assert.rejects(() => removeChapter(root, created.book.id, removed.activeChapterId), /至少留一章/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an old manuscript opens as the first chapter", async () => {
  const root = await tempDir();
  const id = "11111111-1111-4111-8111-111111111111";
  try {
    await mkdir(path.join(root, id), { recursive: true });
    await writeFile(
      path.join(root, "index.json"),
      `${JSON.stringify({ activeId: "", books: [{ id, title: "旧书", updatedAt: "2020-01-01T00:00:00.000Z" }] }, null, 2)}\n`,
    );
    await writeFile(path.join(root, id, "manuscript.md"), "旧正文");
    await writeFile(path.join(root, id, "outline.md"), "旧纲");
    await writeFile(path.join(root, id, "characters.md"), "旧人物");
    const opened = await openBook(root, id);
    assert.equal(opened.manuscript, "旧正文");
    assert.equal(opened.outline, "旧纲");
    assert.equal(opened.chapters.length, 1);
    assert.equal(opened.chapters[0].title, "第一章");
    assert.equal(opened.characters.length, 1);
    assert.equal(opened.characters[0].name, "人物");
    assert.equal(opened.characters[0].voice, "旧人物");
    assert.equal(await readFile(path.join(root, id, "manuscript.md"), "utf8"), "旧正文");
    const again = await openBook(root, id);
    assert.equal(again.chapters.length, 1);
    assert.equal(again.chapters[0].id, opened.chapters[0].id);
    await writeFile(path.join(root, id, "book.json"), "{");
    await assert.rejects(() => openBook(root, id), /读不了/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("serve keeps one process for several library calls", async () => {
  const root = await tempDir();
  const child = spawn(process.execPath, [path.join("src", "cli.js"), "serve"], {
    cwd: path.resolve("kernel"),
    env: { ...process.env, SHASHA_BOOKS_ROOT: root },
  });
  const lines = readline.createInterface({ input: child.stdout });
  const pending = [];
  const queued = [];
  lines.on("line", (line) => {
    const resolve = pending.shift();
    if (resolve) resolve(JSON.parse(line));
    else queued.push(JSON.parse(line));
  });
  function call(id, command, payload) {
    child.stdin.write(`${JSON.stringify({ id, command, payload })}\n`);
    return new Promise((resolve) => {
      const ready = queued.shift();
      if (ready) resolve(ready);
      else pending.push(resolve);
    });
  }
  try {
    const created = await call(1, "library-create", {
      title: "海边",
      manuscript: "第一章",
      outline: "",
      characters: "",
    });
    assert.equal(created.ok, true);
    const saved = await call(2, "library-save", { id: created.result.book.id, manuscript: "第二章" });
    assert.equal(saved.ok, true);
    assert.equal(saved.result.title, "海边");
    const opened = await call(3, "library-open", { id: created.result.book.id });
    assert.equal(opened.ok, true);
    assert.equal(opened.result.manuscript, "第二章");
    const added = await call(4, "chapter-create", { id: created.result.book.id });
    assert.equal(added.ok, true);
    assert.equal(added.result.chapters.length, 2);
    assert.equal(added.result.manuscript, "");
    const read = await call(5, "chapter-read", {
      id: created.result.book.id,
      chapterId: created.result.activeChapterId,
    });
    assert.equal(read.ok, true);
    assert.equal(read.result.manuscript, "第二章");
    const removed = await call(6, "chapter-remove", {
      id: created.result.book.id,
      chapterId: added.result.activeChapterId,
    });
    assert.equal(removed.ok, true);
    assert.equal(removed.result.chapters.length, 1);
    assert.equal(removed.result.manuscript, "第二章");
    const stuck = await call(7, "chapter-remove", {
      id: created.result.book.id,
      chapterId: removed.result.activeChapterId,
    });
    assert.equal(stuck.ok, false);
    assert.match(stuck.error, /至少留一章/);
  } finally {
    child.kill();
    lines.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("prompt carries the book context", () => {
  const prompt = buildPrompt({
    kind: "continue",
    outline: "雨夜离城",
    characters: "林昭",
    before: "门开了。",
    selection: "她没有回头。",
    after: "街是空的。",
  });
  assert.match(prompt, /雨夜离城/);
  assert.match(prompt, /林昭/);
  assert.match(prompt, /她没有回头。/);
  assert.match(prompt, /街是空的。/);
  const directed = buildPrompt({
    kind: "continue",
    beat: "码头再见",
    direction: "不要解释",
    reference: "去年的雨",
    referenceTitle: "第一章",
  });
  assert.match(directed, /码头再见/);
  assert.match(directed, /不要解释/);
  assert.match(directed, /去年的雨/);
  assert.match(directed, /第一章/);
  const tight = buildPrompt({ kind: "polish", polishStyle: "tight", selection: "她没有回头。" });
  assert.match(tight, /收紧/);
  const human = buildPrompt({ kind: "polish", polishStyle: "human", selection: "她没有回头。" });
  assert.match(human, /模型腔/);
  const edited = buildPrompt({
    kind: "edit",
    role: "你是文字编辑。",
    ask: "改短一点",
    selection: "她没有回头。",
    outline: "雨夜",
  });
  assert.match(edited, /你的角色：你是文字编辑。/);
  assert.match(edited, /用户说：/);
  assert.match(edited, /改短一点/);
  assert.match(edited, /替换选段/);
  const inserted = buildPrompt({ kind: "edit", ask: "写下一句", selection: "" });
  assert.match(inserted, /光标处/);
});

test("errors lose stored secrets", async () => {
  const home = await tempDir();
  const empty = await tempDir();
  try {
    await putKey(home, DEEPSEEK_KEY, SECRET);
    const message = redact(`request failed for ${SECRET} and sk-live-abcdefghijklmnopqrstuvwxyz`, [SECRET]);
    assert.equal(message.includes(SECRET), false);
    assert.equal(message.includes("sk-live-abcdefghijklmnopqrstuvwxyz"), false);
    const turned = await writeTurn(home, { kind: "polish", novelDir: home, selection: "" });
    assert.equal(turned.ok, false);
    assert.equal(turned.code, "need-selection");
    const missing = await writeTurn(empty, { kind: "continue", novelDir: empty, selection: "一句" });
    assert.equal(missing.ok, false);
    assert.equal(missing.code, "missing-key");
    assert.equal(JSON.stringify(missing).includes(SECRET), false);
    const emptyAsk = await writeTurn(empty, { kind: "edit", novelDir: empty, ask: "  ", selection: "一句" });
    assert.equal(emptyAsk.ok, false);
    assert.equal(emptyAsk.code, "bad-request");
  } finally {
    await rm(home, { recursive: true, force: true });
    await rm(empty, { recursive: true, force: true });
  }
});
