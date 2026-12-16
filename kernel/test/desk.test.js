import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { DEEPSEEK_KEY, LOCAL_KEY, describeKey, putKey, readKey } from "../src/credentials.js";
import { LOCAL_PLACEHOLDER } from "../src/local.js";
import { createBook, createChapter, listLibrary, openBook, readChapter, removeChapter, saveBook } from "../src/library.js";
import { maskSecret } from "../src/mask.js";
import { buildPrompt } from "../src/prompt.js";
import { modelSeesImages, visionName } from "../src/vision.js";
import { redact } from "../src/redact.js";
import { listGatewayModels, listLocalModels, probeGatewayModels, publicSettings, routeFor, saveSettings } from "../src/settings.js";
import { writeTurn } from "../src/write.js";

const require = createRequire(import.meta.url);
const YAML = require("yaml");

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
      gateways: [{
        id: "demo",
        protocol: "openai-completions",
        baseURL: "https://gateway.example/v1",
        model: "demo-model",
        models: ["demo-model"],
        key: gateway,
      }],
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
    assert.equal(typeof xiaomi.models[0].seesImages, "boolean");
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

test("custom gateways keep each key out of the patch and accept four protocols", async () => {
  const home = await tempDir();
  const other = "gw-test-abcdefghijklmnopqrstuvwxyz123456";
  try {
    const saved = await saveSettings(home, {
      active: "gateway",
      gatewayId: "demo",
      gateways: [
        {
          id: "demo",
          name: "案头",
          protocol: "openai-completions",
          baseURL: "https://gateway.example/v1/",
          model: "org/demo-model",
          models: [{ id: "org/demo-model", name: "Demo" }],
          key: SECRET,
        },
        {
          id: "claude-gw",
          protocol: "anthropic-messages",
          baseURL: "https://anthropic.example",
          model: "claude-sonnet",
          models: ["claude-sonnet"],
          key: other,
        },
      ],
    });
    assert.equal(saved.ready, true);
    assert.equal(saved.gatewayId, "demo");
    assert.equal(saved.gateways.length, 2);
    assert.equal(saved.gateways[0].protocol, "openai-completions");
    assert.equal(saved.gateways[1].protocol, "anthropic-messages");
    assert.equal(JSON.stringify(saved).includes(SECRET), false);
    assert.equal(JSON.stringify(saved).includes(other), false);
    const settingsFile = await readFile(path.join(home, "shasha-settings.json"), "utf8");
    assert.equal(settingsFile.includes(SECRET), false);
    assert.equal(settingsFile.includes(other), false);
    const patch = YAML.parse(await readFile(path.join(home, "shasha-gateway.patch.yml"), "utf8"));
    const providers = patch[0].config.providers;
    assert.equal(providers.demo.api, "openai-completions");
    assert.equal(providers.demo.baseURL, "https://gateway.example/v1");
    assert.equal(providers.demo.compat.maxTokensField, "max_tokens");
    assert.equal(providers.demo.apiKeyEnv, "SHASHA_GW_DEMO");
    assert.equal(providers.demo.models[0].id, "org/demo-model");
    assert.equal(providers["claude-gw"].api, "anthropic-messages");
    assert.equal(providers["claude-gw"].compat, undefined);
    assert.equal(providers["claude-gw"].apiKeyEnv, "SHASHA_GW_CLAUDE_GW");
    const credentials = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(credentials.includes(SECRET), true);
    assert.equal(credentials.includes(other), true);
    const routed = await routeFor(home, "gateway", { gatewayId: "claude-gw", model: "claude-sonnet" });
    assert.equal(routed.ok, true);
    assert.equal(routed.provider, "claude-gw");
    assert.equal(routed.model, "claude-sonnet");
    const missingModel = await routeFor(home, "gateway", { gatewayId: "demo", model: "not-kept" });
    assert.equal(missingModel.ok, false);
    assert.equal(missingModel.code, "bad-request");
    const kept = await saveSettings(home, { deepseekModel: "deepseek-flash" });
    assert.equal(kept.gateways.length, 2);
    assert.equal(kept.active, "gateway");
    const dropped = await saveSettings(home, {
      active: "gateway",
      gatewayId: "demo",
      gateways: [{
        id: "demo",
        protocol: "openai-responses",
        baseURL: "https://gateway.example/v1",
        model: "org/demo-model",
        models: ["org/demo-model"],
      }],
    });
    assert.equal(dropped.gateways.length, 1);
    assert.equal(dropped.gateways[0].protocol, "openai-responses");
    const after = await readFile(path.join(home, ".credentials.yaml"), "utf8");
    assert.equal(after.includes(SECRET), true);
    assert.equal(after.includes(other), false);
    const responses = YAML.parse(await readFile(path.join(home, "shasha-gateway.patch.yml"), "utf8"));
    assert.equal(responses[0].config.providers.demo.compat, undefined);
    await assert.rejects(() => saveSettings(home, {
      gateways: [{
        id: "demo",
        protocol: "openai-completions",
        baseURL: "http://example.com/v1",
        model: "org/demo-model",
        models: ["org/demo-model"],
      }],
    }), /https/);
    await assert.rejects(() => saveSettings(home, {
      gateways: [{
        id: "demo",
        protocol: "openai-completions",
        baseURL: "https://user:pw@example.com/v1",
        model: "org/demo-model",
        models: ["org/demo-model"],
      }],
    }), /密钥/);
    await assert.rejects(() => saveSettings(home, {
      gateways: [{
        id: "xiaomi",
        protocol: "openai-completions",
        baseURL: "https://gateway.example/v1",
        model: "mimo",
        models: ["mimo"],
      }],
    }), /目录/);
    await assert.rejects(() => saveSettings(home, {
      gateways: [
        { id: "demo", protocol: "openai-completions", baseURL: "https://gateway.example/v1", model: "a", models: ["a"] },
        { id: "demo", protocol: "openai-completions", baseURL: "https://gateway.example/v1", model: "b", models: ["b"] },
      ],
    }), /Provider ID/);
    await assert.rejects(() => saveSettings(home, { active: "gateway", gateways: [], gatewayId: "" }), /自定义接口/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("an old single gateway becomes one custom provider", async () => {
  const home = await tempDir();
  try {
    await mkdir(home, { recursive: true });
    await writeFile(path.join(home, "shasha-settings.json"), `${JSON.stringify({
      active: "gateway",
      gatewayBaseURL: "https://gateway.example/v1",
      gatewayModel: "demo-model",
    }, null, 2)}\n`);
    await putKey(home, "SHASHA_GATEWAY_API_KEY", SECRET);
    const view = await publicSettings(home);
    assert.equal(view.ready, true);
    assert.equal(view.gateways.length, 1);
    assert.equal(view.gateways[0].id, "shasha-gateway");
    assert.equal(view.gateways[0].protocol, "openai-completions");
    assert.equal(view.gateways[0].model, "demo-model");
    assert.equal(view.gateways[0].key.configured, true);
    assert.equal(JSON.stringify(view).includes(SECRET), false);
    await saveSettings(home, { deepseekModel: "deepseek-flash" });
    const stored = JSON.parse(await readFile(path.join(home, "shasha-settings.json"), "utf8"));
    assert.equal(stored.gatewayBaseURL, undefined);
    assert.equal(stored.gateways[0].id, "shasha-gateway");
    const patch = YAML.parse(await readFile(path.join(home, "shasha-gateway.patch.yml"), "utf8"));
    assert.equal(patch[0].config.providers["shasha-gateway"].apiKeyEnv, "SHASHA_GATEWAY_API_KEY");
    const routed = await routeFor(home, "gateway");
    assert.equal(routed.provider, "shasha-gateway");
    assert.equal(routed.model, "demo-model");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("gateway model list follows the protocol and hides the key", async () => {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push({
      url: request.url,
      authorization: request.headers.authorization || "",
      apiKey: request.headers["x-api-key"] || "",
      google: request.headers["x-goog-api-key"] || "",
    });
    if (request.url === "/v1/models" && request.headers.authorization === "Bearer nope") {
      response.statusCode = 401;
      response.end("no");
      return;
    }
    if (request.url === "/v1/models") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ data: [{ id: "org/demo-model", name: "Demo" }] }));
      return;
    }
    if (request.url?.startsWith("/v1/models?limit=")) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ data: [{ id: "claude-sonnet", display_name: "Sonnet" }] }));
      return;
    }
    if (request.url?.startsWith("/v1beta/models")) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({
        models: [
          { name: "models/gemini-pro", displayName: "Gemini", supportedGenerationMethods: ["generateContent"] },
          { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
        ],
      }));
      return;
    }
    response.statusCode = 404;
    response.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const key = "sk-probe-abcdefghijklmnopqrstuvwxyz123456";
  try {
    const listed = await listGatewayModels({
      baseURL: `${base}/v1`,
      protocol: "openai-completions",
      key,
    });
    assert.equal(listed.ok, true);
    assert.equal(listed.models[0].id, "org/demo-model");
    assert.equal(JSON.stringify(listed).includes(key), false);
    assert.equal(seen[0].authorization, `Bearer ${key}`);
    const anthropic = await listGatewayModels({
      baseURL: `${base}/v1`,
      protocol: "anthropic-messages",
      key,
    });
    assert.equal(anthropic.ok, true);
    assert.equal(anthropic.models[0].name, "Sonnet");
    assert.equal(seen[1].apiKey, key);
    assert.equal(seen[1].authorization, "");
    const gemini = await listGatewayModels({
      baseURL: `${base}/v1beta`,
      protocol: "google-generative-ai",
      key,
    });
    assert.equal(gemini.ok, true);
    assert.deepEqual(gemini.models.map((model) => model.id), ["gemini-pro"]);
    assert.equal(seen[2].google, key);
    const refused = await listGatewayModels({
      baseURL: `${base}/v1`,
      protocol: "openai-completions",
      key: "nope",
    });
    assert.equal(refused.ok, false);
    assert.match(refused.message, /密钥/);
    assert.equal(JSON.stringify(refused).includes("nope"), false);
    const remote = await listGatewayModels({ baseURL: "http://example.com/v1", protocol: "openai-completions" });
    assert.equal(remote.ok, false);
    assert.match(remote.message, /https/);
    const home = await tempDir();
    try {
      await saveSettings(home, {
        gateways: [{
          id: "demo",
          protocol: "openai-completions",
          baseURL: `${base}/v1`,
          model: "org/demo-model",
          models: ["org/demo-model"],
          key,
        }],
      });
      const stored = await probeGatewayModels(home, {
        baseURL: `${base}/v1`,
        protocol: "openai-completions",
        providerId: "demo",
      });
      assert.equal(stored.ok, true);
      assert.equal(stored.models[0].id, "org/demo-model");
      assert.equal(JSON.stringify(stored).includes(key), false);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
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
  assert.equal(edited.includes("上一轮"), false);
  assert.equal(edited.includes("参考图"), false);
  const continued = buildPrompt({
    kind: "edit",
    ask: "再冷一点",
    selection: "她没有回头。",
    priorAsk: "改短一点",
    priorAnswer: "她走了。",
    hasImage: true,
  });
  assert.match(continued, /用户附了一张参考图/);
  assert.match(continued, /不要输出图片/);
  assert.match(continued, /上一轮用户说/);
  assert.match(continued, /改短一点/);
  assert.match(continued, /她走了/);
  assert.match(continued, /这一轮接着那一稿改/);
});

test("a reference image the model cannot read stops before the network", async () => {
  const home = await tempDir();
  try {
    const bad = await writeTurn(home, {
      kind: "edit",
      novelDir: home,
      ask: "看这张",
      selection: "一句",
      image: { mimeType: "image/svg+xml", data: "PHN2Zy8+" },
    });
    assert.equal(bad.ok, false);
    assert.match(bad.message, /读不了/);
    assert.equal(await modelSeesImages("deepseek-official", "deepseek-flash"), true);
    assert.equal(await modelSeesImages("deepseek-official", "deepseek-v4-pro"), false);
    assert.equal(visionName("llava:7b"), true);
    assert.equal(visionName("qwen2.5:7b"), false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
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
