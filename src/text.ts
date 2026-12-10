import type { CharacterCard } from "./types";

export type EditKind = "continue" | "polish";

export function castBrief(cards: readonly CharacterCard[], selected: readonly string[]): string {
  const picked = new Set(selected);
  const any = cards.some((card) => picked.has(card.id));
  return cards
    .map((card) => {
      const name = card.name.trim() || "未名";
      if (!any || !picked.has(card.id)) return name;
      const lines = [name];
      if (card.role.trim()) lines.push(`身份：${card.role.trim()}`);
      if (card.motive.trim()) lines.push(`动机：${card.motive.trim()}`);
      if (card.voice.trim()) lines.push(`口气：${card.voice.trim()}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

export function excerpt(manuscript: string, from: number, to: number) {
  const start = Math.max(0, Math.min(from, manuscript.length));
  const end = Math.max(start, Math.min(to, manuscript.length));
  return {
    before: manuscript.slice(Math.max(0, start - 6000), start),
    selection: manuscript.slice(start, end),
    after: manuscript.slice(end, Math.min(manuscript.length, end + 2000)),
  };
}

export function applyEdit(
  text: string,
  from: number,
  to: number,
  kind: EditKind,
  result: string,
): { text: string; range: [number, number] } {
  const clean = result.replace(/\s+$/, "");
  const start = Math.max(0, Math.min(from, text.length));
  const end = Math.max(start, Math.min(to, text.length));
  if (kind === "polish") {
    const next = text.slice(0, start) + clean + text.slice(end);
    return { text: next, range: [start, start + clean.length] };
  }
  const next = text.slice(0, end) + clean + text.slice(end);
  return { text: next, range: [end, end + clean.length] };
}

export type LineDoc = {
  lines: number;
  line(n: number): { from: number; text: string };
};

export type OutlineEntry = { label: string; needle: string };

const OUTLINE_MARK = /^(?:#{1,6}\s+|[-*]\s+|\d+[.)、]\s*)/;

export function outlineEntries(outline: string): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  const seen = new Set<string>();
  for (const line of outline.split("\n")) {
    const raw = line.trim();
    if (!raw) continue;
    const label = raw.replace(OUTLINE_MARK, "").trim();
    if (!label || label.length > 24 || /[。！？]/.test(label) || seen.has(label)) continue;
    seen.add(label);
    entries.push({ label, needle: label });
    if (entries.length >= 40) break;
  }
  return entries;
}

export function findNeedle(doc: LineDoc, needle: string): number {
  for (let i = 1; i <= doc.lines; i += 1) {
    const line = doc.line(i);
    const at = line.text.indexOf(needle);
    if (at >= 0) return line.from + at;
  }
  return -1;
}

export function outlineAt(doc: LineDoc, entries: readonly OutlineEntry[], cursor: number): string {
  let best = "";
  let bestAt = -1;
  for (const entry of entries) {
    for (let i = 1; i <= doc.lines; i += 1) {
      const line = doc.line(i);
      if (line.from > cursor) break;
      const at = line.text.indexOf(entry.needle);
      if (at < 0) continue;
      const pos = line.from + at;
      if (pos <= cursor && pos >= bestAt) {
        bestAt = pos;
        best = entry.needle;
      }
    }
  }
  return best;
}

export function isChapterLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^#{1,6}\s+\S/.test(trimmed)) return true;
  return /^第[0-9０-９一二三四五六七八九十百千零两]+[章节回部卷]/.test(trimmed);
}

export function displayRedact(text: string): string {
  return text
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-•••")
    .replace(/Bearer\s+\S+/gi, "Bearer •••")
    .slice(0, 500);
}
