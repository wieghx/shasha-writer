import assert from "node:assert/strict";
import { test } from "node:test";
import { dirtAfterSave, emptyDirty, freshId, modelLabel, savePatch, settledBook, type DeskDraft } from "./desk.ts";
import type { OpenBook, PublicSettings } from "./types.ts";

function draft(patch: Partial<DeskDraft> = {}): DeskDraft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    chapterId: "22222222-2222-4222-8222-222222222222",
    title: "海边",
    chapterTitle: "第一章",
    manuscript: "正文",
    outline: "总纲",
    beat: "章纲",
    characters: [],
    ...patch,
  };
}

function settings(patch: Partial<PublicSettings>): PublicSettings {
  return {
    active: "deepseek",
    deepseekModel: "deepseek-v4-pro",
    deepseekKey: { configured: false, masked: "" },
    catalogProvider: "",
    catalogModel: "",
    catalogKey: { configured: false, masked: "" },
    catalogKeys: {},
    catalog: [],
    gateways: [],
    gatewayId: "",
    localBaseURL: "",
    localModel: "",
    localKey: { configured: false, masked: "" },
    roles: [],
    ready: false,
    ...patch,
  };
}

test("a body save leaves the title and outline off the patch", () => {
  const dirty = emptyDirty();
  dirty.manuscript = true;
  const patch = savePatch(draft(), dirty);
  assert.equal(patch?.manuscript, "正文");
  assert.equal(patch?.chapterId, "22222222-2222-4222-8222-222222222222");
  assert.equal(patch?.title, undefined);
  assert.equal(patch?.outline, undefined);
  assert.equal(patch?.characters, undefined);
});

test("a clean draft does not save", () => {
  assert.equal(savePatch(draft(), emptyDirty()), null);
  assert.equal(savePatch(draft({ id: "" }), { ...emptyDirty(), manuscript: true }), null);
});

test("typing during a save keeps that field dirty", () => {
  const sent = savePatch(draft(), { ...emptyDirty(), manuscript: true, outline: true });
  assert.ok(sent);
  const next = dirtAfterSave(sent, draft({ manuscript: "正文又写了一句" }));
  assert.equal(next.manuscript, true);
  assert.equal(next.outline, false);
  assert.equal(next.title, false);
});

test("fresh ids fit the book library", () => {
  assert.match(freshId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("an old window without chapters fails closed", () => {
  const opened = { book: { id: "a", title: "旧", updatedAt: "" }, manuscript: "", outline: "", characters: "" } as unknown as OpenBook;
  assert.throws(() => settledBook(opened), /章节/);
});

test("model label names the route the writer will use", () => {
  assert.equal(modelLabel(settings({ active: "local" })), "还没有本地模型");
  assert.equal(modelLabel(settings({ ready: false })), "还没有密钥");
  assert.equal(
    modelLabel(settings({ active: "local", ready: true, localModel: "qwen2.5:7b" })),
    "本机 / qwen2.5:7b",
  );
  assert.equal(
    modelLabel(
      settings({
        active: "catalog",
        ready: true,
        catalogProvider: "xiaomi",
        catalogModel: "mimo",
        catalog: [{ id: "xiaomi", name: "Xiaomi", models: [{ id: "mimo", name: "MiMo" }] }],
      }),
    ),
    "小米 · Xiaomi / MiMo",
  );
  assert.equal(
    modelLabel(
      settings({
        active: "gateway",
        ready: true,
        gatewayId: "desk",
        gateways: [{
          id: "desk",
          name: "案头",
          protocol: "anthropic-messages",
          baseURL: "https://gateway.example",
          model: "sonnet",
          models: [{ id: "sonnet", name: "Sonnet" }],
          key: { configured: true, masked: "sk-•••" },
        }],
      }),
    ),
    "案头 / sonnet",
  );
});
