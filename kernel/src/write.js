import { redact } from "./redact.js";
import { storedSecrets } from "./credentials.js";
import { writingPatchPath } from "./home.js";
import { buildPrompt } from "./prompt.js";
import { routeFor } from "./settings.js";
import { openNovelHarness } from "./harness.js";

const MISSING = "还没有接上模型。打开设置，接上 DeepSeek、小米、千问，或本机的 Ollama。";

/**
 * @param {string} home
 * @param {{
 *   kind?: string,
 *   route?: string,
 *   gatewayId?: string,
 *   model?: string,
 *   ask?: string,
 *   role?: string,
 *   outline?: string,
 *   beat?: string,
 *   characters?: string,
 *   direction?: string,
 *   reference?: string,
 *   referenceTitle?: string,
 *   polishStyle?: string,
 *   before?: string,
 *   selection?: string,
 *   after?: string,
 * }} input
 */
export async function writeTurn(home, input) {
  const kind = input.kind === "polish" || input.kind === "continue" || input.kind === "edit" ? input.kind : "";
  if (!kind) return { ok: false, code: "bad-request", message: "不知道要续写还是润色。" };
  const selection = typeof input.selection === "string" ? input.selection : "";
  if (kind === "polish" && selection.trim() === "") {
    return { ok: false, code: "need-selection", message: "先在正文里选中要润色的段落。" };
  }
  if (kind === "edit" && (typeof input.ask !== "string" || input.ask.trim() === "")) {
    return { ok: false, code: "bad-request", message: "先写一句要它怎么改。" };
  }
  const route = await routeFor(home, input.route, {
    gatewayId: typeof input.gatewayId === "string" ? input.gatewayId : "",
    model: typeof input.model === "string" ? input.model : "",
  });
  if (!route.ok) return { ok: false, code: route.code, message: route.message || MISSING };

  const textOf = (value) => (typeof value === "string" ? value : "");
  const prompt = buildPrompt({
    kind,
    outline: textOf(input.outline),
    beat: textOf(input.beat),
    characters: textOf(input.characters),
    direction: textOf(input.direction),
    reference: textOf(input.reference),
    referenceTitle: textOf(input.referenceTitle),
    polishStyle: input.polishStyle === "tight" || input.polishStyle === "human" ? input.polishStyle : "plain",
    ask: textOf(input.ask),
    role: textOf(input.role),
    before: textOf(input.before),
    selection,
    after: textOf(input.after),
  });
  const novelDir = typeof input.novelDir === "string" ? input.novelDir : "";
  if (!novelDir) return { ok: false, code: "bad-request", message: "没有这本书的目录。" };
  const harness = openNovelHarness({
    dshHome: home,
    novelDir,
    provider: route.provider,
    model: route.model,
    patches: [writingPatchPath(), ...route.patches.filter(Boolean)],
  });
  try {
    await harness.start();
    const result = await harness.run(prompt);
    const text = (result.finalResponse || "").trim();
    if (result.finishReason === "error" || text === "") {
      const secrets = await storedSecrets(home);
      const message = redact(text || "模型没有写出文字。", secrets);
      if (/MISSING_CREDENTIAL|no API key/i.test(message)) {
        return { ok: false, code: "missing-key", message: MISSING };
      }
      return { ok: false, code: "model", message };
    }
    return { ok: true, text };
  } catch (error) {
    const secrets = await storedSecrets(home);
    const message = redact(error instanceof Error ? error.message : String(error), secrets);
    if (/MISSING_CREDENTIAL|no API key/i.test(message)) {
      return { ok: false, code: "missing-key", message: MISSING };
    }
    return { ok: false, code: "model", message: message || "模型没有写完。" };
  } finally {
    try {
      await harness.close();
    } catch {
      // The turn error is the one the window shows.
    }
  }
}

