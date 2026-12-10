import type { BookSummary, ChapterSummary, CharacterCard } from "./types";

export type ShelfTab = "beat" | "outline" | "cast";

function writtenOn(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function Rail({
  books,
  activeBookId,
  title,
  chapters,
  activeChapterId,
  chapterTitle,
  beat,
  outline,
  characters,
  castOn,
  busy,
  onOpenBook,
  onCreateBook,
  onOpenChapter,
  onCreateChapter,
  onDeleteChapter,
  onChapterTitle,
  onBeat,
  onOutline,
  onCharacter,
  onAddCharacter,
  onRemoveCharacter,
  onToggleCast,
  open,
  onToggle,
  tab,
  onTab,
}: {
  books: BookSummary[];
  activeBookId: string;
  title: string;
  chapters: ChapterSummary[];
  activeChapterId: string;
  chapterTitle: string;
  beat: string;
  outline: string;
  characters: CharacterCard[];
  castOn: readonly string[];
  busy: boolean;
  onOpenBook: (id: string) => void;
  onCreateBook: () => void;
  onOpenChapter: (id: string) => void;
  onCreateChapter: () => void;
  onDeleteChapter: () => void;
  onChapterTitle: (value: string) => void;
  onBeat: (value: string) => void;
  onOutline: (value: string) => void;
  onCharacter: (id: string, patch: Partial<CharacterCard>) => void;
  onAddCharacter: () => void;
  onRemoveCharacter: (id: string) => void;
  onToggleCast: (id: string) => void;
  open: boolean;
  onToggle: () => void;
  tab: ShelfTab;
  onTab: (tab: ShelfTab) => void;
}) {
  if (!open) {
    return (
      <aside className="rail shelf" data-open="no">
        <button type="button" className="rail-reveal" onClick={onToggle}>
          书
        </button>
      </aside>
    );
  }
  return (
    <aside className="rail shelf" data-open="yes">
      <div className="rail-block">
        <div className="rail-label">
          <span>书</span>
          <span className="rail-actions">
            <button type="button" className="link" onClick={onToggle}>
              收起
            </button>
            <button type="button" className="quiet" onClick={onCreateBook} disabled={!activeBookId || busy}>
              新书
            </button>
          </span>
        </div>
        <ul className="nav-list" aria-label="书">
          {books.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={item.id === activeBookId ? "nav-row here" : "nav-row"}
                aria-current={item.id === activeBookId ? "true" : undefined}
                disabled={busy}
                onClick={() => onOpenBook(item.id)}
              >
                <span className="nav-title">
                  {item.id === activeBookId ? title.trim() || "未命名" : item.title || "未命名"}
                </span>
                <span className="nav-meta">{writtenOn(item.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="rail-block">
        <div className="rail-label">
          <span>章</span>
          <span className="rail-actions">
            {chapters.length > 1 ? (
              <button type="button" className="link" onClick={onDeleteChapter} disabled={busy}>
                删除
              </button>
            ) : null}
            <button type="button" className="quiet" onClick={onCreateChapter} disabled={!activeBookId || busy}>
              新章
            </button>
          </span>
        </div>
        <ul className="nav-list" aria-label="章">
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              {chapter.id === activeChapterId ? (
                <input
                  aria-label="章名"
                  value={chapterTitle}
                  maxLength={80}
                  onChange={(event) => onChapterTitle(event.target.value)}
                />
              ) : (
                <button type="button" disabled={busy} onClick={() => onOpenChapter(chapter.id)}>
                  {chapter.title || "未命名"}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="tabs" role="tablist" aria-label="这一章的材料">
        <button type="button" aria-pressed={tab === "beat"} onClick={() => onTab("beat")}>
          章纲
        </button>
        <button type="button" aria-pressed={tab === "outline"} onClick={() => onTab("outline")}>
          总纲
        </button>
        <button type="button" aria-pressed={tab === "cast"} onClick={() => onTab("cast")}>
          人物
        </button>
      </div>
      <div className="rail-pane" role="tabpanel">
        {tab === "beat" ? (
          <label className="field grow">
            <textarea
              value={beat}
              aria-label="章纲"
              placeholder="这一章要发生什么。"
              onChange={(event) => onBeat(event.target.value)}
            />
          </label>
        ) : null}
        {tab === "outline" ? (
          <label className="field grow">
            <textarea
              value={outline}
              aria-label="总纲"
              placeholder="整本书往哪走。"
              onChange={(event) => onOutline(event.target.value)}
            />
          </label>
        ) : null}
        {tab === "cast" ? (
          <div className="cast">
            <p className="quiet-line">勾上的人，续写会带上身份和口气。</p>
            {characters.length === 0 ? <p className="quiet-line">还没有人物。</p> : null}
            {characters.map((card) => (
              <div className="cast-card" key={card.id}>
                <div className="cast-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={castOn.includes(card.id)}
                      onChange={() => onToggleCast(card.id)}
                    />
                    本章
                  </label>
                  <button type="button" className="link" onClick={() => onRemoveCharacter(card.id)}>
                    删掉
                  </button>
                </div>
                <input
                  aria-label="名字"
                  value={card.name}
                  maxLength={40}
                  placeholder="名字"
                  onChange={(event) => onCharacter(card.id, { name: event.target.value })}
                />
                <input
                  aria-label="身份"
                  value={card.role}
                  maxLength={80}
                  placeholder="身份"
                  onChange={(event) => onCharacter(card.id, { role: event.target.value })}
                />
                <input
                  aria-label="动机"
                  value={card.motive}
                  maxLength={240}
                  placeholder="动机"
                  onChange={(event) => onCharacter(card.id, { motive: event.target.value })}
                />
                <textarea
                  aria-label="口气"
                  value={card.voice}
                  maxLength={8000}
                  placeholder="口气、习惯"
                  onChange={(event) => onCharacter(card.id, { voice: event.target.value })}
                />
              </div>
            ))}
            <button type="button" className="quiet" onClick={onAddCharacter} disabled={characters.length >= 40}>
              加一位人物
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
