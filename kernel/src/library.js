import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const TEXT_LIMIT = 2_000_000;
const CARD_LIMIT = 40;
const CHAPTER_LIMIT = 400;
const NAME_LIMIT = 40;
const ROLE_LIMIT = 80;
const MOTIVE_LIMIT = 240;
const VOICE_LIMIT = 8000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGIT = "零一二三四五六七八九";

function indexPath(root) {
  return path.join(root, "index.json");
}

function bookDir(root, id) {
  if (typeof id !== "string" || !UUID.test(id)) throw new Error("没有这本书");
  const dir = path.resolve(root, id);
  const base = path.resolve(root);
  if (!dir.startsWith(base + path.sep)) throw new Error("没有这本书");
  return dir;
}

function chapterFile(dir, id, suffix) {
  if (typeof id !== "string" || !UUID.test(id)) throw new Error("没有这一章");
  const file = path.resolve(dir, "chapters", `${id}${suffix}`);
  const base = path.resolve(dir, "chapters");
  if (!file.startsWith(base + path.sep)) throw new Error("没有这一章");
  return file;
}

async function readIndex(root) {
  try {
    const parsed = JSON.parse(await readFile(indexPath(root), "utf8"));
    const books = Array.isArray(parsed?.books) ? parsed.books : [];
    return {
      activeId: typeof parsed?.activeId === "string" ? parsed.activeId : "",
      books: books.filter((book) => book && typeof book.id === "string" && typeof book.title === "string"),
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return { activeId: "", books: [] };
    }
    throw new Error("书库读不了。", { cause: error });
  }
}

async function replaceFile(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

function formatJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function writeIndex(root, index) {
  await mkdir(root, { recursive: true });
  await replaceFile(indexPath(root), formatJson(index));
}

function cleanName(value, fallback) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return (trimmed || fallback).slice(0, 80);
}

function cleanTitle(title) {
  return cleanName(title, "未命名");
}

function cleanText(value, label) {
  if (typeof value !== "string") throw new Error(`${label}不是文本。`);
  if (value.length > TEXT_LIMIT) throw new Error(`${label}太长了。`);
  return value;
}

function clip(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return "";
    throw new Error("这本书读不了。", { cause: error });
  }
}

function chapterName(n) {
  if (n <= 0 || n >= 100) return `第${n}章`;
  if (n < 10) return `第${DIGIT[n]}章`;
  if (n === 10) return "第十章";
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const ten = tens === 1 ? "十" : `${DIGIT[tens]}十`;
  return `第${ten}${ones ? DIGIT[ones] : ""}章`;
}

function parseMeta(parsed) {
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.chapters) || parsed.chapters.length === 0) {
    throw new Error("这本书读不了。");
  }
  const seen = new Set();
  const chapters = [];
  for (const chapter of parsed.chapters) {
    if (!chapter || typeof chapter.id !== "string" || !UUID.test(chapter.id) || typeof chapter.title !== "string") {
      throw new Error("这本书读不了。");
    }
    if (seen.has(chapter.id)) throw new Error("这本书读不了。");
    seen.add(chapter.id);
    chapters.push({
      id: chapter.id,
      title: cleanName(chapter.title, "未命名"),
      updatedAt: typeof chapter.updatedAt === "string" ? chapter.updatedAt : "",
    });
  }
  const active = typeof parsed.activeChapterId === "string" ? parsed.activeChapterId : "";
  return {
    activeChapterId: seen.has(active) ? active : chapters[0].id,
    chapters,
  };
}

async function migrateBook(dir) {
  const manuscript = await readText(path.join(dir, "manuscript.md"));
  const legacy = await readText(path.join(dir, "characters.md"));
  const now = new Date().toISOString();
  const chapter = { id: randomUUID(), title: "第一章", updatedAt: now };
  await mkdir(path.join(dir, "chapters"), { recursive: true });
  await writeFile(chapterFile(dir, chapter.id, ".md"), manuscript);
  const cards = legacy.trim()
    ? [{ id: randomUUID(), name: "人物", role: "", motive: "", voice: clip(legacy, VOICE_LIMIT) }]
    : [];
  await writeFile(path.join(dir, "characters.json"), formatJson(cards));
  const meta = { activeChapterId: chapter.id, chapters: [chapter] };
  await writeFile(path.join(dir, "book.json"), formatJson(meta));
  return meta;
}

async function readMeta(dir) {
  try {
    const raw = await readFile(path.join(dir, "book.json"), "utf8");
    try {
      return parseMeta(JSON.parse(raw));
    } catch (error) {
      if (error instanceof Error && error.message === "这本书读不了。") throw error;
      throw new Error("这本书读不了。", { cause: error });
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return migrateBook(dir);
    if (error instanceof Error && error.message === "这本书读不了。") throw error;
    throw new Error("这本书读不了。", { cause: error });
  }
}

async function writeMeta(dir, meta) {
  await replaceFile(path.join(dir, "book.json"), formatJson(meta));
}

function cleanCard(card) {
  const id = card && typeof card.id === "string" && UUID.test(card.id) ? card.id : randomUUID();
  return {
    id,
    name: clip(typeof card?.name === "string" ? card.name.trim() : "", NAME_LIMIT),
    role: clip(typeof card?.role === "string" ? card.role.trim() : "", ROLE_LIMIT),
    motive: clip(typeof card?.motive === "string" ? card.motive.trim() : "", MOTIVE_LIMIT),
    voice: clip(card?.voice, VOICE_LIMIT),
  };
}

function cardsFromInput(value) {
  if (value === undefined || value === null || value === "") return [];
  if (typeof value === "string") {
    const voice = clip(value, VOICE_LIMIT);
    if (!voice.trim()) return [];
    return [{ id: randomUUID(), name: "人物", role: "", motive: "", voice }];
  }
  if (!Array.isArray(value)) throw new Error("人物不是文本。");
  if (value.length > CARD_LIMIT) throw new Error("人物太多了。");
  return value.map(cleanCard);
}

async function readCards(dir) {
  const file = path.join(dir, "characters.json");
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(parsed)) throw new Error("这本书读不了。");
    return parsed.slice(0, CARD_LIMIT).map(cleanCard);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return [];
    if (error instanceof Error && error.message === "这本书读不了。") throw error;
    throw new Error("这本书读不了。", { cause: error });
  }
}

function findChapter(meta, id) {
  const chapter = meta.chapters.find((item) => item.id === id);
  if (!chapter) throw new Error("没有这一章");
  return chapter;
}

async function loadOpen(root, id, chapterId) {
  const dir = bookDir(root, id);
  const index = await readIndex(root);
  const book = index.books.find((item) => item.id === id);
  if (!book) throw new Error("没有这本书");
  const meta = await readMeta(dir);
  const wanted = typeof chapterId === "string" && chapterId ? chapterId : "";
  if (wanted && wanted !== meta.activeChapterId) {
    findChapter(meta, wanted);
    meta.activeChapterId = wanted;
    await writeMeta(dir, meta);
  }
  const chapter = findChapter(meta, meta.activeChapterId);
  return {
    dir,
    index,
    book,
    meta,
    chapter,
    opened: {
      book,
      manuscript: await readText(chapterFile(dir, chapter.id, ".md")),
      outline: await readText(path.join(dir, "outline.md")),
      characters: await readCards(dir),
      chapters: meta.chapters,
      activeChapterId: chapter.id,
      beat: await readText(chapterFile(dir, chapter.id, ".beat.md")),
    },
  };
}

async function rememberActive(root, index, id) {
  if (index.activeId === id) return;
  index.activeId = id;
  await writeIndex(root, index);
}

export async function listLibrary(root) {
  await mkdir(root, { recursive: true });
  return readIndex(root);
}

export async function openBook(root, id, chapterId) {
  const loaded = await loadOpen(root, id, chapterId);
  await rememberActive(root, loaded.index, id);
  return loaded.opened;
}

export async function createBook(root, fields) {
  const id = randomUUID();
  const now = new Date().toISOString();
  const book = { id, title: cleanTitle(fields?.title), updatedAt: now };
  const dir = bookDir(root, id);
  const chapter = { id: randomUUID(), title: "第一章", updatedAt: now };
  await mkdir(path.join(dir, "chapters"), { recursive: true });
  await writeFile(chapterFile(dir, chapter.id, ".md"), cleanText(fields?.manuscript ?? "", "正文"));
  await writeFile(path.join(dir, "outline.md"), cleanText(fields?.outline ?? "", "大纲"));
  await writeFile(path.join(dir, "characters.json"), formatJson(cardsFromInput(fields?.characters ?? "")));
  await writeFile(path.join(dir, "book.json"), formatJson({ activeChapterId: chapter.id, chapters: [chapter] }));
  const index = await readIndex(root);
  index.books.unshift(book);
  index.activeId = id;
  await writeIndex(root, index);
  return openBook(root, id);
}

export async function saveBook(root, fields) {
  const dir = bookDir(root, fields?.id);
  const index = await readIndex(root);
  const book = index.books.find((item) => item.id === fields.id);
  if (!book) throw new Error("没有这本书");
  const writesChapter = fields.manuscript !== undefined || fields.beat !== undefined || fields.chapterTitle !== undefined;
  if (writesChapter) {
    const meta = await readMeta(dir);
    const chapterId = typeof fields.chapterId === "string" && fields.chapterId ? fields.chapterId : meta.activeChapterId;
    const chapter = findChapter(meta, chapterId);
    await mkdir(path.join(dir, "chapters"), { recursive: true });
    if (fields.manuscript !== undefined) {
      await replaceFile(chapterFile(dir, chapter.id, ".md"), cleanText(fields.manuscript, "正文"));
    }
    if (fields.beat !== undefined) {
      await replaceFile(chapterFile(dir, chapter.id, ".beat.md"), cleanText(fields.beat, "章纲"));
    }
    if (fields.chapterTitle !== undefined) {
      chapter.title = cleanName(fields.chapterTitle, "未命名");
      chapter.updatedAt = new Date().toISOString();
      await writeMeta(dir, meta);
    }
  }
  if (fields.outline !== undefined) {
    await replaceFile(path.join(dir, "outline.md"), cleanText(fields.outline, "大纲"));
  }
  if (fields.characters !== undefined) {
    await replaceFile(path.join(dir, "characters.json"), formatJson(cardsFromInput(fields.characters)));
  }
  if (fields.title === undefined) return book;
  book.title = cleanTitle(fields.title);
  book.updatedAt = new Date().toISOString();
  index.activeId = book.id;
  await writeIndex(root, index);
  return book;
}

export async function createChapter(root, id) {
  const dir = bookDir(root, id);
  const index = await readIndex(root);
  if (!index.books.some((item) => item.id === id)) throw new Error("没有这本书");
  const meta = await readMeta(dir);
  if (meta.chapters.length >= CHAPTER_LIMIT) throw new Error("章节太多了。");
  const now = new Date().toISOString();
  const chapter = { id: randomUUID(), title: chapterName(meta.chapters.length + 1), updatedAt: now };
  await mkdir(path.join(dir, "chapters"), { recursive: true });
  await writeFile(chapterFile(dir, chapter.id, ".md"), "");
  meta.chapters.push(chapter);
  meta.activeChapterId = chapter.id;
  await writeMeta(dir, meta);
  return openBook(root, id, chapter.id);
}

export async function removeChapter(root, id, chapterId) {
  const dir = bookDir(root, id);
  const index = await readIndex(root);
  if (!index.books.some((item) => item.id === id)) throw new Error("没有这本书");
  const meta = await readMeta(dir);
  if (meta.chapters.length <= 1) throw new Error("至少留一章。");
  const indexAt = meta.chapters.findIndex((item) => item.id === chapterId);
  if (indexAt < 0) throw new Error("没有这一章");
  meta.chapters.splice(indexAt, 1);
  if (meta.activeChapterId === chapterId) {
    meta.activeChapterId = meta.chapters[Math.min(indexAt, meta.chapters.length - 1)].id;
  }
  await writeMeta(dir, meta);
  await rm(chapterFile(dir, chapterId, ".md"), { force: true });
  await rm(chapterFile(dir, chapterId, ".beat.md"), { force: true });
  return openBook(root, id);
}

export async function readChapter(root, id, chapterId) {
  const dir = bookDir(root, id);
  const index = await readIndex(root);
  if (!index.books.some((item) => item.id === id)) throw new Error("没有这本书");
  const meta = await readMeta(dir);
  const chapter = findChapter(meta, chapterId);
  return {
    id: chapter.id,
    title: chapter.title,
    manuscript: await readText(chapterFile(dir, chapter.id, ".md")),
    beat: await readText(chapterFile(dir, chapter.id, ".beat.md")),
  };
}
