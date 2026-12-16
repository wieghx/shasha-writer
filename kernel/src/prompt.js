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

function editPrompt(input) {
  const brief = capStart(input.role ?? "", 400) || "你是文字编辑。";
  const ask = capStart(input.ask ?? "", 1000) || "按角色改这一段。";
  const selection = capStart(input.selection ?? "", SELECTION);
  const task = selection
    ? "用户选中了一段正文。按你的角色和用户的话改它。只输出用来替换选段的文字。"
    : "用户没有选中文字。按你的角色和用户的话，写出要放在光标处的正文。只输出这段正文。";
  const seen = input.hasImage ? "用户附了一张参考图。只根据它写文字，不要输出图片。" : "";
  const outline = capStart(input.outline ?? "", NOTE) || "（还没有总纲）";
  const beat = capStart(input.beat ?? "", NOTE) || "（还没有章纲）";
  const characters = capStart(input.characters ?? "", NOTE) || "（还没有人物）";
  const before = capEnd(input.before ?? "", BEFORE) || "（没有）";
  const after = capStart(input.after ?? "", AFTER) || "（没有）";
  const priorAsk = capStart(input.priorAsk ?? "", 1000);
  const priorAnswer = capStart(input.priorAnswer ?? "", 4000);
  const lines = [
    `你的角色：${brief}`,
    task,
    "不要标题，不要解释，不要用引号把整段包起来。",
  ];
  if (seen) lines.push(seen);
  lines.push("", "用户说：", ask, "");
  if (priorAsk || priorAnswer) {
    lines.push("上一轮用户说：", priorAsk || "（没有）", "", "上一轮你写的：", priorAnswer || "（没有）", "", "这一轮接着那一稿改。", "");
  }
  lines.push(
    "总纲：",
    outline,
    "",
    "章纲：",
    beat,
    "",
    "人物：",
    characters,
    "",
    "插入点前：",
    before,
    "",
    "选中：",
    selection || "（没有选中）",
    "",
    "插入点后：",
    after,
  );
  return lines.join("\n");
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
 *   priorAsk?: string,
 *   priorAnswer?: string,
 *   hasImage?: boolean,
 * }} input
 */
export function buildPrompt(input) {
  if (input.kind === "edit") return editPrompt(input);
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
