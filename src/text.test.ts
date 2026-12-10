import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEdit, castBrief, displayRedact, excerpt, findNeedle, isChapterLine, outlineAt, outlineEntries, type LineDoc } from "./text.ts";

test("continue inserts at the end of the selection", () => {
  const next = applyEdit("门开了。她走了。", 4, 8, "continue", "街上空无一人。");
  assert.equal(next.text, "门开了。她走了。街上空无一人。");
  assert.deepEqual(next.range, [8, 15]);
});

test("polish replaces the selection", () => {
  const next = applyEdit("门开了。她走了。", 4, 8, "polish", "她停住。");
  assert.equal(next.text, "门开了。她停住。");
  assert.deepEqual(next.range, [4, 8]);
});

test("cast brief names the checked people", () => {
  const cards = [
    { id: "a", name: "林昭", role: "女儿", motive: "离开", voice: "话少" },
    { id: "b", name: "阿海", role: "渔人", motive: "", voice: "不说" },
  ];
  const picked = castBrief(cards, ["a"]);
  assert.match(picked, /林昭/);
  assert.match(picked, /身份：女儿/);
  assert.match(picked, /动机：离开/);
  assert.equal(picked.includes("不说"), false);
  assert.match(picked, /阿海/);
  const none = castBrief(cards, []);
  assert.equal(none.includes("话少"), false);
  assert.equal(none.includes("不说"), false);
  assert.match(none, /林昭/);
  assert.match(none, /阿海/);
});

test("excerpt keeps the text around the cursor", () => {
  const manuscript = `${"前".repeat(20)}选中${"后".repeat(10)}`;
  const from = 20;
  const to = 22;
  const slice = excerpt(manuscript, from, to);
  assert.equal(slice.selection, "选中");
  assert.equal(slice.before.endsWith("前"), true);
  assert.equal(slice.after.startsWith("后"), true);
});

function docOf(lines: string[]): LineDoc {
  const offsets: number[] = [];
  let at = 0;
  for (const line of lines) {
    offsets.push(at);
    at += line.length + 1;
  }
  return {
    lines: lines.length,
    line(n: number) {
      return { from: offsets[n - 1] ?? 0, text: lines[n - 1] ?? "" };
    },
  };
}

test("outline entries keep short chapter lines", () => {
  const entries = outlineEntries("# 第一章 出海\n\n这一段是总纲，写得很长，不应该变成可以点的导航。\n- 岸上的人\n");
  assert.deepEqual(entries.map((entry) => entry.label), ["第一章 出海", "岸上的人"]);
});

test("outline jump finds the first matching line", () => {
  const doc = docOf(["序", "第一章 出海", "船离开了。"]);
  assert.equal(findNeedle(doc, "第一章 出海"), 2);
  assert.equal(findNeedle(doc, "没有这章"), -1);
});

test("outline highlight follows the cursor", () => {
  const doc = docOf(["第一章 出海", "船离开了。", "第二章 夜", "灯灭了。"]);
  const entries = outlineEntries("第一章 出海\n第二章 夜");
  assert.equal(outlineAt(doc, entries, 0), "第一章 出海");
  assert.equal(outlineAt(doc, entries, doc.line(3).from), "第二章 夜");
});

test("chapter lines stay out of the paragraph indent", () => {
  assert.equal(isChapterLine("第一章"), true);
  assert.equal(isChapterLine("# 夜航"), true);
  assert.equal(isChapterLine("从这里写。"), false);
});

test("display redaction removes key-shaped text", () => {
  const shown = displayRedact("失败 sk-test-abcdefghijklmnopqrstuvwxyz");
  assert.equal(shown.includes("abcdefghijklmnopqrstuvwxyz"), false);
});
