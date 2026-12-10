import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Assist } from "./Assist";
import "./App.css";
import {
  DRAFT_KEY,
  LiveSheet,
  STARTER,
  SourceSheet,
  countZi,
  loadDraft,
  readPlace,
  sheetActions,
  writePlace,
  type InkMark,
  type SheetHandle,
} from "./editor";
import {
  anyDirty,
  dirtAfterSave,
  emptyDirty,
  freshId,
  modelLabel,
  placeKey,
  savePatch,
  settledBook,
  type DeskDraft,
  type Dirty,
} from "./desk";
import { Rail, type ShelfTab } from "./Rail";
import { RailEdge } from "./RailEdge";
import { RAIL_KEY, parseRails, railColumn, type RailLayout } from "./rails";
import { SettingsScreen } from "./Settings";
import { applyEdit, castBrief, displayRedact, excerpt, type EditKind } from "./text";
import type {
  BookSummary,
  ChapterSummary,
  CharacterCard,
  KernelReport,
  Library,
  OpenBook,
  PolishStyle,
  PublicSettings,
  SettingsPatch,
} from "./types";

type Mode = "text" | "live";
type Screen = "desk" | "settings";

type AssistState = {
  status: "idle" | "writing" | "ready";
  kind: EditKind;
  text: string;
  message: string;
  missingKey: boolean;
  from: number;
  to: number;
  snapshot: string;
};

const idleAssist: AssistState = {
  status: "idle",
  kind: "continue",
  text: "",
  message: "",
  missingKey: false,
  from: 0,
  to: 0,
  snapshot: "",
};

const LEGACY_DRAFT_KEY = "yuyu-writer.draft";

function failureText(error: unknown): string {
  return displayRedact(error instanceof Error ? error.message : String(error));
}

let bootPromise: Promise<{
  library: Library;
  opened: OpenBook;
  settings: PublicSettings;
  report: KernelReport | null;
  reportError: string;
}> | null = null;

function bootApp() {
  const shell = window.shasha;
  if (!shell) return Promise.reject(new Error("这个窗口没有接到桌面壳。"));
  if (!bootPromise) {
    bootPromise = (async () => {
      let report: KernelReport | null = null;
      let reportError = "";
      try {
        report = await shell.kernelDoctor();
      } catch (error) {
        reportError = failureText(error);
      }
      const [listed, settings] = await Promise.all([shell.libraryList(), shell.settingsGet()]);
      let library = listed;
      let opened: OpenBook;
      if (listed.books.length === 0) {
        opened = await shell.libraryCreate({
          title: "未命名",
          manuscript: loadDraft(),
          outline: "",
          characters: "",
        });
        try {
          localStorage.removeItem(DRAFT_KEY);
          localStorage.removeItem(LEGACY_DRAFT_KEY);
        } catch {
          // 书已经落在磁盘上，旧草稿清不掉也还在。
        }
        library = await shell.libraryList();
      } else {
        opened = await shell.libraryOpen(listed.activeId || listed.books[0].id);
      }
      return { library, opened: settledBook(opened), settings, report, reportError };
    })().catch((error) => {
      bootPromise = null;
      throw error;
    });
  }
  return bootPromise;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("desk");
  const [library, setLibrary] = useState<Library>({ activeId: "", books: [] });
  const [book, setBook] = useState<BookSummary | null>(null);
  const [title, setTitle] = useState("");
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [chapterId, setChapterId] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [manuscript, setManuscript] = useState("");
  const [outline, setOutline] = useState("");
  const [beat, setBeat] = useState("");
  const [cards, setCards] = useState<CharacterCard[]>([]);
  const [castOn, setCastOn] = useState<string[]>([]);
  const [direction, setDirection] = useState("");
  const [referenceId, setReferenceId] = useState("");
  const [referenceTitle, setReferenceTitle] = useState("");
  const [referenceText, setReferenceText] = useState("");
  const [polishStyle, setPolishStyle] = useState<PolishStyle>("plain");
  const [zi, setZi] = useState(0);
  const [scope, setScope] = useState({ selected: false, zi: 0 });
  const [mark, setMark] = useState<InkMark | null>(null);
  const [mode, setMode] = useState<Mode>("text");
  const [focusPage, setFocusPage] = useState(false);
  const [rails, setRails] = useState<RailLayout>(readRails);
  const [shelfTab, setShelfTab] = useState<ShelfTab>("beat");
  const wideDesk = useWideDesk();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<[number, number]>([0, 0]);
  const [pin, setPin] = useState(0);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [assist, setAssist] = useState<AssistState>(idleAssist);
  const [fault, setFault] = useState("");
  const [kernelFault, setKernelFault] = useState("");
  const [notice, setNotice] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const draftRef = useRef<DeskDraft>({
    id: "",
    chapterId: "",
    title: "",
    chapterTitle: "",
    manuscript: "",
    outline: "",
    beat: "",
    characters: [],
  });
  const dirtyRef = useRef<Dirty>(emptyDirty());
  const sheetRef = useRef<SheetHandle | null>(null);
  const locusRef = useRef({ zi: 0, selected: false });
  const markId = useRef(0);
  const commitTimer = useRef(0);
  const saveTail = useRef(Promise.resolve());

  function captureSheet() {
    const view = sheetRef.current?.view;
    if (!view) return;
    const text = view.state.doc.toString();
    if (text === draftRef.current.manuscript) return;
    draftRef.current.manuscript = text;
    dirtyRef.current.manuscript = true;
  }

  function holdSheet() {
    captureSheet();
    setManuscript(draftRef.current.manuscript);
  }

  function scheduleCommit() {
    window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => {
      void flush();
    }, 400);
  }

  function rememberBook(opened: OpenBook) {
    const chapter = opened.chapters.find((item) => item.id === opened.activeChapterId);
    draftRef.current = {
      id: opened.book.id,
      chapterId: opened.activeChapterId,
      title: opened.book.title,
      chapterTitle: chapter?.title ?? "",
      manuscript: opened.manuscript,
      outline: opened.outline,
      beat: opened.beat,
      characters: opened.characters,
    };
    dirtyRef.current = emptyDirty();
    rangeRef.current =
      readPlace(placeKey(opened.book.id, opened.activeChapterId)) ?? readPlace(opened.book.id) ?? [0, 0];
    setZi(countZi(opened.manuscript));
  }

  function keepPlace() {
    const draft = draftRef.current;
    if (!draft.id || !draft.chapterId) return;
    const main = sheetRef.current?.view?.state.selection.main;
    writePlace(placeKey(draft.id, draft.chapterId), main ? [main.from, main.to] : rangeRef.current);
  }

  async function persist() {
    captureSheet();
    const patch = savePatch(draftRef.current, dirtyRef.current);
    const shell = window.shasha;
    if (!patch || !shell) return;
    const saved = await shell.librarySave(patch);
    const dirtyNow = dirtAfterSave(patch, draftRef.current);
    dirtyRef.current = dirtyNow;
    if (patch.manuscript !== undefined) setZi(countZi(draftRef.current.manuscript));
    if (patch.title !== undefined) {
      setLibrary((current) => ({
        ...current,
        activeId: saved.id,
        books: current.books.map((item) => (item.id === saved.id ? saved : item)),
      }));
    }
    if (anyDirty(dirtyNow)) scheduleCommit();
  }

  function flush() {
    const run = saveTail.current.then(() => persist());
    saveTail.current = run.catch(() => {});
    return run.catch((error: unknown) => setFault(failureText(error)));
  }

  function showBook(opened: OpenBook) {
    const settled = settledBook(opened);
    window.clearTimeout(commitTimer.current);
    rememberBook(settled);
    const chapter = settled.chapters.find((item) => item.id === settled.activeChapterId);
    setBook(settled.book);
    setTitle(settled.book.title);
    setChapters(settled.chapters);
    setChapterId(settled.activeChapterId);
    setChapterTitle(chapter?.title ?? "");
    setManuscript(settled.manuscript);
    setOutline(settled.outline);
    setBeat(settled.beat);
    setCards(settled.characters);
    setCastOn(settled.characters.map((card) => card.id));
    setDirection("");
    setReferenceId("");
    setReferenceTitle("");
    setReferenceText("");
    setPin((value) => value + 1);
    setMark(null);
    locusRef.current = { zi: 0, selected: false };
    setScope({ selected: false, zi: 0 });
    setAssist(idleAssist);
  }

  useEffect(() => {
    let alive = true;
    bootApp()
      .then((booted) => {
        if (!alive) return;
        setLibrary(booted.library);
        setSettings(booted.settings);
        showBook(booted.opened);
        if (booted.reportError) setKernelFault(booted.reportError);
        else if (booted.report && !booted.report.ok) setKernelFault(booted.report.error || "内核未通过");
      })
      .catch((error) => {
        if (alive) setFault(failureText(error));
      });
    return () => {
      alive = false;
    };
    // 只在窗口打开时读一次书库。showBook 每次渲染都是新函数。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onHide = () => {
      keepPlace();
      void flush();
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearTimeout(commitTimer.current);
      window.removeEventListener("pagehide", onHide);
    };
    // 关窗口时用当时的存盘函数。放进依赖会在每次打字后重绑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (screen !== "desk") return;
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        setFocusPage((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [screen]);

  async function openBook(id: string) {
    const shell = window.shasha;
    if (!shell || id === book?.id || assist.status === "writing") return;
    try {
      keepPlace();
      await flush();
      showBook(await shell.libraryOpen(id));
      setLibrary(await shell.libraryList());
    } catch (error) {
      setFault(failureText(error));
    }
  }

  async function openChapter(nextId: string) {
    const shell = window.shasha;
    if (!shell || !book || nextId === draftRef.current.chapterId || assist.status === "writing") return;
    try {
      keepPlace();
      await flush();
      showBook(await shell.libraryOpen({ id: book.id, chapterId: nextId }));
    } catch (error) {
      setFault(failureText(error));
    }
  }

  async function createBook() {
    const shell = window.shasha;
    if (!shell || assist.status === "writing") return;
    try {
      keepPlace();
      await flush();
      const opened = await shell.libraryCreate({
        title: "未命名",
        manuscript: STARTER,
        outline: "",
        characters: "",
      });
      showBook(opened);
      setLibrary(await shell.libraryList());
    } catch (error) {
      setFault(failureText(error));
    }
  }

  async function createChapter() {
    const shell = window.shasha;
    if (!shell || !book || assist.status === "writing") return;
    try {
      keepPlace();
      await flush();
      showBook(await shell.chapterCreate(book.id));
    } catch (error) {
      setFault(failureText(error));
    }
  }

  async function deleteChapter() {
    const shell = window.shasha;
    const current = draftRef.current.chapterId;
    if (!shell || !book || !current || chapters.length <= 1 || assist.status === "writing") return;
    if (!window.confirm("删除这一章？正文和章纲都会去掉。")) return;
    try {
      keepPlace();
      await flush();
      showBook(await shell.chapterRemove(book.id, current));
    } catch (error) {
      setFault(failureText(error));
    }
  }

  async function pickReference(nextId: string) {
    setReferenceId(nextId);
    if (!nextId || !book) {
      setReferenceText("");
      setReferenceTitle("");
      return;
    }
    const shell = window.shasha;
    if (!shell) return;
    const requestBook = book.id;
    try {
      const chapter = await shell.chapterRead(requestBook, nextId);
      if (draftRef.current.id !== requestBook) return;
      setReferenceTitle(chapter.title);
      setReferenceText(chapter.manuscript.slice(0, 4000));
    } catch (error) {
      if (draftRef.current.id !== requestBook) return;
      setReferenceId("");
      setReferenceText("");
      setReferenceTitle("");
      setFault(failureText(error));
    }
  }

  function openSettings() {
    setNotice("");
    if (screen === "desk") {
      holdSheet();
      setMark(null);
      void flush();
    }
    setScreen("settings");
  }

  async function saveSettings(patch: SettingsPatch) {
    const shell = window.shasha;
    if (!shell) throw new Error("这个窗口没有接到桌面壳。");
    setSavingSettings(true);
    setNotice("");
    try {
      const next = await shell.settingsSave(patch);
      setSettings(next);
      setNotice("已保存。");
    } finally {
      setSavingSettings(false);
    }
  }

  async function run(kind: EditKind) {
    const shell = window.shasha;
    if (!shell || !book || assist.status === "writing") return;
    captureSheet();
    const current = draftRef.current.manuscript;
    const range = rangeRef.current;
    const selected = current.slice(range[0], range[1]);
    if (settings && !settings.ready) {
      setAssist({
        ...idleAssist,
        kind,
        message: "还没有接上模型。打开设置，接上 DeepSeek、小米、千问，或本机的 Ollama。",
        missingKey: true,
      });
      return;
    }
    if (kind === "polish" && selected.trim() === "") {
      setAssist({ ...idleAssist, kind, message: "先在正文里选中要润色的段落。" });
      return;
    }
    setAssist({ ...idleAssist, status: "writing", kind, message: "正在写…" });
    try {
      await flush();
      const slice = excerpt(current, range[0], range[1]);
      const result = await shell.write({
        bookId: book.id,
        kind,
        outline: draftRef.current.outline,
        beat: draftRef.current.beat,
        characters: castBrief(draftRef.current.characters, castOn),
        direction,
        reference: referenceId ? referenceText : "",
        referenceTitle: referenceId ? referenceTitle : "",
        polishStyle,
        ...slice,
      });
      if (!result.ok) {
        setAssist({
          ...idleAssist,
          kind,
          message: displayRedact(result.message || "模型没有写完。"),
          missingKey: result.code === "missing-key",
        });
        return;
      }
      setAssist({
        status: "ready",
        kind,
        text: result.text,
        message: "",
        missingKey: false,
        from: range[0],
        to: range[1],
        snapshot: selected,
      });
    } catch (error) {
      setAssist({ ...idleAssist, kind, message: failureText(error) });
    }
  }

  function insertResult() {
    if (assist.status !== "ready") return;
    captureSheet();
    const current = draftRef.current.manuscript;
    if (current.slice(assist.from, assist.to) !== assist.snapshot) {
      setAssist({ ...assist, message: "正文已经变了，重新生成一次。" });
      return;
    }
    const edited = applyEdit(current, assist.from, assist.to, assist.kind, assist.text);
    draftRef.current.manuscript = edited.text;
    dirtyRef.current.manuscript = true;
    rangeRef.current = edited.range;
    setManuscript(edited.text);
    setZi(countZi(edited.text));
    setPin((value) => value + 1);
    markId.current += 1;
    setMark({ id: markId.current, from: edited.range[0], to: edited.range[1] });
    setAssist(idleAssist);
    scheduleCommit();
  }

  function editTitle(value: string) {
    setTitle(value);
    draftRef.current.title = value;
    dirtyRef.current.title = true;
    scheduleCommit();
  }

  function editChapterTitle(value: string) {
    setChapterTitle(value);
    draftRef.current.chapterTitle = value;
    dirtyRef.current.chapterTitle = true;
    const current = draftRef.current.chapterId;
    setChapters((list) => list.map((chapter) => (chapter.id === current ? { ...chapter, title: value } : chapter)));
    scheduleCommit();
  }

  function editOutline(value: string) {
    setOutline(value);
    draftRef.current.outline = value;
    dirtyRef.current.outline = true;
    scheduleCommit();
  }

  function editBeat(value: string) {
    setBeat(value);
    draftRef.current.beat = value;
    dirtyRef.current.beat = true;
    scheduleCommit();
  }

  function editCards(next: CharacterCard[]) {
    setCards(next);
    draftRef.current.characters = next;
    dirtyRef.current.characters = true;
    setCastOn((prev) => {
      const known = new Set(prev);
      const kept = prev.filter((id) => next.some((card) => card.id === id));
      const added = next.filter((card) => !known.has(card.id)).map((card) => card.id);
      return [...kept, ...added];
    });
    scheduleCommit();
  }

  function patchCard(id: string, patch: Partial<CharacterCard>) {
    editCards(draftRef.current.characters.map((card) => (card.id === id ? { ...card, ...patch } : card)));
  }

  function addCard() {
    if (draftRef.current.characters.length >= 40) return;
    editCards([
      ...draftRef.current.characters,
      { id: freshId(), name: "", role: "", motive: "", voice: "" },
    ]);
  }

  function removeCard(id: string) {
    const card = draftRef.current.characters.find((item) => item.id === id);
    const filled = card && (card.name || card.role || card.motive || card.voice);
    if (filled && !window.confirm("删掉这个人物？")) return;
    editCards(draftRef.current.characters.filter((item) => item.id !== id));
  }

  function noteManuscript(value: string) {
    draftRef.current.manuscript = value;
    dirtyRef.current.manuscript = true;
    scheduleCommit();
  }

  function noteSource() {
    dirtyRef.current.manuscript = true;
    scheduleCommit();
  }

  function noteRange(range: [number, number]) {
    rangeRef.current = range;
    const view = sheetRef.current?.view;
    if (!view) return;
    const selected = range[0] !== range[1];
    const selectedZi = selected ? countZi(view.state.doc.sliceString(range[0], range[1])) : 0;
    const prev = locusRef.current;
    if (prev.zi === selectedZi && prev.selected === selected) return;
    locusRef.current = { zi: selectedZi, selected };
    setScope({ selected, zi: selectedZi });
  }

  sheetActions.busy = assist.status === "writing";
  sheetActions.polish = () => {
    void run("polish");
  };
  sheetActions.continue = () => {
    void run("continue");
  };

  useEffect(() => {
    try {
      localStorage.setItem(RAIL_KEY, JSON.stringify(rails));
    } catch {
      // 隐私模式写不进本地存储，这次排版仍然先用着。
    }
  }, [rails]);

  function toggleRail(side: "shelf" | "assist") {
    setRails((current) =>
      side === "shelf" ? { ...current, shelfOpen: !current.shelfOpen } : { ...current, assistOpen: !current.assistOpen },
    );
  }

  const banner = fault || kernelFault;
  const writing = assist.status === "writing";
  const otherChapters = chapters.filter((chapter) => chapter.id !== chapterId);

  return (
    <div className="desk" data-focus={focusPage ? "page" : "desk"}>
      <header className="bar">
        <input
          className="title-input"
          aria-label="书名"
          value={title}
          disabled={!book}
          maxLength={80}
          onChange={(event) => editTitle(event.target.value)}
        />
        {screen === "desk" ? (
          <div className="modes" role="group" aria-label="编辑方式" data-mode={mode}>
            <span className="modes-thumb" aria-hidden="true" />
            <button
              type="button"
              aria-pressed={mode === "text"}
              onClick={() => {
                holdSheet();
                setMark(null);
                setMode("text");
              }}
            >
              文字
            </button>
            <button
              type="button"
              aria-pressed={mode === "live"}
              onClick={() => {
                holdSheet();
                setMark(null);
                setMode("live");
              }}
            >
              Markdown
            </button>
          </div>
        ) : null}
        <p className="count">
          {zi.toLocaleString("zh-CN")}
          <span> 字</span>
        </p>
        {screen === "desk" ? (
          <button
            type="button"
            className="link"
            aria-pressed={focusPage}
            title="只留稿纸。⌘\\ 或 Ctrl+\\"
            onClick={() => setFocusPage((value) => !value)}
          >
            {focusPage ? "边栏" : "沉浸"}
          </button>
        ) : null}
        <button
          type="button"
          className="quiet"
          onClick={() => {
            if (screen === "settings") {
              setScreen("desk");
              return;
            }
            openSettings();
          }}
        >
          {screen === "settings" ? "稿纸" : "设置"}
        </button>
      </header>
      {banner ? <p className="fault">{banner}</p> : null}
      {screen === "settings" && settings ? (
        <SettingsScreen
          value={settings}
          busy={savingSettings}
          notice={notice}
          onSave={saveSettings}
          onBack={() => setScreen("desk")}
        />
      ) : (
        <div
          className="workspace"
          ref={workspaceRef}
          data-shelf={rails.shelfOpen ? "open" : "shut"}
          data-assist={rails.assistOpen ? "open" : "shut"}
          style={
            wideDesk && !focusPage
              ? {
                  ["--shelf-w" as string]: railColumn(rails.shelfOpen, rails.shelf),
                  ["--assist-w" as string]: railColumn(rails.assistOpen, rails.assist),
                }
              : undefined
          }
        >
          <Rail
            books={library.books}
            activeBookId={book?.id ?? ""}
            title={title}
            chapters={chapters}
            activeChapterId={chapterId}
            chapterTitle={chapterTitle}
            beat={beat}
            outline={outline}
            characters={cards}
            castOn={castOn}
            busy={writing}
            onOpenBook={(id) => void openBook(id)}
            onCreateBook={() => void createBook()}
            onOpenChapter={(id) => void openChapter(id)}
            onCreateChapter={() => void createChapter()}
            onDeleteChapter={() => void deleteChapter()}
            onChapterTitle={editChapterTitle}
            onBeat={editBeat}
            onOutline={editOutline}
            onCharacter={patchCard}
            onAddCharacter={addCard}
            onRemoveCharacter={removeCard}
            onToggleCast={(id) => setCastOn((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))}
            open={rails.shelfOpen}
            onToggle={() => toggleRail("shelf")}
            tab={shelfTab}
            onTab={setShelfTab}
          />
          <div className="stage">
            {book && mode === "live" ? (
              <LiveSheet
                key={`${book.id}:${chapterId}:live`}
                ref={sheetRef}
                value={manuscript}
                onChange={noteManuscript}
                onSelect={noteRange}
                initialRange={rangeRef.current}
                pin={pin}
                mark={mark}
                centered={focusPage}
              />
            ) : null}
            {book && mode === "text" ? (
              <SourceSheet
                key={`${book.id}:${chapterId}:text`}
                ref={sheetRef}
                value={manuscript}
                onChange={noteSource}
                onSelect={noteRange}
                initialRange={rangeRef.current}
                pin={pin}
                mark={mark}
                centered={focusPage}
              />
            ) : null}
          </div>
          <Assist
            model={modelLabel(settings)}
            ready={settings?.ready ?? false}
            busy={writing}
            kind={assist.kind}
            scope={scope.selected ? `选中 ${scope.zi.toLocaleString("zh-CN")} 字` : "续写接在光标后面"}
            text={assist.text}
            snapshot={assist.snapshot}
            message={assist.message}
            missingKey={assist.missingKey}
            direction={direction}
            chapters={otherChapters}
            referenceId={referenceId}
            polishStyle={polishStyle}
            onDirection={setDirection}
            onReference={(id) => void pickReference(id)}
            onPolishStyle={setPolishStyle}
            onContinue={() => void run("continue")}
            onPolish={() => void run("polish")}
            onInsert={insertResult}
            onOpenSettings={openSettings}
            open={rails.assistOpen}
            onToggle={() => toggleRail("assist")}
          />
          {wideDesk && !focusPage ? (
            <>
              <RailEdge
                side="shelf"
                layout={rails}
                workspaceRef={workspaceRef}
                onCommit={setRails}
                onToggle={() => toggleRail("shelf")}
              />
              <RailEdge
                side="assist"
                layout={rails}
                workspaceRef={workspaceRef}
                onCommit={setRails}
                onToggle={() => toggleRail("assist")}
              />
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

function readRails(): RailLayout {
  try {
    return parseRails(localStorage.getItem(RAIL_KEY));
  } catch {
    return parseRails(null);
  }
}

function useWideDesk(): boolean {
  const query = "(min-width: 901px)";
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
}
