import type { EditKind } from "./text";
import type { ChapterSummary, PolishStyle } from "./types";

const STYLES: { id: PolishStyle; label: string }[] = [
  { id: "plain", label: "更顺" },
  { id: "tight", label: "更紧" },
  { id: "human", label: "少一点模型腔" },
];

export function Assist({
  model,
  ready,
  busy,
  kind,
  scope,
  text,
  snapshot,
  message,
  missingKey,
  direction,
  chapters,
  referenceId,
  polishStyle,
  onDirection,
  onReference,
  onPolishStyle,
  onContinue,
  onPolish,
  onInsert,
  onOpenSettings,
  open,
  onToggle,
}: {
  model: string;
  ready: boolean;
  busy: boolean;
  kind: EditKind;
  scope: string;
  text: string;
  snapshot: string;
  message: string;
  missingKey: boolean;
  direction: string;
  chapters: ChapterSummary[];
  referenceId: string;
  polishStyle: PolishStyle;
  onDirection: (value: string) => void;
  onReference: (id: string) => void;
  onPolishStyle: (style: PolishStyle) => void;
  onContinue: () => void;
  onPolish: () => void;
  onInsert: () => void;
  onOpenSettings: () => void;
  open: boolean;
  onToggle: () => void;
}) {
  if (!open) {
    return (
      <aside className="rail assist" data-open="no">
        <button type="button" className="rail-reveal" onClick={onToggle}>
          写作
        </button>
      </aside>
    );
  }
  return (
    <aside className="rail assist" data-open="yes">
      <div className="rail-head">
        <div className="rail-label">
          <h2>写作</h2>
          <button type="button" className="link" onClick={onToggle}>
            收起
          </button>
        </div>
        <p className="model-name">{model}</p>
      </div>
      <label className="field">
        <span>续写思路</span>
        <textarea
          value={direction}
          maxLength={1000}
          aria-label="续写思路"
          placeholder="这一段想怎么写。"
          onChange={(event) => onDirection(event.target.value)}
        />
      </label>
      <label className="field">
        <span>参考章节</span>
        <select aria-label="参考章节" value={referenceId} onChange={(event) => onReference(event.target.value)}>
          <option value="">不参考</option>
          {chapters.map((chapter) => (
            <option key={chapter.id} value={chapter.id}>
              {chapter.title || "未命名"}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>润色</span>
        <div className="style-row" role="group" aria-label="润色">
          {STYLES.map((style) => (
            <button
              key={style.id}
              type="button"
              className="quiet"
              aria-pressed={polishStyle === style.id}
              onClick={() => onPolishStyle(style.id)}
            >
              {style.label}
            </button>
          ))}
        </div>
      </div>
      <div className="assist-actions">
        <button type="button" className="primary" disabled={busy} onClick={onContinue}>
          {busy && kind === "continue" ? "正在写…" : "续写"}
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={onPolish}>
          {busy && kind === "polish" ? "正在写…" : "润色"}
        </button>
      </div>
      <p className="scope">{scope}</p>
      {!ready && !message ? (
        <p className="note">
          还没有接上模型。
          <button type="button" className="link" onClick={onOpenSettings}>
            打开设置
          </button>
        </p>
      ) : null}
      {message ? (
        <p className="note">
          {message}
          {missingKey ? (
            <button type="button" className="link" onClick={onOpenSettings}>
              打开设置
            </button>
          ) : null}
        </p>
      ) : null}
      {text ? (
        <div className="result-wrap">
          <div className="compare">
            {kind === "polish" ? (
              <div>
                <span>原文</span>
                <pre className="result">{snapshot}</pre>
              </div>
            ) : null}
            <div>
              <span>新文</span>
              <pre className="result">{text}</pre>
            </div>
          </div>
          <button type="button" className="primary" onClick={onInsert}>
            {kind === "polish" ? "换上这段" : "插入正文"}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
