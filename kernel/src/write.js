import { redact } from "./redact.js";
import { storedSecrets } from "./credentials.js";
import { writingPatchPath } from "./home.js";
import { buildPrompt } from "./prompt.js";
import { routeFor } from "./settings.js";
import { openNovelHarness } from "./harness.js";
import { modelSeesImages, takeImage } from "./vision.js";

const STOPPED = "已停下。";

/** Pull visible assistant text out of one harness notification, if it has any. */
export function assistantText(notification) {
  const event = notification?.params?.event;
  if (!event || event.type !== "assistant/message") return "";
  const blocks = event.message?.content;
  const parts = [];
  if (Array.isArray(blocks)) {
    for (const block of blocks) {
      if (block && block.type === "text" && typeof block.text === "string" && block.text) parts.push(block.text);
    }
  }
  if (parts.length > 0) return parts.join("");
  const stream = event.stream;
  if (!Array.isArray(stream)) return "";
  for (const record of stream) {
    if (record?.type === "text-chunks" && Array.isArray(record.texts)) {
      for (const piece of record.texts) if (typeof piece === "string" && piece) parts.push(piece);
    }
  }
  return parts.join("");
}

function stopped(partial) {
  const text = partial.trim();
  if (text) return { ok: true, text, stopped: true };
  return { ok: false, code: "cancelled", message: STOPPED };
}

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
 *   priorAsk?: string,
 *   priorAnswer?: string,
 *   hasImage?: boolean,
 *   image?: { mimeType?: string, data?: string },
 * }} input
 * @param {{ signal?: AbortSignal, onText?: (text: string) => void }} [options]
 */
export async function writeTurn(home, input, options = {}) {
  const kind = input.kind === "polish" || input.kind === "continue" || input.kind === "edit" ? input.kind : "";
  if (!kind) return { ok: false, code: "bad-request", message: "不知道要续写还是润色。" };
  const selection = typeof input.selection === "string" ? input.selection : "";
  if (kind === "polish" && selection.trim() === "") {
    return { ok: false, code: "need-selection", message: "先在正文里选中要润色的段落。" };
  }
  if (kind === "edit" && (typeof input.ask !== "string" || input.ask.trim() === "")) {
    return { ok: false, code: "bad-request", message: "先写一句要它怎么改。" };
  }
  const image = takeImage(input.image);
  if (image.error) return { ok: false, code: "bad-request", message: image.error };
  const route = await routeFor(home, input.route, {
    gatewayId: typeof input.gatewayId === "string" ? input.gatewayId : "",
    model: typeof input.model === "string" ? input.model : "",
  });
  if (!route.ok) return { ok: false, code: route.code, message: route.message || MISSING };
  if (image.block && !(await modelSeesImages(route.provider, route.model))) {
    return { ok: false, code: "blind", message: "这个角色不能读图。" };
  }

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
    priorAsk: textOf(input.priorAsk),
    priorAnswer: textOf(input.priorAnswer),
    hasImage: Boolean(image.block),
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
  const signal = options.signal;
  let partial = "";
  const report = (text) => {
    if (!text || text === partial) return;
    partial = text;
    options.onText?.(text);
  };
  const abort = () => {
    void harness.close();
  };
  if (signal?.aborted) {
    try {
      await harness.close();
    } catch {
      // Already asked to stop.
    }
    return stopped(partial);
  }
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await harness.start();
    if (signal?.aborted) return stopped(partial);
    const result = await harness.run(image.block ? [{ type: "text", text: prompt }, image.block] : prompt, {
      onNotification: (notification) => {
        const text = assistantText(notification);
        if (text) report(text);
      },
    });
    if (signal?.aborted) return stopped(partial);
    const text = (result.finalResponse || partial || "").trim();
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
    if (signal?.aborted) return stopped(partial);
    return { ok: false, code: "model", message: message || "模型没有写完。" };
  } finally {
    signal?.removeEventListener("abort", abort);
    try {
      await harness.close();
    } catch {
      // The turn error is the one the window shows.
    }
  }
}

