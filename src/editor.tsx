import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { search, searchKeymap } from "@codemirror/search";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderExt } from "@codemirror/view";
import { LiveMarkdown, type LiveMarkdownHandle } from "cm-live-markdown/react";
import { useEffect, useRef } from "react";

export const DRAFT_KEY = "shasha-writer.draft";
const LEGACY_DRAFT_KEY = "yuyu-writer.draft";

export const STARTER = `# 第一章

从这里写。光标离开这一行，井号会收起来。

这一句里有**加重**，也有*轻轻带过*的地方。

> 引用另起一行。

- 一条
- 再一条
`;

const PLACEHOLDER = "写在这里。⌘/Ctrl + B 加粗，I 斜体，F 查找。";

const editorExtras: Extension[] = [
  search({ top: true }),
  keymap.of(searchKeymap),
];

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

export function LiveSheet({
  value,
  onChange,
  onSelect,
  initialRange,
}: {
  value: string;
  onChange: (value: string) => void;
  onSelect: (range: [number, number]) => void;
  initialRange: readonly [number, number];
}) {
  const ref = useRef<LiveMarkdownHandle>(null);

  useEffect(() => {
    const [from, to] = clamp(value, initialRange);
    ref.current?.select(from, to);
    ref.current?.focus();
  }, []);

  return (
    <LiveMarkdown
      ref={ref}
      className="sheet"
      value={value}
      onChange={onChange}
      onSelect={onSelect}
      placeholder={PLACEHOLDER}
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
      extensions={editorExtras}
    />
  );
}

export function SourceSheet({
  value,
  onChange,
  onSelect,
  initialRange,
}: {
  value: string;
  onChange: (value: string) => void;
  onSelect: (range: [number, number]) => void;
  initialRange: readonly [number, number];
}) {
  const host = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onSelectRef = useRef(onSelect);
  onChangeRef.current = onChange;
  onSelectRef.current = onSelect;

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
          markdown(),
          search({ top: true }),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ spellcheck: "true", lang: "zh-CN" }),
          placeholderExt(PLACEHOLDER),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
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
            ".cm-content": { padding: "var(--lmd-padding)", caretColor: "var(--lmd-text)" },
            ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--lmd-text)" },
            ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
              backgroundColor: "var(--lmd-selection)",
            },
          }),
        ],
      }),
    });
    view.focus();
    return () => view.destroy();
  }, []);

  return <div ref={host} className="lmd sheet source-sheet" />;
}
