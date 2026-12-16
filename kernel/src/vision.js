import { catalogEntry } from "./catalog.js";

const MIME = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** Model ids that are not in the catalog, matched loosely by name. */
export function visionName(id) {
  return /(?:^|[^a-z0-9])(?:vl|vision|llava|pixtral|gpt-4o|gpt-4\.1|gemini|claude)(?:[^a-z0-9]|$)|-vl\b|qwen[\w.-]*vl/i.test(
    id,
  );
}

/**
 * Whether this routed model accepts an image.
 * Official DeepSeek Flash can. V4 Pro cannot. Catalog models use their own input list.
 * A gateway or local name falls back to the loose name check.
 *
 * @param {string} provider
 * @param {string} modelId
 */
export async function modelSeesImages(provider, modelId) {
  if (provider === "deepseek-official") return modelId === "deepseek-flash";
  const entry = await catalogEntry(provider);
  const model = entry?.models.find((item) => item.id === modelId);
  if (model) return model.seesImages === true;
  return visionName(modelId);
}

/**
 * @param {unknown} image
 * @returns {{ block: { type: "image", data: string, mimeType: string, name: string } | null, error?: string }}
 */
export function takeImage(image) {
  if (image == null) return { block: null };
  if (!image || typeof image !== "object") return { block: null, error: "这张图读不了。" };
  const mimeType = /** @type {{ mimeType?: unknown }} */ (image).mimeType;
  const raw = /** @type {{ data?: unknown }} */ (image).data;
  const data = typeof raw === "string" ? raw.replace(/\s/g, "") : "";
  if (typeof mimeType !== "string" || !MIME.has(mimeType) || !/^[A-Za-z0-9+/=]+$/.test(data)) {
    return { block: null, error: "这张图读不了。" };
  }
  if (data.length > 2_000_000) return { block: null, error: "这张图太大。" };
  return { block: { type: "image", data, mimeType, name: "参考" } };
}
