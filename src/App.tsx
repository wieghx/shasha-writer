import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import "./App.css";
import {
  DRAFT_KEY,
  LiveSheet,
  STARTER,
  SourceSheet,
  countZi,
  loadDraft,
  readPlace,
  replaceSpan,
  selectSpan,
  writePlace,
  type InkMark,
  type SheetHandle,
  type TalkPreview,
} from "./editor";
import {
  anyDirty,
  dirtAfterSave,
  emptyDirty,
  freshId,
  placeKey,
  savePatch,
  settledBook,
  type DeskDraft,
  type Dirty,
} from "./desk";
import { Rail, type ShelfTab } from "./Rail";
import { RailEdge } from "./RailEdge";
import { RAIL_KEY, parseRails, railColumn, type RailLayout } from "./rails";
import { SettingsScreen, type SettingsPage } from "./Settings";
import { Talk, type TalkTurn } from "./Talk";
import type { TalkImage } from "./image";
import { resolveMention } from "./mentions";
import { locatePassage, roleSeesImages, type TalkAnchor } from "./anchors";
import { applyEdit, castBrief, displayRedact, excerpt } from "./text";
import type {
  BookSummary,
  ChapterSummary,
  CharacterCard,
  KernelReport,
  Library,
  OpenBook,
  PublicSettings,
  SettingsPatch,
  WriteRequest,
} from "./types";

type Mode = "text" | "live";
type Screen = "desk" | "settings";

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
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("look");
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
  const [turns, setTurns] = useState<TalkTurn[]>([]);
  const [talkDraft, setTalkDraft] = useState("");
  const [talkImage, setTalkImage] = useState<TalkImage | null>(null);
  const [talkRoleId, setTalkRoleId] = useState("");
  const [follow, setFollow] = useState<{ ask: string; answer: string } | null>(null);
  const [preview, setPreview] = useState<TalkPreview>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [talking, setTalking] = useState(false);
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
  const talkingRef = useRef(false);
  const turnsRef = useRef(turns);
  const liveTurn = useRef("");
  const writeToken = useRef(0);
  const pendingReveal = useRef<TalkAnchor | null>(null);
  const pendingPreview = useRef<string | null>(null);
  const placeAnswerRef = useRef<(id: string) => void>(() => {});
  const deskActions = useRef({
    accept: () => {},
    cancel: () => {},
    previewing: false,
  });
  turnsRef.current = turns;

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
    const previousId = draftRef.current.id;
    const previousChapter = draftRef.current.chapterId;
    const sameBook = previousId !== "" && previousId === settled.book.id;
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
    setPin((value) => value + 1);
    setMark(null);
    locusRef.current = { zi: 0, selected: false };
    setScope({ selected: false, zi: 0 });
    if (pendingReveal.current && pendingReveal.current.chapterId !== settled.activeChapterId) {
      pendingReveal.current = null;
    }
    const waiting = pendingPreview.current
      ? turnsRef.current.find((item) => item.id === pendingPreview.current)
      : undefined;
    if (waiting && (waiting.anchor?.chapterId !== settled.activeChapterId || waiting.anchor.bookId !== settled.book.id)) {
      pendingPreview.current = null;
    }
    if (!sameBook || previousChapter !== settled.activeChapterId) {
      setPreview(null);
      setPreviewId(null);
    }
    if (!sameBook) {
      pendingReveal.current = null;
      pendingPreview.current = null;
      setTurns((list) => {
        for (const turn of list) {
          if (turn.image?.preview) URL.revokeObjectURL(turn.image.preview);
        }
        return [];
      });
      setTalkDraft("");
      setTalkImage((current) => {
        if (current?.preview) URL.revokeObjectURL(current.preview);
        return null;
      });
      setFollow(null);
    }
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
    return window.shasha?.onWriteDelta?.((text) => {
      const id = liveTurn.current;
      if (!id || !text) return;
      setTurns((list) => list.map((item) => (item.id === id && item.pending ? { ...item, text } : item)));
    });
  }, []);

  useEffect(() => {
    const view = sheetRef.current?.view;
    if (!view) return;
    const anchor = pendingReveal.current;
    if (anchor && anchor.chapterId === draftRef.current.chapterId && anchor.bookId === draftRef.current.id) {
      pendingReveal.current = null;
      const passage = locatePassage(view.state.doc.toString(), anchor);
      selectSpan(view, passage?.from ?? anchor.from, passage?.to ?? anchor.to);
    }
    const id = pendingPreview.current;
    if (!id) return;
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn?.anchor || turn.anchor.chapterId !== draftRef.current.chapterId) return;
    pendingPreview.current = null;
    placeAnswerRef.current(id);
  }, [pin, chapterId, mode]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (screen !== "desk") return;
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        setFocusPage((value) => !value);
        return;
      }
      const actions = deskActions.current;
      if (!actions.previewing) return;
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        actions.cancel();
        return;
      }
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        actions.accept();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [screen]);

  async function openBook(id: string) {
    const shell = window.shasha;
    if (!shell || id === book?.id || talking) return;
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
    if (!shell || !book || nextId === draftRef.current.chapterId || talking) return;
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
    if (!shell || talking) return;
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
    if (!shell || !book || talking) return;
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
    if (!shell || !book || !current || chapters.length <= 1 || talking) return;
    if (!window.confirm("删除这一章？正文和章纲都会去掉。")) return;
    try {
      keepPlace();
      await flush();
      showBook(await shell.chapterRemove(book.id, current));
    } catch (error) {
      setFault(failureText(error));
    }
  }

  function openSettings(page: SettingsPage = "look") {
    setNotice("");
    setSettingsPage(page);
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

  function versionText(turn: TalkTurn): string {
    if (turn.versions && turn.versions.length > 0) {
      const index = Math.max(0, Math.min(turn.version ?? turn.versions.length - 1, turn.versions.length - 1));
      return turn.versions[index] ?? turn.text;
    }
    return turn.text;
  }

  function sheetDocument(): string {
    return sheetRef.current?.view?.state.doc.toString() ?? draftRef.current.manuscript;
  }

  async function finishWrite(modelId: string, request: WriteRequest, earlier: string[]) {
    const shell = window.shasha;
    if (!shell) return;
    const token = writeToken.current + 1;
    writeToken.current = token;
    liveTurn.current = modelId;
    talkingRef.current = true;
    setTalking(true);
    try {
      await flush();
      const result = await shell.write(request);
      if (writeToken.current !== token) return;
      setTurns((list) =>
        list.map((item) => {
          if (item.id !== modelId) return item;
          if (!result.ok) {
            if (result.code === "cancelled") {
              if (earlier.length > 0) {
                const version = earlier.length - 1;
                return {
                  ...item,
                  pending: false,
                  text: earlier[version] ?? "",
                  versions: earlier,
                  version,
                  note: "已停下。",
                  stopped: false,
                  error: false,
                };
              }
              return { ...item, pending: false, text: "", note: "已停下。", stopped: false, error: false };
            }
            const message = displayRedact(result.message || "模型没有写完。");
            if (earlier.length > 0) {
              const version = earlier.length - 1;
              return {
                ...item,
                pending: false,
                text: earlier[version] ?? "",
                versions: earlier,
                version,
                note: message,
                stopped: false,
                error: false,
              };
            }
            return {
              ...item,
              pending: false,
              text: message,
              error: true,
              stopped: false,
              note: "",
              settingsPage: result.code === "missing-key" && request.route ? request.route : "roles",
            };
          }
          const versions = [...earlier, result.text];
          return {
            ...item,
            pending: false,
            text: result.text,
            stopped: Boolean(result.stopped),
            error: false,
            note: "",
            lost: false,
            versions,
            version: versions.length - 1,
            request,
          };
        }),
      );
    } catch (error) {
      if (writeToken.current !== token) return;
      setTurns((list) =>
        list.map((item) =>
          item.id === modelId
            ? { ...item, pending: false, text: failureText(error), error: true, stopped: false }
            : item,
        ),
      );
    } finally {
      if (writeToken.current === token) {
        liveTurn.current = "";
        talkingRef.current = false;
        setTalking(false);
      }
    }
  }

  async function sendTalk() {
    const shell = window.shasha;
    const ask = talkDraft.trim();
    if (!shell || !book || !ask || talkingRef.current) return;
    const roles = settings?.roles ?? [];
    const hit = resolveMention(ask, roles, talkRoleId);
    if (hit.ok && talkImage && settings && !roleSeesImages(hit.role, settings)) return;
    captureSheet();
    const current = sheetDocument();
    const range = rangeRef.current;
    const selected = current.slice(Math.max(0, range[0]), Math.max(range[0], range[1]));
    const compact = selected.trim().replace(/\s+/g, " ");
    const quote = compact ? (compact.length > 48 ? `${compact.slice(0, 48)}…` : compact) : undefined;
    const chapter = draftRef.current.chapterTitle;
    const userId = freshId();
    const heldImage = talkImage;
    const anchor: TalkAnchor = {
      bookId: book.id,
      chapterId: draftRef.current.chapterId,
      chapterTitle: chapter,
      from: range[0],
      to: range[1],
      snapshot: selected,
    };
    setTurns((list) => [
      ...list,
      {
        id: userId,
        from: "user",
        text: ask,
        quote: hit.ok ? quote : undefined,
        chapterTitle: chapter,
        image: hit.ok ? heldImage ?? undefined : undefined,
        anchor: hit.ok ? anchor : undefined,
      },
    ]);
    setTalkDraft("");
    if (!hit.ok) {
      setTurns((list) => [
        ...list,
        { id: freshId(), from: "model", text: hit.message, error: true, settingsPage: "roles", replyTo: userId },
      ]);
      return;
    }
    setTalkRoleId(hit.role.id);
    setTalkImage(null);
    const prior = follow;
    setFollow(null);
    const request: WriteRequest = {
      bookId: book.id,
      kind: "edit",
      route: hit.role.route,
      gatewayId: hit.role.gatewayId,
      model: hit.role.model,
      ask,
      role: hit.role.brief,
      outline: draftRef.current.outline,
      beat: draftRef.current.beat,
      characters: castBrief(draftRef.current.characters, castOn),
      ...excerpt(current, range[0], range[1]),
      ...(prior ? { priorAsk: prior.ask, priorAnswer: prior.answer } : {}),
      ...(heldImage ? { image: { mimeType: heldImage.mimeType, data: heldImage.data } } : {}),
    };
    const modelId = freshId();
    setTurns((list) => [
      ...list,
      { id: modelId, from: "model", text: "", pending: true, replyTo: userId, anchor, request },
    ]);
    await finishWrite(modelId, request, []);
  }

  function stopTalk() {
    void window.shasha?.writeCancel?.();
  }

  function placeAnswer(id: string) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn?.anchor) return;
    if (turn.anchor.bookId !== draftRef.current.id || turn.anchor.chapterId !== draftRef.current.chapterId) {
      pendingPreview.current = id;
      return;
    }
    const passage = locatePassage(sheetDocument(), turn.anchor);
    if (!passage) {
      setTurns((list) => list.map((item) => (item.id === id ? { ...item, lost: true, note: "" } : item)));
      setPreview(null);
      setPreviewId(null);
      return;
    }
    setTurns((list) => list.map((item) => (item.id === id ? { ...item, lost: false } : item)));
    setPreview({ from: passage.from, to: passage.to, text: versionText(turn), kind: passage.kind });
    setPreviewId(id);
  }

  function applyTurn(id: string) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn?.anchor || talkingRef.current || !versionText(turn).trim()) return;
    if (turn.anchor.bookId !== draftRef.current.id) return;
    if (turn.anchor.chapterId !== draftRef.current.chapterId) {
      pendingPreview.current = id;
      void openChapter(turn.anchor.chapterId);
      return;
    }
    placeAnswer(id);
  }

  function acceptPreview() {
    if (!deskActions.current.previewing) return;
    deskActions.current.previewing = false;
    if (!preview || !previewId) return;
    const turn = turnsRef.current.find((item) => item.id === previewId);
    const view = sheetRef.current?.view;
    if (!turn || !view) return;
    const raw = versionText(turn);
    if (!raw.trim()) return;
    const current = view.state.doc.toString();
    let from: number;
    let to: number;
    let kind: "polish" | "continue";
    if (turn.anchor && !turn.lost) {
      const passage = locatePassage(current, turn.anchor);
      if (!passage) {
        setTurns((list) => list.map((item) => (item.id === previewId ? { ...item, lost: true } : item)));
        setPreview(null);
        setPreviewId(null);
        return;
      }
      from = passage.from;
      to = passage.to;
      kind = passage.kind;
    } else {
      const at = Math.max(0, Math.min(preview.to, current.length));
      from = at;
      to = at;
      kind = "continue";
    }
    const edited = applyEdit(current, from, to, kind, raw);
    const inserted = edited.text.slice(edited.range[0], edited.range[1]);
    // 先改编辑器里的这一段，再把同一份正文交给 React。撤销只记这一步。
    replaceSpan(view, kind === "polish" ? from : to, to, inserted);
    const next = view.state.doc.toString();
    draftRef.current.manuscript = next;
    dirtyRef.current.manuscript = true;
    rangeRef.current = [edited.range[0], Math.min(edited.range[1], next.length)];
    setManuscript(next);
    setZi(countZi(next));
    markId.current += 1;
    setMark({ id: markId.current, from: edited.range[0], to: Math.min(edited.range[1], next.length) });
    setPreview(null);
    setPreviewId(null);
    const accepted = previewId;
    setTurns((list) => list.map((item) => (item.id === accepted ? { ...item, note: "已换上。", lost: false } : item)));
    scheduleCommit();
  }

  function cancelPreview() {
    if (!deskActions.current.previewing) return;
    deskActions.current.previewing = false;
    setPreview(null);
    setPreviewId(null);
  }

  async function quoteTurn(id: string) {
    const list = turnsRef.current;
    const turn = list.find((item) => item.id === id);
    const anchor = turn?.anchor ?? list.find((item) => item.replyTo === id)?.anchor;
    if (!anchor || anchor.bookId !== draftRef.current.id) return;
    if (anchor.chapterId !== draftRef.current.chapterId) {
      if (talkingRef.current) return;
      pendingReveal.current = anchor;
      await openChapter(anchor.chapterId);
      return;
    }
    const view = sheetRef.current?.view;
    if (!view) return;
    const passage = locatePassage(view.state.doc.toString(), anchor);
    selectSpan(view, passage?.from ?? anchor.from, passage?.to ?? anchor.to);
  }

  async function copyTurn(id: string) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn) return;
    const text = versionText(turn);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setTurns((list) => list.map((item) => (item.id === id ? { ...item, note: "已复制。" } : item)));
    } catch {
      setTurns((list) => list.map((item) => (item.id === id ? { ...item, note: "复制没有成功。" } : item)));
    }
  }

  async function retryTurn(id: string) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn?.request || talkingRef.current) return;
    if (previewId === id) {
      setPreview(null);
      setPreviewId(null);
    }
    const earlier = [...(turn.versions ?? (turn.text ? [turn.text] : []))];
    const request: WriteRequest = {
      ...turn.request,
      outline: draftRef.current.outline,
      beat: draftRef.current.beat,
      characters: castBrief(draftRef.current.characters, castOn),
    };
    setTurns((list) =>
      list.map((item) =>
        item.id === id
          ? { ...item, pending: true, text: "", stopped: false, lost: false, note: "", error: false, request }
          : item,
      ),
    );
    await finishWrite(id, request, earlier);
  }

  function editResend(id: string) {
    if (talkingRef.current) return;
    const list = turnsRef.current;
    const user = list.find((item) => item.id === id && item.from === "user");
    if (!user) return;
    const reply = list.find((item) => item.replyTo === id);
    setTalkDraft(user.text);
    setTalkImage((current) => {
      if (current && current.preview !== user.image?.preview) URL.revokeObjectURL(current.preview);
      return user.image ?? null;
    });
    if (reply && previewId === reply.id) {
      setPreview(null);
      setPreviewId(null);
    }
    setFollow((current) => {
      if (!current || !reply) return current;
      if (current.ask === user.text && current.answer === versionText(reply)) return null;
      return current;
    });
    setTurns((items) => items.filter((item) => item.id !== id && item.replyTo !== id));
  }

  function followTurn(turnId: string | null) {
    if (!turnId) {
      setFollow(null);
      return;
    }
    const model = turnsRef.current.find((item) => item.id === turnId);
    if (!model) return;
    const user = turnsRef.current.find((item) => item.id === model.replyTo);
    const answer = versionText(model);
    if (!answer.trim()) return;
    setFollow({ ask: user?.text ?? "", answer });
  }

  function showVersion(id: string, index: number) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn?.versions) return;
    const version = Math.max(0, Math.min(index, turn.versions.length - 1));
    const text = turn.versions[version] ?? turn.text;
    setTurns((list) => list.map((item) => (item.id === id ? { ...item, version, text } : item)));
    if (previewId === id) setPreview((current) => (current ? { ...current, text } : current));
  }

  function insertHere(id: string) {
    const turn = turnsRef.current.find((item) => item.id === id);
    if (!turn) return;
    const text = versionText(turn);
    if (!text.trim()) return;
    const view = sheetRef.current?.view;
    const at = view?.state.selection.main.head ?? rangeRef.current[1];
    setPreview({ from: at, to: at, text, kind: "continue" });
    setPreviewId(id);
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
  const writing = talking;
  const seeing = settings ? resolveMention(talkDraft, settings.roles, talkRoleId) : null;
  const canSee = !settings || !seeing?.ok || roleSeesImages(seeing.role, settings);
  placeAnswerRef.current = placeAnswer;
  deskActions.current = { accept: acceptPreview, cancel: cancelPreview, previewing: preview !== null };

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
          page={settingsPage}
          onPage={(next) => {
            setNotice("");
            setSettingsPage(next);
          }}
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
                preview={preview}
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
                preview={preview}
              />
            ) : null}
          </div>
          <Talk
            roles={settings?.roles ?? []}
            busy={writing}
            turns={turns}
            draft={talkDraft}
            image={talkImage}
            roleId={talkRoleId}
            canSee={canSee}
            follow={follow}
            previewId={previewId}
            selectedZi={scope.selected ? scope.zi : 0}
            chapterTitle={chapterTitle}
            onDraft={setTalkDraft}
            onImage={setTalkImage}
            onRole={setTalkRoleId}
            onFollow={followTurn}
            onSend={() => void sendTalk()}
            onStop={stopTalk}
            onApply={applyTurn}
            onAccept={acceptPreview}
            onCancelPreview={cancelPreview}
            onCopy={(id) => void copyTurn(id)}
            onRetry={(id) => void retryTurn(id)}
            onEdit={editResend}
            onQuote={(id) => void quoteTurn(id)}
            onInsertHere={insertHere}
            onVersion={showVersion}
            onOpenSettings={(next) => openSettings(next)}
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
