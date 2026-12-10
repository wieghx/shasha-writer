import { providerLabel } from "./provider-label.ts";
import type { CharacterCard, OpenBook, PublicSettings } from "./types";

export type DeskDraft = {
  id: string;
  chapterId: string;
  title: string;
  chapterTitle: string;
  manuscript: string;
  outline: string;
  beat: string;
  characters: CharacterCard[];
};

export type Dirty = {
  title: boolean;
  chapterTitle: boolean;
  manuscript: boolean;
  outline: boolean;
  beat: boolean;
  characters: boolean;
};

export type SavePatch = {
  id: string;
  chapterId?: string;
  title?: string;
  chapterTitle?: string;
  manuscript?: string;
  outline?: string;
  beat?: string;
  characters?: CharacterCard[];
};

export function emptyDirty(): Dirty {
  return {
    title: false,
    chapterTitle: false,
    manuscript: false,
    outline: false,
    beat: false,
    characters: false,
  };
}

export function anyDirty(dirty: Dirty): boolean {
  return dirty.title || dirty.chapterTitle || dirty.manuscript || dirty.outline || dirty.beat || dirty.characters;
}

export function placeKey(bookId: string, chapterId: string): string {
  return `${bookId}:${chapterId}`;
}

export function freshId(): string {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // 打包后的窗口用 file 打开时，随机串接口可能不可用。
  }
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

export function settledBook(opened: OpenBook): OpenBook {
  if (!Array.isArray(opened.chapters) || !opened.activeChapterId) {
    throw new Error("这个窗口还没有章节。重新打开一次写作台。");
  }
  return {
    ...opened,
    characters: Array.isArray(opened.characters) ? opened.characters : [],
    beat: typeof opened.beat === "string" ? opened.beat : "",
  };
}

/** 只带上这次真正改过的字段。正文保存因此不会改写书名和目录。 */
export function savePatch(draft: DeskDraft, dirty: Dirty): SavePatch | null {
  if (!draft.id || !anyDirty(dirty)) return null;
  const patch: SavePatch = { id: draft.id, chapterId: draft.chapterId };
  if (dirty.title) patch.title = draft.title;
  if (dirty.chapterTitle) patch.chapterTitle = draft.chapterTitle;
  if (dirty.manuscript) patch.manuscript = draft.manuscript;
  if (dirty.outline) patch.outline = draft.outline;
  if (dirty.beat) patch.beat = draft.beat;
  if (dirty.characters) patch.characters = draft.characters;
  return patch;
}

/** 保存期间又改过的字段继续留脏，没变的清掉。 */
export function dirtAfterSave(patch: SavePatch, current: DeskDraft): Dirty {
  return {
    title: patch.title !== undefined && current.title !== patch.title,
    chapterTitle: patch.chapterTitle !== undefined && current.chapterTitle !== patch.chapterTitle,
    manuscript: patch.manuscript !== undefined && current.manuscript !== patch.manuscript,
    outline: patch.outline !== undefined && current.outline !== patch.outline,
    beat: patch.beat !== undefined && current.beat !== patch.beat,
    characters:
      patch.characters !== undefined && JSON.stringify(current.characters) !== JSON.stringify(patch.characters),
  };
}

export function modelLabel(settings: PublicSettings | null): string {
  if (!settings) return "";
  if (!settings.ready) return settings.active === "local" ? "还没有本地模型" : "还没有密钥";
  if (settings.active === "local") return settings.localModel ? `本机 / ${settings.localModel}` : "本地模型";
  if (settings.active === "gateway") {
    const gateways = settings.gateways ?? [];
    const gateway = gateways.find((item) => item.id === settings.gatewayId)
      ?? (gateways.length === 1 ? gateways[0] : undefined);
    if (!gateway) return "自定义网关";
    const name = gateway.name || gateway.id;
    return gateway.model ? `${name} / ${gateway.model}` : name;
  }
  if (settings.active === "catalog") {
    const provider = settings.catalog.find((item) => item.id === settings.catalogProvider);
    const model = provider?.models.find((item) => item.id === settings.catalogModel);
    if (provider && model) return `${providerLabel(provider)} / ${model.name}`;
    return "目录里的模型";
  }
  return settings.deepseekModel === "deepseek-flash" ? "DeepSeek Flash" : "DeepSeek V4 Pro";
}
