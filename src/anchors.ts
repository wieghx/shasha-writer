import type { ModelRole, PublicSettings } from "./types";

export type TalkAnchor = {
  bookId: string;
  chapterId: string;
  chapterTitle: string;
  from: number;
  to: number;
  snapshot: string;
};

export type Passage = { from: number; to: number; kind: "polish" | "continue" };

/** Same loose name check the kernel uses for a gateway or a local model. */
export function visionName(id: string): boolean {
  return /(?:^|[^a-z0-9])(?:vl|vision|llava|pixtral|gpt-4o|gpt-4\.1|gemini|claude)(?:[^a-z0-9]|$)|-vl\b|qwen[\w.-]*vl/i.test(
    id,
  );
}

export function roleSeesImages(role: ModelRole, settings: PublicSettings): boolean {
  if (role.route === "deepseek") return settings.deepseekModel === "deepseek-flash";
  if (role.route === "catalog") {
    const provider = settings.catalog.find((item) => item.id === settings.catalogProvider);
    const model = provider?.models.find((item) => item.id === settings.catalogModel);
    return model?.seesImages === true;
  }
  if (role.route === "local") return visionName(settings.localModel);
  const gateway = settings.gateways.find((item) => item.id === (role.gatewayId || settings.gatewayId));
  return visionName(role.model || gateway?.model || "");
}

/**
 * Find where a saved selection still sits.
 * An empty snapshot is a caret, clamped to the document.
 * A selection that still matches at the old place wins.
 * Otherwise the nearest remaining copy of that text wins.
 * Nothing left means the caller should offer copy or insert.
 */
export function locatePassage(text: string, anchor: Pick<TalkAnchor, "from" | "to" | "snapshot">): Passage | null {
  if (!anchor.snapshot) {
    const at = Math.max(0, Math.min(anchor.to, text.length));
    return { from: at, to: at, kind: "continue" };
  }
  const from = Math.max(0, Math.min(anchor.from, text.length));
  const to = Math.max(from, Math.min(anchor.to, text.length));
  if (text.slice(from, to) === anchor.snapshot) return { from, to, kind: "polish" };
  const hits: number[] = [];
  let at = 0;
  while (hits.length < 20) {
    const found = text.indexOf(anchor.snapshot, at);
    if (found < 0) break;
    hits.push(found);
    at = found + Math.max(1, anchor.snapshot.length);
  }
  if (hits.length === 0) return null;
  const best = hits.reduce((pick, item) => (Math.abs(item - anchor.from) < Math.abs(pick - anchor.from) ? item : pick));
  return { from: best, to: best + anchor.snapshot.length, kind: "polish" };
}
