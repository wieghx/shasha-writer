import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionQuery, resolveMention } from "./mentions.ts";
import type { ModelRole } from "./types.ts";

const editor: ModelRole = {
  id: "11111111-1111-4111-8111-111111111111",
  mention: "编辑",
  brief: "改顺",
  route: "deepseek",
};
const local: ModelRole = {
  id: "22222222-2222-4222-8222-222222222222",
  mention: "本地",
  brief: "按本机模型改",
  route: "local",
};

test("one role is used when the message has no mention", () => {
  const hit = resolveMention("把这段收短", [editor]);
  assert.equal(hit.ok, true);
  if (hit.ok) assert.equal(hit.role.mention, "编辑");
});

test("the @ name picks among roles", () => {
  const hit = resolveMention("@本地 换一种口气", [editor, local]);
  assert.equal(hit.ok, true);
  if (hit.ok) assert.equal(hit.role.route, "local");
  const missing = resolveMention("@校对 看一眼", [editor, local]);
  assert.equal(missing.ok, false);
  const unnamed = resolveMention("看一眼", [editor, local]);
  assert.equal(unnamed.ok, false);
});

test("the composer query is the unfinished mention", () => {
  assert.equal(mentionQuery("请 @编"), "编");
  assert.equal(mentionQuery("@编辑 改短"), null);
});
