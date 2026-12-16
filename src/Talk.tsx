import { useEffect, useRef, useState } from "react";
import { readPastedImage, type TalkImage } from "./image";
import { mentionQuery } from "./mentions";
import type { TalkAnchor } from "./anchors";
import type { SettingsPage } from "./Settings";
import type { ModelRole, WriteRequest } from "./types";

export type TalkTurn = {
  id: string;
  from: "user" | "model";
  text: string;
  quote?: string;
  chapterTitle?: string;
  image?: TalkImage;
  replyTo?: string;
  versions?: string[];
  version?: number;
  anchor?: TalkAnchor;
  request?: WriteRequest;
  note?: string;
  error?: boolean;
  pending?: boolean;
  stopped?: boolean;
  lost?: boolean;
  settingsPage?: SettingsPage;
};

export function Talk({
  roles,
  busy,
  turns,
  draft,
  image,
  roleId,
  canSee,
  follow,
  previewId,
  selectedZi,
  chapterTitle,
  onDraft,
  onImage,
  onRole,
  onFollow,
  onSend,
  onStop,
  onApply,
  onAccept,
  onCancelPreview,
  onCopy,
  onRetry,
  onEdit,
  onQuote,
  onInsertHere,
  onVersion,
  onOpenSettings,
  open,
  onToggle,
}: {
  roles: ModelRole[];
  busy: boolean;
  turns: TalkTurn[];
  draft: string;
  image: TalkImage | null;
  roleId: string;
  canSee: boolean;
  follow: { ask: string; answer: string } | null;
  previewId: string | null;
  selectedZi: number;
  chapterTitle: string;
  onDraft: (value: string) => void;
  onImage: (image: TalkImage | null) => void;
  onRole: (id: string) => void;
  onFollow: (turnId: string | null) => void;
  onSend: () => void;
  onStop: () => void;
  onApply: (id: string) => void;
  onAccept: () => void;
  onCancelPreview: () => void;
  onCopy: (id: string) => void;
  onRetry: (id: string) => void;
  onEdit: (id: string) => void;
  onQuote: (id: string) => void;
  onInsertHere: (id: string) => void;
  onVersion: (id: string, index: number) => void;
  onOpenSettings: (page: SettingsPage) => void;
  open: boolean;
  onToggle: () => void;
}) {
  const logRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  const query = mentionQuery(draft);
  const matches = query === null ? [] : roles.filter((role) => role.mention.startsWith(query)).slice(0, 6);
  const pinned = roles.find((role) => role.id === roleId) ?? (roles.length === 1 ? roles[0] : undefined);
  const blind = Boolean(image) && !canSee;
  const place = chapterTitle ? `${chapterTitle} · ${selectedZi > 0 ? `选中 ${selectedZi.toLocaleString("zh-CN")} 字` : "光标处"}` : selectedZi > 0 ? `选中 ${selectedZi.toLocaleString("zh-CN")} 字` : "没有选中文字";

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns, busy]);

  if (!open) {
    return (
      <aside className="rail assist" data-open="no">
        <button type="button" className="rail-reveal" onClick={onToggle}>
          对话
        </button>
      </aside>
    );
  }

  function insertMention(mention: string) {
    const next = draft.replace(/@([^\s@]*)$/, `@${mention} `);
    onDraft(next);
    boxRef.current?.focus();
  }

  async function takeImage(file: File) {
    try {
      const next = await readPastedImage(file);
      if (image?.preview) URL.revokeObjectURL(image.preview);
      onImage(next);
    } catch (error) {
      const message = error instanceof Error ? error.message : "这张图读不了。";
      boxRef.current?.setCustomValidity(message);
      boxRef.current?.reportValidity();
    }
  }

  return (
    <aside className="rail assist talk" data-open="yes">
      <div className="rail-head">
        <div className="rail-label">
          <h2>对话</h2>
          <button type="button" className="link" onClick={onToggle}>
            收起
          </button>
        </div>
        <p className="model-name">{place}</p>
      </div>
      <div className="talk-log" ref={logRef}>
        {turns.length === 0 ? (
          <p className="quiet-line">
            选中一段文字，输入 @
            <button type="button" className="link" onClick={() => onOpenSettings("roles")}>
              设置里的称呼
            </button>
            ，告诉它怎么改。可以贴一张参考图。
          </p>
        ) : null}
        {turns.map((turn) =>
          turn.from === "user" ? (
            <div key={turn.id} className="bubble user">
              {turn.image ? (
                <img className="talk-thumb-img" src={turn.image.preview} alt="" />
              ) : null}
              {turn.quote ? (
                <button type="button" className="quote" onClick={() => onQuote(turn.id)}>
                  {turn.chapterTitle ? `${turn.chapterTitle} · ` : ""}
                  {turn.quote}
                </button>
              ) : null}
              <p>{turn.text}</p>
              <button type="button" className="link" disabled={busy} onClick={() => onEdit(turn.id)}>
                改后重发
              </button>
            </div>
          ) : (
            <div key={turn.id} className="bubble model">
              {turn.pending || turn.text ? <p>{turn.pending && !turn.text ? "正在写…" : turn.text}</p> : null}
              {turn.stopped ? <p className="quiet-line">未写完。</p> : null}
              {turn.note ? <p className="quiet-line">{turn.note}</p> : null}
              {turn.lost ? <p className="quiet-line">这段已经不在了。</p> : null}
              {turn.error ? (
                <button type="button" className="link" onClick={() => onOpenSettings(turn.settingsPage ?? "roles")}>
                  打开设置
                </button>
              ) : null}
              {!turn.pending && !turn.error && turn.versions && turn.versions.length > 1 ? (
                <p className="talk-versions">
                  <button
                    type="button"
                    className="link"
                    onClick={() => onVersion(turn.id, Math.max(0, (turn.version ?? 0) - 1))}
                  >
                    上一稿
                  </button>
                  <span>
                    {(turn.version ?? 0) + 1}/{turn.versions.length}
                  </span>
                  <button
                    type="button"
                    className="link"
                    onClick={() => onVersion(turn.id, Math.min(turn.versions!.length - 1, (turn.version ?? 0) + 1))}
                  >
                    下一稿
                  </button>
                </p>
              ) : null}
              {!turn.pending && !turn.error && !turn.text && turn.request ? (
                <div className="talk-actions">
                  <button type="button" className="link" disabled={busy} onClick={() => onRetry(turn.id)}>
                    再写一次
                  </button>
                </div>
              ) : null}
              {!turn.pending && !turn.error && turn.text ? (
                <div className="talk-actions">
                  <button type="button" className="link" onClick={() => onCopy(turn.id)}>
                    复制
                  </button>
                  {turn.request ? (
                    <button type="button" className="link" disabled={busy} onClick={() => onRetry(turn.id)}>
                      再写一次
                    </button>
                  ) : null}
                  <button type="button" className="link" disabled={busy} onClick={() => onFollow(turn.id)}>
                    接着改
                  </button>
                  {turn.lost ? (
                    <button type="button" className="link" onClick={() => onInsertHere(turn.id)}>
                      插到光标处
                    </button>
                  ) : null}
                </div>
              ) : null}
              {!turn.pending && !turn.error && turn.text && turn.anchor && !turn.lost && previewId === turn.id ? (
                <div className="talk-actions">
                  <button type="button" className="primary" onClick={onAccept}>
                    采用
                  </button>
                  <button type="button" className="link" onClick={onCancelPreview}>
                    取消
                  </button>
                </div>
              ) : null}
              {!turn.pending && !turn.error && turn.text && turn.anchor && !turn.lost && previewId !== turn.id ? (
                <button type="button" className="primary" disabled={busy} onClick={() => onApply(turn.id)}>
                  {turn.anchor.snapshot ? "换上这段" : "插入正文"}
                </button>
              ) : null}
            </div>
          ),
        )}
      </div>
      <form
        className="talk-compose"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) {
            onStop();
            return;
          }
          if (draft.trim() && !blind) onSend();
        }}
      >
        {pinned ? (
          <div className="talk-chip">
            <button
              type="button"
              className="link"
              aria-expanded={roles.length > 1 ? picking : undefined}
              onClick={() => {
                if (roles.length > 1) setPicking((open) => !open);
              }}
            >
              @{pinned.mention}
            </button>
            {roles.length > 1 ? (
              <button type="button" className="link" aria-label="取消这个角色" onClick={() => onRole("")}>
                ×
              </button>
            ) : null}
          </div>
        ) : null}
        {picking && roles.length > 1 ? (
          <div className="mention-menu" role="listbox" aria-label="角色">
            {roles.map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => {
                  setPicking(false);
                  onRole(role.id);
                }}
              >
                @{role.mention}
              </button>
            ))}
          </div>
        ) : null}
        {follow ? (
          <div className="talk-chip">
            <span>接着上一稿</span>
            <button type="button" className="link" aria-label="不接着改" onClick={() => onFollow(null)}>
              ×
            </button>
          </div>
        ) : null}
        {matches.length > 0 ? (
          <div className="mention-menu" role="listbox" aria-label="角色">
            {matches.map((role) => (
              <button key={role.id} type="button" onClick={() => insertMention(role.mention)}>
                @{role.mention}
              </button>
            ))}
          </div>
        ) : null}
        {image ? (
          <div className="talk-thumb">
            <img src={image.preview} alt="" />
            <button
              type="button"
              className="link"
              aria-label="去掉这张图"
              onClick={() => {
                URL.revokeObjectURL(image.preview);
                onImage(null);
              }}
            >
              ×
            </button>
            {blind ? <p className="talk-warn">这个角色不能读图。</p> : null}
          </div>
        ) : null}
        <textarea
          ref={boxRef}
          value={draft}
          rows={3}
          maxLength={1000}
          aria-label="对这段说"
          placeholder={pinned ? `@${pinned.mention} 把这段改得更冷一点` : "@编辑 把这段改得更冷一点"}
          onChange={(event) => {
            event.currentTarget.setCustomValidity("");
            onDraft(event.target.value);
          }}
          onPaste={(event) => {
            const file = Array.from(event.clipboardData.files).find((item) => item.type.startsWith("image/"));
            if (!file) return;
            event.preventDefault();
            void takeImage(file);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (matches[0]) {
              insertMention(matches[0].mention);
              return;
            }
            if (busy) {
              onStop();
              return;
            }
            if (draft.trim() && !blind) onSend();
          }}
        />
        <div className="assist-actions">
          {busy ? (
            <button type="button" className="primary" onClick={onStop}>
              停止
            </button>
          ) : (
            <button type="submit" className="primary" disabled={!draft.trim() || blind}>
              发送
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
