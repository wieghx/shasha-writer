import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorSelection, EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  placeholder as placeholderExt,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { LiveMarkdown, type LiveMarkdownHandle } from "cm-live-markdown/react";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { isChapterLine } from "./text";

export const DRAFT_KEY = "shasha-writer.draft";
const LEGACY_DRAFT_KEY = "yuyu-writer.draft";
const PLACE_KEY = "shasha-writer.place";

export function readPlace(id: string): [number, number] | null {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const value = (parsed as Record<string, unknown>)[id];
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [from, to] = value;
    if (typeof from !== "number" || typeof to !== "number" || !Number.isFinite(from) || !Number.isFinite(to)) return null;
    return [from, to];
  } catch {
    return null;
  }
}

export function writePlace(id: string, range: [number, number]) {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    const places = parsed && typeof parsed === "object" ? (parsed as Record<string, [number, number]>) : {};
    places[id] = range;
    localStorage.setItem(PLACE_KEY, JSON.stringify(places));
  } catch {
    // 隐私模式写不进本地存储，下次就从头打开。
  }
}

export const STARTER = `第一章

从这里写。
`;

const TEXT_PLACEHOLDER = "写在这里。";
const MARKDOWN_PLACEHOLDER = "写在这里。⌘/Ctrl + B 加粗，I 斜体，F 查找。";

const editorExtras: Extension[] = [
  search({ top: true }),
  keymap.of(searchKeymap),
];

export type InkMark = { id: number; from: number; to: number };

const setInk = StateEffect.define<{ from: number; to: number } | null>();
const inkMark = Decoration.mark({ class: "ink-flash" });

const inkField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setInk)) continue;
      const range = effect.value;
      if (!range || range.from >= range.to) return Decoration.none;
      const from = Math.max(0, Math.min(range.from, tr.state.doc.length));
      const to = Math.max(from, Math.min(range.to, tr.state.doc.length));
      if (from === to) return Decoration.none;
      return Decoration.set([inkMark.range(from, to)]);
    }
    return deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function paragraphDecorations(doc: EditorState["doc"]): DecorationSet {
  const marks = [];
  for (let i = 1; i <= doc.lines; i += 1) {
    const line = doc.line(i);
    const trimmed = line.text.trim();
    if (!trimmed || isChapterLine(trimmed)) continue;
    marks.push(Decoration.line({ class: "para" }).range(line.from));
  }
  return marks.length === 0 ? Decoration.none : Decoration.set(marks);
}

const paragraphIndent = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = paragraphDecorations(view.state.doc);
    }

    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = paragraphDecorations(update.state.doc);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export type TalkPreview = { from: number; to: number; text: string; kind: "polish" | "continue" } | null;

const setTalkPreview = StateEffect.define<TalkPreview>();

class PreviewWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  eq(other: PreviewWidget) {
    return other.text === this.text;
  }

  toDOM() {
    const node = document.createElement("span");
    node.className = "talk-preview";
    node.textContent = this.text;
    return node;
  }

  ignoreEvent() {
    return true;
  }
}

const talkPreviewField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setTalkPreview)) continue;
      const preview = effect.value;
      if (!preview?.text) return Decoration.none;
      const length = tr.state.doc.length;
      const from = Math.max(0, Math.min(preview.from, length));
      const to = Math.max(from, Math.min(preview.to, length));
      const marks = [];
      if (preview.kind === "polish" && from < to) {
        marks.push(Decoration.mark({ class: "cm-talk-old" }).range(from, to));
      }
      marks.push(Decoration.widget({ widget: new PreviewWidget(preview.text), side: 1 }).range(to));
      return Decoration.set(marks, true);
    }
    return deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function applyPreview(view: EditorView, preview: TalkPreview) {
  if (!preview?.text) {
    view.dispatch({ effects: setTalkPreview.of(null) });
    return;
  }
  const to = Math.max(0, Math.min(preview.to, view.state.doc.length));
  view.dispatch({
    effects: setTalkPreview.of(preview),
    selection: EditorSelection.cursor(to),
    scrollIntoView: true,
  });
}

const sharedDesk: Extension[] = [inkField, talkPreviewField];

let typewriterFrame = 0;

/** 沉浸时把正在写的那一行留在稿纸上段，免得视线追着光标往下掉。 */
const typewriter = EditorView.updateListener.of((update) => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!update.view.hasFocus) return;
  const user = update.transactions.some(
    (tr) => tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("select"),
  );
  if (!user) return;
  if (!update.state.selection.main.empty && !update.docChanged) return;
  const view = update.view;
  cancelAnimationFrame(typewriterFrame);
  typewriterFrame = requestAnimationFrame(() => {
    if (!view.hasFocus) return;
    const coords = view.coordsAtPos(view.state.selection.main.head);
    if (!coords) return;
    const box = view.scrollDOM.getBoundingClientRect();
    const line = (coords.top + coords.bottom) / 2;
    const delta = line - (box.top + box.height * 0.4);
    if (Math.abs(delta) < 6) return;
    view.scrollDOM.scrollTop += delta;
  });
});

export function reveal(view: EditorView, pos: number) {
  const at = Math.max(0, Math.min(pos, view.state.doc.length));
  view.dispatch({
    selection: EditorSelection.cursor(at),
    effects: EditorView.scrollIntoView(at, { y: "center" }),
  });
  view.focus();
}

export function selectSpan(view: EditorView, from: number, to: number) {
  const length = view.state.doc.length;
  const start = Math.max(0, Math.min(from, length));
  const end = Math.max(start, Math.min(to, length));
  view.dispatch({
    selection: EditorSelection.single(start, end),
    scrollIntoView: true,
  });
  view.focus();
}

/** One history step. The caller then publishes the same document string. */
export function replaceSpan(view: EditorView, from: number, to: number, insert: string) {
  const length = view.state.doc.length;
  const start = Math.max(0, Math.min(from, length));
  const end = Math.max(start, Math.min(to, length));
  view.dispatch({
    changes: { from: start, to: end, insert },
    selection: EditorSelection.single(start, start + insert.length),
    scrollIntoView: true,
  });
}

export function loadDraft(): string {
  try {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (saved !== null) return saved;
    const legacy = localStorage.getItem(LEGACY_DRAFT_KEY);
    if (legacy !== null) {
      localStorage.setItem(DRAFT_KEY, legacy);
      localStorage.removeItem(LEGACY_DRAFT_KEY);
      return legacy;
    }
  } catch {
    // 隐私模式写不进本地存储，就用开场稿。
  }
  return STARTER;
}

export function countZi(text: string): number {
  return text.replace(/\s/g, "").length;
}

function clamp(text: string, range: readonly [number, number]): [number, number] {
  const len = text.length;
  const from = Math.max(0, Math.min(range[0], len));
  const to = Math.max(from, Math.min(range[1], len));
  return [from, to];
}

function openLink(url: string) {
  void window.shasha?.openExternal(url);
}

export type SheetHandle = { readonly view: EditorView | null };

export const LiveSheet = forwardRef<
  SheetHandle,
  {
    value: string;
    onChange: (value: string) => void;
    onSelect: (range: [number, number]) => void;
    initialRange: readonly [number, number];
    pin: number;
    mark: InkMark | null;
    centered: boolean;
    preview: TalkPreview;
  }
>(function LiveSheet({ value, onChange, onSelect, initialRange, pin, mark, centered, preview }, ref) {
  const field = useRef<LiveMarkdownHandle>(null);
  const seenMark = useRef(0);
  const center = useRef(new Compartment());
  const extensions = useRef<Extension[]>([...editorExtras, ...sharedDesk, center.current.of([])]);

  useImperativeHandle(ref, () => ({
    get view() {
      return field.current?.view ?? null;
    },
  }));

  useEffect(() => {
    field.current?.focus();
  }, []);

  useEffect(() => {
    const view = field.current?.view;
    if (!view) return;
    view.dispatch({ effects: center.current.reconfigure(centered ? typewriter : []) });
  }, [centered]);

  useEffect(() => {
    const view = field.current?.view;
    if (!view) return;
    applyPreview(view, preview);
  }, [preview]);

  useEffect(() => {
    // pin 只在插入结果或换书时增加。打字时不能跟着光标重选。
    const [from, to] = clamp(value, initialRange);
    field.current?.select(from, to);
    // value 和 initialRange 在打字时会变，放进依赖会把光标拽回去。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  useEffect(() => {
    if (!mark || mark.id === seenMark.current) return;
    seenMark.current = mark.id;
    const view = field.current?.view;
    if (!view) return;
    const from = Math.max(0, Math.min(mark.from, view.state.doc.length));
    const to = Math.max(from, Math.min(mark.to, view.state.doc.length));
    view.dispatch({ effects: setInk.of(from === to ? null : { from, to }) });
    const timer = window.setTimeout(() => {
      field.current?.view?.dispatch({ effects: setInk.of(null) });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [mark]);

  return (
    <LiveMarkdown
      ref={field}
      className="sheet"
      value={value}
      onChange={onChange}
      onSelect={onSelect}
      placeholder={MARKDOWN_PLACEHOLDER}
      autoFocus
      lang="zh-CN"
      options={{
        phrases: {
          imageLoading: "图片还在载入",
          imageNotFound: "没有这张图片",
          tableHint: "点这里改表格",
        },
        openLink,
      }}
      extensions={extensions.current}
    />
  );
});

export const SourceSheet = forwardRef<
  SheetHandle,
  {
    value: string;
    onChange: () => void;
    onSelect: (range: [number, number]) => void;
    initialRange: readonly [number, number];
    pin: number;
    mark: InkMark | null;
    centered: boolean;
    preview: TalkPreview;
  }
>(function SourceSheet({ value, onChange, onSelect, initialRange, pin, mark, centered, preview }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const center = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onSelectRef = useRef(onSelect);
  const seenMark = useRef(0);
  onChangeRef.current = onChange;
  onSelectRef.current = onSelect;
  useImperativeHandle(ref, () => ({
    get view() {
      return viewRef.current;
    },
  }));

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const [from, to] = clamp(value, initialRange);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        selection: EditorSelection.single(from, to),
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          search({ top: true }),
          EditorView.lineWrapping,
          ...sharedDesk,
          center.current.of([]),
          paragraphIndent,
          EditorView.contentAttributes.of({ spellcheck: "true", lang: "zh-CN" }),
          placeholderExt(TEXT_PLACEHOLDER),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current();
            if (update.selectionSet || update.docChanged) {
              const range = update.state.selection.main;
              onSelectRef.current([range.from, range.to]);
            }
          }),
          EditorView.theme({
            "&": { height: "100%", backgroundColor: "transparent", color: "var(--lmd-text)" },
            "&.cm-focused": { outline: "none" },
            ".cm-scroller": {
              fontFamily: "var(--lmd-font)",
              fontSize: "var(--lmd-font-size)",
              lineHeight: "var(--lmd-line-height)",
            },
            ".cm-content": { padding: "var(--lmd-padding)", caretColor: "var(--accent)" },
            ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--accent)" },
            ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
              backgroundColor: "var(--lmd-selection)",
            },
          }),
        ],
      }),
    });
    view.focus();
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 编辑器只创建一次。正文变化由下面的 effect 写进文档，不能在这里拆掉重来。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: center.current.reconfigure(centered ? typewriter : []) });
  }, [centered]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    applyPreview(view, preview);
  }, [preview]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const fresh = mark && mark.id !== seenMark.current ? mark : null;
    if (fresh) seenMark.current = fresh.id;
    const current = view.state.doc.toString();
    const from = fresh ? Math.max(0, Math.min(fresh.from, value.length)) : 0;
    const to = fresh ? Math.max(from, Math.min(fresh.to, value.length)) : 0;
    const effects = fresh ? setInk.of(from === to ? null : { from, to }) : undefined;
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value }, effects });
    } else if (effects) {
      view.dispatch({ effects });
    }
    if (!fresh) return;
    const timer = window.setTimeout(() => {
      viewRef.current?.dispatch({ effects: setInk.of(null) });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [value, mark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const [from, to] = clamp(value, initialRange);
    view.dispatch({ selection: EditorSelection.single(from, to), scrollIntoView: true });
    // 同实时稿纸：只在 pin 变化时恢复光标。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  return <div ref={host} className="lmd sheet source-sheet" />;
});
