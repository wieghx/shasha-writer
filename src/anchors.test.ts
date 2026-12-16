import assert from "node:assert/strict";
import { test } from "node:test";
import { locatePassage, roleSeesImages, visionName } from "./anchors.ts";
import type { ModelRole, PublicSettings } from "./types.ts";

const flash: ModelRole = {
  id: "11111111-1111-4111-8111-111111111111",
  mention: "编辑",
  brief: "改顺",
  route: "deepseek",
};

function settings(patch: Partial<PublicSettings>): PublicSettings {
  return {
    active: "deepseek",
    deepseekModel: "deepseek-v4-pro",
    gateways: [],
    gatewayId: "",
    localModel: "",
    catalog: [],
    catalogProvider: "",
    catalogModel: "",
    roles: [],
    ...patch,
  } as PublicSettings;
}

test("an empty snapshot stays a caret", () => {
  assert.deepEqual(locatePassage("abcdef", { from: 2, to: 99, snapshot: "" }), {
    from: 6,
    to: 6,
    kind: "continue",
  });
});

test("the original range wins when the passage is still there", () => {
  assert.deepEqual(locatePassage("她没有回头。街是空的。", { from: 0, to: 6, snapshot: "她没有回头。" }), {
    from: 0,
    to: 6,
    kind: "polish",
  });
});

test("a moved passage is the copy nearest the old place", () => {
  const text = "开头。她没有回头。尾声。她没有回头。";
  const nearEnd = text.lastIndexOf("她没有回头。");
  const passage = locatePassage(text, { from: nearEnd, to: nearEnd + 6, snapshot: "她没有回头。" });
  assert.deepEqual(passage, { from: nearEnd, to: nearEnd + 6, kind: "polish" });
  const moved = locatePassage(`尾声。${text}`, { from: 0, to: 6, snapshot: "她没有回头。" });
  assert.equal(moved?.from, "尾声。开头。".length);
});

test("a missing passage is left for copy or insert", () => {
  assert.equal(locatePassage("街是空的。", { from: 0, to: 6, snapshot: "她没有回头。" }), null);
});

test("a role sees a picture only when its model can", () => {
  assert.equal(roleSeesImages(flash, settings({ deepseekModel: "deepseek-flash" })), true);
  assert.equal(roleSeesImages(flash, settings({ deepseekModel: "deepseek-v4-pro" })), false);
  assert.equal(
    roleSeesImages(
      { ...flash, route: "catalog" },
      settings({
        catalogProvider: "xiaomi",
        catalogModel: "mimo",
        catalog: [{ id: "xiaomi", name: "小米", models: [{ id: "mimo", name: "MiMo", seesImages: false }] }],
      }),
    ),
    false,
  );
  assert.equal(roleSeesImages({ ...flash, route: "local" }, settings({ localModel: "llava:7b" })), true);
  assert.equal(roleSeesImages({ ...flash, route: "local" }, settings({ localModel: "qwen2.5:7b" })), false);
  assert.equal(
    roleSeesImages(
      { ...flash, route: "gateway", gatewayId: "desk", model: "gemini-2.5-flash" },
      settings({
        gateways: [
          {
            id: "desk",
            name: "案头",
            protocol: "openai-completions",
            baseURL: "https://gateway.example/v1",
            model: "gemini-2.5-flash",
            models: [],
            key: { configured: true, masked: "" },
          },
        ],
      }),
    ),
    true,
  );
  assert.equal(visionName("llava:7b"), true);
  assert.equal(visionName("qwen2.5:7b"), false);
});
