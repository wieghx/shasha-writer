const BEFORE = 6000;
const AFTER = 2000;
const SELECTION = 8000;
const NOTE = 8000;
const REFERENCE = 4000;
const DIRECTION = 1000;

const POLISH = {
  plain: "润色选中的段落，让句子更顺。只输出用来替换选段的文字，保持人称和已经发生的事。",
  tight: "润色选中的段落，把句子收紧，删掉多余的词。只输出用来替换选段的文字，保持人称和已经发生的事。",
  human: "润色选中的段落，少一点模型腔，更像作者自己写的。只输出用来替换选段的文字，保持人称和已经发生的事。",
};

function capEnd(text, max) {
  const value = text.trim();
  if (value.length <= max) return value;
  return value.slice(value.length - max);
}

function capStart(text, max) {
  const value = text.trim();
  if (value.length <= max) return value;
  return value.slice(0, max);
}

/**
 * @param {{
 *   kind: "continue" | "polish",
 *   outline?: string,
 *   beat?: string,
 *   characters?: string,
 *   direction?: string,
 *   reference?: string,
 *   referenceTitle?: string,
 *   polishStyle?: "plain" | "tight" | "human",
 *   before?: string,
 *   selection?: string,
 *   after?: string,
 * }} input
 */
export function buildPrompt(input) {
  const style = input.polishStyle === "tight" || input.polishStyle === "human" ? input.polishStyle : "plain";
  const task = input.kind === "polish"
    ? POLISH[style]
    : "接着往下写。选中了文字就从选段后面续，没有选中就从插入点续。只输出要插入正文的文字。";
  const outline = capStart(input.outline ?? "", NOTE) || "（还没有总纲）";
  const beat = capStart(input.beat ?? "", NOTE) || "（还没有章纲）";
  const characters = capStart(input.characters ?? "", NOTE) || "（还没有人物）";
  const direction = capStart(input.direction ?? "", DIRECTION);
  const reference = capStart(input.reference ?? "", REFERENCE);
  const referenceTitle = capStart(input.referenceTitle ?? "", 80);
  const before = capEnd(input.before ?? "", BEFORE) || "（没有）";
  const selection = capStart(input.selection ?? "", SELECTION) || "（没有选中）";
  const after = capStart(input.after ?? "", AFTER) || "（没有）";
  const lines = [
    task,
    "不要标题，不要解释，不要用引号把整段包起来。",
    "",
    "总纲：",
    outline,
    "",
    "章纲：",
    beat,
    "",
    "人物：",
    characters,
  ];
  if (direction) lines.push("", "续写思路：", direction);
  if (reference) lines.push("", `参考剧情${referenceTitle ? `（${referenceTitle}）` : ""}：`, reference);
  lines.push("", "插入点前：", before, "", "选中：", selection, "", "插入点后：", after);
  return lines.join("\n");
}
